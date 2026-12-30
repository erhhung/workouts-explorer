package sync

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"sort"
	"time"
	"unicode/utf8"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	openapi_types "github.com/oapi-codegen/runtime/types"
)

const uploadFileProgressSelect = `CASE WHEN j.parameters ? 'uploadBatchId' THEN (SELECT file_count FROM app.workout_upload_batches WHERE job_id=j.id) ELSE COALESCE(p.files_discovered,0) END,
 CASE WHEN j.parameters ? 'uploadBatchId' THEN (SELECT count(*) FROM app.workout_upload_files WHERE batch_id=(j.parameters->>'uploadBatchId')::uuid AND processing_skipped) ELSE COALESCE(p.files_skipped,0) END,
 CASE WHEN j.parameters ? 'uploadBatchId' THEN (SELECT count(*) FROM app.workout_upload_files WHERE batch_id=(j.parameters->>'uploadBatchId')::uuid AND processing_state='succeeded' AND NOT processing_skipped) ELSE COALESCE(p.files_succeeded,0) END,
 CASE WHEN j.parameters ? 'uploadBatchId' THEN (SELECT count(*) FROM app.workout_upload_files WHERE batch_id=(j.parameters->>'uploadBatchId')::uuid AND (processing_state='failed' OR transfer_state='failed')) ELSE COALESCE(p.files_failed,0) END,
 CASE WHEN j.parameters ? 'uploadBatchId' THEN (SELECT count(*) FROM app.workout_upload_files WHERE batch_id=(j.parameters->>'uploadBatchId')::uuid AND transfer_state='failed') ELSE NULL::bigint END,`

const jobProgressSelect = `CASE WHEN j.parameters ? 'uploadBatchId' THEN
 (SELECT count(*) FROM app.workout_upload_files WHERE batch_id=(j.parameters->>'uploadBatchId')::uuid
   AND (transfer_state='failed' OR processing_state IN ('succeeded','failed')))
 ELSE COALESCE(j.progress_current,0) END,
 CASE WHEN j.parameters ? 'uploadBatchId' THEN
 (SELECT file_count FROM app.workout_upload_batches WHERE job_id=j.id)
 ELSE COALESCE(j.progress_total,0) END,`

const JobDetailSelect = `SELECT j.id,j.parent_job_id,CASE WHEN j.parameters ? 'uploadBatchId' OR c.upload_file_id IS NOT NULL THEN 'manual-upload' ELSE j.kind END,j.status,j.attempt,` + jobProgressSelect + `
	COALESCE(j.cancel_requested_at,app.read_owned_upload_job_cancellation(j.id),app.read_owned_workout_deletion_cancellation(j.id)),j.started_at,j.terminal_at,j.failure_code,j.failure_summary,j.retry_of_job_id,j.created_at,j.updated_at,
	` + uploadFileProgressSelect + `
	COALESCE(p.workouts_created,0),COALESCE(p.workouts_updated,0),COALESCE(p.workouts_unchanged,0),COALESCE(p.workouts_rejected,0),
	p.workouts_created_with_route,p.workouts_updated_with_route,
	c.source_id,c.source_generation,c.display_name,c.source_type,
	COALESCE(cp.routes_total,0),COALESCE(cp.routes_processed,0),COALESCE(cp.routes_succeeded,0),
	COALESCE(cp.routes_failed,0),COALESCE(cp.routes_canceled,0),COALESCE(cp.routes_superseded,0),
	COALESCE((SELECT count(*) FROM app.jobs running_child WHERE running_child.parent_job_id=j.id AND running_child.status='running'),0),
	cc.region_id,cc.target_osm_generation,cc.target_work_revision,cc.rules_version,cc.sampling_version,cc.path_policy_version,
	rc.workout_id,rc.result_outcome,rc.duration_milliseconds,w.started_at,w.local_start_date,wt.provider_label,
	CASE WHEN rc.job_id IS NULL THEN NULL ELSE (SELECT COALESCE(jsonb_agg(jsonb_build_object(
		'regionId',target.item->>'regionId','generation',(target.item->>'generation')::bigint,
		'regionalGeneration',(catalog.payload->'promotionNumbers'->>(target.item->>'generation'))::bigint,
		'latest',COALESCE(region.desired_osm_generation=(target.item->>'generation')::bigint,false))
		ORDER BY target.item->>'regionId',(target.item->>'generation')::bigint DESC),'[]'::jsonb)
		FROM jsonb_array_elements(rc.target_generations) target(item)
		LEFT JOIN app.workout_coverage_regions region ON region.account_id=rc.account_id AND region.workout_id=rc.workout_id
			AND region.region_id=target.item->>'regionId'
		LEFT JOIN app.osm_region_catalog catalog ON catalog.id=target.item->>'regionId') END,
	app.read_owned_upload_job_display_status(j.id),
	CASE WHEN j.kind='coverage-update-route' THEN app.read_owned_coverage_deleted_workout(j.id)END
	FROM app.jobs j LEFT JOIN app.job_progress p ON p.job_id=j.id AND p.account_id=j.account_id
	LEFT JOIN app.job_source_contexts c ON c.job_id=j.id AND c.account_id=j.account_id
	LEFT JOIN app.coverage_job_progress cp ON cp.job_id=j.id AND cp.account_id=j.account_id
	LEFT JOIN app.coverage_job_contexts cc ON cc.job_id=j.id AND cc.account_id=j.account_id
	LEFT JOIN app.coverage_route_job_contexts rc ON rc.job_id=j.id AND rc.account_id=j.account_id
	LEFT JOIN app.workouts w ON w.id=rc.workout_id AND w.account_id=rc.account_id
	LEFT JOIN app.workout_types wt ON wt.id=w.workout_type_id AND wt.account_id=w.account_id`

const (
	MaxJobRetryOrdinal  = 100
	jobRetryLimitDetail = "job retry limit has been reached"
)

var errInvalidJobRetryLineage = errors.New("invalid stored job retry lineage")

func (s *Handlers) ListJobs(w http.ResponseWriter, r *http.Request, params generated.ListJobsParams) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok {
		return
	}
	page, pageSize := 1, 25
	if params.Page != nil {
		page = *params.Page
	}
	if params.PageSize != nil {
		pageSize = *params.PageSize
	}
	maximum := s.Config.PageSizeMaximum
	if maximum == 0 {
		maximum = 100
	}
	if pageSize < 1 || pageSize > maximum {
		apicore.WriteFieldError(w, r, "pageSize", "invalid", "page size exceeds the configured maximum")
		return
	}
	tx, err := s.AccountTransaction(r.Context(), *session.AccountID)
	if err != nil {
		writeJobUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())

	status, operation := "", ""
	if params.Status != nil {
		status = string(*params.Status)
	}
	if params.Operation != nil {
		operation = string(*params.Operation)
	}
	var total int64
	history := s.Config.TaskHistorySettings()
	rows, err := tx.Query(r.Context(), `WITH history AS MATERIALIZED (
		SELECT * FROM app.read_upload_aware_job_history($1,$2,$3,$4,$5,$6,$7)
		) SELECT j.id,CASE WHEN j.parameters ? 'uploadBatchId' THEN 'manual-upload' ELSE COALESCE(j.kind,'') END,COALESCE(j.status,''),`+jobProgressSelect+`
		j.started_at,j.terminal_at,j.created_at,j.updated_at,COALESCE(j.cancel_requested_at,app.read_owned_upload_job_cancellation(j.id),app.read_owned_workout_deletion_cancellation(j.id)) IS NOT NULL,
		`+uploadFileProgressSelect+`
		COALESCE(p.workouts_created,0),COALESCE(p.workouts_updated,0),COALESCE(p.workouts_unchanged,0),COALESCE(p.workouts_rejected,0),
		p.workouts_created_with_route,p.workouts_updated_with_route,
		COALESCE(cp.routes_total,0),COALESCE(cp.routes_processed,0),COALESCE(cp.routes_succeeded,0),
		COALESCE(cp.routes_failed,0),COALESCE(cp.routes_canceled,0),COALESCE(cp.routes_superseded,0),
		COALESCE((SELECT count(*) FROM app.jobs running_child WHERE running_child.parent_job_id=j.id AND running_child.status='running'),0),
		history.display_status,history.total_items
		FROM history LEFT JOIN app.jobs j ON j.id=history.job_id
		LEFT JOIN app.job_progress p ON p.job_id=j.id AND p.account_id=j.account_id
		LEFT JOIN app.coverage_job_progress cp ON cp.job_id=j.id AND cp.account_id=j.account_id
		ORDER BY j.created_at DESC,j.id DESC`, status, operation, pageSize, (page-1)*pageSize, MaxJobRetryOrdinal, history.MaxVisible, history.MaxAgeDays)
	if err != nil {
		writeJobUnavailable(w, r)
		return
	}
	defer rows.Close()
	items := make([]generated.JobSummary, 0)
	for rows.Next() {
		var id *uuid.UUID
		var kind, jobStatus string
		var displayStatus *generated.JobDisplayStatus
		var current, progressTotal int64
		var started, terminal *time.Time
		var created, updated *time.Time
		var cancelRequested bool
		progress := generated.JobProgress{}
		routeStats := generated.CoverageRouteStats{}
		if err = rows.Scan(&id, &kind, &jobStatus, &current, &progressTotal, &started, &terminal, &created, &updated, &cancelRequested,
			&progress.FilesDiscovered, &progress.FilesSkipped, &progress.FilesSucceeded, &progress.FilesFailed, &progress.UploadsFailed,
			&progress.WorkoutsCreated, &progress.WorkoutsUpdated, &progress.WorkoutsUnchanged, &progress.WorkoutsRejected,
			&progress.WorkoutsCreatedWithRoute, &progress.WorkoutsUpdatedWithRoute,
			&routeStats.Total, &routeStats.Processed, &routeStats.Succeeded, &routeStats.Failed,
			&routeStats.Canceled, &routeStats.Superseded, &routeStats.Running, &displayStatus, &total); err != nil {
			writeJobUnavailable(w, r)
			return
		}
		if id == nil {
			continue
		}
		progress.Current, progress.Total = current, progressTotal
		operation := generated.JobSummaryOperationDataSync
		if kind == "manual-upload" {
			operation = generated.JobSummaryOperationManualUpload
		}
		if kind == "workout-deletion" {
			operation = generated.JobSummaryOperationWorkoutDeletion
		} else if kind == "coverage-update" {
			operation = generated.JobSummaryOperationCoverageUpdate
		}
		if kind == "coverage-update" {
			jobStatus = CoverageParentPresentationStatus(jobStatus, routeStats.Running)
		}
		item := generated.JobSummary{Id: apicore.CompactUUID(*id), Trigger: jobTrigger(kind), Status: generated.JobStatus(jobStatus),
			Operation: &operation, CancelRequested: &cancelRequested, Progress: progress, StartedAt: started, TerminalAt: terminal, CreatedAt: *created, UpdatedAt: *updated}
		if displayStatus != nil && string(*displayStatus) != jobStatus {
			item.DisplayStatus = displayStatus
		}
		if kind == "coverage-update" {
			item.RouteStats = &routeStats
		}
		items = append(items, item)
	}
	if rows.Err() != nil {
		writeJobUnavailable(w, r)
		return
	}
	rows.Close()
	if err := readHistoryProcessingProgress(r.Context(), tx, items); err != nil {
		writeJobUnavailable(w, r)
		return
	}
	totalPages := int64(0)
	if total > 0 {
		totalPages = (total + int64(pageSize) - 1) / int64(pageSize)
	}
	apicore.WriteJSON(w, http.StatusOK, generated.JobList{Items: items, Pagination: generated.Pagination{
		Page: page, PageSize: pageSize, TotalItems: total, TotalPages: totalPages,
	}})
}

func (s *Handlers) GetJob(w http.ResponseWriter, r *http.Request, jobID generated.JobID) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok {
		return
	}
	id, valid := apicore.ParseCompactUUID(jobID)
	if !valid {
		apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "job ID is invalid")
		return
	}
	// Keep status, attempt, children and activity in one snapshot during recovery.
	tx, err := s.AccountTransactionWithOptions(r.Context(), *session.AccountID, pgx.TxOptions{
		IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly,
	})
	if err != nil {
		writeJobUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	detail, err := ReadJobDetail(r.Context(), tx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "job was not found")
		return
	}
	if err != nil {
		writeJobUnavailable(w, r)
		return
	}
	apicore.WriteJSON(w, http.StatusOK, detail)
}

func (s *Handlers) CreateJobCancellation(w http.ResponseWriter, r *http.Request, jobID generated.JobID, params generated.CreateJobCancellationParams) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok || !apicore.RequireCSRF(w, r, session, params.XCSRFToken) {
		return
	}
	var input generated.JobCancellationCreate
	if !apicore.DecodeJSON(w, r, &input) {
		return
	}
	id, valid := apicore.ParseCompactUUID(jobID)
	if !valid {
		apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "job ID is invalid")
		return
	}
	tx, err := s.AccountTransaction(r.Context(), *session.AccountID)
	if err != nil {
		writeJobUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	var jobKind string
	if err = tx.QueryRow(r.Context(), `SELECT kind FROM app.jobs WHERE id=$1`, id).Scan(&jobKind); errors.Is(err, pgx.ErrNoRows) {
		apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "job was not found")
		return
	} else if err != nil {
		writeJobUnavailable(w, r)
		return
	}
	if jobKind == "workout-deletion" {
		_ = tx.Rollback(r.Context())
		s.cancelWorkoutDeletion(w, r, id, *session.AccountID, session.PrincipalID)
		return
	}
	current, err := ReadJobDetail(r.Context(), tx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "job was not found")
		return
	} else if err != nil {
		writeJobUnavailable(w, r)
		return
	}
	var changed bool
	command := `SELECT app.request_owned_job_cancellation($1,$2)`
	if current.Operation != nil && *current.Operation == generated.JobDetailOperationManualUpload {
		command = `SELECT app.request_owned_upload_job_cancellation($1,$2)`
	}
	if err = tx.QueryRow(r.Context(), command, id, session.PrincipalID).Scan(&changed); err != nil {
		writeJobUnavailable(w, r)
		return
	}
	if !changed {
		apicore.WriteProblem(w, r, http.StatusConflict, "Conflict", "terminal jobs cannot be canceled")
		return
	}
	detail, err := ReadJobDetail(r.Context(), tx, id)
	if err == nil {
		err = tx.Commit(r.Context())
	}
	if err != nil {
		writeJobUnavailable(w, r)
		return
	}
	apicore.WriteJSON(w, http.StatusOK, detail)
}

func (s *Handlers) CreateJobRetry(w http.ResponseWriter, r *http.Request, jobID generated.JobID, params generated.CreateJobRetryParams) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok || !apicore.RequireCSRF(w, r, session, params.XCSRFToken) {
		return
	}
	var input generated.EmptyCreate
	if !apicore.DecodeJSON(w, r, &input) {
		return
	}
	id, valid := apicore.ParseCompactUUID(jobID)
	if !valid {
		apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "job ID is invalid")
		return
	}
	tx, err := s.AccountTransaction(r.Context(), *session.AccountID)
	if err != nil {
		writeJobUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())

	var kind, status string
	var parentID *uuid.UUID
	err = tx.QueryRow(r.Context(), `SELECT CASE WHEN parameters ? 'uploadBatchId' OR EXISTS(SELECT 1 FROM app.job_source_contexts context WHERE context.job_id=app.jobs.id AND context.upload_file_id IS NOT NULL) THEN 'manual-upload' ELSE kind END,status,parent_job_id FROM app.jobs WHERE id=$1
		AND kind IN ('manual-ingest','scheduled-ingest','manual-ingest-source','scheduled-ingest-source','workout-deletion','coverage-update')`, id).Scan(&kind, &status, &parentID)
	if errors.Is(err, pgx.ErrNoRows) {
		apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "job was not found")
		return
	}
	if err != nil {
		writeJobUnavailable(w, r)
		return
	}
	if kind == "manual-upload" {
		apicore.WriteProblem(w, r, http.StatusConflict, "Conflict", "Select the upload files again to retry this operation.")
		return
	}
	lineages, err := readJobRetryLineages(r.Context(), tx, []uuid.UUID{id})
	if err != nil {
		writeJobUnavailable(w, r)
		return
	}
	if lineages[id].ordinal >= MaxJobRetryOrdinal {
		if kind == "coverage-update" {
			WriteCoverageRetryConflict(w, r, "retry-limit")
		} else {
			apicore.WriteProblem(w, r, http.StatusConflict, "Conflict", jobRetryLimitDetail)
		}
		return
	}
	if status != "failed" && status != "canceled" && status != "partially-succeeded" {
		if kind == "coverage-update" {
			WriteCoverageRetryConflict(w, r, "not-terminal")
		} else {
			apicore.WriteProblem(w, r, http.StatusConflict, "Conflict", "job is not retryable")
		}
		return
	}
	if kind == "coverage-update" {
		var retryID uuid.UUID
		var routeCount int
		err = tx.QueryRow(r.Context(), `SELECT job_id,route_count FROM app.retry_coverage_update($1,$2,$3)`,
			id, session.PrincipalID, MaxJobRetryOrdinal).Scan(&retryID, &routeCount)
		if errors.Is(err, pgx.ErrNoRows) {
			// No exception occurred, so this transaction can still read the
			// exact current explanation. POST remains the authority, not GET.
			eligibility, readErr := ReadCoverageRetryEligibility(r.Context(), tx, id)
			if readErr != nil {
				writeJobUnavailable(w, r)
				return
			}
			reason := "no-eligible-routes"
			if eligibility.Reason == generated.AlreadyCurrent {
				reason = "already-current"
			}
			WriteCoverageRetryConflict(w, r, reason)
			return
		}
		var databaseError *pgconn.PgError
		if errors.As(err, &databaseError) && (databaseError.Code == "55000" || databaseError.Code == "54001") {
			WriteCoverageRetryConflict( // An exception aborts the transaction. Never query it for metadata
				// or expose arbitrary database messages as a public explanation.
				w, r, CoverageRetryErrorReason(databaseError))
			return
		}
		if err != nil || routeCount < 1 || tx.Commit(r.Context()) != nil {
			writeJobUnavailable(w, r)
			return
		}
		writeIngestAccepted(w, retryID, "queued", false)
		return
	}
	if kind == "workout-deletion" {
		var retryID uuid.UUID
		var targetCount int
		if err = tx.QueryRow(r.Context(), `SELECT job_id,target_count FROM app.retry_workout_deletion($1,$2,$3)`,
			id, session.PrincipalID, MaxJobRetryOrdinal).Scan(&retryID, &targetCount); errors.Is(err, pgx.ErrNoRows) {
			apicore.WriteProblem(w, r, http.StatusConflict, "Conflict", "workout deletion has no pending targets to retry")
			return
		} else if err != nil {
			writeJobUnavailable(w, r)
			return
		}
		if targetCount < 1 || tx.Commit(r.Context()) != nil {
			writeJobUnavailable(w, r)
			return
		}
		writeIngestAccepted(w, retryID, "queued", false)
		return
	}

	type retryChild struct {
		id       uuid.UUID
		sourceID uuid.UUID
		raw      []byte
	}
	children := make([]retryChild, 0)
	if parentID == nil {
		rows, queryErr := tx.Query(r.Context(), `SELECT child.id,context.source_id,child.parameters
			FROM app.jobs child JOIN app.job_source_contexts context ON context.job_id=child.id AND context.account_id=child.account_id
			WHERE child.parent_job_id=$1 AND child.status IN ('failed','canceled') ORDER BY context.source_id`, id)
		if queryErr != nil {
			writeJobUnavailable(w, r)
			return
		}
		for rows.Next() {
			var child retryChild
			if err = rows.Scan(&child.id, &child.sourceID, &child.raw); err != nil {
				rows.Close()
				writeJobUnavailable(w, r)
				return
			}
			children = append(children, child)
		}
		err = rows.Err()
		rows.Close()
	} else {
		var child retryChild
		err = tx.QueryRow(r.Context(), `SELECT job.id,context.source_id,job.parameters FROM app.jobs job
			JOIN app.job_source_contexts context ON context.job_id=job.id AND context.account_id=job.account_id
			WHERE job.id=$1`, id).Scan(&child.id, &child.sourceID, &child.raw)
		children = append(children, child)
	}
	if err != nil || len(children) == 0 {
		if err == nil {
			apicore.WriteProblem(w, r, http.StatusConflict, "Conflict", "job has no unsuccessful sources to retry")
		} else {
			writeJobUnavailable(w, r)
		}
		return
	}
	childIDs := make([]uuid.UUID, 0, len(children))
	for _, child := range children {
		if child.id != id {
			childIDs = append(childIDs, child.id)
		}
	}
	if len(childIDs) > 0 {
		childLineages, lineageErr := readJobRetryLineages(r.Context(), tx, childIDs)
		if lineageErr != nil {
			writeJobUnavailable(w, r)
			return
		}
		for _, childID := range childIDs {
			if childLineages[childID].ordinal >= MaxJobRetryOrdinal {
				apicore.WriteProblem(w, r, http.StatusConflict, "Conflict", jobRetryLimitDetail)
				return
			}
		}
	}

	sourceIDs := make([]uuid.UUID, 0, len(children))
	childRetries := make(map[uuid.UUID]uuid.UUID, len(children))
	var dateRange IngestRange
	for index, child := range children {
		parsed, parseErr := DecodeRetryIngestRange(child.raw)
		if parseErr != nil || (index > 0 && !SameIngestRange(dateRange, parsed)) {
			apicore.WriteProblem(w, r, http.StatusConflict, "Conflict", "job parameters cannot be retried safely")
			return
		}
		dateRange = parsed
		sourceIDs = append(sourceIDs, child.sourceID)
		childRetries[child.sourceID] = child.id
	}
	retryParentID := id
	if parentID != nil {
		retryParentID = *parentID
	}
	result, err := s.enqueueIngest(r.Context(), tx, *session.AccountID, apicore.RequestIDFrom(r.Context()), IngestEnqueueRequest{
		Trigger: "manual", Priority: 80, SourceIDs: sourceIDs, DateRange: dateRange,
		RetryOfParent: &retryParentID, ChildRetries: childRetries,
	})
	if errors.Is(err, errIngestSourceUnavailable) || errors.Is(err, errIngestSourceDisconnected) {
		apicore.WriteProblem(w, r, http.StatusConflict, "Conflict", "one or more retry sources are unavailable")
		return
	}
	if errors.Is(err, errEarlierIngestActive) {
		apicore.WriteProblem(w, r, http.StatusConflict, "Conflict", errEarlierIngestActive.Error())
		return
	}
	if err != nil || tx.Commit(r.Context()) != nil {
		writeJobUnavailable(w, r)
		return
	}
	writeIngestAccepted(w, result.parentID, result.status, result.reused)
}

func DecodeRetryIngestRange(raw []byte) (IngestRange, error) {
	var value struct {
		SourceID          string          `json:"sourceId"`
		Generation        int64           `json:"generation"`
		Mode              string          `json:"mode"`
		StartDate         *string         `json:"startDate"`
		EndDate           *string         `json:"endDate"`
		ReprocessAllFiles json.RawMessage `json:"reprocessAllFiles"`
	}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&value); err != nil || decoder.Decode(&struct{}{}) != io.EOF || value.Generation < 1 {
		return IngestRange{}, errors.New("invalid ingest parameters")
	}
	// Missing on persisted bounded jobs means the original all-files policy,
	// unlike omission on a new API request, which means false.
	reprocessAllFiles := true
	if len(value.ReprocessAllFiles) > 0 {
		switch string(bytes.TrimSpace(value.ReprocessAllFiles)) {
		case "true":
		case "false":
			reprocessAllFiles = false
		default:
			return IngestRange{}, errors.New("invalid ingest parameters")
		}
		if value.Mode != "bounded" {
			return IngestRange{}, errors.New("invalid ingest parameters")
		}
	}
	if value.Mode == "incremental" && value.StartDate == nil && value.EndDate == nil {
		return IngestRange{Mode: "incremental"}, nil
	}
	if value.Mode != "bounded" || value.StartDate == nil || value.EndDate == nil {
		return IngestRange{}, errors.New("invalid ingest parameters")
	}
	start, startErr := time.Parse(time.DateOnly, *value.StartDate)
	end, endErr := time.Parse(time.DateOnly, *value.EndDate)
	if startErr != nil || endErr != nil || end.Before(start) {
		return IngestRange{}, errors.New("invalid ingest parameters")
	}
	return IngestRange{Mode: "bounded", StartDate: value.StartDate, EndDate: value.EndDate, ReprocessAllFiles: reprocessAllFiles}, nil
}

func SameIngestRange(left, right IngestRange) bool {
	if left.Mode != right.Mode || left.ReprocessAllFiles != right.ReprocessAllFiles ||
		(left.StartDate == nil) != (right.StartDate == nil) || (left.EndDate == nil) != (right.EndDate == nil) {
		return false
	}
	return left.StartDate == nil || (*left.StartDate == *right.StartDate && *left.EndDate == *right.EndDate)
}

func (s *Handlers) ListJobFiles(w http.ResponseWriter, r *http.Request, jobID generated.JobID, params generated.ListJobFilesParams) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok {
		return
	}
	id, valid := apicore.ParseCompactUUID(jobID)
	if !valid {
		apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "job ID is invalid")
		return
	}
	page, pageSize := ownerPage(params.Page, params.PageSize)
	tx, err := s.AccountTransaction(r.Context(), *session.AccountID)
	if err != nil {
		writeJobUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	if err = requireOwnedIngestJob(r.Context(), tx, id); errors.Is(err, pgx.ErrNoRows) {
		apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "job was not found")
		return
	} else if err != nil {
		writeJobUnavailable(w, r)
		return
	}
	var total int64
	failuresOnly := params.FailuresOnly != nil && *params.FailuresOnly
	var upload bool
	if err = tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM app.workout_upload_batches WHERE job_id=$1) OR EXISTS(SELECT 1 FROM app.job_source_contexts WHERE job_id=$1 AND upload_file_id IS NOT NULL)`, id).Scan(&upload); err != nil {
		writeJobUnavailable(w, r)
		return
	}
	if upload {
		items, total, failures, err := readUploadJobFiles(r.Context(), tx, id, pageSize, (page-1)*pageSize, failuresOnly)
		if err != nil {
			writeJobUnavailable(w, r)
			return
		}
		apicore.WriteJSON(w, 200, generated.JobFileList{Items: items, Pagination: apicore.Pagination(page, pageSize, total), FailureCount: &failures})
		return
	}
	rowKind := "file"
	if failuresOnly {
		rowKind = "failed_file"
	}
	err = tx.QueryRow(r.Context(), `SELECT app.count_owned_job_rows($1,$2)`, id, rowKind).Scan(&total)
	if err != nil {
		writeJobUnavailable(w, r)
		return
	}
	rows, err := tx.Query(r.Context(), `SELECT total_count,id,job_id,source_id,source_generation,display_name,source_type,basename,
		state,size_bytes,processing_started_at,processed_at,failure_code,failure_summary,created_at,updated_at
		FROM app.read_owned_job_files($1,$2,$3,$4)`, id, pageSize, (page-1)*pageSize, failuresOnly)
	if err != nil {
		writeJobUnavailable(w, r)
		return
	}
	defer rows.Close()
	items := make([]generated.JobFile, 0)
	for rows.Next() {
		var item generated.JobFile
		var source generated.JobSourceContext
		var fileID, childID, sourceID uuid.UUID
		var ignoredTotal int64
		if err = rows.Scan(&ignoredTotal, &fileID, &childID, &sourceID, &source.Generation, &source.DisplayName, &source.SourceType,
			&item.Basename, &item.State, &item.SizeBytes, &item.ProcessingStartedAt, &item.ProcessedAt, &item.FailureCode,
			&item.FailureSummary, &item.CreatedAt, &item.UpdatedAt); err != nil {
			writeJobUnavailable(w, r)
			return
		}
		item.Id, item.JobId = apicore.CompactUUID(fileID), apicore.CompactUUID(childID)
		compactSource := apicore.CompactUUID(sourceID)
		item.Source = generated.JobFileSource{SourceId: &compactSource, Generation: &source.Generation, DisplayName: source.DisplayName, SourceType: source.SourceType}
		items = append(items, item)
	}
	if rows.Err() != nil {
		writeJobUnavailable(w, r)
		return
	}
	apicore.WriteJSON(w, http.StatusOK, generated.JobFileList{Items: items, Pagination: apicore.Pagination(page, pageSize, total)})
}

func (s *Handlers) ListJobEvents(w http.ResponseWriter, r *http.Request, jobID generated.JobID, params generated.ListJobEventsParams) {
	s.listJobDiagnostics(w, r, jobID, params.Page, params.PageSize, false)
}

func (s *Handlers) ListJobLogs(w http.ResponseWriter, r *http.Request, jobID generated.JobID, params generated.ListJobLogsParams) {
	s.listJobDiagnostics(w, r, jobID, params.Page, params.PageSize, true)
}

func (s *Handlers) listJobDiagnostics(w http.ResponseWriter, r *http.Request, jobID generated.JobID, pageParam, sizeParam *int, logs bool) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok {
		return
	}
	id, valid := apicore.ParseCompactUUID(jobID)
	if !valid {
		apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "job ID is invalid")
		return
	}
	page, pageSize := ownerPage(pageParam, sizeParam)
	tx, err := s.AccountTransaction(r.Context(), *session.AccountID)
	if err != nil {
		writeJobUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	if err = requireOwnedObservableJob(r.Context(), tx, id); errors.Is(err, pgx.ErrNoRows) {
		apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "job was not found")
		return
	} else if err != nil {
		writeJobUnavailable(w, r)
		return
	}
	var total int64
	if logs {
		err = tx.QueryRow(r.Context(), `SELECT app.count_owned_job_rows($1,'log')`, id).Scan(&total)
	} else {
		err = tx.QueryRow(r.Context(), `SELECT count(*) FROM app.job_events diagnostic JOIN app.jobs job
			ON job.id=diagnostic.job_id AND job.account_id=diagnostic.account_id WHERE job.id=$1 OR job.parent_job_id=$1`, id).Scan(&total)
	}
	if err != nil {
		writeJobUnavailable(w, r)
		return
	}
	var rows pgx.Rows
	if logs {
		rows, err = tx.Query(r.Context(), `SELECT total_count,id,job_id,severity,code,message,fields,created_at
			FROM app.read_owned_job_logs($1,$2,$3)`, id, pageSize, (page-1)*pageSize)
	} else {
		rows, err = tx.Query(r.Context(), `SELECT id,job_id,severity,code,message,fields,created_at
			FROM app.read_owned_job_events($1,$2,$3)`, id, pageSize, (page-1)*pageSize)
	}
	if err != nil {
		writeJobUnavailable(w, r)
		return
	}
	defer rows.Close()
	if logs {
		items := make([]generated.JobLog, 0)
		for rows.Next() {
			var item generated.JobLog
			var childID uuid.UUID
			var fields []byte
			var ignoredTotal int64
			if err = rows.Scan(&ignoredTotal, &item.Id, &childID, &item.Severity, &item.Code, &item.Message, &fields, &item.CreatedAt); err != nil || json.Unmarshal(fields, &item.Fields) != nil {
				writeJobUnavailable(w, r)
				return
			}
			item.JobId = apicore.CompactUUID(childID)
			items = append(items, item)
		}
		if rows.Err() != nil {
			writeJobUnavailable(w, r)
			return
		}
		apicore.WriteJSON(w, http.StatusOK, generated.JobLogList{Items: items, Pagination: apicore.Pagination(page, pageSize, total)})
		return
	}
	items := make([]generated.JobEvent, 0)
	for rows.Next() {
		var item generated.JobEvent
		var childID uuid.UUID
		var fields []byte
		if err = rows.Scan(&item.Id, &childID, &item.Severity, &item.Code, &item.Message, &fields, &item.CreatedAt); err != nil || json.Unmarshal(fields, &item.Fields) != nil {
			writeJobUnavailable(w, r)
			return
		}
		item.JobId = apicore.CompactUUID(childID)
		items = append(items, item)
	}
	if rows.Err() != nil {
		writeJobUnavailable(w, r)
		return
	}
	apicore.WriteJSON(w, http.StatusOK, generated.JobEventList{Items: items, Pagination: apicore.Pagination(page, pageSize, total)})
}

func ownerPage(pageParam, sizeParam *int) (int, int) {
	page, size := 1, 25
	if pageParam != nil {
		page = *pageParam
	}
	if sizeParam != nil {
		size = *sizeParam
	}
	return page, size
}

func requireOwnedIngestJob(ctx context.Context, tx pgx.Tx, id uuid.UUID) error {
	var exists bool
	err := tx.QueryRow(ctx, `SELECT true FROM app.jobs WHERE id=$1 AND kind IN
		('manual-ingest','scheduled-ingest','manual-ingest-source','scheduled-ingest-source')`, id).Scan(&exists)
	return err
}

func CoverageParentPresentationStatus(status string, runningChildren int) string {
	if status == "running" && runningChildren == 0 {
		return "queued"
	}
	return status
}

// Keep this projection in sync with app.ingest_outcome_status; execution status
// remains evidence for retries, including failed source children with imports.
func IngestPresentationStatus(kind, status string, progress generated.JobProgress) string {
	switch kind {
	case "manual-ingest", "scheduled-ingest", "manual-ingest-source", "scheduled-ingest-source":
		if status == "failed" || status == "partially-succeeded" {
			if progress.WorkoutsCreated > 0 || progress.WorkoutsUpdated > 0 {
				return "partially-succeeded"
			}
			return "failed"
		}
	}
	return status
}

func requireOwnedObservableJob(ctx context.Context, tx pgx.Tx, id uuid.UUID) error {
	var exists bool
	return tx.QueryRow(ctx, `SELECT true FROM app.jobs WHERE id=$1 AND kind IN
		('manual-ingest','scheduled-ingest','manual-ingest-source','scheduled-ingest-source',
		 'workout-deletion','coverage-update','coverage-update-route')`, id).Scan(&exists)
}

func ReadJobDetail(ctx context.Context, tx pgx.Tx, id uuid.UUID) (generated.JobDetail, error) {
	detail, kind, err := ScanJobDetail(tx.QueryRow(ctx, JobDetailSelect+`
		WHERE j.id=$1 AND j.kind IN ('manual-ingest','scheduled-ingest','manual-ingest-source','scheduled-ingest-source','workout-deletion','coverage-update','coverage-update-route')`, id))
	if err != nil {
		return generated.JobDetail{}, err
	}
	if kind == "manual-ingest" || kind == "scheduled-ingest" {
		rows, queryErr := tx.Query(ctx, JobDetailSelect+` WHERE j.parent_job_id=$1
			AND j.kind IN ('manual-ingest-source','scheduled-ingest-source') ORDER BY c.source_id,j.id`, id)
		if queryErr != nil {
			return generated.JobDetail{}, queryErr
		}
		for rows.Next() {
			child, _, scanErr := ScanJobDetail(rows)
			if scanErr != nil {
				rows.Close()
				return generated.JobDetail{}, scanErr
			}
			detail.Children = append(detail.Children, child)
		}
		if rows.Err() != nil {
			rows.Close()
			return generated.JobDetail{}, rows.Err()
		}
		rows.Close()
	} else if kind == "coverage-update" {
		rows, queryErr := tx.Query(ctx, JobDetailSelect+` WHERE j.parent_job_id=$1
			AND j.kind='coverage-update-route' ORDER BY w.started_at,j.id`, id)
		if queryErr != nil {
			return generated.JobDetail{}, queryErr
		}
		for rows.Next() {
			child, _, scanErr := ScanJobDetail(rows)
			if scanErr != nil {
				rows.Close()
				return generated.JobDetail{}, scanErr
			}
			detail.Children = append(detail.Children, child)
		}
		if rows.Err() != nil {
			rows.Close()
			return generated.JobDetail{}, rows.Err()
		}
		rows.Close()
	}
	if kind == "coverage-update" && detail.Coverage != nil {
		// Read immutable targets directly under account RLS: deletion-pending
		// workouts can hide route presentation without removing child contexts.
		var regionIDs []string
		if err = tx.QueryRow(ctx, `SELECT ARRAY(SELECT DISTINCT target.item->>'regionId'
			FROM app.jobs child JOIN app.coverage_route_job_contexts context
			ON context.job_id=child.id AND context.account_id=child.account_id
			CROSS JOIN LATERAL jsonb_array_elements(context.target_generations) target(item)
			WHERE child.parent_job_id=$1 AND child.kind='coverage-update-route' ORDER BY 1)`, id).Scan(&regionIDs); err != nil {
			return generated.JobDetail{}, err
		}
		detail.Coverage.RegionIds = &regionIDs
	}
	refs := make([]jobDetailRef, 0, len(detail.Children)+1)
	refs = append(refs, jobDetailRef{id: id, detail: &detail})
	for index := range detail.Children {
		childID, valid := apicore.ParseCompactUUID(detail.Children[index].Id)
		if !valid {
			return generated.JobDetail{}, errors.New("invalid stored job ID")
		}
		refs = append(refs, jobDetailRef{id: childID, detail: &detail.Children[index]})
	}
	if err = readJobRetryMetadata(ctx, tx, refs); err != nil {
		return generated.JobDetail{}, err
	}
	if err = readDetailProcessingProgress(ctx, tx, refs); err != nil {
		return generated.JobDetail{}, err
	}
	if kind == "coverage-update" && detail.ParentJobId == nil {
		detail.RetryEligibility, err = ReadCoverageRetryEligibility(ctx, tx, id)
		if err != nil {
			return generated.JobDetail{}, err
		}
		if (detail.Status == generated.JobStatus("failed") || detail.Status == generated.JobStatus("partially-succeeded")) && (detail.RetryEligibility.Reason == generated.AlreadyCurrent || detail.RetryEligibility.Reason == generated.CoverageRetrySuperseded) {
			displayStatus := generated.JobDisplayStatusSuperseded
			detail.DisplayStatus = &displayStatus
		}
	}
	if err = ReadIngestActivities(ctx, tx, &detail); err != nil {
		return generated.JobDetail{}, err
	}
	if kind == "coverage-update" || kind == "coverage-update-route" {
		if err = readCoverageLimitDetails(ctx, tx, &detail, refs); err != nil {
			return generated.JobDetail{}, err
		}
		if err = readCoverageTimeoutDetails(ctx, tx, &detail, refs); err != nil {
			return generated.JobDetail{}, err
		}
	}
	return detail, nil
}

func ReadCoverageRetryEligibility(ctx context.Context, tx pgx.Tx, id uuid.UUID) (*generated.CoverageRetryEligibility, error) {
	var eligibility generated.CoverageRetryEligibility
	var currentJobIDs []uuid.UUID
	err := tx.QueryRow(ctx, `SELECT can_retry,reason,eligible_route_count,unsuccessful_route_count,current_route_count,current_coverage_job_ids
		FROM app.read_coverage_retry_eligibility($1,$2)`, id, MaxJobRetryOrdinal).Scan(&eligibility.CanRetry,
		&eligibility.Reason, &eligibility.EligibleRouteCount, &eligibility.UnsuccessfulRouteCount, &eligibility.CurrentRouteCount, &currentJobIDs)
	eligibility.CurrentCoverageJobIds = make([]generated.CompactUUID, len(currentJobIDs))
	for index, jobID := range currentJobIDs {
		eligibility.CurrentCoverageJobIds[index] = apicore.CompactUUID(jobID)
	}
	return &eligibility, err
}

func CoverageRetryErrorReason(err *pgconn.PgError) string {
	if err.Code == "55000" {
		switch err.Message {
		case "coverage retry requires a terminal parent":
			return "not-terminal"
		case "only the latest coverage attempt may be retried":
			return "not-latest"
		case "coverage retry target is busy; retry the latest attempt":
			return "busy"
		}
	}
	if err.Code == "54001" && err.Message == "coverage retry limit reached" {
		return "retry-limit"
	}
	return "unavailable"
}

func WriteCoverageRetryConflict(w http.ResponseWriter, r *http.Request, reason string) {
	details := map[string]string{
		"already-current":    "Coverage is already current for all unsuccessful routes in this attempt.",
		"no-eligible-routes": "This coverage attempt has no currently eligible routes to retry.",
		"not-terminal":       "This coverage attempt is not in a retryable terminal state.",
		"not-latest":         "Only the latest coverage attempt may be retried.",
		"retry-limit":        "The coverage retry limit has been reached.",
		"busy":               "Coverage retry is busy. Refresh and try again.",
		"unavailable":        "Coverage retry is currently unavailable.",
	}
	detail, ok := details[reason]
	if !ok {
		reason, detail = "unavailable", details["unavailable"]
	}
	w.Header().Set("Content-Type", "application/problem+json")
	apicore.WriteJSON(w, http.StatusConflict, generated.Problem{Type: "https://workouts-explorer.invalid/problems/coverage-retry/" + reason,
		Title: "Conflict", Status: http.StatusConflict, Detail: &detail, RequestId: apicore.RequestIDFrom(r.Context())})
}

type jobDetailRef struct {
	id     uuid.UUID
	detail *generated.JobDetail
}

func readJobRetryMetadata(ctx context.Context, tx pgx.Tx, refs []jobDetailRef) error {
	ids := make([]uuid.UUID, len(refs))
	byID := make(map[uuid.UUID]*generated.JobDetail, len(refs))
	for index, ref := range refs {
		ids[index] = ref.id
		byID[ref.id] = ref.detail
		ref.detail.RetriedByJobIds = []generated.CompactUUID{}
	}

	lineages, err := readJobRetryLineages(ctx, tx, ids)
	if errors.Is(err, errInvalidJobRetryLineage) {
		lineages = make(map[uuid.UUID]jobRetryLineage, len(ids))
		for _, id := range ids {
			lineage, lineageErr := readJobRetryLineages(ctx, tx, []uuid.UUID{id})
			if lineageErr == nil {
				lineages[id] = lineage[id]
				continue
			}
			if !errors.Is(lineageErr, errInvalidJobRetryLineage) {
				return lineageErr
			}
		}
	} else if err != nil {
		return err
	}
	validIDs := make([]uuid.UUID, 0, len(lineages))
	for id, lineage := range lineages {
		root := apicore.CompactUUID(lineage.rootID)
		ordinal := lineage.ordinal
		byID[id].RetryRootJobId = &root
		byID[id].RetryOrdinal = &ordinal
		validIDs = append(validIDs, id)
	}
	if len(validIDs) == 0 {
		return nil
	}

	rows, err := tx.Query(ctx, `SELECT requested.id,successor.id FROM unnest($1::uuid[]) requested(id)
		JOIN LATERAL (SELECT job.id,job.created_at FROM app.jobs job WHERE job.retry_of_job_id=requested.id
			AND job.kind IN ('manual-ingest','scheduled-ingest','manual-ingest-source','scheduled-ingest-source','workout-deletion','coverage-update','coverage-update-route')
			ORDER BY job.created_at,job.id LIMIT 100) successor ON true
		ORDER BY requested.id,successor.created_at,successor.id`, validIDs)
	if err != nil {
		return err
	}
	for rows.Next() {
		var requestedID, successorID uuid.UUID
		if err := rows.Scan(&requestedID, &successorID); err != nil {
			return err
		}
		if detail := byID[requestedID]; detail != nil {
			detail.RetriedByJobIds = append(detail.RetriedByJobIds, apicore.CompactUUID(successorID))
		}
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()

	latestRows, err := tx.Query(ctx, `WITH RECURSIVE descendants(requested_id,id,retry_of_job_id,parent_job_id,kind,depth,path,cycle,created_at) AS (
		SELECT requested.id,job.id,job.retry_of_job_id,job.parent_job_id,job.kind,0,ARRAY[job.id],false,job.created_at
		FROM unnest($1::uuid[]) requested(id) JOIN app.jobs job ON job.id=requested.id
		UNION ALL
		SELECT current.requested_id,successor.id,successor.retry_of_job_id,successor.parent_job_id,successor.kind,current.depth+1,
			current.path||successor.id,successor.id=ANY(current.path),successor.created_at
		FROM descendants current JOIN app.jobs successor ON successor.retry_of_job_id=current.id
		WHERE current.depth<$2 AND NOT current.cycle AND current.parent_job_id IS NULL AND successor.parent_job_id IS NULL
			AND ((current.kind IN ('manual-ingest','scheduled-ingest') AND successor.kind IN ('manual-ingest','scheduled-ingest'))
				OR (current.kind='workout-deletion' AND successor.kind='workout-deletion')
				OR (current.kind='coverage-update' AND successor.kind='coverage-update'))
	), latest AS (
		SELECT DISTINCT ON (requested_id) requested_id,id,depth,cycle FROM descendants WHERE depth>0
		ORDER BY requested_id,depth DESC,created_at DESC,id DESC
	)
	SELECT requested_id,id,depth,cycle FROM latest ORDER BY requested_id`, validIDs, MaxJobRetryOrdinal)
	if err != nil {
		return err
	}
	for latestRows.Next() {
		var requestedID, latestID uuid.UUID
		var depth int
		var cycle bool
		if err := latestRows.Scan(&requestedID, &latestID, &depth, &cycle); err != nil {
			return err
		}
		if cycle {
			return errInvalidJobRetryLineage
		}
		detail := byID[requestedID]
		lineage, ok := lineages[requestedID]
		if detail == nil || !ok {
			return errInvalidJobRetryLineage
		}
		compactLatest := apicore.CompactUUID(latestID)
		latestOrdinal := lineage.ordinal + depth
		detail.LatestRetryJobId = &compactLatest
		detail.LatestRetryOrdinal = &latestOrdinal
	}
	if err := latestRows.Err(); err != nil {
		latestRows.Close()
		return err
	}
	latestRows.Close()
	return nil
}

type jobRetryLineage struct {
	rootID  uuid.UUID
	ordinal int
}

// readJobRetryLineages treats persisted retry pointers as hostile and validates them under account RLS.
func readJobRetryLineages(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]jobRetryLineage, error) {
	rows, err := tx.Query(ctx, `WITH RECURSIVE lineage(requested_id,id,retry_of_job_id,parent_job_id,kind,source_id,workout_id,depth,path,cycle,consistent) AS (
		SELECT requested.id,job.id,job.retry_of_job_id,job.parent_job_id,job.kind,source.source_id,route.workout_id,0,ARRAY[job.id],false,true
		FROM unnest($1::uuid[]) requested(id) JOIN app.jobs job ON job.id=requested.id
		LEFT JOIN app.job_source_contexts source ON source.job_id=job.id AND source.account_id=job.account_id
		LEFT JOIN app.coverage_route_job_contexts route ON route.job_id=job.id AND route.account_id=job.account_id
		UNION ALL
		SELECT current.requested_id,prior.id,prior.retry_of_job_id,prior.parent_job_id,prior.kind,prior_source.source_id,prior_route.workout_id,current.depth+1,
			current.path||prior.id,prior.id=ANY(current.path),current.consistent AND
			((current.kind IN ('manual-ingest','scheduled-ingest') AND prior.kind IN ('manual-ingest','scheduled-ingest')
				AND current.parent_job_id IS NULL AND prior.parent_job_id IS NULL) OR
			 (current.kind='workout-deletion' AND prior.kind='workout-deletion'
				AND current.parent_job_id IS NULL AND prior.parent_job_id IS NULL) OR
			 (current.kind='coverage-update' AND prior.kind='coverage-update'
				AND current.parent_job_id IS NULL AND prior.parent_job_id IS NULL) OR
			 (current.kind='coverage-update-route' AND prior.kind='coverage-update-route'
				AND current.workout_id IS NOT NULL AND current.workout_id=prior_route.workout_id
				AND current.parent_job_id IS NOT NULL AND prior.parent_job_id IS NOT NULL AND EXISTS (
					SELECT 1 FROM app.jobs current_parent JOIN app.jobs prior_parent ON prior_parent.id=prior.parent_job_id
					WHERE current_parent.id=current.parent_job_id AND current_parent.kind='coverage-update'
					AND prior_parent.kind='coverage-update' AND current_parent.retry_of_job_id=prior_parent.id)) OR
			 (current.kind IN ('manual-ingest-source','scheduled-ingest-source') AND prior.kind IN ('manual-ingest-source','scheduled-ingest-source')
				AND current.source_id IS NOT NULL AND prior_source.source_id IS NOT NULL AND current.source_id=prior_source.source_id
				AND current.parent_job_id IS NOT NULL AND prior.parent_job_id IS NOT NULL AND EXISTS (
					SELECT 1 FROM app.jobs current_parent JOIN app.jobs prior_parent ON prior_parent.id=prior.parent_job_id
					WHERE current_parent.id=current.parent_job_id AND current_parent.retry_of_job_id=prior_parent.id
					AND ((current.kind='manual-ingest-source' AND current_parent.kind='manual-ingest') OR
						 (current.kind='scheduled-ingest-source' AND current_parent.kind='scheduled-ingest'))
					AND ((prior.kind='manual-ingest-source' AND prior_parent.kind='manual-ingest') OR
						 (prior.kind='scheduled-ingest-source' AND prior_parent.kind='scheduled-ingest')))))
		FROM lineage current JOIN app.jobs prior ON prior.id=current.retry_of_job_id
		LEFT JOIN app.job_source_contexts prior_source ON prior_source.job_id=prior.id AND prior_source.account_id=prior.account_id
		LEFT JOIN app.coverage_route_job_contexts prior_route ON prior_route.job_id=prior.id AND prior_route.account_id=prior.account_id
		WHERE current.retry_of_job_id IS NOT NULL AND current.depth<$2 AND NOT current.cycle
	), checks AS (
		SELECT requested_id,bool_or(cycle) cycle,bool_and(consistent) consistent FROM lineage GROUP BY requested_id
	)
	SELECT checks.requested_id,deepest.id,deepest.depth,checks.cycle,checks.consistent,deepest.retry_of_job_id,
		COALESCE((deepest.kind IN ('manual-ingest','scheduled-ingest') AND deepest.parent_job_id IS NULL) OR
		 (deepest.kind='workout-deletion' AND deepest.parent_job_id IS NULL) OR
		 (deepest.kind='coverage-update' AND deepest.parent_job_id IS NULL) OR
		 (deepest.kind='coverage-update-route' AND deepest.workout_id IS NOT NULL AND parent.kind='coverage-update' AND parent.retry_of_job_id IS NULL) OR
		 (deepest.kind='manual-ingest-source' AND deepest.source_id IS NOT NULL AND parent.kind='manual-ingest' AND parent.retry_of_job_id IS NULL) OR
		 (deepest.kind='scheduled-ingest-source' AND deepest.source_id IS NOT NULL AND parent.kind='scheduled-ingest' AND parent.retry_of_job_id IS NULL),false) root_consistent
	FROM checks JOIN LATERAL (
		SELECT id,retry_of_job_id,parent_job_id,kind,source_id,workout_id,depth FROM lineage
		WHERE requested_id=checks.requested_id ORDER BY depth DESC LIMIT 1
	) deepest ON true
	LEFT JOIN app.jobs parent ON parent.id=deepest.parent_job_id`, ids, MaxJobRetryOrdinal)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	lineages := make(map[uuid.UUID]jobRetryLineage, len(ids))
	for rows.Next() {
		var requestedID, rootID uuid.UUID
		var depth int
		var cycle, consistent, rootConsistent bool
		var unresolvedRetryID *uuid.UUID
		if err := rows.Scan(&requestedID, &rootID, &depth, &cycle, &consistent, &unresolvedRetryID, &rootConsistent); err != nil {
			return nil, err
		}
		if cycle || !consistent || unresolvedRetryID != nil || !rootConsistent {
			return nil, errInvalidJobRetryLineage
		}
		lineages[requestedID] = jobRetryLineage{rootID: rootID, ordinal: depth + 1}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(lineages) != len(ids) {
		return nil, errInvalidJobRetryLineage
	}
	return lineages, nil
}

type jobDetailScanner interface{ Scan(...any) error }

func ScanJobDetail(row jobDetailScanner) (generated.JobDetail, string, error) {
	var detail generated.JobDetail
	var id uuid.UUID
	var parentID, retryID, sourceID *uuid.UUID
	var kind, status string
	var sourceGeneration *int64
	var displayName, sourceType *string
	var coverageRegion, coverageRules, coverageSampling, coveragePolicy *string
	var coverageGeneration, coverageRevision *int64
	var routeWorkoutID *uuid.UUID
	var routeOutcome, routeType *string
	var routeDuration *int
	var routeStarted, routeLocalDate *time.Time
	var routeGenerations []byte
	var rawFailureCode, rawFailureSummary *string
	var current, total int64
	var uploadDisplayStatus *generated.JobDisplayStatus
	var deletedWorkout []byte
	progress := generated.JobProgress{}
	routeStats := generated.CoverageRouteStats{}
	err := row.Scan(&id, &parentID, &kind, &status, &detail.Attempt, &current, &total, &detail.CancelRequestedAt,
		&detail.StartedAt, &detail.TerminalAt, &rawFailureCode, &rawFailureSummary, &retryID, &detail.CreatedAt, &detail.UpdatedAt,
		&progress.FilesDiscovered, &progress.FilesSkipped, &progress.FilesSucceeded, &progress.FilesFailed, &progress.UploadsFailed,
		&progress.WorkoutsCreated, &progress.WorkoutsUpdated, &progress.WorkoutsUnchanged, &progress.WorkoutsRejected,
		&progress.WorkoutsCreatedWithRoute, &progress.WorkoutsUpdatedWithRoute,
		&sourceID, &sourceGeneration, &displayName, &sourceType,
		&routeStats.Total, &routeStats.Processed, &routeStats.Succeeded, &routeStats.Failed,
		&routeStats.Canceled, &routeStats.Superseded, &routeStats.Running,
		&coverageRegion, &coverageGeneration, &coverageRevision, &coverageRules, &coverageSampling, &coveragePolicy,
		&routeWorkoutID, &routeOutcome, &routeDuration, &routeStarted, &routeLocalDate, &routeType, &routeGenerations, &uploadDisplayStatus, &deletedWorkout)
	if err != nil {
		return generated.JobDetail{}, "", err
	}
	if kind == "coverage-update" {
		status = CoverageParentPresentationStatus(status, routeStats.Running)
	}
	detail.Id, detail.Status, detail.Trigger = apicore.CompactUUID(id), generated.JobStatus(status), jobTrigger(kind)
	if display := IngestPresentationStatus(kind, status, progress); display != status {
		value := generated.JobDisplayStatus(display)
		detail.DisplayStatus = &value
	}
	if uploadDisplayStatus != nil {
		detail.DisplayStatus = uploadDisplayStatus
	}
	operation := generated.JobDetailOperationDataSync
	if kind == "manual-upload" {
		operation = generated.JobDetailOperationManualUpload
	}
	if kind == "workout-deletion" {
		operation = generated.JobDetailOperationWorkoutDeletion
	} else if kind == "coverage-update" || kind == "coverage-update-route" {
		operation = generated.JobDetailOperationCoverageUpdate
	}
	detail.Operation = &operation
	detail.FailureCode, detail.FailureSummary = SafeJobFailure(rawFailureCode)
	detail.CancelRequested = detail.CancelRequestedAt != nil
	detail.Children = []generated.JobDetail{}
	detail.RetriedByJobIds = []generated.CompactUUID{}
	progress.Current, progress.Total = current, total
	detail.Progress = progress
	if kind != "coverage-update" && kind != "coverage-update-route" {
		detail.Results = &struct {
			FilesFailed              *int64 `json:"filesFailed,omitempty"`
			FilesSucceeded           *int64 `json:"filesSucceeded,omitempty"`
			WorkoutsCreated          *int64 `json:"workoutsCreated,omitempty"`
			WorkoutsCreatedWithRoute *int64 `json:"workoutsCreatedWithRoute,omitempty"`
			WorkoutsRejected         *int64 `json:"workoutsRejected,omitempty"`
			WorkoutsUnchanged        *int64 `json:"workoutsUnchanged,omitempty"`
			WorkoutsUpdated          *int64 `json:"workoutsUpdated,omitempty"`
			WorkoutsUpdatedWithRoute *int64 `json:"workoutsUpdatedWithRoute,omitempty"`
		}{
			FilesFailed:              &progress.FilesFailed,
			FilesSucceeded:           &progress.FilesSucceeded,
			WorkoutsCreated:          &progress.WorkoutsCreated,
			WorkoutsCreatedWithRoute: progress.WorkoutsCreatedWithRoute,
			WorkoutsRejected:         &progress.WorkoutsRejected,
			WorkoutsUnchanged:        &progress.WorkoutsUnchanged,
			WorkoutsUpdated:          &progress.WorkoutsUpdated,
			WorkoutsUpdatedWithRoute: progress.WorkoutsUpdatedWithRoute,
		}
	}
	if parentID != nil {
		value := apicore.CompactUUID(*parentID)
		detail.ParentJobId = &value
	}
	if retryID != nil {
		value := apicore.CompactUUID(*retryID)
		detail.RetryOfJobId = &value
	}
	if sourceID != nil && sourceGeneration != nil && displayName != nil && sourceType != nil {
		detail.Source = &generated.JobSourceContext{SourceId: apicore.CompactUUID(*sourceID), Generation: *sourceGeneration, DisplayName: *displayName, SourceType: *sourceType}
	}
	if coverageRegion != nil && coverageGeneration != nil && coverageRevision != nil && coverageRules != nil && coverageSampling != nil && coveragePolicy != nil {
		detail.Coverage = &generated.CoverageJobContext{RegionId: *coverageRegion, TargetOsmGeneration: *coverageGeneration,
			TargetWorkRevision: *coverageRevision, RulesVersion: *coverageRules, SamplingVersion: *coverageSampling,
			PathPolicyVersion: *coveragePolicy}
		detail.RouteStats = &routeStats
	}
	if len(deletedWorkout) > 0 {
		var audit generated.CoverageDeletedWorkout
		decoder := json.NewDecoder(bytes.NewReader(deletedWorkout))
		decoder.DisallowUnknownFields()
		if err := decoder.Decode(&audit); err != nil || audit.WorkoutType == "" || utf8.RuneCountInString(audit.WorkoutType) > 4096 || audit.LocalStartDate.IsZero() {
			return generated.JobDetail{}, "", errors.New("invalid deleted Coverage workout audit")
		}
		detail.CoverageDeletedWorkout = &audit
	}
	if detail.CoverageDeletedWorkout == nil && routeWorkoutID != nil && routeStarted != nil && routeType != nil {
		context := generated.CoverageRouteContext{WorkoutId: apicore.CompactUUID(*routeWorkoutID), StartedAt: *routeStarted,
			WorkoutType: *routeType, DurationMilliseconds: routeDuration}
		if len(routeGenerations) == 0 || json.Unmarshal(routeGenerations, &context.TargetGenerations) != nil || len(context.TargetGenerations) == 0 {
			return generated.JobDetail{}, "", errors.New("invalid stored coverage generation vector")
		}
		sort.Slice(context.TargetGenerations, func(left, right int) bool {
			if context.TargetGenerations[left].RegionId == context.TargetGenerations[right].RegionId {
				return context.TargetGenerations[left].Generation > context.TargetGenerations[right].Generation
			}
			return context.TargetGenerations[left].RegionId < context.TargetGenerations[right].RegionId
		})
		if routeLocalDate == nil {
			context.LocalStartDate.SetNull()
		} else {
			context.LocalStartDate.Set(openapi_types.Date{Time: *routeLocalDate})
		}
		if routeOutcome != nil {
			value := generated.CoverageRouteContextResultOutcome(*routeOutcome)
			context.ResultOutcome = &value
		}
		detail.CoverageRoute = &context
	}
	return detail, kind, nil
}

func SafeJobFailure(code *string) (*string, *string) {
	if code == nil {
		return nil, nil
	}
	summaries := map[string]string{
		"ingest-parameters-invalid":    "Ingest parameters were invalid.",
		"source-config-invalid":        "Source configuration could not be read.",
		"source-unavailable":           "Source data could not be accessed.",
		"source-directory-limit":       "The source contains too many entries.",
		"source-files-changed":         "Source files changed while ingest was running.",
		"source-file-invalid":          "One or more source files could not be processed.",
		"source-auth-expired":          "iCloud access expired. Run `rclone config reconnect remote:`, then update source credentials.",
		"source-auth-failed":           "iCloud authentication failed. Check the Rclone connection externally, then update this source's credentials.",
		"source-adp-approval-required": "iCloud requires trusted-device approval. Enable web access, approve the request, reconnect externally, then update this source's credentials.",
		"workout-delete-failed":        "The workout deletion could not be completed.",
		"coverage-route-invalid":       "Coverage route input was invalid.",
		"coverage-route-read-failed":   "Coverage route input could not be read.",
		"coverage-route-timeout":       "Coverage matching timed out.",
		"coverage-route-too-large":     "Coverage route exceeded a processing limit.",
		"coverage-osm-unavailable":     "Coverage map data could not be processed.",
		"coverage-transient-failed":    "Coverage processing was interrupted by a transient database failure.",
		"coverage-persist-failed":      "Coverage results could not be persisted.",
	}
	summary, ok := summaries[*code]
	if !ok {
		safeCode := "job-failed"
		safeSummary := "The job could not be completed."
		return &safeCode, &safeSummary
	}
	return code, &summary
}

func jobTrigger(kind string) generated.JobTrigger {
	if kind == "coverage-update" || kind == "coverage-update-route" {
		return generated.JobTrigger("system")
	}
	if kind == "scheduled-ingest" || kind == "scheduled-ingest-source" {
		return generated.JobTrigger("scheduled")
	}
	return generated.JobTrigger("manual")
}

func writeJobUnavailable(w http.ResponseWriter, r *http.Request) {
	apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "job service is temporarily unavailable")
}
