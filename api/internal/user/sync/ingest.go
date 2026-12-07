package sync

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"errors"
	"net/http"
	"sort"
	"time"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/erhhung/workouts-explorer/internal/sourceconfig"
	"github.com/erhhung/workouts-explorer/internal/sourcecrypto"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const manualIngestScope = "manual-ingest"

var (
	errIngestSourceUnavailable  = errors.New("ingest source unavailable")
	errIngestSourceDisconnected = errors.New("ingest source disconnected")
	errIngestConfigUnavailable  = errors.New("ingest source config unavailable")
	errEarlierIngestActive      = errors.New("an earlier ingest is still active")
)

type IngestRange struct {
	Mode              string  `json:"-"`
	StartDate         *string `json:"-"`
	EndDate           *string `json:"-"`
	ReprocessAllFiles bool    `json:"-"`
}

type IngestSource struct {
	apicore.SourceRecord

	Canonical []byte `json:"-"`
}

type IngestEnqueueRequest struct {
	Trigger       string                  `json:"-"`
	Priority      int                     `json:"-"`
	SourceIDs     []uuid.UUID             `json:"-"`
	DateRange     IngestRange             `json:"-"`
	RetryOfParent *uuid.UUID              `json:"-"`
	ChildRetries  map[uuid.UUID]uuid.UUID `json:"-"`
}

type ingestEnqueueResult struct {
	parentID uuid.UUID
	status   string
	reused   bool
}

func (s *Handlers) CreateIngest(w http.ResponseWriter, r *http.Request, params generated.CreateIngestParams) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok || !apicore.RequireCSRF(w, r, session, params.XCSRFToken) {
		return
	}
	var input generated.IngestCreate
	if !apicore.DecodeJSON(w, r, &input) {
		return
	}
	if input.ReprocessAllFiles != nil && (input.StartDate == nil || input.EndDate == nil) {
		apicore.WriteFieldError(w, r, "reprocessAllFiles", "invalid-range", "reprocessAllFiles requires both startDate and endDate")
		return
	}
	sourceIDs, valid := NormalizedIngestSourceIDs(input.SourceIds)
	if !valid {
		apicore.WriteFieldError(w, r, "sourceIds", "duplicate", "source IDs must be unique and valid")
		return
	}
	dateRange, valid := NormalizedIngestRange(input)
	if !valid {
		apicore.WriteFieldError(w, r, "startDate", "invalid-range", "startDate and endDate must both be omitted or form an ordered range")
		return
	}

	tx, err := s.AccountTransaction(r.Context(), *session.AccountID)
	if err != nil {
		writeIngestUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())

	result, err := s.enqueueIngest(r.Context(), tx, *session.AccountID, apicore.RequestIDFrom(r.Context()), IngestEnqueueRequest{
		Trigger: "manual", Priority: 80, SourceIDs: sourceIDs, DateRange: dateRange,
	})
	if errors.Is(err, errIngestSourceUnavailable) {
		apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "one or more sources are unavailable")
		return
	}
	if errors.Is(err, errIngestSourceDisconnected) {
		apicore.WriteProblem(w, r, http.StatusConflict, "Conflict", "one or more sources are not connected")
		return
	}
	if errors.Is(err, errEarlierIngestActive) {
		apicore.WriteProblem(w, r, http.StatusConflict, "Conflict", errEarlierIngestActive.Error())
		return
	}
	if err != nil || tx.Commit(r.Context()) != nil {
		writeIngestUnavailable(w, r)
		return
	}
	writeIngestAccepted(w, result.parentID, result.status, result.reused)
}

func (s *Handlers) enqueueIngest(ctx context.Context, tx pgx.Tx, accountID uuid.UUID, requestID string, input IngestEnqueueRequest) (ingestEnqueueResult, error) {
	input.SourceIDs = NormalizedUUIDs(input.SourceIDs)
	if len(input.SourceIDs) == 0 || len(input.SourceIDs) > 100 || !validNormalizedIngestRange(input.DateRange) ||
		(input.Trigger != "manual" && input.Trigger != "scheduled") || input.Priority < 0 {
		return ingestEnqueueResult{}, errors.New("invalid ingest enqueue request")
	}
	lockedSources, err := lockIngestSources(ctx, tx, input.SourceIDs)
	if errors.Is(err, pgx.ErrNoRows) {
		return ingestEnqueueResult{}, errIngestSourceUnavailable
	}
	if err != nil {
		return ingestEnqueueResult{}, err
	}
	sources := make([]IngestSource, 0, len(lockedSources))
	for _, source := range lockedSources {
		if source.Status != "connected" {
			return ingestEnqueueResult{}, errIngestSourceDisconnected
		}
		plaintext, decryptErr := s.SourceKeys.Decrypt(sourcecrypto.Context{Purpose: sourcecrypto.SourceConfig, AccountID: accountID, RecordID: source.ID}, source.ConfigEnvelope)
		if decryptErr != nil {
			return ingestEnqueueResult{}, errIngestConfigUnavailable
		}
		canonical, decodeErr := sourceconfig.Canonicalize(source.TypeName, plaintext, s.Config.LocalSourceRoots)
		if decodeErr != nil || !bytes.Equal(plaintext, canonical) {
			return ingestEnqueueResult{}, errIngestConfigUnavailable
		}
		sources = append(sources, IngestSource{SourceRecord: source, Canonical: canonical})
	}
	var legacyActive bool
	if err = tx.QueryRow(ctx, `SELECT EXISTS (
		SELECT 1 FROM app.jobs child
		JOIN app.job_config_snapshots snapshot ON snapshot.job_id=child.id AND snapshot.account_id=child.account_id
		LEFT JOIN app.job_source_contexts source_context ON source_context.job_id=child.id AND source_context.account_id=child.account_id
		WHERE child.account_id=$1 AND child.kind IN ('manual_ingest_source','scheduled_ingest_source')
			AND child.status IN ('queued','running') AND snapshot.source_id=ANY($2)
			AND (child.coalescing_key IS NOT NULL OR source_context.job_id IS NULL)
	)`, accountID, input.SourceIDs).Scan(&legacyActive); err != nil {
		return ingestEnqueueResult{}, err
	}
	if legacyActive {
		return ingestEnqueueResult{}, errEarlierIngestActive
	}

	parentKind, childKind := input.Trigger+"_ingest", input.Trigger+"_ingest_source"
	key := IngestEnqueueKey(sources, input)
	parentID := uuid.Must(uuid.NewV7())
	parentParameters, err := IngestParentParameters(input.SourceIDs, input.DateRange)
	if err != nil {
		return ingestEnqueueResult{}, err
	}
	command, err := tx.Exec(ctx, `INSERT INTO app.jobs
		(id,account_id,kind,priority,parameters,coalescing_version,coalescing_scope,coalescing_key,originating_request_id,retry_of_job_id)
		VALUES($1,$2,$3,$4,$5,2,$6,$7,$8,$9)
		ON CONFLICT ((CASE WHEN account_id IS NOT NULL THEN 'account' ELSE 'administrator' END),
			(COALESCE(account_id,administrator_id)),coalescing_scope,coalescing_key)
		WHERE status IN ('queued','running') AND coalescing_key IS NOT NULL DO NOTHING`,
		parentID, accountID, parentKind, input.Priority, parentParameters, manualIngestScope, key[:], requestID, input.RetryOfParent)
	if err != nil {
		return ingestEnqueueResult{}, err
	}
	if command.RowsAffected() == 0 {
		var result ingestEnqueueResult
		err = tx.QueryRow(ctx, `SELECT id,status,true FROM app.jobs WHERE account_id=$1 AND parent_job_id IS NULL
			AND coalescing_version=2 AND coalescing_scope=$2 AND coalescing_key=$3 AND status IN ('queued','running')`,
			accountID, manualIngestScope, key[:]).Scan(&result.parentID, &result.status, &result.reused)
		return result, err
	}
	if _, err = tx.Exec(ctx, `INSERT INTO app.job_progress(job_id,account_id) VALUES($1,$2) ON CONFLICT DO NOTHING`, parentID, accountID); err != nil {
		return ingestEnqueueResult{}, err
	}
	var parentProgressMatches bool
	if err = tx.QueryRow(ctx, `SELECT account_id=$2 FROM app.job_progress WHERE job_id=$1`, parentID, accountID).Scan(&parentProgressMatches); err != nil || !parentProgressMatches {
		if err == nil {
			err = errors.New("ingest parent progress mismatch")
		}
		return ingestEnqueueResult{}, err
	}
	for _, source := range sources {
		childID := uuid.Must(uuid.NewV7())
		snapshot, encryptErr := s.SourceKeys.Encrypt(sourcecrypto.Context{Purpose: sourcecrypto.JobConfigSnapshot, AccountID: accountID, RecordID: childID}, source.Canonical)
		if encryptErr != nil {
			return ingestEnqueueResult{}, encryptErr
		}
		childParameters, marshalErr := IngestChildParameters(source.ID, source.Generation, input.DateRange)
		if marshalErr != nil {
			return ingestEnqueueResult{}, marshalErr
		}
		var retryOf *uuid.UUID
		if oldID, ok := input.ChildRetries[source.ID]; ok {
			retryOf = &oldID
		}
		if _, err = tx.Exec(ctx, `INSERT INTO app.jobs
			(id,parent_job_id,account_id,kind,priority,parameters,originating_request_id,retry_of_job_id)
			VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, childID, parentID, accountID, childKind, input.Priority, childParameters, requestID, retryOf); err != nil {
			return ingestEnqueueResult{}, err
		}
		if _, err = tx.Exec(ctx, `INSERT INTO app.job_config_snapshots(job_id,account_id,source_id,source_generation,config_envelope)
			VALUES($1,$2,$3,$4,$5)`, childID, accountID, source.ID, source.Generation, snapshot); err != nil {
			return ingestEnqueueResult{}, err
		}
		if _, err = tx.Exec(ctx, `INSERT INTO app.job_source_contexts(job_id,account_id,source_id,source_generation,display_name,source_type)
			VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`, childID, accountID, source.ID, source.Generation, source.DisplayName, source.TypeName); err != nil {
			return ingestEnqueueResult{}, err
		}
		var contextMatches bool
		if err = tx.QueryRow(ctx, `SELECT source_id=$2 AND source_generation=$3 AND display_name=$4 AND source_type=$5
			FROM app.job_source_contexts WHERE job_id=$1 AND account_id=$6`, childID, source.ID, source.Generation,
			source.DisplayName, source.TypeName, accountID).Scan(&contextMatches); err != nil || !contextMatches {
			if err == nil {
				err = errors.New("ingest source context mismatch")
			}
			return ingestEnqueueResult{}, err
		}
		if _, err = tx.Exec(ctx, `INSERT INTO app.job_progress(job_id,account_id) VALUES($1,$2) ON CONFLICT DO NOTHING`, childID, accountID); err != nil {
			return ingestEnqueueResult{}, err
		}
		var childProgressMatches bool
		if err = tx.QueryRow(ctx, `SELECT account_id=$2 FROM app.job_progress WHERE job_id=$1`, childID, accountID).Scan(&childProgressMatches); err != nil || !childProgressMatches {
			if err == nil {
				err = errors.New("ingest child progress mismatch")
			}
			return ingestEnqueueResult{}, err
		}
	}
	return ingestEnqueueResult{parentID: parentID, status: "queued"}, nil
}

func NormalizedUUIDs(values []uuid.UUID) []uuid.UUID {
	result := append([]uuid.UUID(nil), values...)
	sort.Slice(result, func(i, j int) bool { return bytes.Compare(result[i][:], result[j][:]) < 0 })
	for index, id := range result {
		if id == uuid.Nil || (index > 0 && id == result[index-1]) {
			return nil
		}
	}
	return result
}

func validNormalizedIngestRange(value IngestRange) bool {
	if value.Mode == "incremental" {
		return value.StartDate == nil && value.EndDate == nil && !value.ReprocessAllFiles
	}
	if value.Mode != "bounded" || value.StartDate == nil || value.EndDate == nil {
		return false
	}
	start, startErr := time.Parse(time.DateOnly, *value.StartDate)
	end, endErr := time.Parse(time.DateOnly, *value.EndDate)
	return startErr == nil && endErr == nil && !end.Before(start) &&
		start.Format(time.DateOnly) == *value.StartDate && end.Format(time.DateOnly) == *value.EndDate
}

func NormalizedIngestSourceIDs(values []generated.CompactUUID) ([]uuid.UUID, bool) {
	if len(values) < 1 || len(values) > 100 {
		return nil, false
	}
	result := make([]uuid.UUID, 0, len(values))
	seen := make(map[uuid.UUID]struct{}, len(values))
	for _, value := range values {
		id, valid := apicore.ParseCompactUUID(value)
		if !valid {
			return nil, false
		}
		if _, duplicate := seen[id]; duplicate {
			return nil, false
		}
		seen[id] = struct{}{}
		result = append(result, id)
	}
	sort.Slice(result, func(i, j int) bool { return bytes.Compare(result[i][:], result[j][:]) < 0 })
	return result, true
}

func NormalizedIngestRange(input generated.IngestCreate) (IngestRange, bool) {
	if input.ReprocessAllFiles != nil && (input.StartDate == nil || input.EndDate == nil) {
		return IngestRange{}, false
	}
	if input.StartDate == nil && input.EndDate == nil {
		return IngestRange{Mode: "incremental"}, true
	}
	if input.StartDate == nil || input.EndDate == nil || input.StartDate.Time.After(input.EndDate.Time) {
		return IngestRange{}, false
	}
	start, end := input.StartDate.Time.Format(time.DateOnly), input.EndDate.Time.Format(time.DateOnly)
	return IngestRange{Mode: "bounded", StartDate: &start, EndDate: &end,
		ReprocessAllFiles: input.ReprocessAllFiles != nil && *input.ReprocessAllFiles}, true
}

func lockIngestSources(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) ([]apicore.SourceRecord, error) {
	rows, err := tx.Query(ctx, apicore.SourceSelect+` WHERE id=ANY($1) ORDER BY id FOR UPDATE`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := make([]apicore.SourceRecord, 0, len(ids))
	for rows.Next() {
		record, scanErr := apicore.ScanSource(rows)
		if scanErr != nil {
			return nil, scanErr
		}
		result = append(result, record)
	}
	if rows.Err() != nil {
		return nil, rows.Err()
	}
	if len(result) != len(ids) {
		return nil, pgx.ErrNoRows
	}
	return result, nil
}

func IngestParentParameters(sourceIDs []uuid.UUID, dateRange IngestRange) ([]byte, error) {
	var reprocessAllFiles *bool
	if dateRange.Mode == "bounded" {
		reprocessAllFiles = &dateRange.ReprocessAllFiles
	}
	value := struct {
		Mode              string   `json:"mode"`
		SourceIDs         []string `json:"sourceIds"`
		StartDate         *string  `json:"startDate,omitempty"`
		EndDate           *string  `json:"endDate,omitempty"`
		ReprocessAllFiles *bool    `json:"reprocessAllFiles,omitempty"`
	}{Mode: dateRange.Mode, StartDate: dateRange.StartDate, EndDate: dateRange.EndDate,
		SourceIDs: make([]string, len(sourceIDs)), ReprocessAllFiles: reprocessAllFiles}
	for index, id := range sourceIDs {
		value.SourceIDs[index] = apicore.CompactUUID(id)
	}
	return json.Marshal(value)
}

func IngestChildParameters(sourceID uuid.UUID, generation int64, dateRange IngestRange) ([]byte, error) {
	var reprocessAllFiles *bool
	if dateRange.Mode == "bounded" {
		reprocessAllFiles = &dateRange.ReprocessAllFiles
	}
	return json.Marshal(struct {
		SourceID          string  `json:"sourceId"`
		Generation        int64   `json:"generation"`
		Mode              string  `json:"mode"`
		StartDate         *string `json:"startDate,omitempty"`
		EndDate           *string `json:"endDate,omitempty"`
		ReprocessAllFiles *bool   `json:"reprocessAllFiles,omitempty"`
	}{apicore.CompactUUID(sourceID), generation, dateRange.Mode, dateRange.StartDate, dateRange.EndDate, reprocessAllFiles})
}

func ManualIngestKey(sources []IngestSource, dateRange IngestRange) [32]byte {
	return IngestEnqueueKey(sources, IngestEnqueueRequest{DateRange: dateRange})
}

func IngestEnqueueKey(sources []IngestSource, input IngestEnqueueRequest) [32]byte {
	hash := sha256.New()
	hash.Write([]byte("workouts-explorer/manual-ingest/v2\x00"))
	for _, source := range sources {
		hash.Write(source.ID[:])
		var generation [8]byte
		binary.BigEndian.PutUint64(generation[:], uint64(source.Generation))
		hash.Write(generation[:])
	}
	hash.Write([]byte("\x00" + input.DateRange.Mode + "\x00"))
	if input.DateRange.StartDate != nil {
		hash.Write([]byte(*input.DateRange.StartDate + "\x00" + *input.DateRange.EndDate))
	}
	if input.DateRange.ReprocessAllFiles {
		hash.Write([]byte{1})
	} else {
		hash.Write([]byte{0})
	}
	if input.RetryOfParent == nil {
		hash.Write([]byte{0})
	} else {
		hash.Write([]byte{1})
		hash.Write(input.RetryOfParent[:])
	}
	// A direct-child retry can share its parent pointer with a different branch.
	links := make([]uuid.UUID, 0, len(input.ChildRetries))
	for sourceID := range input.ChildRetries {
		links = append(links, sourceID)
	}
	for _, sourceID := range NormalizedUUIDs(links) {
		childID := input.ChildRetries[sourceID]
		hash.Write(sourceID[:])
		hash.Write(childID[:])
	}
	var result [32]byte
	copy(result[:], hash.Sum(nil))
	return result
}

func writeIngestAccepted(w http.ResponseWriter, parentID uuid.UUID, status string, reused bool) {
	jobID := apicore.CompactUUID(parentID)
	w.Header().Set("Location", "/api/jobs/"+jobID)
	apicore.WriteJSON(w, http.StatusAccepted, generated.IngestAccepted{JobId: jobID, Status: generated.IngestAcceptedStatus(status), Reused: reused})
}

func writeIngestUnavailable(w http.ResponseWriter, r *http.Request) {
	apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "ingest service is temporarily unavailable")
}
