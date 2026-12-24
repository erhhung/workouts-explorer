package sync_test

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"os"
	"testing"

	apiapp "github.com/erhhung/workouts-explorer/api"
	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestWorkoutDeletionEventsIntegration(t *testing.T) {
	if os.Getenv("API_DATABASE_URL") == "" || os.Getenv("MIGRATION_DATABASE_URL") == "" || os.Getenv("WORKER_DATABASE_URL") == "" {
		t.Skip("dedicated databases required")
	}
	ctx := context.Background()
	open := func(key string) *pgxpool.Pool {
		db, err := pgxpool.New(ctx, os.Getenv(key))
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(db.Close)
		return db
	}
	apiDB, admin, worker := open("API_DATABASE_URL"), open("MIGRATION_DATABASE_URL"), open("WORKER_DATABASE_URL")
	principal, account := apitestutil.InsertSourceTestUser(t, admin)
	fixture := apitestutil.InsertWorkoutReadFixtures(t, admin, worker, account)
	tx := apitestutil.IntegrationAccountTransaction(t, worker, account)
	if _, err := tx.Exec(ctx, `SELECT app.finish_job($1,'read-fixture',$2,'canceled',NULL,NULL)`, fixture.JobID, fixture.ChildLease); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	server := apitestutil.IntegrationServer(t, apiDB, &apitestutil.RecordingSender{})
	handler, err := apiapp.NewHandlerContext(ctx, server.Config, apiDB, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	bearer := apitestutil.InsertTestSession(t, apiDB, principal, "bearer", "")
	foreign, _ := apitestutil.InsertSourceTestUser(t, admin)
	foreignBearer := apitestutil.InsertTestSession(t, apiDB, foreign, "bearer", "")
	read := func(job uuid.UUID, kind string) generated.JobEventList {
		t.Helper()
		path := "/api/jobs/" + apicore.CompactUUID(job) + "/" + kind + "?page=1&pageSize=25"
		response := apitestutil.RouteJobRequest(handler, http.MethodGet, path, "", bearer, "", false)
		var result generated.JobEventList
		if err := json.Unmarshal(response.Recorder.Body.Bytes(), &result); err != nil || response.Recorder.Code != 200 {
			t.Fatal(response.Recorder.Code, response.Recorder.Body.String(), err)
		}
		foreignResult := apitestutil.RouteJobRequest(handler, http.MethodGet, path, "", foreignBearer, "", false)
		if foreignResult.Recorder.Code != 404 {
			t.Fatal("foreign artifact read", foreignResult.Recorder.Code)
		}
		return result
	}
	assertMessage := func(job uuid.UUID, code, want string) {
		t.Helper()
		events := read(job, "events")
		matches := 0
		for _, event := range events.Items {
			if event.Code == code {
				matches++
				if event.Message != want {
					t.Fatal(event.Message, want)
				}
			}
		}
		if matches != 1 {
			t.Fatal("event count", code, matches)
		}
	}
	enqueue := func(single bool) uuid.UUID {
		t.Helper()
		tx := apitestutil.IntegrationAccountTransaction(t, admin, account)
		defer tx.Rollback(ctx)
		var job uuid.UUID
		var reused bool
		var count int
		var err error
		if single {
			err = tx.QueryRow(ctx, `SELECT job_id,reused,target_count FROM app.enqueue_workout_deletion($1,$2)`, fixture.Workouts[0], principal).Scan(&job, &reused, &count)
		} else {
			err = tx.QueryRow(ctx, `SELECT job_id,reused,target_count FROM app.enqueue_workout_range_deletion('2026-03-08','2026-03-09',$1)`, principal).Scan(&job, &reused, &count)
		}
		if err != nil {
			t.Fatal(err)
		}
		if err := tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
		return job
	}
	claim := func(job uuid.UUID) uuid.UUID {
		t.Helper()
		lease := uuid.New()
		var id, owner uuid.UUID
		var kind string
		if err := worker.QueryRow(ctx, `SELECT job_id,account_id,kind FROM app.claim_next_workout_deletion('events-test',$1,interval '2 minutes',34)`, lease).Scan(&id, &owner, &kind); err != nil || id != job {
			t.Fatal(id, err)
		}
		return lease
	}
	purge := func(job, lease uuid.UUID, commit bool) {
		t.Helper()
		tx := apitestutil.IntegrationAccountTransaction(t, worker, account)
		defer tx.Rollback(ctx)
		var fenced, changed, total int
		if err := tx.QueryRow(ctx, `SELECT count(*)FROM app.fence_workout_deletion($1,'events-test',$2)`, job, lease).Scan(&fenced); err != nil {
			t.Fatal(err)
		}
		if err := tx.QueryRow(ctx, `SELECT targets_completed,total_completed FROM app.purge_workout_deletion($1,'events-test',$2,10)`, job, lease).Scan(&changed, &total); err != nil {
			t.Fatal(err)
		}
		if commit {
			if err := tx.Commit(ctx); err != nil {
				t.Fatal(err)
			}
		}
	}
	finish := func(job, lease uuid.UUID) {
		t.Helper()
		tx := apitestutil.IntegrationAccountTransaction(t, worker, account)
		defer tx.Rollback(ctx)
		if _, err := tx.Exec(ctx, `SELECT app.reconcile_account_workout_timezones($1,$2,'events-test',$3)`, account, job, lease); err != nil {
			t.Fatal(err)
		}
		var done bool
		if err := tx.QueryRow(ctx, `SELECT app.finish_job($1,'events-test',$2,'succeeded',NULL,NULL)`, job, lease).Scan(&done); err != nil || !done {
			t.Fatal(err)
		}
		if err := tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
	}
	single := enqueue(true)
	assertMessage(single, "workout-deletion-requested", "Requested deletion of Running (Mar 7, 2026).")
	singleLease := claim(single)
	assertMessage(single, "workout-deletion-started", "Deleting Running (Mar 7, 2026).")
	purge(single, singleLease, false)
	if logs := read(single, "logs"); len(logs.Items) != 0 {
		t.Fatal("rolled-back batch retained log", logs)
	}
	purge(single, singleLease, true)
	finish(single, singleLease)
	assertMessage(single, "workout-deletion-summary", "Deleted Running (Mar 7, 2026).")
	if events := read(single, "events"); len(events.Items) != 3 {
		t.Fatal("unexpected per-workout events", events)
	}
	if logs := read(single, "logs"); len(logs.Items) != 1 || logs.Items[0].Code != "workout-deletion-batch" {
		t.Fatal("batch receipt", logs)
	}
	ranged := enqueue(false)
	rangeLease := claim(ranged)
	assertMessage(ranged, "workout-deletion-started", "Deleting 2 workouts between Mar 8, 2026 and Mar 9, 2026.")
	for _, event := range read(ranged, "events").Items {
		if event.Code == "workout-deletion-summary" {
			t.Fatal("range reported completion before purge")
		}
	}
	purge(ranged, rangeLease, true)
	finish(ranged, rangeLease)
	assertMessage(ranged, "workout-deletion-summary", "Deleted 2 workouts between Mar 8, 2026 and Mar 9, 2026.")
	if events := read(ranged, "events"); len(events.Items) != 3 {
		t.Fatal("range emitted per-workout events", events)
	}
	if logs := read(ranged, "logs"); len(logs.Items) != 1 {
		t.Fatal("range logged per workout instead of batch", logs)
	}
	tx = apitestutil.IntegrationAccountTransaction(t, admin, account)
	for index := 0; index < 2; index++ {
		for _, phase := range []string{"scope", "outcome"} {
			if _, err := tx.Exec(ctx, `SELECT app.record_workout_deletion_job_event($1,$2)`, ranged, phase); err != nil {
				t.Fatal(err)
			}
		}
	}
	_ = tx.Rollback(ctx)
	// Legacy progress without dated batch receipts must not invent a through-date.
	legacy := uuid.New()
	tx = apitestutil.IntegrationAccountTransaction(t, admin, account)
	if _, err := tx.Exec(ctx, `INSERT INTO app.jobs(id,account_id,kind,priority,parameters,progress_current,progress_total)VALUES($1,$2,'workout-deletion',100,'{"targetType":"range","startDate":"2023-01-01","endDate":"2023-04-30"}',40,54)`, legacy, account); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `SELECT set_config('app.job_transition','cancel',true)`); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `UPDATE app.jobs SET status='canceled',terminal_at=clock_timestamp()WHERE id=$1`, legacy); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	assertMessage(legacy, "workout-deletion-summary", "Deletion canceled after 40 workouts.")
	tx = apitestutil.IntegrationAccountTransaction(t, admin, account)
	if _, err := tx.Exec(ctx, `DELETE FROM app.jobs WHERE id=$1`, legacy); err != nil {
		t.Fatal(err)
	}
	var retained int
	if err := tx.QueryRow(ctx, `SELECT count(*)FROM app.job_events WHERE job_id=$1`, legacy).Scan(&retained); err != nil || retained != 0 {
		t.Fatal("job event history outlived job", retained, err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	// Validators reject extra private identifiers and invalid dates; unrelated codes stay unchanged.
	tx = apitestutil.IntegrationAccountTransaction(t, admin, account)
	defer tx.Rollback(ctx)
	var valid bool
	for _, value := range []string{`{"count":10,"current":10,"total":54,"throughDate":"2023-02-30"}`, `{"count":10,"current":10,"total":54,"throughDate":"2023-04-18","workoutId":"private"}`} {
		if err := tx.QueryRow(ctx, `SELECT app.valid_workout_deletion_batch_fields($1::jsonb)`, value).Scan(&valid); err != nil || valid {
			t.Fatal("unsafe receipt accepted", valid, err)
		}
	}
	if err := tx.QueryRow(ctx, `SELECT app.valid_job_safe_fields('{"throughDate":"2023-04-18"}')`).Scan(&valid); err != nil || valid {
		t.Fatal("general safe fields widened", valid, err)
	}
}
