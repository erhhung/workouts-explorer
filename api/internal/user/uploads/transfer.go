package uploads

import (
	"context"
	"errors"
	"io"
	"mime"
	"net/http"
	"time"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/erhhung/workouts-explorer/internal/workoutuploads"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

type claim struct {
	session, file, batch, token uuid.UUID
	username, name              string
	bytes                       int64
}
type intakeProblem struct {
	status int
	detail string
}

type idleUploadReader struct {
	body       io.Reader
	controller *http.ResponseController
	deadline   time.Time
	idle       time.Duration
}

type activityUploadReader struct {
	body      io.Reader
	interval  time.Duration
	lastTouch time.Time
	touch     func() error
}

func (reader *activityUploadReader) Read(buffer []byte) (int, error) {
	n, err := reader.body.Read(buffer)
	if n > 0 && time.Since(reader.lastTouch) >= reader.interval {
		if touchErr := reader.touch(); touchErr != nil {
			return n, touchErr
		}
		reader.lastTouch = time.Now()
	}
	return n, err
}

func (reader idleUploadReader) Read(buffer []byte) (int, error) {
	deadline := time.Now().Add(reader.idle)
	if deadline.After(reader.deadline) {
		deadline = reader.deadline
	}
	if err := reader.controller.SetReadDeadline(deadline); err != nil && !errors.Is(err, http.ErrNotSupported) {
		return 0, err
	}
	return reader.body.Read(buffer)
}

func (p *intakeProblem) Error() string { return p.detail }

func (s *Handlers) TransferWorkoutUploadFile(w http.ResponseWriter, r *http.Request, sessionID, fileID string, params generated.TransferWorkoutUploadFileParams) {
	owner, ok := s.authorize(w, r, params.XCSRFToken, true)
	if !ok {
		return
	}
	id, valid := apicore.ParseCompactUUID(sessionID)
	file, validFile := apicore.ParseCompactUUID(fileID)
	if !valid || !validFile {
		notFound(w, r)
		return
	}
	var retryID uuid.UUID
	if value := r.Header.Get("X-Upload-Retry-ID"); value != "" {
		if retryID, valid = apicore.ParseCompactUUID(value); !valid || retryID == uuid.Nil {
			apicore.WriteProblem(w, r, 400, "Bad Request", "invalid upload retry ID")
			return
		}
	}
	mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || mediaType != "application/octet-stream" {
		apicore.WriteProblem(w, r, 415, "Unsupported Media Type", "file transfers require application/octet-stream")
		return
	}
	controller := http.NewResponseController(w)
	defer controller.SetReadDeadline(time.Time{})
	defer controller.SetWriteDeadline(time.Time{})
	deadline := time.Now().Add(receiveLifetime)
	if err = controller.SetReadDeadline(deadline); err != nil && !errors.Is(err, http.ErrNotSupported) {
		unavailable(w, r)
		return
	}
	if err = controller.SetWriteDeadline(deadline.Add(10 * time.Second)); err != nil && !errors.Is(err, http.ErrNotSupported) {
		unavailable(w, r)
		return
	}
	root := s.Config.ScratchStorageRoot
	if root == "" {
		root = "/scratch"
	}
	storage, err := workoutuploads.OpenStorage(root)
	if err != nil {
		unavailable(w, r)
		return
	}
	defer storage.Close()
	claim, prior, err := s.claimFile(r.Context(), owner, id, file, retryID, storage)
	if err != nil {
		s.writeIntakeError(w, r, err)
		return
	}
	if prior != nil {
		apicore.WriteJSON(w, 200, *prior)
		return
	}
	activityInterval := min(5*time.Second, s.Config.FileUploadSettings().AbandonedTTL/3)
	body := &activityUploadReader{body: idleUploadReader{r.Body, controller, deadline, receiveIdleTimeout}, interval: activityInterval, lastTouch: time.Now(), touch: func() error { return s.touchTransfer(r.Context(), owner, claim) }}
	receipt, err := storage.Receive(r.Context(), claim.username, claim.batch, claim.name, claim.bytes, body)
	if err == nil {
		var accepted generated.WorkoutUploadFile
		accepted, err = s.acceptFile(r.Context(), owner, claim, receipt)
		if err == nil {
			apicore.WriteJSON(w, 200, accepted)
			return
		}
	}
	cleanupCtx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 5*time.Second)
	defer cancel()
	retryable := !errors.Is(err, workoutuploads.ErrFileLimit) && !errors.Is(err, workoutuploads.ErrFileSize)
	var problem *intakeProblem
	if errors.As(err, &problem) && problem.status < 500 {
		retryable = false
	}
	if cleanupErr := s.failFile(cleanupCtx, owner, claim, receipt, storage, retryable); cleanupErr != nil {
		unavailable(w, r)
		return
	}
	switch {
	case errors.Is(err, workoutuploads.ErrFileLimit):
		apicore.WriteProblem(w, r, 413, "Content Too Large", "file exceeds the 64 MiB limit")
	case errors.Is(err, workoutuploads.ErrFileSize):
		apicore.WriteProblem(w, r, 422, "Unprocessable Content", "file body does not match its declared nonzero size")
	default:
		s.writeIntakeError(w, r, err)
	}
}

func (s *Handlers) writeIntakeError(w http.ResponseWriter, r *http.Request, err error) {
	var problem *intakeProblem
	if errors.As(err, &problem) {
		if problem.status == 429 {
			w.Header().Set("Retry-After", "1")
		}
		apicore.WriteProblem(w, r, problem.status, http.StatusText(problem.status), problem.detail)
	} else if errors.Is(err, pgx.ErrNoRows) {
		notFound(w, r)
	} else {
		unavailable(w, r)
	}
}

func (s *Handlers) claimFile(ctx context.Context, owner apicore.AuthenticatedSession, sessionID, fileID, retryID uuid.UUID, storage *workoutuploads.Storage) (claim, *generated.WorkoutUploadFile, error) {
	result := claim{session: sessionID, file: fileID, token: uuid.New()}
	tx, err := s.transaction(ctx, owner)
	if err != nil {
		return result, nil, err
	}
	defer tx.Rollback(ctx)
	state, username, live, err := s.lockSession(ctx, tx, sessionID)
	if err != nil {
		return result, nil, err
	}
	result.username = username
	if state != "receiving" && state != "finished" {
		return result, nil, &intakeProblem{409, "upload session is no longer active"}
	}
	if state == "receiving" && !live {
		if err = stopSession(ctx, tx, sessionID, owner.PrincipalID, "abandoned"); err != nil {
			return result, nil, err
		}
		if err = tx.Commit(ctx); err != nil {
			return result, nil, err
		}
		return result, nil, &intakeProblem{409, "upload session expired; select the files again"}
	}
	var transfer, batchState string
	var failureCode *string
	var reservedRetry *uuid.UUID
	var ordinal int
	if err = tx.QueryRow(ctx, `SELECT file.batch_id,file.filename,file.expected_bytes,file.transfer_state,batch.input_state,batch.ordinal,file.failure_code,file.network_retry_request_id
	 FROM app.workout_upload_files file JOIN app.workout_upload_batches batch ON batch.id=file.batch_id AND batch.account_id=file.account_id
	 WHERE file.id=$1 AND file.session_id=$2 FOR UPDATE OF file,batch`, fileID, sessionID).Scan(&result.batch, &result.name, &result.bytes, &transfer, &batchState, &ordinal, &failureCode, &reservedRetry); err != nil {
		return result, nil, err
	}
	if transfer == "accepted" {
		file, err := readFile(ctx, tx, sessionID, fileID)
		if err != nil {
			return result, nil, err
		}
		return result, &file, tx.Commit(ctx)
	}
	if failureCode != nil && *failureCode == "upload-transfer-interrupted" {
		return result, nil, &intakeProblem{409, "interrupted file must be selected again in a new upload"}
	}
	if (reservedRetry != nil && (*reservedRetry != retryID || transfer == "failed")) ||
		(reservedRetry == nil && retryID != uuid.Nil) ||
		(failureCode != nil && *failureCode == "upload-retry-pending") {
		return result, nil, &intakeProblem{409, "file transfer attempt is fenced; reconcile its receipt before retrying"}
	}
	if state != "receiving" || batchState == "sealed" || batchState == "canceled" || batchState == "abandoned" || transfer != "pending" {
		return result, nil, &intakeProblem{409, "file is already receiving or no longer accepts transfers"}
	}
	var earlier bool
	if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM app.workout_upload_batches WHERE session_id=$1 AND ordinal<$2 AND input_state IN ('pending','receiving'))`, sessionID, ordinal).Scan(&earlier); err != nil {
		return result, nil, err
	}
	if earlier {
		return result, nil, &intakeProblem{409, "an earlier upload batch is still receiving"}
	}
	var active, limit int
	if err = tx.QueryRow(ctx, `SELECT (SELECT count(*) FROM app.workout_upload_files WHERE session_id=$1 AND transfer_state='receiving'),max_concurrent_uploads FROM app.workout_upload_sessions WHERE id=$1`, sessionID).Scan(&active, &limit); err != nil {
		return result, nil, err
	}
	if active >= limit {
		return result, nil, &intakeProblem{429, "upload transfer capacity is busy"}
	}
	if result.bytes > 0 && result.bytes <= workoutuploads.MaxHealthAutoExportBytes {
		if _, err = tx.Exec(ctx, `SELECT pg_advisory_xact_lock(194785311,1)`); err != nil {
			return result, nil, err
		}
		var reserved int64
		if err = tx.QueryRow(ctx, `SELECT app.read_upload_receiving_reservations()`).Scan(&reserved); err != nil {
			return result, nil, err
		}
		available, err := storage.AvailableBytes()
		if err != nil {
			return result, nil, err
		}
		needed := uint64(result.bytes) + (8 << 20)
		if reserved < 0 || uint64(reserved) > available || needed > available-uint64(reserved) {
			return result, nil, &intakeProblem{429, "scratch storage is busy; waiting for processing to free space"}
		}
	}
	if _, err = tx.Exec(ctx, `UPDATE app.workout_upload_batches SET input_state='receiving',started_at=COALESCE(started_at,clock_timestamp()) WHERE id=$1`, result.batch); err != nil {
		return result, nil, err
	}
	if _, err = tx.Exec(ctx, `UPDATE app.workout_upload_files SET transfer_state='receiving',receive_attempt=receive_attempt+1,receive_token=$2,receive_lease_expires_at=clock_timestamp()+$3::interval,received_bytes=0,failure_code=NULL,failure_summary=NULL,updated_at=clock_timestamp() WHERE id=$1`, fileID, result.token, receiveLifetime); err != nil {
		return result, nil, err
	}
	if _, err = tx.Exec(ctx, `UPDATE app.workout_upload_sessions SET last_activity_at=clock_timestamp(),expires_at=clock_timestamp()+$2::interval,updated_at=clock_timestamp()WHERE id=$1`, sessionID, s.Config.FileUploadSettings().AbandonedTTL); err != nil {
		return result, nil, err
	}
	return result, nil, tx.Commit(ctx)
}

func (s *Handlers) touchTransfer(ctx context.Context, owner apicore.AuthenticatedSession, claim claim) error {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	tx, err := s.transaction(ctx, owner)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	updated, err := tx.Exec(ctx, `UPDATE app.workout_upload_sessions session SET last_activity_at=clock_timestamp(),expires_at=clock_timestamp()+$4::interval,updated_at=clock_timestamp()
	 WHERE session.id=$1 AND session.state='receiving' AND session.last_activity_at+$4::interval>clock_timestamp() AND app.read_owned_upload_cancellation(session.id)IS NULL
	 AND EXISTS(SELECT 1 FROM app.workout_upload_files file WHERE file.id=$2 AND file.session_id=session.id AND file.transfer_state='receiving' AND file.receive_token=$3 AND file.receive_lease_expires_at>clock_timestamp())`, claim.session, claim.file, claim.token, s.Config.FileUploadSettings().AbandonedTTL)
	if err != nil {
		return err
	}
	if updated.RowsAffected() != 1 {
		return &intakeProblem{409, "upload receiver is no longer active"}
	}
	return tx.Commit(ctx)
}

func (s *Handlers) acceptFile(ctx context.Context, owner apicore.AuthenticatedSession, claim claim, receipt workoutuploads.Receipt) (generated.WorkoutUploadFile, error) {
	var result generated.WorkoutUploadFile
	tx, err := s.transaction(ctx, owner)
	if err != nil {
		return result, err
	}
	defer tx.Rollback(ctx)
	state, _, live, err := s.lockSession(ctx, tx, claim.session)
	if err != nil {
		return result, err
	}
	if state != "receiving" || !live {
		return result, &intakeProblem{409, "upload session is no longer active"}
	}
	command, err := tx.Exec(ctx, `UPDATE app.workout_upload_files file SET transfer_state='accepted',received_bytes=$4,checksum_sha256=$5,accepted_at=clock_timestamp(),receive_token=NULL,receive_lease_expires_at=NULL,updated_at=clock_timestamp()
	 WHERE file.id=$1 AND file.session_id=$2 AND file.receive_token=$3 AND file.transfer_state='receiving' AND file.receive_lease_expires_at>clock_timestamp() AND file.processing_state='pending'
	 AND EXISTS(SELECT 1 FROM app.workout_upload_batches batch WHERE batch.id=file.batch_id AND batch.input_state='receiving')`, claim.file, claim.session, claim.token, receipt.Bytes, receipt.Checksum[:])
	if err != nil {
		return result, err
	}
	if command.RowsAffected() != 1 {
		return result, &intakeProblem{409, "file transfer ownership changed"}
	}
	if _, err = tx.Exec(ctx, `UPDATE app.workout_upload_batches SET last_uploaded_at=clock_timestamp() WHERE id=$1`, claim.batch); err != nil {
		return result, err
	}
	var root *uuid.UUID
	if err = tx.QueryRow(ctx, `SELECT job_id FROM app.workout_upload_batches WHERE id=$1 FOR UPDATE`, claim.batch).Scan(&root); err != nil {
		return result, err
	}
	if root == nil {
		job := uuid.New()
		if _, err = tx.Exec(ctx, `INSERT INTO app.jobs(id,account_id,kind,priority,parameters,progress_total) SELECT $1,account_id,'manual_ingest',80,jsonb_build_object('uploadBatchId',upper(replace(id::text,'-',''))),file_count FROM app.workout_upload_batches WHERE id=$2`, job, claim.batch); err != nil {
			return result, err
		}
		if _, err = tx.Exec(ctx, `INSERT INTO app.job_progress(job_id,account_id)VALUES($1,$2)`, job, *owner.AccountID); err != nil {
			return result, err
		}
		if _, err = tx.Exec(ctx, `UPDATE app.workout_upload_batches SET job_id=$2 WHERE id=$1`, claim.batch, job); err != nil {
			return result, err
		}
	}
	if _, err = tx.Exec(ctx, `UPDATE app.workout_upload_sessions SET last_activity_at=clock_timestamp(),expires_at=clock_timestamp()+$2::interval,updated_at=clock_timestamp() WHERE id=$1`, claim.session, s.Config.FileUploadSettings().AbandonedTTL); err != nil {
		return result, err
	}
	// Receipt durability is the HTTP acknowledgement boundary. Batch/session
	// sealing runs in maintenance and must not delay the last file's response.
	result, err = readFile(ctx, tx, claim.session, claim.file)
	if err != nil {
		return result, err
	}
	return result, tx.Commit(ctx)
}

func (s *Handlers) failFile(ctx context.Context, owner apicore.AuthenticatedSession, claim claim, receipt workoutuploads.Receipt, storage *workoutuploads.Storage, retryable bool) error {
	tx, err := s.transaction(ctx, owner)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var state string
	err = tx.QueryRow(ctx, `SELECT CASE WHEN app.read_owned_upload_cancellation(id) IS NOT NULL THEN 'cancel_requested' ELSE state END FROM app.workout_upload_sessions WHERE id=$1`, claim.session).Scan(&state)
	if err != nil {
		return err
	}
	var owned bool
	err = tx.QueryRow(ctx, `SELECT true FROM app.workout_upload_files WHERE id=$1 AND session_id=$2 AND transfer_state='receiving' AND receive_token=$3 FOR UPDATE`, claim.file, claim.session, claim.token).Scan(&owned)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if receipt.Created {
		if err = storage.RemoveFile(claim.username, claim.batch, claim.name); err != nil {
			return err
		}
	}
	transfer := "failed"
	if state == "canceled" || state == "abandoned" || state == "cancel_requested" {
		transfer = "canceled"
	}
	if _, err = tx.Exec(ctx, `WITH stopped AS(SELECT $2::text='canceled' OR state IN('canceled','abandoned','cancel_requested') OR app.read_owned_upload_cancellation(id)IS NOT NULL AS value FROM app.workout_upload_sessions WHERE id=$4)
	 UPDATE app.workout_upload_files SET transfer_state=CASE WHEN stopped.value THEN 'canceled' WHEN $5 AND network_retry_count<(SELECT max_retries_per_file FROM app.workout_upload_sessions WHERE id=$4) THEN 'pending' ELSE 'failed' END,received_bytes=$3,receive_token=NULL,receive_lease_expires_at=NULL,
	 failure_code=CASE WHEN stopped.value THEN NULL WHEN $5 AND network_retry_count<(SELECT max_retries_per_file FROM app.workout_upload_sessions WHERE id=$4) THEN 'upload-retry-pending' ELSE 'upload-interrupted' END,
	 failure_summary=CASE WHEN stopped.value OR($5 AND network_retry_count<(SELECT max_retries_per_file FROM app.workout_upload_sessions WHERE id=$4)) THEN NULL ELSE 'The file could not be transferred. Upload it again to retry.' END,updated_at=clock_timestamp()FROM stopped WHERE id=$1`, claim.file, transfer, receipt.Bytes, claim.session, retryable); err != nil {
		return err
	}
	// Commit the closed receiver receipt without waiting for session locks held
	// by ingestion. Maintenance seals any newly settled input inventory.
	return tx.Commit(ctx)
}

func (s *Handlers) InterruptWorkoutUploadFile(w http.ResponseWriter, r *http.Request, sessionID, fileID string, params generated.InterruptWorkoutUploadFileParams) {
	owner, ok := s.authorize(w, r, params.XCSRFToken, true)
	if !ok {
		return
	}
	id, valid := apicore.ParseCompactUUID(sessionID)
	file, validFile := apicore.ParseCompactUUID(fileID)
	if !valid || !validFile {
		notFound(w, r)
		return
	}
	var input struct {
		AllowRetry bool `json:"allowRetry"`
	}
	if !apicore.DecodeJSON(w, r, &input) {
		return
	}
	tx, err := s.transaction(r.Context(), owner)
	if err != nil {
		unavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	var state string
	var live bool
	err = tx.QueryRow(r.Context(), `SELECT CASE WHEN app.read_owned_upload_cancellation(id)IS NOT NULL THEN 'cancel_requested' ELSE state END,expires_at>clock_timestamp()FROM app.workout_upload_sessions WHERE id=$1`, id).Scan(&state, &live)
	if errors.Is(err, pgx.ErrNoRows) {
		notFound(w, r)
		return
	}
	if err != nil {
		unavailable(w, r)
		return
	}
	if state != "receiving" && state != "finished" || state == "receiving" && !live {
		apicore.WriteProblem(w, r, 409, "Conflict", "Upload session expired or stopped; select the files again.")
		return
	}
	_, err = tx.Exec(r.Context(), `UPDATE app.workout_upload_files SET receive_attempt=GREATEST(receive_attempt,network_retry_count+1),failure_code=CASE WHEN $3 THEN 'upload-retry-pending' ELSE failure_code END,updated_at=clock_timestamp()WHERE id=$1 AND session_id=$2 AND transfer_state='pending'`, file, id, input.AllowRetry)
	if err == nil {
		_, err = tx.Exec(r.Context(), `UPDATE app.workout_upload_files SET transfer_state='failed',failure_code='upload-transfer-interrupted',failure_summary='Connection was lost during file transfer. Upload it again to retry.',updated_at=clock_timestamp()WHERE id=$1 AND session_id=$2 AND transfer_state='pending' AND(NOT $3 OR network_retry_count>=(SELECT max_retries_per_file FROM app.workout_upload_sessions WHERE id=$2))`, file, id, input.AllowRetry)
	}
	if err != nil {
		unavailable(w, r)
		return
	}
	receipt, err := readFile(r.Context(), tx, id, file)
	if errors.Is(err, pgx.ErrNoRows) {
		notFound(w, r)
		return
	}
	if err != nil || tx.Commit(r.Context()) != nil {
		unavailable(w, r)
		return
	}
	apicore.WriteJSON(w, 200, receipt)
}

func (s *Handlers) RetryWorkoutUploadFile(w http.ResponseWriter, r *http.Request, sessionID, fileID string, params generated.RetryWorkoutUploadFileParams) {
	owner, ok := s.authorize(w, r, params.XCSRFToken, true)
	if !ok {
		return
	}
	id, valid := apicore.ParseCompactUUID(sessionID)
	file, validFile := apicore.ParseCompactUUID(fileID)
	var input struct {
		RequestID string `json:"requestId"`
	}
	if !apicore.DecodeJSON(w, r, &input) {
		return
	}
	retryID, validRetry := apicore.ParseCompactUUID(input.RequestID)
	if !valid || !validFile || !validRetry || retryID == uuid.Nil {
		apicore.WriteProblem(w, r, 400, "Bad Request", "invalid upload retry request")
		return
	}
	ctx := r.Context()
	tx, err := s.transaction(ctx, owner)
	if err != nil {
		unavailable(w, r)
		return
	}
	defer tx.Rollback(ctx)
	state, _, live, err := s.lockSession(ctx, tx, id)
	if err != nil {
		s.writeIntakeError(w, r, err)
		return
	}
	var transfer, batchState string
	var reserved *uuid.UUID
	var retries, limit int
	var attempts int
	var retryable bool
	var priorIDs []uuid.UUID
	err = tx.QueryRow(ctx, `SELECT file.transfer_state,file.network_retry_request_id,batch.input_state,file.network_retry_count,session.max_retries_per_file,file.receive_attempt,COALESCE(file.failure_code='upload-retry-pending',false),file.network_retry_request_ids
	 FROM app.workout_upload_files file JOIN app.workout_upload_batches batch ON batch.id=file.batch_id AND batch.account_id=file.account_id
	 JOIN app.workout_upload_sessions session ON session.id=file.session_id AND session.account_id=file.account_id
	 WHERE file.id=$1 AND file.session_id=$2 FOR UPDATE OF file,batch`, file, id).Scan(&transfer, &reserved, &batchState, &retries, &limit, &attempts, &retryable, &priorIDs)
	if err != nil {
		s.writeIntakeError(w, r, err)
		return
	}
	if state != "receiving" && state != "finished" || state == "receiving" && !live {
		apicore.WriteProblem(w, r, 409, "Conflict", "upload session expired or stopped; select the files again")
		return
	}
	if transfer != "accepted" {
		if reserved == nil || *reserved != retryID {
			for _, prior := range priorIDs {
				if prior == retryID {
					apicore.WriteProblem(w, r, 409, "Conflict", "an earlier retry request is fenced")
					return
				}
			}
			if retries >= limit {
				apicore.WriteProblem(w, r, 409, "Conflict", "the file's network retry limit is exhausted")
				return
			}
			if state != "receiving" || transfer != "pending" || attempts == 0 || !retryable || (batchState != "pending" && batchState != "receiving") {
				apicore.WriteProblem(w, r, 409, "Conflict", "file is still receiving or no longer accepts a retry")
				return
			}
			_, err = tx.Exec(ctx, `UPDATE app.workout_upload_files SET network_retry_request_id=$2,network_retry_count=network_retry_count+1,network_retry_request_ids=array_append(network_retry_request_ids,$2),failure_code=NULL,failure_summary=NULL,received_bytes=0,updated_at=clock_timestamp()WHERE id=$1`, file, retryID)
			if err != nil {
				unavailable(w, r)
				return
			}
		}
	}
	receipt, err := readFile(ctx, tx, id, file)
	if err != nil || tx.Commit(ctx) != nil {
		unavailable(w, r)
		return
	}
	apicore.WriteJSON(w, 200, receipt)
}
