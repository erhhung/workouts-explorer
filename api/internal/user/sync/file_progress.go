package sync

import (
	"context"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

func readProcessingTotals(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]*int64, error) {
	totals := make(map[uuid.UUID]*int64, len(ids))
	if len(ids) == 0 {
		return totals, nil
	}
	rows, err := tx.Query(ctx, `SELECT job_id,processing_total FROM app.read_owned_ingest_processing_totals($1)`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id uuid.UUID
		var total *int64
		if err := rows.Scan(&id, &total); err != nil {
			return nil, err
		}
		totals[id] = total
	}
	return totals, rows.Err()
}

func processingProgress(progress generated.JobProgress, status generated.JobStatus, planned *int64, found bool) generated.JobProgress {
	progress.Current = progress.FilesSucceeded + progress.FilesFailed
	known := false
	if found && planned != nil {
		progress.Total = *planned
		known = true
	} else if status == generated.JobStatusQueued || status == generated.JobStatusRunning {
		progress.Total = 0
	} else {
		// Retained pre-manifest history still has final discovered/skipped counters.
		progress.Total = max(progress.Current, progress.Total-progress.FilesSkipped)
		known = true
	}
	progress.TotalKnown = &known
	return progress
}

func readDetailProcessingProgress(ctx context.Context, tx pgx.Tx, refs []jobDetailRef) error {
	ids := make([]uuid.UUID, 0, len(refs))
	for _, ref := range refs {
		if ref.detail.Operation != nil && *ref.detail.Operation == generated.JobDetailOperationDataSync {
			ids = append(ids, ref.id)
		}
	}
	totals, err := readProcessingTotals(ctx, tx, ids)
	if err != nil {
		return err
	}
	for _, ref := range refs {
		if ref.detail.Operation != nil && *ref.detail.Operation == generated.JobDetailOperationDataSync {
			total, found := totals[ref.id]
			ref.detail.Progress = processingProgress(ref.detail.Progress, ref.detail.Status, total, found)
		}
	}
	return nil
}

func readHistoryProcessingProgress(ctx context.Context, tx pgx.Tx, items []generated.JobSummary) error {
	ids := make([]uuid.UUID, 0, len(items))
	for _, item := range items {
		if item.Operation != nil && *item.Operation == generated.JobSummaryOperationDataSync {
			id, _ := apicore.ParseCompactUUID(item.Id)
			ids = append(ids, id)
		}
	}
	totals, err := readProcessingTotals(ctx, tx, ids)
	if err != nil {
		return err
	}
	for index := range items {
		item := &items[index]
		if item.Operation != nil && *item.Operation == generated.JobSummaryOperationDataSync {
			id, _ := apicore.ParseCompactUUID(item.Id)
			total, found := totals[id]
			item.Progress = processingProgress(item.Progress, item.Status, total, found)
		}
	}
	return nil
}
