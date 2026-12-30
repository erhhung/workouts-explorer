package worker

import (
	"context"
	"errors"
	"log/slog"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

type loggedExecutionError struct{ err error }

func (e loggedExecutionError) Error() string { return e.err.Error() }
func (e loggedExecutionError) Unwrap() error { return e.err }

type jobLogIdentity struct {
	jobID, uiJobID uuid.UUID
	kind           string
	attempt        int
	attemptKnown   bool
}

type jobOutcome struct {
	status                string
	failureCode           *string
	attempt               int
	result                string
	completionUnconfirmed bool
}

// Each claimed execution owns its lifecycle; runners and concurrent lanes never
// share its mutable details. Only the terminal emitter needs duplicate protection.
type jobLifecycle struct {
	logger         *slog.Logger
	identity       jobLogIdentity
	started        time.Time
	finished       sync.Once
	failureFields  []any
	terminalFields []any
	result         string
	resultFields   []any
}

func startJobLifecycle(ctx context.Context, logger *slog.Logger, identity jobLogIdentity, fields ...any) *jobLifecycle {
	log := &jobLifecycle{
		logger:   logger.With(append(jobLogArgs(identity.jobID, identity.uiJobID), "job_type", identity.kind)...),
		identity: identity, started: time.Now(), terminalFields: fields,
	}
	log.logger.InfoContext(ctx, "job processing started", fields...)
	return log
}

func (log *jobLifecycle) finish(ctx context.Context, executionErr error, readOutcome func(context.Context) (jobOutcome, error), details func(jobOutcome) []any) error {
	log.finished.Do(func() {
		fields := append([]any{"duration_ms", time.Since(log.started).Milliseconds()}, log.terminalFields...)
		outcomeCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), cleanupTimeout)
		defer cancel()
		outcome, outcomeErr := readOutcome(outcomeCtx)
		level, message, reason := classifyJobLogOutcome(log.identity, outcome, outcomeErr)
		if outcomeErr != nil {
			fields = append(fields, "error", jobLogError(outcomeErr))
			if executionErr != nil {
				fields = append(fields, "execution_error", jobLogError(executionErr))
			}
		} else {
			fields = append(fields, "job_status", outcome.status)
			if reason == "" {
				if details != nil {
					fields = append(fields, details(outcome)...)
				}
				if outcome.status == "failed" && len(log.failureFields) > 0 {
					// Coverage's allowlisted diagnostics are the terminal failure,
					// not an additional event or an arbitrary error/summary string.
					fields = append(fields, log.failureFields...)
				} else {
					if outcome.status == "failed" {
						if outcome.failureCode != nil {
							fields = append(fields, "failure_code", *outcome.failureCode)
						}
						if executionErr == nil {
							fields = append(fields, "error", "job failed")
						}
					}
					if executionErr != nil {
						fields = append(fields, "error", jobLogError(executionErr))
					}
				}
			} else if executionErr != nil {
				fields = append(fields, "error", jobLogError(executionErr))
			}
		}
		if reason != "" {
			fields = append(fields, "reason", reason)
		}
		log.logger.Log(ctx, level, message, fields...)
	})
	if executionErr != nil {
		return loggedExecutionError{err: executionErr}
	}
	return nil
}

func classifyJobLogOutcome(identity jobLogIdentity, outcome jobOutcome, err error) (slog.Level, string, string) {
	if err != nil {
		return slog.LevelWarn, "job processing interrupted", "outcome-unavailable"
	}
	if !identity.attemptKnown {
		return slog.LevelWarn, "job processing interrupted", "claim-context-unavailable"
	}
	if outcome.attempt != identity.attempt {
		return slog.LevelWarn, "job processing interrupted", "execution-replaced"
	}
	if outcome.completionUnconfirmed {
		return slog.LevelWarn, "job processing interrupted", "completion-unconfirmed"
	}
	switch outcome.status {
	case "succeeded", "partially-succeeded":
		if outcome.result == "superseded" {
			return slog.LevelInfo, "job processing superseded", ""
		}
		return slog.LevelInfo, "job processing completed", ""
	case "failed":
		return slog.LevelError, "job processing failed", ""
	case "canceled":
		return slog.LevelInfo, "job processing canceled", ""
	default:
		return slog.LevelWarn, "job processing interrupted", "execution-incomplete"
	}
}

func jobLogError(err error) string {
	switch {
	case errors.Is(err, errJobInterrupted):
		return "job execution interrupted"
	case errors.Is(err, errLeaseLost):
		return "job lease lost"
	case errors.Is(err, errCancellationRequested):
		return "job cancellation requested"
	case errors.Is(err, context.Canceled):
		return "operation canceled"
	case errors.Is(err, context.DeadlineExceeded):
		return "operation timed out"
	case errors.Is(err, pgx.ErrNoRows):
		return "job metadata unavailable"
	default:
		return "worker operation failed"
	}
}

func jobLogArgs(jobID, uiJobID uuid.UUID) []any {
	if uiJobID == uuid.Nil {
		uiJobID = jobID
	}
	fields := []any{"job_id", jobID, "parent_id", strings.ToUpper(uiJobID.String()[:8])}
	if uiJobID != jobID {
		fields = append(fields, "child_id", strings.ToUpper(jobID.String()[:8]))
	}
	return fields
}
