package worker

import (
	"context"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log/slog"
	"time"

	"github.com/erhhung/workouts-explorer/internal/database"
	"github.com/erhhung/workouts-explorer/internal/healthautoexport"
	"github.com/erhhung/workouts-explorer/internal/sourcecrypto"
	"github.com/erhhung/workouts-explorer/internal/workoutuploads"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type uploadJobInput struct {
	file, batch    uuid.UUID
	username, name string
	bytes          int64
	checksum       []byte
	accepted, date time.Time
	identities     []string
}

func uploadIdentity(workout healthautoexport.Workout) string {
	if workout.ProviderID != "" {
		return "id:" + workout.ProviderID
	}
	return "fallback:" + healthautoexport.FallbackFingerprintVersion + ":" + hex.EncodeToString(workout.FallbackSHA256[:])
}

func (r *Runner) readUploadJob(ctx context.Context, job claimedJob) (*uploadJobInput, error) {
	tx, err := beginAccount(ctx, r.db, job.accountID)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	var input uploadJobInput
	err = tx.QueryRow(ctx, `SELECT file_id,batch_id,username_snapshot,filename,expected_bytes,checksum_sha256,accepted_at,identity_keys FROM app.read_workout_upload_job($1,$2,$3)`, job.id, r.workerID, job.lease).
		Scan(&input.file, &input.batch, &input.username, &input.name, &input.bytes, &input.checksum, &input.accepted, &input.identities)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	format, err := workoutuploads.RecognizeFilename(input.name)
	if err != nil {
		return nil, err
	}
	input.date = format.ExportDate
	return &input, tx.Commit(ctx)
}

func (r *Runner) readUploadedSourceFile(ctx context.Context, file sourceFile) (parsedSourceFile, *ingestFailure) {
	input := file.upload
	storage, err := workoutuploads.OpenStorage(r.uploadRoot)
	if err != nil {
		return parsedSourceFile{}, &ingestFailure{"source-file-unavailable", "Uploaded input is unavailable."}
	}
	defer storage.Close()
	if len(input.checksum) != 32 {
		return parsedSourceFile{}, &ingestFailure{"source-file-invalid", "Uploaded receipt is invalid."}
	}
	var hash [32]byte
	copy(hash[:], input.checksum)
	document, err := storage.ReadDocument(ctx, input.username, input.batch, input.name, input.bytes, hash)
	if err != nil {
		return parsedSourceFile{}, &ingestFailure{"source-file-invalid", "Uploaded JSON or its durable receipt is invalid."}
	}
	mask := make(map[string]bool, len(input.identities))
	for _, identity := range input.identities {
		mask[identity] = true
	}
	filtered := make([]healthautoexport.Workout, 0, len(mask))
	for _, workout := range document.Workouts {
		if mask[uploadIdentity(workout)] {
			filtered = append(filtered, workout)
		}
	}
	if len(filtered) != len(mask) {
		return parsedSourceFile{}, &ingestFailure{"source-file-invalid", "Uploaded identities changed after dispatch."}
	}
	inputWorkouts := len(document.Workouts)
	document.Workouts = filtered
	return parsedSourceFile{sourceFile: file, checksum: hash, document: document, inputWorkouts: &inputWorkouts}, nil
}

type UploadIngestDispatcher struct {
	db     *pgxpool.Pool
	root   string
	keys   *sourcecrypto.Keyring
	logger *slog.Logger
}

func NewUploadIngestDispatcher(db *pgxpool.Pool, root string, keys *sourcecrypto.Keyring, logger *slog.Logger) *UploadIngestDispatcher {
	return &UploadIngestDispatcher{db: db, root: root, keys: keys, logger: logger}
}
func (r *UploadIngestDispatcher) Run(ctx context.Context) error {
	for ctx.Err() == nil {
		worked, err := r.RunOnce(ctx)
		if err != nil && ctx.Err() == nil {
			r.logger.WarnContext(ctx, "upload dispatch deferred", "code", "upload-dispatch-retry-needed")
		}
		if worked && err == nil {
			continue
		}
		select {
		case <-ctx.Done():
			return nil
		case <-time.After(time.Second):
		}
	}
	return nil
}

func (r *UploadIngestDispatcher) RunOnce(ctx context.Context) (bool, error) {
	var input uploadJobInput
	var account uuid.UUID
	token := uuid.New()
	err := r.db.QueryRow(ctx, `SELECT file_id,account_id,batch_id,username_snapshot,filename,expected_bytes,checksum_sha256,accepted_at FROM app.claim_workout_upload_input($1,$2)`, token, database.SupportedSchemaVersion).
		Scan(&input.file, &account, &input.batch, &input.username, &input.name, &input.bytes, &input.checksum, &input.accepted)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	var reused bool
	if err := r.db.QueryRow(ctx, `SELECT app.reuse_workout_upload_input($1,$2)`, input.file, token).Scan(&reused); err != nil {
		return true, err
	}
	if reused {
		return true, nil
	}
	storage, err := workoutuploads.OpenStorage(r.root)
	if err != nil {
		return true, err
	}
	defer storage.Close()
	var hash [32]byte
	copy(hash[:], input.checksum)
	document, err := storage.ReadDocument(ctx, input.username, input.batch, input.name, input.bytes, hash)
	if err != nil {
		if ctx.Err() != nil {
			return true, ctx.Err()
		}
		// A normal fenced child records parsing/receipt failures in Files and Events.
		document = healthautoexport.Document{}
	}
	type group struct {
		SourceID   uuid.UUID `json:"sourceId"`
		Generation int64     `json:"generation"`
		JobID      uuid.UUID `json:"jobId"`
		Snapshot   string    `json:"snapshot"`
		Identities []string  `json:"identities"`
	}
	groups := []group{}
	positions := map[uuid.UUID]int{}
	workouts := document.Workouts
	if len(workouts) == 0 {
		workouts = []healthautoexport.Workout{{}}
	}
	for _, workout := range workouts {
		var provider, version any
		var digest any
		if workout.ProviderID != "" {
			provider = workout.ProviderID
		} else {
			version = healthautoexport.FallbackFingerprintVersion
			digest = workout.FallbackSHA256[:]
		}
		var source uuid.UUID
		var generation int64
		var sourceType string
		if err = r.db.QueryRow(ctx, `SELECT source_id,source_generation,source_type FROM app.resolve_workout_upload_owner($1,$2,$3,$4,$5)`, input.file, token, provider, version, digest).Scan(&source, &generation, &sourceType); err != nil {
			return true, err
		}
		index, exists := positions[source]
		if !exists {
			child := uuid.New()
			encrypted, err := r.keys.Encrypt(sourcecrypto.Context{Purpose: sourcecrypto.JobConfigSnapshot, AccountID: account, RecordID: child}, []byte(`{}`))
			if err != nil {
				return true, err
			}
			index = len(groups)
			positions[source] = index
			groups = append(groups, group{SourceID: source, Generation: generation, JobID: child, Snapshot: base64.StdEncoding.EncodeToString(encrypted), Identities: []string{}})
		}
		if len(document.Workouts) > 0 {
			groups[index].Identities = append(groups[index].Identities, uploadIdentity(workout))
		}
	}
	encoded, err := json.Marshal(groups)
	if err != nil {
		return true, err
	}
	var queued bool
	err = r.db.QueryRow(ctx, `SELECT app.enqueue_workout_upload_groups($1,$2,$3::jsonb)`, input.file, token, string(encoded)).Scan(&queued)
	if err != nil {
		return true, err
	}
	if !queued {
		return true, errors.New("upload dispatch fence changed")
	}
	return true, nil
}
