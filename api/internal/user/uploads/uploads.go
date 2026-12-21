package uploads

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/erhhung/workouts-explorer/internal/workoutuploads"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const receiveLifetime = 15 * time.Minute
const receiveIdleTimeout = 30 * time.Second

type Handlers struct {
	*apicore.Server `json:"-"`
}

func (s *Handlers) authorize(w http.ResponseWriter, r *http.Request, csrf *string, write bool) (apicore.AuthenticatedSession, bool) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok {
		return session, false
	}
	if write && !apicore.RequireCSRF(w, r, session, csrf) {
		return session, false
	}
	if !s.Config.ScratchStorageEnabled {
		apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "file uploads are unavailable")
		return session, false
	}
	return session, true
}

func (s *Handlers) transaction(ctx context.Context, session apicore.AuthenticatedSession) (pgx.Tx, error) {
	return s.SessionAccountTransactionWithOptions(ctx, session, pgx.TxOptions{})
}

func unavailable(w http.ResponseWriter, r *http.Request) {
	apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "the upload service is temporarily unavailable")
}
func notFound(w http.ResponseWriter, r *http.Request) {
	apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "upload session or file is unavailable")
}

func (s *Handlers) CreateWorkoutUploadSession(w http.ResponseWriter, r *http.Request, params generated.CreateWorkoutUploadSessionParams) {
	owner, ok := s.authorize(w, r, params.XCSRFToken, true)
	if !ok {
		return
	}
	var input generated.WorkoutUploadCreate
	if !apicore.DecodeJSON(w, r, &input) {
		return
	}
	requestID, valid := apicore.ParseCompactUUID(input.RequestId)
	if !valid || len(input.Files) == 0 || len(input.Files) > 10000 {
		apicore.WriteProblem(w, r, 400, "Bad Request", "invalid upload manifest")
		return
	}
	files := make([]workoutuploads.Selection, len(input.Files))
	for i, file := range input.Files {
		if file.Bytes < 0 {
			apicore.WriteProblem(w, r, 400, "Bad Request", "invalid file size")
			return
		}
		files[i] = workoutuploads.Selection{Name: file.Name, Bytes: file.Bytes}
	}
	plan, err := workoutuploads.PlanSelection(files)
	if err != nil {
		apicore.WriteProblem(w, r, 400, "Bad Request", err.Error())
		return
	}
	id := uuid.NewSHA1(*owner.AccountID, append([]byte("workout-upload-session:"), requestID[:]...))
	tx, err := s.transaction(r.Context(), owner)
	if err != nil {
		unavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	if _, err = tx.Exec(r.Context(), `SELECT pg_advisory_xact_lock(hashtextextended($1,0))`, id.String()); err != nil {
		unavailable(w, r)
		return
	}
	var exists bool
	if err = tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM app.workout_upload_sessions WHERE id=$1)`, id).Scan(&exists); err != nil {
		unavailable(w, r)
		return
	}
	if !exists {
		concurrency := s.Config.UserSettings().DefaultPreferences.MaxConcurrentUploads
		if err = tx.QueryRow(r.Context(), `SELECT COALESCE((SELECT max_concurrent_uploads FROM app.preferences WHERE account_id=$1),$2)`, *owner.AccountID, concurrency).Scan(&concurrency); err != nil {
			unavailable(w, r)
			return
		}
		if _, err = tx.Exec(r.Context(), `INSERT INTO app.workout_upload_sessions(id,account_id,created_by,username_snapshot,file_count,max_concurrent_uploads,expires_at,max_retries_per_file)
		 VALUES($1,$2,$3,$4,$5,$6,clock_timestamp()+$7::interval,$8)`, id, *owner.AccountID, owner.PrincipalID, owner.Username, len(files), concurrency, s.Config.FileUploadSettings().AbandonedTTL, s.Config.FileUploadSettings().MaxRetriesPerFile); err != nil {
			unavailable(w, r)
			return
		}
		batchSQL := &pgx.Batch{}
		for i, batch := range plan {
			batchID := uuid.Must(uuid.NewV7())
			batchSQL.Queue(`INSERT INTO app.workout_upload_batches(id,account_id,session_id,ordinal,provider_format,file_count) VALUES($1,$2,$3,$4,$5,$6)`, batchID, *owner.AccountID, id, i+1, batch.FormatID, len(batch.Files))
			for _, file := range batch.Files {
				batchSQL.Queue(`INSERT INTO app.workout_upload_files(id,account_id,session_id,batch_id,ordinal,filename,export_date,expected_bytes) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, uuid.Must(uuid.NewV7()), *owner.AccountID, id, batchID, file.Ordinal, file.Name, file.Format.ExportDate, file.Bytes)
			}
		}
		results := tx.SendBatch(r.Context(), batchSQL)
		if err = results.Close(); err != nil {
			unavailable(w, r)
			return
		}
	}
	response, err := s.readSession(r.Context(), tx, id)
	if err != nil {
		unavailable(w, r)
		return
	}
	if !matchesManifest(response, plan) {
		apicore.WriteProblem(w, r, 409, "Conflict", "requestId already belongs to a different upload manifest")
		return
	}
	if err = tx.Commit(r.Context()); err != nil {
		unavailable(w, r)
		return
	}
	apicore.WriteJSON(w, http.StatusCreated, response)
}

func matchesManifest(session generated.WorkoutUploadSession, plan []workoutuploads.PlannedBatch) bool {
	index := 0
	for _, batch := range plan {
		for _, file := range batch.Files {
			if index >= len(session.Files) {
				return false
			}
			actual := session.Files[index]
			if actual.Name != file.Name || actual.Bytes != file.Bytes || actual.Ordinal != file.Ordinal || actual.Format != file.Format.ID {
				return false
			}
			index++
		}
	}
	return index == len(session.Files)
}

func (s *Handlers) readSession(ctx context.Context, tx pgx.Tx, id uuid.UUID) (generated.WorkoutUploadSession, error) {
	result := generated.WorkoutUploadSession{Id: apicore.CompactUUID(id), Files: []generated.WorkoutUploadFile{}}
	if err := tx.QueryRow(ctx, `SELECT CASE WHEN app.read_owned_upload_cancellation(id) IS NOT NULL THEN 'canceled' ELSE state END,max_concurrent_uploads,max_retries_per_file,last_activity_at+$2::interval,clock_timestamp(),extract(epoch FROM $2::interval)::double precision FROM app.workout_upload_sessions WHERE id=$1`, id, s.Config.FileUploadSettings().AbandonedTTL).Scan(&result.State, &result.MaxConcurrentUploads, &result.MaxRetriesPerFile, &result.ExpiresAt, &result.ServerTime, &result.AbandonedTTLSeconds); err != nil {
		return result, err
	}
	rows, err := tx.Query(ctx, `SELECT file.id,file.batch_id,file.ordinal,file.filename,batch.provider_format,file.expected_bytes,file.received_bytes,
	 CASE WHEN app.read_owned_upload_cancellation(file.session_id) IS NOT NULL AND file.transfer_state IN ('pending','receiving') THEN 'canceled' ELSE file.transfer_state END,
	 CASE WHEN app.read_owned_upload_cancellation(file.session_id) IS NOT NULL AND file.processing_state='pending' THEN 'canceled' ELSE file.processing_state END,file.failure_summary,
	 file.transfer_state='pending' AND file.network_retry_count<(SELECT max_retries_per_file FROM app.workout_upload_sessions WHERE id=file.session_id) AND app.read_owned_upload_cancellation(file.session_id) IS NULL
	 FROM app.workout_upload_files file JOIN app.workout_upload_batches batch ON batch.id=file.batch_id AND batch.account_id=file.account_id
	 WHERE file.session_id=$1 ORDER BY file.ordinal`, id)
	if err != nil {
		return result, err
	}
	defer rows.Close()
	for rows.Next() {
		file, scanErr := scanFile(rows)
		if scanErr != nil {
			return result, scanErr
		}
		result.Files = append(result.Files, file)
	}
	return result, rows.Err()
}

func scanFile(row interface{ Scan(...any) error }) (generated.WorkoutUploadFile, error) {
	var file generated.WorkoutUploadFile
	var id, batch uuid.UUID
	err := row.Scan(&id, &batch, &file.Ordinal, &file.Name, &file.Format, &file.Bytes, &file.ReceivedBytes, &file.TransferState, &file.ProcessingState, &file.Failure, &file.RetryAvailable)
	file.Id, file.BatchId = apicore.CompactUUID(id), apicore.CompactUUID(batch)
	return file, err
}

func readFile(ctx context.Context, tx pgx.Tx, session, file uuid.UUID) (generated.WorkoutUploadFile, error) {
	return scanFile(tx.QueryRow(ctx, `SELECT file.id,file.batch_id,file.ordinal,file.filename,batch.provider_format,file.expected_bytes,file.received_bytes,file.transfer_state,file.processing_state,file.failure_summary,
	 file.transfer_state='pending' AND file.network_retry_count<(SELECT max_retries_per_file FROM app.workout_upload_sessions WHERE id=file.session_id) AND app.read_owned_upload_cancellation(file.session_id) IS NULL
	 FROM app.workout_upload_files file JOIN app.workout_upload_batches batch ON batch.id=file.batch_id AND batch.account_id=file.account_id
	 WHERE file.session_id=$1 AND file.id=$2`, session, file))
}

func (s *Handlers) GetWorkoutUploadSession(w http.ResponseWriter, r *http.Request, sessionID string) {
	owner, ok := s.authorize(w, r, nil, false)
	if !ok {
		return
	}
	id, valid := apicore.ParseCompactUUID(sessionID)
	if !valid {
		notFound(w, r)
		return
	}
	tx, err := s.SessionAccountTransactionWithOptions(r.Context(), owner, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		unavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	response, err := s.readSession(r.Context(), tx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		notFound(w, r)
		return
	}
	if err != nil || tx.Commit(r.Context()) != nil {
		unavailable(w, r)
		return
	}
	apicore.WriteJSON(w, 200, response)
}

func (s *Handlers) GetWorkoutUploadFile(w http.ResponseWriter, r *http.Request, sessionID, fileID string) {
	owner, ok := s.authorize(w, r, nil, false)
	if !ok {
		return
	}
	id, valid := apicore.ParseCompactUUID(sessionID)
	file, validFile := apicore.ParseCompactUUID(fileID)
	if !valid || !validFile {
		notFound(w, r)
		return
	}
	tx, err := s.SessionAccountTransactionWithOptions(r.Context(), owner, pgx.TxOptions{AccessMode: pgx.ReadOnly})
	if err != nil {
		unavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	receipt, err := readFile(r.Context(), tx, id, file)
	if err != nil {
		s.writeIntakeError(w, r, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		unavailable(w, r)
		return
	}
	apicore.WriteJSON(w, 200, receipt)
}

func (s *Handlers) lockSession(ctx context.Context, tx pgx.Tx, id uuid.UUID) (state, username string, live bool, err error) {
	err = tx.QueryRow(ctx, `SELECT CASE WHEN app.read_owned_upload_cancellation(id) IS NOT NULL THEN 'canceled' ELSE state END,username_snapshot,last_activity_at+$2::interval>clock_timestamp() FROM app.workout_upload_sessions WHERE id=$1 FOR UPDATE`, id, s.Config.FileUploadSettings().AbandonedTTL).Scan(&state, &username, &live)
	return
}

func (s *Handlers) HeartbeatWorkoutUploadSession(w http.ResponseWriter, r *http.Request, sessionID string, params generated.HeartbeatWorkoutUploadSessionParams) {
	owner, ok := s.authorize(w, r, params.XCSRFToken, true)
	if !ok {
		return
	}
	id, valid := apicore.ParseCompactUUID(sessionID)
	if !valid {
		notFound(w, r)
		return
	}
	tx, err := s.transaction(r.Context(), owner)
	if err != nil {
		unavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	state, _, live, err := s.lockSession(r.Context(), tx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		notFound(w, r)
		return
	}
	if err != nil {
		unavailable(w, r)
		return
	}
	if state == "receiving" && !live {
		if err = stopSession(r.Context(), tx, id, owner.PrincipalID, "abandoned"); err != nil || tx.Commit(r.Context()) != nil {
			unavailable(w, r)
			return
		}
		apicore.WriteProblem(w, r, 409, "Conflict", "upload session expired; select the files again")
		return
	}
	if state != "receiving" && state != "finished" {
		apicore.WriteProblem(w, r, 409, "Conflict", "upload session is no longer active")
		return
	}
	if state == "receiving" {
		if _, err = tx.Exec(r.Context(), `UPDATE app.workout_upload_sessions SET updated_at=clock_timestamp() WHERE id=$1`, id); err != nil {
			unavailable(w, r)
			return
		}
	}
	response, err := s.readSession(r.Context(), tx, id)
	if err != nil || tx.Commit(r.Context()) != nil {
		unavailable(w, r)
		return
	}
	apicore.WriteJSON(w, 200, response)
}

func (s *Handlers) CancelWorkoutUploadSession(w http.ResponseWriter, r *http.Request, sessionID string, params generated.CancelWorkoutUploadSessionParams) {
	owner, ok := s.authorize(w, r, params.XCSRFToken, true)
	if !ok {
		return
	}
	id, valid := apicore.ParseCompactUUID(sessionID)
	if !valid {
		notFound(w, r)
		return
	}
	tx, err := s.transaction(r.Context(), owner)
	if err != nil {
		unavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	var accepted bool
	if err = tx.QueryRow(r.Context(), `SELECT app.request_owned_upload_cancellation($1,$2)`, id, owner.PrincipalID).Scan(&accepted); err != nil {
		unavailable(w, r)
		return
	}
	if !accepted {
		notFound(w, r)
		return
	}
	response, err := s.readSession(r.Context(), tx, id)
	if err != nil || tx.Commit(r.Context()) != nil {
		unavailable(w, r)
		return
	}
	apicore.WriteJSON(w, 200, response)
}

func stopSession(ctx context.Context, tx pgx.Tx, id, principal uuid.UUID, state string) error {
	if state != "canceled" && state != "abandoned" {
		return errors.New("invalid upload stop state")
	}
	rows, err := tx.Query(ctx, `SELECT job.id FROM app.workout_upload_batches batch JOIN app.jobs job ON job.id=batch.job_id AND job.account_id=batch.account_id WHERE batch.session_id=$1 AND job.status IN ('queued','running') ORDER BY batch.ordinal`, id)
	if err != nil {
		return err
	}
	var jobs []uuid.UUID
	for rows.Next() {
		var job uuid.UUID
		if err = rows.Scan(&job); err != nil {
			rows.Close()
			return err
		}
		jobs = append(jobs, job)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, job := range jobs {
		var changed bool
		if err = tx.QueryRow(ctx, `SELECT app.request_owned_job_cancellation($1,$2)`, job, principal).Scan(&changed); err != nil {
			return err
		}
	}
	if _, err = tx.Exec(ctx, `UPDATE app.workout_upload_sessions SET state=$2,cancel_requested_at=COALESCE(cancel_requested_at,clock_timestamp()),canceled_at=CASE WHEN $2='canceled' THEN clock_timestamp() ELSE canceled_at END,abandoned_at=CASE WHEN $2='abandoned' THEN clock_timestamp() ELSE abandoned_at END,updated_at=clock_timestamp() WHERE id=$1`, id, state); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `UPDATE app.workout_upload_batches SET input_state=$2,canceled_at=CASE WHEN $2='canceled' THEN clock_timestamp() ELSE canceled_at END,abandoned_at=CASE WHEN $2='abandoned' THEN clock_timestamp() ELSE abandoned_at END WHERE session_id=$1`, id, state); err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `UPDATE app.workout_upload_files SET transfer_state=CASE WHEN transfer_state='pending' THEN 'canceled' ELSE transfer_state END,processing_state=CASE WHEN processing_state='pending' THEN 'canceled' ELSE processing_state END,updated_at=clock_timestamp() WHERE session_id=$1`, id)
	return err
}
