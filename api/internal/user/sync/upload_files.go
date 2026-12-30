package sync

import (
	"context"
	"time"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const uploadJobFilesSQL = `WITH inventory AS (
 SELECT file.*,batch.job_id,session.state AS session_state,batch.input_state,
   app.read_owned_upload_cancellation(session.id)IS NOT NULL AS cancel_intent
 FROM app.workout_upload_files file
 JOIN app.workout_upload_batches batch ON batch.id=file.batch_id AND batch.account_id=file.account_id
 JOIN app.workout_upload_sessions session ON session.id=file.session_id AND session.account_id=file.account_id
 WHERE file.account_id=app.current_account_id() AND (
   batch.job_id=$1 OR EXISTS(SELECT 1 FROM app.job_source_contexts context
     WHERE context.job_id=$1 AND context.account_id=file.account_id AND context.upload_file_id=file.id))
), classified AS (
 SELECT inventory.*,CASE
   WHEN transfer_state='failed' THEN 'upload-failed'
   WHEN transfer_state<>'accepted' AND (session_state='abandoned' OR input_state='abandoned') THEN 'upload-failed'
   WHEN transfer_state='canceled' OR (transfer_state<>'accepted' AND (cancel_intent OR session_state IN('cancel-requested','canceled') OR input_state='canceled')) THEN 'upload-canceled'
   WHEN transfer_state='pending' THEN 'upload-pending'
   WHEN transfer_state='receiving' THEN 'uploading'
   WHEN processing_skipped THEN 'skipped'
   WHEN processing_state='succeeded' THEN 'succeeded'
   WHEN processing_state='failed' THEN 'processing-failed'
   WHEN processing_state='canceled' OR cancel_intent OR session_state IN('cancel-requested','canceled','abandoned') OR input_state IN('canceled','abandoned') THEN 'processing-canceled'
   WHEN processing_state='processing' THEN 'processing'
   ELSE 'processing-pending' END AS outcome
 FROM inventory
), filtered AS (
 SELECT * FROM classified WHERE NOT $4::boolean OR outcome IN('upload-failed','processing-failed')
), paged AS (
 SELECT filtered.*,
   (SELECT min(child.started_at)FROM app.job_source_contexts context JOIN app.jobs child ON child.id=context.job_id AND child.account_id=context.account_id
      WHERE context.upload_file_id=filtered.id AND context.account_id=filtered.account_id)AS processing_started,
   (SELECT child.failure_summary FROM app.job_source_contexts context JOIN app.jobs child ON child.id=context.job_id AND child.account_id=context.account_id
      WHERE context.upload_file_id=filtered.id AND context.account_id=filtered.account_id AND child.status='failed'
      ORDER BY child.created_at,child.id LIMIT 1)AS processing_failure
 FROM filtered ORDER BY ordinal,id LIMIT $2 OFFSET $3
)
SELECT totals.total,totals.failures,paged.id,paged.job_id,paged.ordinal,paged.filename,paged.outcome,paged.expected_bytes,
 paged.processing_started,paged.processed_at,paged.failure_code,
  CASE WHEN paged.outcome='upload-failed' AND paged.failure_code='upload-interrupted'
      THEN format('File could not be transferred after %s %s. Upload it again to retry.',paged.receive_attempt,CASE WHEN paged.receive_attempt=1 THEN 'try' ELSE 'tries' END)
    WHEN paged.outcome='upload-failed' AND paged.failure_code='upload-transfer-interrupted'
      THEN 'Connection was lost during file transfer. Upload it again to retry.'
    WHEN paged.outcome='upload-failed' AND paged.session_state='abandoned'
      THEN COALESCE(paged.failure_summary,'The upload was abandoned before this file finished transferring.')
   WHEN paged.outcome='processing-failed' THEN COALESCE(paged.failure_summary,paged.processing_failure,'The uploaded file could not be processed.')
   ELSE paged.failure_summary END,
 paged.created_at,paged.updated_at
FROM (SELECT (SELECT count(*)FROM filtered)AS total,
             (SELECT count(*)FROM classified WHERE outcome IN('upload-failed','processing-failed'))AS failures)totals
LEFT JOIN paged ON true ORDER BY paged.ordinal,paged.id`

func readUploadJobFiles(ctx context.Context, tx pgx.Tx, id uuid.UUID, limit, offset int, failuresOnly bool) ([]generated.JobFile, int64, int64, error) {
	rows, err := tx.Query(ctx, uploadJobFilesSQL, id, limit, offset, failuresOnly)
	if err != nil {
		return nil, 0, 0, err
	}
	defer rows.Close()
	items := []generated.JobFile{}
	var total, failures int64
	for rows.Next() {
		var fileID, jobID *uuid.UUID
		var ordinal *int
		var basename *string
		var state *generated.JobFileState
		var size *int64
		var started, processed, created, updated *time.Time
		var code, summary *string
		if err = rows.Scan(&total, &failures, &fileID, &jobID, &ordinal, &basename, &state, &size, &started, &processed, &code, &summary, &created, &updated); err != nil {
			return nil, 0, 0, err
		}
		if fileID == nil {
			continue
		}
		owner := id
		if jobID != nil {
			owner = *jobID
		}
		items = append(items, generated.JobFile{Id: apicore.CompactUUID(*fileID), JobId: apicore.CompactUUID(owner), Source: generated.JobFileSource{DisplayName: "Browser uploads", SourceType: "browser-upload"}, UploadOrdinal: ordinal, Basename: *basename, State: *state, SizeBytes: *size, ProcessingStartedAt: started, ProcessedAt: processed, FailureCode: code, FailureSummary: summary, CreatedAt: *created, UpdatedAt: *updated})
	}
	return items, total, failures, rows.Err()
}
