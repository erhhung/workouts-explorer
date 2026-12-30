package sync

import (
	"context"
	"strings"
	"time"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/erhhung/workouts-explorer/internal/coverage"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

func CoverageTimeoutSummary(retries int, stored *string, canRetry bool) string {
	var budget time.Duration
	var storedBudget time.Duration
	var detail string
	if stored != nil {
		storedBudget, detail, _ = coverage.ParseTimeoutFailureSummary(*stored)
	}
	// Retry floors are fixed because the configured initial allowance cannot
	// exceed ten minutes. Initial historical jobs may lack a recorded budget.
	switch {
	case retries == 1:
		budget = 10 * time.Minute
	case retries >= 2 && retries <= 16:
		budget = 15 * time.Minute
	case retries == 0:
		switch storedBudget {
		case 6 * time.Minute:
			budget = 6 * time.Minute
		case 10 * time.Minute:
			budget = 10 * time.Minute
		}
	}
	message := coverage.TimeoutFailureSummary(budget)
	if retries >= 0 && retries <= 16 {
		message += detail
	}
	if canRetry && budget > 0 {
		switch {
		case retries == 0 && budget < 10*time.Minute:
			message += " 10 minutes will be allowed on the next retry."
		case retries == 1:
			message += " 15 minutes will be allowed on the next retry."
		}
	}
	return message
}

func readCoverageTimeoutDetails(ctx context.Context, tx pgx.Tx, root *generated.JobDetail, refs []jobDetailRef) error {
	id, valid := apicore.ParseCompactUUID(root.Id)
	if !valid {
		return nil
	}
	rows, err := tx.Query(ctx, `SELECT job_id,timeout_count,stored_summary,can_retry
 FROM app.read_coverage_timeout_details($1,$2)`, id, MaxJobRetryOrdinal)
	if err != nil {
		return err
	}
	defer rows.Close()
	byID := make(map[uuid.UUID]*generated.JobDetail, len(refs))
	for _, ref := range refs {
		byID[ref.id] = ref.detail
	}
	var messages []string
	seen := map[string]bool{}
	for rows.Next() {
		var jobID uuid.UUID
		var retries int
		var stored *string
		var canRetry bool
		if err = rows.Scan(&jobID, &retries, &stored, &canRetry); err != nil {
			return err
		}
		if job := byID[jobID]; job != nil {
			message := CoverageTimeoutSummary(retries, stored, canRetry)
			job.FailureSummary = &message
			if job != root && !seen[message] {
				messages = append(messages, message)
				seen[message] = true
			}
		}
	}
	if err = rows.Err(); err != nil {
		return err
	}
	if len(messages) > 0 && (root.Status == generated.JobStatusFailed || root.Status == generated.JobStatusPartiallySucceeded) {
		if root.FailureSummary != nil {
			messages = append([]string{*root.FailureSummary}, messages...)
		}
		message := strings.Join(messages, " ")
		if len(message) > 512 {
			message = "Coverage routes failed. Open the failed route details for each timeout and retry allowance."
		}
		root.FailureSummary = &message
	}
	return nil
}
