package sync

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/erhhung/workouts-explorer/api/generated"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

type coverageLimitDetail struct {
	Type       string `json:"limit_type"`
	Field      string `json:"limit_field"`
	Limit      int    `json:"limit"`
	Stage      string `json:"stage"`
	Provenance string `json:"provenance"`
}

func (d coverageLimitDetail) summary() string {
	return fmt.Sprintf("Coverage route exceeded a processing limit. Guard: %s; type: %s; bound: %d; stage: %s.", d.Field, d.Type, d.Limit, d.Stage)
}

func readCoverageLimitDetails(ctx context.Context, tx pgx.Tx, root *generated.JobDetail, refs []jobDetailRef) error {
	ids := make([]uuid.UUID, 0, len(refs))
	byID := map[uuid.UUID]*generated.JobDetail{}
	for _, ref := range refs {
		ids = append(ids, ref.id)
		byID[ref.id] = ref.detail
	}
	rows, err := tx.Query(ctx, `SELECT DISTINCT ON(event.job_id) event.job_id,event.fields
 FROM app.job_events event JOIN app.jobs job ON job.id=event.job_id AND job.account_id=event.account_id
 WHERE event.job_id=ANY($1::uuid[]) AND event.code='coverage-route-limit'
 AND job.kind='coverage_update_route' AND job.status='failed' AND job.failure_code='coverage-route-too-large'
 AND app.valid_coverage_limit_fields(event.fields) IS TRUE
 ORDER BY event.job_id,event.created_at DESC,event.id DESC`, ids)
	if err != nil {
		return err
	}
	defer rows.Close()
	var descriptions []string
	for rows.Next() {
		var id uuid.UUID
		var raw []byte
		if err = rows.Scan(&id, &raw); err != nil {
			return err
		}
		var detail coverageLimitDetail
		if err = json.Unmarshal(raw, &detail); err != nil {
			return err
		}
		if job := byID[id]; job != nil {
			text := detail.summary()
			job.FailureSummary = &text
			if job != root {
				descriptions = append(descriptions, text)
			}
		}
	}
	if err = rows.Err(); err != nil {
		return err
	}
	if len(descriptions) > 0 && (root.Status == generated.JobStatusFailed || root.Status == generated.JobStatusPartiallySucceeded) {
		text := descriptions[0]
		if len(descriptions) > 1 {
			text = fmt.Sprintf("%d coverage routes exceeded processing limits. Open the failed route details for each guard.", len(descriptions))
		}
		root.FailureSummary = &text
	}
	return nil
}
