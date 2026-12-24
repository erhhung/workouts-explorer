package sync_test

import (
	"context"
	"encoding/json"
	"fmt"
	apiapp "github.com/erhhung/workouts-explorer/api"
	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"io"
	"log/slog"
	"net/http"
	"os"
	"testing"
	"time"
)

func TestWorkoutDeletionCancellationIntegration(t *testing.T) {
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
	f := apitestutil.InsertWorkoutReadFixtures(t, admin, worker, account)
	tx := apitestutil.IntegrationAccountTransaction(t, worker, account)
	if _, err := tx.Exec(ctx, `SELECT app.finish_job($1,'read-fixture',$2,'canceled',NULL,NULL)`, f.JobID, f.ChildLease); err != nil {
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
	tx = apitestutil.IntegrationAccountTransaction(t, admin, account)
	var job uuid.UUID
	var reused bool
	var count int
	if err := tx.QueryRow(ctx, `SELECT job_id,reused,target_count FROM app.enqueue_workout_range_deletion('2026-03-07','2026-03-08',$1)`, principal).Scan(&job, &reused, &count); err != nil || count != 2 {
		t.Fatal(count, err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	path := "/api/jobs/" + apicore.CompactUUID(job) + "/cancellation"
	foreign, _ := apitestutil.InsertSourceTestUser(t, admin)
	foreignSession := apitestutil.InsertTestSession(t, apiDB, foreign, "bearer", "")
	call := apitestutil.RouteJobRequest(handler, http.MethodPost, path, `{}`, foreignSession, "", false)
	if call.Recorder.Code != 404 {
		t.Fatal("foreign cancellation", call.Recorder.Code)
	}
	call = apitestutil.RouteJobRequest(handler, http.MethodPost, path, `{}`, bearer, "", false)
	if call.Recorder.Code != 409 {
		t.Fatal("queued cancellation", call.Recorder.Code)
	}
	lease := uuid.New()
	var claimed, claimedAccount uuid.UUID
	var kind string
	if err := worker.QueryRow(ctx, `SELECT job_id,account_id,kind FROM app.claim_next_workout_deletion('cancel-test',$1,interval '2 minutes',34)`, lease).Scan(&claimed, &claimedAccount, &kind); err != nil || claimed != job {
		t.Fatal(claimed, err)
	}
	// A disconnected API process cannot leave the job paused indefinitely.
	expired := uuid.New()
	tx = apitestutil.IntegrationAccountTransaction(t, apiDB, account)
	var requested bool
	if err := tx.QueryRow(ctx, `SELECT app.request_owned_workout_deletion_cancellation($1,$2,$3)`, job, principal, expired).Scan(&requested); err != nil || !requested {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	tx = apitestutil.IntegrationAccountTransaction(t, admin, account)
	if _, err := tx.Exec(ctx, `UPDATE app.workout_deletion_cancellations SET expires_at=clock_timestamp()-interval '1 second'WHERE request_token=$1`, expired); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	var reaped int
	if err := worker.QueryRow(ctx, `SELECT app.reconcile_workout_deletion_cancellations()`).Scan(&reaped); err != nil || reaped != 1 {
		t.Fatal("interrupted intent did not expire", reaped, err)
	}
	// Inject a failure after marker updates; neither restoration nor intent may survive it.
	failSQL := fmt.Sprintf(`CREATE FUNCTION app.test_cancel_restore_failure()RETURNS trigger LANGUAGE plpgsql AS $f$BEGIN IF NEW.account_id='%s'::uuid AND OLD.deletion_target_id IS NOT NULL AND NEW.deletion_target_id IS NULL THEN RAISE EXCEPTION 'injected restoration failure';END IF;RETURN NEW;END;$f$;CREATE TRIGGER test_cancel_restore_failure AFTER UPDATE ON app.workouts FOR EACH ROW EXECUTE FUNCTION app.test_cancel_restore_failure();`, account)
	if _, err := admin.Exec(ctx, failSQL); err != nil {
		t.Fatal(err)
	}
	call = apitestutil.RouteJobRequest(handler, http.MethodPost, path, `{}`, bearer, "", false)
	if call.Recorder.Code != 503 {
		t.Fatal("injected failure status", call.Recorder.Code, call.Recorder.Body.String())
	}
	if _, err := admin.Exec(ctx, `DROP TRIGGER test_cancel_restore_failure ON app.workouts;DROP FUNCTION app.test_cancel_restore_failure()`); err != nil {
		t.Fatal(err)
	}
	tx = apitestutil.IntegrationAccountTransaction(t, admin, account)
	var pending, intents int
	if err := tx.QueryRow(ctx, `SELECT count(*)FROM app.workouts WHERE id=ANY($1)AND deletion_target_id IS NOT NULL`, f.Workouts[:2]).Scan(&pending); err != nil || pending != 2 {
		t.Fatal("failed restoration changed markers", pending, err)
	}
	if err := tx.QueryRow(ctx, `SELECT count(*)FROM app.workout_deletion_cancellations WHERE job_id=$1`, job).Scan(&intents); err != nil || intents != 0 {
		t.Fatal("failed cancellation retained intent", intents, err)
	}
	_ = tx.Rollback(ctx)
	// A real in-flight batch must commit while synchronous cancellation waits at its boundary.
	batch := apitestutil.IntegrationAccountTransaction(t, worker, account)
	defer batch.Rollback(ctx)
	var fenced, changed, total int
	if err := batch.QueryRow(ctx, `SELECT count(*)FROM app.fence_workout_deletion($1,'cancel-test',$2)`, job, lease).Scan(&fenced); err != nil || fenced != 2 {
		t.Fatal(fenced, err)
	}
	if err := batch.QueryRow(ctx, `SELECT targets_completed,total_completed FROM app.purge_workout_deletion($1,'cancel-test',$2,1)`, job, lease).Scan(&changed, &total); err != nil || changed != 1 {
		t.Fatal(changed, err)
	}
	type response struct {
		status int
		body   []byte
	}
	done := make(chan response, 1)
	go func() {
		result := apitestutil.RouteJobRequest(handler, http.MethodPost, path, `{}`, bearer, "", false)
		done <- response{result.Recorder.Code, result.Recorder.Body.Bytes()}
	}()
	deadline := time.Now().Add(5 * time.Second)
	for {
		check := apitestutil.IntegrationAccountTransaction(t, apiDB, account)
		var requested bool
		err := check.QueryRow(ctx, `SELECT app.read_owned_workout_deletion_cancellation($1)IS NOT NULL`, job).Scan(&requested)
		_ = check.Rollback(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if requested {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("intent blocked behind in-flight batch")
		}
		time.Sleep(10 * time.Millisecond)
	}
	select {
	case result := <-done:
		t.Fatal("cancellation returned before batch committed", result.status)
	default:
	}
	if err := batch.Commit(ctx); err != nil {
		t.Fatal("in-flight batch was interrupted", err)
	}
	var result response
	select {
	case result = <-done:
	case <-time.After(10 * time.Second):
		t.Fatal("cancellation did not finish after boundary")
	}
	var detail generated.JobDetail
	if err := json.Unmarshal(result.body, &detail); err != nil || result.status != 200 || detail.Status != "canceled" || detail.Progress.Current != 1 || detail.Progress.Total != 2 {
		t.Fatal("canceled result", result.status, string(result.body), err)
	}
	tx = apitestutil.IntegrationAccountTransaction(t, admin, account)
	if err := tx.QueryRow(ctx, `SELECT count(*)FROM app.workouts WHERE id=ANY($1)AND deletion_target_id IS NULL AND deletion_requested_at IS NULL`, f.Workouts[:2]).Scan(&count); err != nil || count != 1 {
		t.Fatal("unpurged workout not restored", count, err)
	}
	if err := tx.QueryRow(ctx, `SELECT count(*)FROM app.workout_deletion_targets WHERE current_job_id=$1 AND state='pending'`, job).Scan(&pending); err != nil || pending != 0 {
		t.Fatal("pending suppression survived", pending, err)
	}
	if err := tx.QueryRow(ctx, `SELECT count(*)FROM app.workout_deletion_targets WHERE current_job_id=$1 AND state='completed'`, job).Scan(&count); err != nil || count != 1 {
		t.Fatal("completed tombstone removed", count, err)
	}
	var restored uuid.UUID
	if err := tx.QueryRow(ctx, `SELECT id FROM app.workouts WHERE id=ANY($1)AND deletion_requested_at IS NULL`, f.Workouts[:2]).Scan(&restored); err != nil {
		t.Fatal(err)
	}
	_ = tx.Rollback(ctx)
	tx = apitestutil.IntegrationAccountTransaction(t, worker, account)
	var suppressed bool
	if err := tx.QueryRow(ctx, `SELECT app.workout_deletion_suppressed(source_id,provider_id,fallback_fingerprint_version,fallback_sha256)FROM app.workouts WHERE id=$1`, restored).Scan(&suppressed); err != nil || suppressed {
		t.Fatal("restored identity still suppressed", suppressed, err)
	}
	_ = tx.Rollback(ctx)
	call = apitestutil.RouteJobRequest(handler, http.MethodPost, path, `{}`, bearer, "", false)
	if call.Recorder.Code != 200 {
		t.Fatal("repeat cancellation", call.Recorder.Code)
	}
	tx = apitestutil.IntegrationAccountTransaction(t, admin, account)
	if err := tx.QueryRow(ctx, `SELECT job_id,reused,target_count FROM app.enqueue_workout_deletion($1,$2)`, restored, principal).Scan(&job, &reused, &count); err != nil || count != 1 {
		t.Fatal("restored workout could not be deleted later", count, err)
	}
	_ = tx.Rollback(ctx)
}

func TestWorkoutDeletionOldestFirstIntegration(t *testing.T) {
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
	// Both import order and captured target IDs put the newest workout first.
	dates := []string{"2026-04-03T08:00:00Z", "2026-04-02T08:00:00Z", "2026-04-01T12:00:00Z", "2026-04-01T08:00:00Z", "2026-04-01T08:00:00Z"}
	workouts := make([]uuid.UUID, len(dates))
	tx := apitestutil.IntegrationAccountTransaction(t, worker, account)
	var fencedSource uuid.UUID
	if err := tx.QueryRow(ctx, `SELECT source_id FROM app.fence_ingest_job($1,'read-fixture',$2,34)`, fixture.JobID, fixture.ChildLease).Scan(&fencedSource); err != nil {
		t.Fatal(err)
	}
	for index, date := range dates {
		workouts[index] = uuid.MustParse(fmt.Sprintf("10000000-0000-4000-8000-%012d", index+1))
		_, err := tx.Exec(ctx, `INSERT INTO app.workouts(id,account_id,source_id,source_file_id,workout_type_id,provider_id,content_sha256,provider_label,started_at,ended_at,start_offset_minutes,end_offset_minutes,local_start_date,provider_duration,created_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,'Running',$8::timestamptz,$8::timestamptz+interval '1 minute',0,0,($8::timestamptz AT TIME ZONE 'UTC')::date,60,'2026-05-01T00:00:00Z'::timestamptz+$9::integer*interval '1 second')`, workouts[index], account, fixture.SourceID, fixture.FileID, fixture.RunningID, "oldest-first-"+workouts[index].String(), fixture.Hash[:], date, index)
		if err != nil {
			t.Fatal(err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	tx = apitestutil.IntegrationAccountTransaction(t, worker, account)
	if _, err := tx.Exec(ctx, `SELECT app.finish_job($1,'read-fixture',$2,'canceled',NULL,NULL)`, fixture.JobID, fixture.ChildLease); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	tx = apitestutil.IntegrationAccountTransaction(t, admin, account)
	job := uuid.New()
	if _, err := tx.Exec(ctx, `INSERT INTO app.jobs(id,account_id,kind,priority,parameters,progress_total)VALUES($1,$2,'workout-deletion',100,'{"targetType":"range","startDate":"2026-04-01","endDate":"2026-04-03"}',5)`, job, account); err != nil {
		t.Fatal(err)
	}
	for index, workout := range workouts {
		target := uuid.MustParse(fmt.Sprintf("20000000-0000-4000-8000-%012d", index+1))
		if _, err := tx.Exec(ctx, `INSERT INTO app.workout_deletion_targets(id,account_id,workout_id,source_id,provider_id,root_job_id,current_job_id,requested_by)
        SELECT $1,account_id,id,source_id,provider_id,$3,$3,$4 FROM app.workouts WHERE id=$2`, target, workout, job, principal); err != nil {
			t.Fatal(err)
		}
		if _, err := tx.Exec(ctx, `UPDATE app.workouts SET deletion_requested_at=clock_timestamp(),deletion_target_id=$1 WHERE id=$2`, target, workout); err != nil {
			t.Fatal(err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	lease := uuid.New()
	var claimed, owner uuid.UUID
	var kind string
	if err := worker.QueryRow(ctx, `SELECT job_id,account_id,kind FROM app.claim_next_workout_deletion('oldest-first',$1,interval '2 minutes',34)`, lease).Scan(&claimed, &owner, &kind); err != nil || claimed != job {
		t.Fatal(claimed, err)
	}
	// Same-day start times and then stable IDs determine which old workouts leave first.
	for index, wanted := range []uuid.UUID{workouts[3], workouts[4], workouts[2]} {
		tx = apitestutil.IntegrationAccountTransaction(t, worker, account)
		var fenced, changed, total int
		if err := tx.QueryRow(ctx, `SELECT count(*)FROM app.fence_workout_deletion($1,'oldest-first',$2)`, job, lease).Scan(&fenced); err != nil || fenced != 5 {
			t.Fatal(fenced, err)
		}
		if err := tx.QueryRow(ctx, `SELECT targets_completed,total_completed FROM app.purge_workout_deletion($1,'oldest-first',$2,1)`, job, lease).Scan(&changed, &total); err != nil || changed != 1 || total != index+1 {
			t.Fatal(changed, total, err)
		}
		if err := tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
		tx = apitestutil.IntegrationAccountTransaction(t, admin, account)
		var removed bool
		if err := tx.QueryRow(ctx, `SELECT NOT EXISTS(SELECT 1 FROM app.workouts WHERE id=$1)`, wanted).Scan(&removed); err != nil || !removed {
			t.Fatal("wrong chronological target", wanted, removed, err)
		}
		_ = tx.Rollback(ctx)
	}
	token := uuid.New()
	var accepted bool
	tx = apitestutil.IntegrationAccountTransaction(t, apiDB, account)
	if err := tx.QueryRow(ctx, `SELECT app.request_owned_workout_deletion_cancellation($1,$2,$3)`, job, principal, token).Scan(&accepted); err != nil || !accepted {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	tx = apitestutil.IntegrationAccountTransaction(t, apiDB, account)
	if err := tx.QueryRow(ctx, `SELECT app.finish_owned_workout_deletion_cancellation($1,$2,$3)`, job, principal, token).Scan(&accepted); err != nil || !accepted {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	tx = apitestutil.IntegrationAccountTransaction(t, apiDB, account)
	defer tx.Rollback(ctx)
	var survivors []uuid.UUID
	if err := tx.QueryRow(ctx, `SELECT array_agg(id ORDER BY local_start_date DESC,started_at DESC,id)FROM app.workouts WHERE id=ANY($1)`, workouts).Scan(&survivors); err != nil || len(survivors) != 2 || survivors[0] != workouts[0] || survivors[1] != workouts[1] {
		t.Fatal("recent workout dates did not survive", survivors, err)
	}
	var message string
	if err := tx.QueryRow(ctx, `SELECT safe_message FROM app.job_events WHERE job_id=$1 AND code='workout-deletion-summary'`, job).Scan(&message); err != nil || message != "Deletion canceled after 3 workouts (up to Apr 1, 2026)." {
		t.Fatal(message, err)
	}
}
