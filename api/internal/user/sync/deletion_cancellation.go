package sync

import (
	"context"
	"net/http"
	"time"

	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/google/uuid"
)

func (s *Handlers) cancelWorkoutDeletion(w http.ResponseWriter, r *http.Request, job, account, principal uuid.UUID) {
	// Only this synchronous endpoint may wait beyond the ordinary response deadline.
	_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(75 * time.Second))
	ctx, cancel := context.WithTimeout(r.Context(), 65*time.Second)
	defer cancel()
	token := uuid.New()
	committed := false
	defer func() {
		if committed {
			return
		}
		cleanup, stop := context.WithTimeout(context.WithoutCancel(r.Context()), 10*time.Second)
		defer stop()
		tx, err := s.AccountTransaction(cleanup, account)
		if err != nil {
			return
		}
		defer tx.Rollback(cleanup)
		if _, err = tx.Exec(cleanup, `SELECT app.abort_owned_workout_deletion_cancellation($1,$2,$3)`, job, principal, token); err == nil {
			_ = tx.Commit(cleanup)
		}
	}()
	tx, err := s.AccountTransaction(ctx, account)
	if err != nil {
		writeJobUnavailable(w, r)
		return
	}
	defer tx.Rollback(context.WithoutCancel(ctx))
	var accepted bool
	if err = tx.QueryRow(ctx, `SELECT app.request_owned_workout_deletion_cancellation($1,$2,$3)`, job, principal, token).Scan(&accepted); err != nil {
		writeJobUnavailable(w, r)
		return
	}
	if !accepted {
		apicore.WriteProblem(w, r, http.StatusConflict, "Conflict", "Only a running workout deletion can be canceled.")
		return
	}
	if err = tx.Commit(ctx); err != nil {
		writeJobUnavailable(w, r)
		return
	}
	tx, err = s.AccountTransaction(ctx, account)
	if err != nil {
		writeJobUnavailable(w, r)
		return
	}
	defer tx.Rollback(context.WithoutCancel(ctx))
	// A timeout rolls back restoration; cleanup releases intent, or its bounded expiry resumes work.
	if _, err = tx.Exec(ctx, `SET LOCAL statement_timeout='60s';SET LOCAL lock_timeout='55s'`); err != nil {
		writeJobUnavailable(w, r)
		return
	}
	var finished bool
	if err = tx.QueryRow(ctx, `SELECT app.finish_owned_workout_deletion_cancellation($1,$2,$3)`, job, principal, token).Scan(&finished); err != nil {
		writeJobUnavailable(w, r)
		return
	}
	if !finished {
		apicore.WriteProblem(w, r, http.StatusConflict, "Conflict", "The deletion changed before cancellation completed.")
		return
	}
	detail, err := ReadJobDetail(ctx, tx, job)
	if err != nil {
		writeJobUnavailable(w, r)
		return
	}
	if err = tx.Commit(ctx); err != nil {
		writeJobUnavailable(w, r)
		return
	}
	committed = true
	apicore.WriteJSON(w, http.StatusOK, detail)
}
