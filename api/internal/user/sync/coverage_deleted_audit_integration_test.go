package sync_test

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"strings"
	"sync/atomic"
	"testing"

	apiapp "github.com/erhhung/workouts-explorer/api"
	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/erhhung/workouts-explorer/api/migrations"
	workerapp "github.com/erhhung/workouts-explorer/worker"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestCoverageDeletedWorkoutAuditIntegration(t *testing.T) {
	ctx := context.Background()
	if os.Getenv("API_DATABASE_URL") == "" || os.Getenv("MIGRATION_DATABASE_URL") == "" || os.Getenv("WORKER_DATABASE_URL") == "" {
		t.Skip("dedicated databases required")
	}
	open := func(key string) *pgxpool.Pool {
		pool, err := pgxpool.New(ctx, os.Getenv(key))
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(pool.Close)
		return pool
	}
	apiDB, admin, worker := open("API_DATABASE_URL"), open("MIGRATION_DATABASE_URL"), open("WORKER_DATABASE_URL")
	principal, account := apitestutil.InsertSourceTestUser(t, admin)
	f := apitestutil.InsertWorkoutReadFixtures(t, admin, worker, account)
	parent := uuid.New()
	children := []uuid.UUID{uuid.New(), uuid.New()}
	tx := apitestutil.IntegrationAccountTransaction(t, admin, account)
	exec := func(query string, args ...any) {
		if _, err := tx.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`INSERT INTO app.jobs(id,account_id,kind,priority,created_at)VALUES($1,$2,'coverage-update',20,clock_timestamp()-interval '2 hours')`, parent, account)
	exec(`INSERT INTO app.coverage_job_contexts(job_id,account_id,region_id,target_osm_generation,target_work_revision,rules_version,sampling_version,path_policy_version,minimum_traversal_meters,matcher_contract_version,parent_batch_size)VALUES($1,$2,'geofabrik:test',1,1,'coverage-experimental-v1','coverage-sampling-experimental-v1','coverage-path-policy-experimental-v82',5,'coverage-production-v1',25)`, parent, account)
	for i, child := range children {
		exec(`INSERT INTO app.jobs(id,parent_job_id,account_id,kind,priority,created_at)VALUES($1,$2,$3,'coverage-update-route',20,clock_timestamp()-interval '2 hours')`, child, parent, account)
		exec(`INSERT INTO app.coverage_route_job_contexts(job_id,account_id,workout_id,route_input_revision,route_input_sha256,target_generations,result_outcome)VALUES($1,$2,$3,1,$4,'[{"regionId":"geofabrik:test","generation":1}]','applied')`, child, account, f.Workouts[i], make([]byte, 32))
		label := "Running (Mar 7, 2026): Coverage matching started."
		if i == 1 {
			label = "Cycling (Mar 8, 2026): Coverage matching started."
		}
		exec(`INSERT INTO app.job_logs(account_id,job_id,severity,code,redacted_message)VALUES($1,$2,'info','coverage-route-started',$3)`, account, child, label)
	}
	exec(`INSERT INTO app.coverage_job_progress(job_id,account_id,routes_total)VALUES($1,$2,2)`, parent, account)
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	for _, child := range children {
		work, err := worker.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := work.Exec(ctx, `SELECT set_config('app.account_id',$1,true)`, account.String()); err != nil {
			t.Fatal(err)
		}
		lease := uuid.New()
		var claimed bool
		if err := work.QueryRow(ctx, `SELECT app.claim_job($1,'audit-coverage',$2,interval '2 minutes')`, child, lease).Scan(&claimed); err != nil || !claimed {
			t.Fatal("coverage audit fixture claim", claimed, err)
		}
		if _, err := work.Exec(ctx, `SELECT app.finish_job($1,'audit-coverage',$2,'succeeded',NULL,NULL)`, child, lease); err != nil {
			t.Fatal(err)
		}
		if err := work.Commit(ctx); err != nil {
			t.Fatal(err)
		}
	}
	work, err := worker.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := work.Exec(ctx, `SELECT set_config('app.account_id',$1,true)`, account.String()); err != nil {
		t.Fatal(err)
	}
	if _, err := work.Exec(ctx, `SELECT app.finish_job($1,'read-fixture',$2,'canceled',NULL,NULL)`, f.JobID, f.ChildLease); err != nil {
		t.Fatal(err)
	}
	if err := work.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	server := apitestutil.IntegrationServer(t, apiDB, &apitestutil.RecordingSender{})
	handler, err := apiapp.NewHandlerContext(ctx, server.Config, apiDB, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	bearer := apitestutil.InsertTestSession(t, apiDB, principal, "bearer", "")
	read := func(id uuid.UUID, token string) (generated.JobDetail, int) {
		call := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+apicore.CompactUUID(id), "", token, "", false)
		var detail generated.JobDetail
		if call.Recorder.Code == 200 {
			if err := json.Unmarshal(call.Recorder.Body.Bytes(), &detail); err != nil {
				t.Fatal(err)
			}
			apitestutil.ValidateRecordedResponse(t, http.MethodGet, "/api/jobs/"+apicore.CompactUUID(id), call.Recorder)
		}
		return detail, call.Recorder.Code
	}
	before, status := read(children[0], bearer)
	if status != 200 || before.CoverageRoute == nil || before.CoverageDeletedWorkout != nil {
		t.Fatal("live route descriptor", status, before)
	}
	tx = apitestutil.IntegrationAccountTransaction(t, admin, account)
	var deletion uuid.UUID
	var reused bool
	var count int
	if err := tx.QueryRow(ctx, `SELECT job_id,reused,target_count FROM app.enqueue_workout_range_deletion('2026-03-07','2026-03-08',$1)`, principal).Scan(&deletion, &reused, &count); err != nil || count != 2 {
		t.Fatal(err, count)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	pending, status := read(children[0], bearer)
	if status != 200 || pending.CoverageRoute != nil || pending.CoverageDeletedWorkout == nil {
		t.Fatal("logical deletion exposed live route", status, pending)
	}
	lease := uuid.New()
	var claimed, claimedAccount uuid.UUID
	var kind string
	if err := worker.QueryRow(ctx, `SELECT job_id,account_id,kind FROM app.claim_next_workout_deletion('audit-test',$1,interval '2 minutes',34)`, lease).Scan(&claimed, &claimedAccount, &kind); err != nil || claimed != deletion {
		t.Fatal("deletion claim", claimed, err)
	}
	batch := func(commit bool) int {
		tx, err := worker.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer tx.Rollback(ctx)
		if _, err := tx.Exec(ctx, `SELECT set_config('app.account_id',$1,true)`, account.String()); err != nil {
			t.Fatal(err)
		}
		var fenced, changed, total int
		if err := tx.QueryRow(ctx, `SELECT count(*)FROM app.fence_workout_deletion($1,'audit-test',$2)`, deletion, lease).Scan(&fenced); err != nil || fenced != 2 {
			t.Fatal("fence", fenced, err)
		}
		if err := tx.QueryRow(ctx, `SELECT targets_completed,total_completed FROM app.purge_workout_deletion($1,'audit-test',$2,1)`, deletion, lease).Scan(&changed, &total); err != nil || changed != 1 {
			t.Fatal("bounded purge", changed, total, err)
		}
		if commit {
			if err := tx.Commit(ctx); err != nil {
				t.Fatal(err)
			}
		}
		return total
	}
	if batch(true) != 1 || batch(false) != 2 {
		t.Fatal("batch progression")
	}
	tx = apitestutil.IntegrationAccountTransaction(t, admin, account)
	var durable int
	if err := tx.QueryRow(ctx, `SELECT count(*)FROM app.workout_deletion_targets WHERE current_job_id=$1 AND state='completed'`, deletion).Scan(&durable); err != nil || durable != 1 {
		t.Fatal("rolled-back batch advanced targets", durable, err)
	}
	_ = tx.Rollback(ctx)
	heartbeat, err := worker.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := heartbeat.Exec(ctx, `SELECT set_config('app.account_id',$1,true)`, account.String()); err != nil {
		t.Fatal(err)
	}
	var alive bool
	if err := heartbeat.QueryRow(ctx, `SELECT app.heartbeat_job($1,'audit-test',$2,interval '2 minutes')`, deletion, lease).Scan(&alive); err != nil || !alive {
		t.Fatal("lease could not renew between batches", alive, err)
	}
	if err := heartbeat.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if batch(true) != 2 {
		t.Fatal("pending-only resume")
	}
	tx, err = worker.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `SELECT set_config('app.account_id',$1,true)`, account.String()); err != nil {
		t.Fatal(err)
	}
	var reconciled int
	if err := tx.QueryRow(ctx, `SELECT app.reconcile_account_workout_timezones($1,$2,'audit-test',$3)`, account, deletion, lease).Scan(&reconciled); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `SELECT app.finish_job($1,'audit-test',$2,'succeeded',NULL,NULL)`, deletion, lease); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	for i, child := range children {
		detail, status := read(child, bearer)
		want := fmt.Sprintf("2026-03-0%d", 7+i)
		if status != 200 || detail.Status != "succeeded" || detail.CoverageRoute != nil || detail.CoverageDeletedWorkout == nil || detail.CoverageDeletedWorkout.LocalStartDate.Format("2006-01-02") != want {
			t.Fatal("purged audit descriptor", status, detail)
		}
	}
	foreignPrincipal, _ := apitestutil.InsertSourceTestUser(t, admin)
	foreign := apitestutil.InsertTestSession(t, apiDB, foreignPrincipal, "bearer", "")
	if _, status := read(children[0], foreign); status != 404 {
		t.Fatal("foreign audit leaked", status)
	}
	tx = apitestutil.IntegrationAccountTransaction(t, admin, account)
	var fields []byte
	if err := tx.QueryRow(ctx, `SELECT fields FROM app.job_events WHERE job_id=$1 AND code='coverage-workout-deleted'`, children[0]).Scan(&fields); err != nil {
		t.Fatal(err)
	}
	var metadata map[string]any
	if json.Unmarshal(fields, &metadata) != nil || len(metadata) != 2 || metadata["workoutType"] == nil || metadata["localStartDate"] == nil {
		t.Fatal("excess retained workout data", string(fields))
	}
	legacyParent, legacy, unknown := uuid.New(), uuid.New(), uuid.New()
	if _, err := tx.Exec(ctx, `INSERT INTO app.jobs(id,account_id,kind,priority,created_at)VALUES($1,$2,'coverage-update',20,clock_timestamp()-interval '2 hours');`, legacyParent, account); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `INSERT INTO app.coverage_job_progress(job_id,account_id,routes_total)VALUES($1,$2,2)`, legacyParent, account); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `INSERT INTO app.jobs(id,parent_job_id,account_id,kind,priority,created_at)SELECT id,$2,$3,'coverage-update-route',20,clock_timestamp()-interval '2 hours'FROM unnest($1::uuid[])id`, []uuid.UUID{legacy, unknown}, legacyParent, account); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `INSERT INTO app.job_logs(account_id,job_id,severity,code,redacted_message)VALUES($1,$2,'info','coverage-route-started','Running (Mar 7, 2026): Coverage matching started.'),($1,$3,'info','coverage-route-started','Unrecognized old label')`, account, legacy, unknown); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `SELECT set_config('app.job_transition','cancel',true)`); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `UPDATE app.jobs SET status='canceled',terminal_at=clock_timestamp()WHERE id=ANY($1)`, []uuid.UUID{legacy, unknown}); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	canonical, err := migrations.Files.ReadFile("015_coverage_route_jobs.sql")
	if err != nil {
		t.Fatal(err)
	}
	backfill := "DO $backfill$" + strings.Split(strings.Split(string(canonical), "DO $backfill$")[1], "$backfill$;")[0] + "$backfill$;"
	restore, err := admin.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := restore.Exec(ctx, `SET LOCAL ROLE workouts_security_owner`); err != nil {
		t.Fatal(err)
	}
	if _, err := restore.Exec(ctx, backfill); err != nil {
		t.Fatal("guarded legacy restoration", err)
	}
	if err := restore.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	restored, status := read(legacy, bearer)
	if status != 200 || restored.CoverageDeletedWorkout == nil {
		debug := apitestutil.IntegrationAccountTransaction(t, admin, account)
		defer debug.Rollback(ctx)
		var reason []byte
		_ = debug.QueryRow(ctx, `SELECT jsonb_build_object('deletion',(SELECT jsonb_build_object('status',status,'parameters',parameters,'created',created_at)FROM app.jobs WHERE id=$1),'legacy',(SELECT jsonb_build_object('status',status,'created',created_at)FROM app.jobs WHERE id=$2),'log',(SELECT redacted_message FROM app.job_logs WHERE job_id=$2 LIMIT 1),'targets',(SELECT count(*)FROM app.workout_deletion_targets WHERE root_job_id=$1 AND state='completed'),'date',to_char(to_date('Mar 7, 2026','Mon DD, YYYY'),'Mon FMDD, YYYY'))`, deletion, legacy).Scan(&reason)
		t.Fatal("historical label not restored", status, string(reason))
	}
	missing, status := read(unknown, bearer)
	if status != 200 || missing.CoverageDeletedWorkout != nil {
		t.Fatal("unknown legacy metadata was invented", status, missing)
	}
	tx = apitestutil.IntegrationAccountTransaction(t, admin, account)
	if _, err := tx.Exec(ctx, `DELETE FROM app.jobs WHERE id=ANY($1)`, append(append([]uuid.UUID{}, children...), legacy, unknown)); err != nil {
		t.Fatal("child job deletion cascade", err)
	}
	if _, err := tx.Exec(ctx, `DELETE FROM app.jobs WHERE id=ANY($1)`, []uuid.UUID{parent, legacyParent}); err != nil {
		t.Fatal("job deletion cascade", err)
	}
	if err := tx.QueryRow(ctx, `SELECT count(*)FROM app.job_events WHERE job_id=ANY($1)`, append(append([]uuid.UUID{}, children...), legacy, unknown)).Scan(&durable); err != nil || durable != 0 {
		t.Fatal("audit outlived its job", durable, err)
	}
	if err := tx.QueryRow(ctx, `SELECT count(*)FROM app.job_logs WHERE job_id=ANY($1)`, append(append([]uuid.UUID{}, children...), legacy, unknown)).Scan(&durable); err != nil || durable != 0 {
		t.Fatal("logs outlived their job", durable, err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	t.Run("normal worker commits bounded batches and renews between them", func(t *testing.T) {
		requester, owner := apitestutil.InsertSourceTestUser(t, admin)
		fixture := apitestutil.InsertWorkoutReadFixtures(t, admin, worker, owner)
		for i := 0; i < 18; i++ {
			apitestutil.InsertConcurrentWorkout(t, worker, owner, fixture)
		}
		work, err := worker.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := work.Exec(ctx, `SELECT set_config('app.account_id',$1,true)`, owner.String()); err != nil {
			t.Fatal(err)
		}
		if _, err := work.Exec(ctx, `SELECT app.finish_job($1,'read-fixture',$2,'canceled',NULL,NULL)`, fixture.JobID, fixture.ChildLease); err != nil {
			t.Fatal(err)
		}
		if err := work.Commit(ctx); err != nil {
			t.Fatal(err)
		}
		setup := apitestutil.IntegrationAccountTransaction(t, admin, owner)
		var job uuid.UUID
		var reused bool
		var total int
		if err := setup.QueryRow(ctx, `SELECT job_id,reused,target_count FROM app.enqueue_workout_range_deletion('2026-03-07','2026-03-09',$1)`, requester).Scan(&job, &reused, &total); err != nil || total != 21 {
			t.Fatal("worker deletion targets", total, err)
		}
		if err := setup.Commit(ctx); err != nil {
			t.Fatal(err)
		}
		var purges, renewals atomic.Int32
		configuration := worker.Config()
		configuration.ConnConfig.Tracer = apitestutil.MapCoverageQueryHook(func(_ context.Context, query pgx.TraceQueryStartData) {
			if strings.Contains(query.SQL, "FROM app.purge_workout_deletion($1,$2,$3,$4)") {
				purges.Add(1)
			}
			if strings.Contains(query.SQL, "app.heartbeat_job(") {
				renewals.Add(1)
			}
		})
		traced, err := pgxpool.NewWithConfig(ctx, configuration)
		if err != nil {
			t.Fatal(err)
		}
		defer traced.Close()
		runner := workerapp.NewRunner(traced, slog.New(slog.NewTextHandler(io.Discard, nil)), nil, nil)
		worked, err := runner.RunOnce(ctx)
		if err != nil || !worked {
			t.Fatal("normal deletion runner", worked, err)
		}
		setup = apitestutil.IntegrationAccountTransaction(t, admin, owner)
		defer setup.Rollback(ctx)
		var status string
		var completed int
		if err := setup.QueryRow(ctx, `SELECT status,progress_current FROM app.jobs WHERE id=$1`, job).Scan(&status, &completed); err != nil || status != "succeeded" || completed != 21 {
			t.Fatal("bounded worker completion", status, completed, err)
		}
		if purges.Load() != 3 || renewals.Load() < 4 {
			t.Fatal("worker skipped batch/lease boundaries", purges.Load(), renewals.Load())
		}
	})
}
