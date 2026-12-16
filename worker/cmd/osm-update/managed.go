package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strings"
	"sync/atomic"
	"time"

	"github.com/erhhung/workouts-explorer/internal/database"
	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type managedState struct {
	RegionID               string `json:"regionId"`
	Intent                 string `json:"intent"`
	GenerationID           *int64 `json:"generationId"`
	Resumable              bool   `json:"resumable"`
	Promoted               bool   `json:"promoted"`
	Operation              string `json:"operation"`
	TaskCount              int    `json:"taskCount"`
	MonitorDatabaseStorage *bool  `json:"monitorDatabaseStorage"`
}
type managedControl struct {
	db interface {
		QueryRow(context.Context, string, ...any) pgx.Row
	}
	id                     uuid.UUID
	token                  string
	intent                 atomic.Value
	elapsedSequence        atomic.Int64
	legacyTasks            bool
	monitorDatabaseStorage *bool
	candidateCleanup       bool
	secrets                []string
}

var errControlUnavailable = errors.New("updater control channel unavailable")

func (c *managedControl) event(ctx context.Context, event osm.UpdateProgress) (managedState, error) {
	raw, err := json.Marshal(event)
	if err != nil {
		return managedState{}, err
	}
	var response []byte
	if err = c.db.QueryRow(ctx, `SELECT app.osm_update_event($1,$2,$3::jsonb)`, c.id, c.token, raw).Scan(&response); err != nil {
		return managedState{}, c.failure(event.Type, err)
	}
	var state managedState
	if err = json.Unmarshal(response, &state); err != nil {
		return state, c.failure(event.Type, err)
	}
	if state.Intent != "run" && state.Intent != "pause" && state.Intent != "cancel" {
		return state, c.failure(event.Type, errors.New("invalid updater intent returned by application database"))
	}
	c.intent.Store(state.Intent)
	return state, nil
}
func (c *managedControl) Report(ctx context.Context, event osm.UpdateProgress) error {
	// A request's stored inventory is immutable. New executors can resume an
	// older request without renumbering its events or disturbing a running pod.
	if c.legacyTasks {
		if event.Task == 1 {
			if event.Type == "complete" {
				event.Completed = false
			}
			if event.Type == "elapsed" {
				event.Task = 0
			}
		} else if event.Task > 1 {
			event.Task--
		}
	}
	if event.ElapsedMilliseconds != nil && event.ElapsedSequence == 0 {
		event.ElapsedSequence = c.elapsedSequence.Add(1)
	}
	_, err := c.event(ctx, event)
	return err
}

func runManaged(ctx context.Context, getenv func(string) string, stdout io.Writer, writer *pgxpool.Pool) error {
	threshold, err := heartbeatFailureThreshold(getenv)
	if err != nil {
		return err
	}
	id, err := uuid.Parse(getenv("OSM_CONTROL_JOB_ID"))
	if err != nil {
		return errors.New("invalid controlled updater identity")
	}
	token := getenv("OSM_CONTROL_TOKEN")
	if len(token) < 32 {
		return errors.New("invalid controlled updater capability")
	}
	app, err := database.OpenWithMaxConns(ctx, getenv("OSM_EXECUTOR_DATABASE_URL"), "workouts-osm-executor", 2)
	if err != nil {
		return err
	}
	defer app.Close()
	control := &managedControl{db: app, id: id, token: token,
		secrets: []string{getenv("OSM_EXECUTOR_DATABASE_URL"), app.Config().ConnConfig.Password}}
	control.intent.Store("run")
	metricsConfigured := getenv("OSM_STORAGE_METRICS_ENABLED") == "true" && strings.TrimSpace(getenv("OSM_PROMETHEUS_URL")) != ""
	state, err := control.event(ctx, osm.UpdateProgress{Type: "read", StorageMetricsConfigured: &metricsConfigured})
	if err != nil {
		return err
	}
	if state.RegionID != getenv("OSM_REGION_ID") {
		return errors.New("controlled updater region mismatch")
	}
	control.legacyTasks = state.Operation != "delete" && state.TaskCount == len(osm.UpdateTasks)-1
	control.monitorDatabaseStorage = state.MonitorDatabaseStorage
	store := osm.PostgreSQLUpdateStore{Pool: writer, ControlJobID: id.String(), WaitForLock: true}
	mode := getenv("OSM_CONTROL_MODE")
	control.candidateCleanup = mode == "cleanup-candidate"
	if state.Operation == "delete" {
		if mode != "delete" {
			return errors.New("invalid region deletion execution mode")
		}
		return deleteManaged(ctx, control, store, state, threshold, stdout)
	}
	if control.candidateCleanup && state.Intent != "cancel" {
		return errors.New("candidate cleanup requires cancellation authority")
	}
	if mode == "cleanup" || control.candidateCleanup || state.Intent == "cancel" {
		if err := control.Report(ctx, osm.UpdateProgress{Type: "execution"}); err != nil {
			return err
		}
		return cancelManaged(ctx, control, store, state)
	}
	if state.Intent == "pause" {
		return control.Report(ctx, osm.UpdateProgress{Type: "finish", Outcome: "paused", Resumable: state.Resumable})
	}
	if mode != "run" {
		return errors.New("invalid controlled updater mode")
	}
	if err = control.Report(ctx, osm.UpdateProgress{Type: "execution"}); err != nil {
		return err
	}
	work, cancel := context.WithCancelCause(ctx)
	defer cancel(nil)
	stopHeartbeat := startManagedHeartbeat(ctx, control, threshold, true, cancel, stdout)
	defer stopHeartbeat()
	var updateErr error
	if state.Promoted {
		unlock, lockErr := store.LockUpdater(work)
		if lockErr != nil {
			updateErr = lockErr
		} else {
			updateErr = finishPromotedMaintenance(work, control, store)
			unlock()
		}
	} else {
		resume := int64(0)
		if state.Resumable && state.GenerationID != nil {
			resume = *state.GenerationID
		}
		if !state.Resumable {
			if updateErr = discardUncheckpointedCandidate(work, store, id, state.RegionID); updateErr != nil {
				return managedOutcomeError(work, updateErr)
			}
		}
		updateErr = runControlledUpdate(work, getenv, stdout, writer, store, resume, control)
	}
	updateErr = managedOutcomeError(work, updateErr)
	cancel(nil)
	finish, end := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Minute)
	defer end()
	intent, _ := control.intent.Load().(string)
	if updateErr != nil && intent == "cancel" {
		return cancelManaged(finish, control, store, state)
	}
	outcome := "succeeded"
	if updateErr != nil {
		outcome = "failed"
		if intent == "pause" {
			outcome = "paused"
		}
	}
	var generation int64
	var resumable, promoted bool
	err = writer.QueryRow(finish, `SELECT g.id,g.state='active',g.state IN('building','validating','evaluating')
        AND EXISTS(SELECT 1 FROM osm_catalog.generation_stages s WHERE s.generation_id=g.id AND s.stage='osm2pgsql' AND s.state='completed')
        AND to_regnamespace(g.schema_name::text) IS NOT NULL FROM osm_catalog.generations g WHERE control_job_id=$1 ORDER BY id DESC LIMIT 1`, id).Scan(&generation, &promoted, &resumable)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return errors.Join(updateErr, errors.New("could not verify updater outcome"))
	}
	return reportManagedFinish(finish, control, osm.UpdateProgress{Type: "finish", Outcome: outcome, Resumable: resumable, Promoted: promoted, ElapsedIncomplete: errors.Is(updateErr, errControlUnavailable)}, updateErr, stdout)
}

func reportManagedFinish(ctx context.Context, control osm.UpdateReporter, event osm.UpdateProgress, updateErr error, log io.Writer) error {
	if err := control.Report(ctx, event); err != nil {
		return errors.Join(updateErr, err)
	}
	stop := errPausedByAdministrator
	if event.Outcome == "canceled" {
		stop = errCanceledByAdministrator
	}
	// Kubernetes success means the executor fulfilled the administrative request,
	// not that it promoted a region. The acknowledged application outcome is kept.
	if (event.Outcome == "paused" || event.Outcome == "canceled") && !errors.Is(updateErr, errControlUnavailable) && onlyAdministrativeStop(updateErr, stop) {
		_, _ = fmt.Fprintln(log, stop)
		_, _ = fmt.Fprintln(log, "Controlled updater stopped cleanly; durable progress retained.")
		return nil
	}
	if updateErr != nil {
		_, _ = fmt.Fprintln(log, "Controlled updater stopped; durable progress retained.")
	}
	return updateErr
}

func onlyAdministrativeStop(err, expected error) bool {
	if err == expected {
		return true
	}
	if joined, ok := err.(interface{ Unwrap() []error }); ok {
		causes := joined.Unwrap()
		if len(causes) == 0 {
			return false
		}
		for _, cause := range causes {
			if !onlyAdministrativeStop(cause, expected) {
				return false
			}
		}
		return true
	}
	if wrapped := errors.Unwrap(err); wrapped != nil {
		return onlyAdministrativeStop(wrapped, expected)
	}
	return false
}

func finishPromotedMaintenance(ctx context.Context, control osm.UpdateReporter, store interface {
	ProcessStorageGC(context.Context) error
	RefreshStatistics(context.Context) error
}) error {
	// Reopen the final task when retrying maintenance left by an older executor too.
	if err := control.Report(ctx, osm.UpdateProgress{Type: "start", Task: len(osm.UpdateTasks)}); err != nil {
		return err
	}
	for _, maintain := range []func(context.Context) error{store.ProcessStorageGC, store.RefreshStatistics} {
		started := time.Now()
		maintenance, done := context.WithTimeout(ctx, 90*time.Minute)
		err := maintain(maintenance)
		done()
		if err != nil {
			return err
		}
		amount := time.Since(started).Milliseconds()
		if err := control.Report(ctx, osm.UpdateProgress{Type: "elapsed", Task: len(osm.UpdateTasks), ElapsedMilliseconds: &amount}); err != nil {
			return err
		}
	}
	return control.Report(ctx, osm.UpdateProgress{Type: "settled", Task: len(osm.UpdateTasks), Completed: true})
}

func deleteManaged(ctx context.Context, control *managedControl, store osm.PostgreSQLUpdateStore, state managedState, threshold int, log io.Writer) error {
	live, stop := context.WithCancelCause(ctx)
	defer stop(nil)
	stopHeartbeat := startManagedHeartbeat(ctx, control, threshold, false, stop, log)
	defer stopHeartbeat()
	err := managedOutcomeError(live, store.DeleteRegion(live, control.id.String(), state.RegionID, control))
	finish, end := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer end()
	outcome := "succeeded"
	if err != nil {
		outcome = "failed"
	}
	if reportErr := control.Report(finish, osm.UpdateProgress{Type: "finish", Outcome: outcome}); reportErr != nil {
		return errors.Join(err, reportErr)
	}
	return err
}

func discardUncheckpointedCandidate(ctx context.Context, store osm.PostgreSQLUpdateStore, request uuid.UUID, region string) error {
	var generation int64
	err := store.Pool.QueryRow(ctx, `SELECT id FROM osm_catalog.generations g WHERE control_job_id=$1 AND region_id=$2 AND state IN('building','validating','evaluating')
    AND NOT EXISTS(SELECT 1 FROM osm_catalog.generation_stages s WHERE s.generation_id=g.id AND s.stage='osm2pgsql' AND s.state='completed') ORDER BY id DESC LIMIT 1`, request, region).Scan(&generation)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	unlock, err := store.LockUpdater(ctx)
	if err != nil {
		return err
	}
	defer unlock()
	return store.Abort(ctx, generation, region, "Restarting source/import prerequisites after an uncheckpointed execution")
}

func cancelManaged(ctx context.Context, control *managedControl, store osm.PostgreSQLUpdateStore, state managedState) error {
	cleanup, end := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Minute)
	defer end()
	if err := store.VerifyWriterPrimary(cleanup); err != nil {
		return err
	}
	var id int64
	var schema, status string
	var promoted bool
	err := store.Pool.QueryRow(cleanup, `SELECT id,schema_name::text,state,promoted_at IS NOT NULL FROM osm_catalog.generations
        WHERE control_job_id=$1 AND region_id=$2 ORDER BY id DESC LIMIT 1`, control.id, state.RegionID).Scan(&id, &schema, &status, &promoted)
	if errors.Is(err, pgx.ErrNoRows) {
		return control.Report(cleanup, osm.UpdateProgress{Type: "finish", Outcome: "canceled"})
	}
	if err != nil {
		return err
	}
	if status == "active" {
		end()
		cleanup, end = context.WithTimeout(context.WithoutCancel(ctx), 2*time.Hour)
		defer end()
	}
	live, stop := context.WithCancel(cleanup)
	defer stop()
	go func() {
		ticker := time.NewTicker(5 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-live.Done():
				return
			case <-ticker.C:
				heartbeat, done := context.WithTimeout(live, 5*time.Second)
				_ = control.Report(heartbeat, osm.UpdateProgress{Type: "heartbeat"})
				done()
			}
		}
	}()
	if status == "active" {
		if control.candidateCleanup {
			return errors.New("candidate was promoted; serialized maintenance is required")
		}
		unlock, err := store.LockUpdater(cleanup)
		if err != nil {
			return err
		}
		defer unlock()
		err = finishPromotedMaintenance(cleanup, control, store)
		if err != nil {
			return err
		}
		return control.Report(cleanup, osm.UpdateProgress{Type: "finish", Outcome: "succeeded", Promoted: true})
	}
	if schema != fmt.Sprintf("osm_build_%d", id) || !strings.HasPrefix(schema, "osm_build_") {
		return errors.New("candidate identity mismatch")
	}
	if promoted || (status != "building" && status != "validating" && status != "evaluating" && status != "failed") {
		return errors.New("candidate is not cancellable")
	}
	unlock, err := store.LockGeneration(cleanup, id)
	if err != nil {
		return err
	}
	defer unlock()
	// As with the standalone abort, only this generation is fenced and discarded.
	err = store.Abort(cleanup, id, state.RegionID, "Canceled by administrator")
	if err != nil {
		return err
	}
	var gone bool
	if err = store.Pool.QueryRow(cleanup, `SELECT to_regnamespace($1) IS NULL`, schema).Scan(&gone); err != nil || !gone {
		return errors.New("candidate cleanup incomplete")
	}
	return control.Report(cleanup, osm.UpdateProgress{Type: "finish", Outcome: "canceled"})
}
