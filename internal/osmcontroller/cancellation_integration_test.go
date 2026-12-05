package osmcontroller

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"os"
	"strings"
	"testing"

	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestStoppedCandidateCleanupHasIndependentBoundedAdmission(t *testing.T) {
	appURL, controllerURL, executorURL, catalogURL := os.Getenv("MIGRATION_DATABASE_URL"), os.Getenv("OSM_CONTROLLER_DATABASE_URL"), os.Getenv("OSM_EXECUTOR_DATABASE_URL"), os.Getenv("OSM_CATALOG_DATABASE_URL")
	if appURL == "" || controllerURL == "" || executorURL == "" || catalogURL == "" {
		t.Skip("isolated controller databases required")
	}
	if !strings.Contains(appURL, "workouts_admin_test_") {
		t.Fatal("refusing non-test databases")
	}
	ctx := context.Background()
	open := func(raw string) *pgxpool.Pool {
		pool, err := pgxpool.New(ctx, raw)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(pool.Close)
		return pool
	}
	owner, db, executor, catalog := open(appURL), open(controllerURL), open(executorURL), open(catalogURL)
	writerURL := os.Getenv("OSM_CATALOG_TEST_OWNER_URL")
	if !strings.Contains(writerURL, "osm_catalog_test_") {
		t.Fatal("isolated OSM owner required")
	}
	writer := open(writerURL)
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := owner.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	var admin uuid.UUID
	if err := owner.QueryRow(ctx, `SELECT principal_id FROM app.administrators LIMIT 1`).Scan(&admin); err != nil {
		t.Fatal(err)
	}
	add := func(state string) uuid.UUID {
		id := uuid.New()
		exec(`INSERT INTO app.osm_region_updates(id,administrator_id,region_id,operation,state,intent)
            VALUES($1,$2,$3,'reprocess',$4,CASE WHEN $4='canceling' THEN 'cancel' ELSE 'run' END)`, id, admin, "geofabrik:admission-"+id.String()[:8], state)
		return id
	}
	read := func(id uuid.UUID) (held bool, name, cleanup, token string) {
		t.Helper()
		if err := owner.QueryRow(ctx, `SELECT slot_held,COALESCE(job_name,''),COALESCE(cleanup_name,''),COALESCE(execution_token,'') FROM app.osm_region_updates WHERE id=$1`, id).Scan(&held, &name, &cleanup, &token); err != nil {
			t.Fatal(err)
		}
		return
	}
	assertQueued := func(id uuid.UUID, queued bool) {
		t.Helper()
		var raw []byte
		if err := owner.QueryRow(ctx, `SELECT `+osm.RegionUpdateJSON+` FROM app.osm_region_updates WHERE id=$1`, id).Scan(&raw); err != nil {
			t.Fatal(err)
		}
		var update osm.RegionUpdate
		if err := json.Unmarshal(raw, &update); err != nil || update.Queued != queued || (queued && update.ExecutionSince != nil) {
			t.Fatalf("incorrect queue projection: %s %v", raw, err)
		}
	}
	jobs := &fakeJobs{jobs: map[string]*Job{}, gone: true}
	controller := &Controller{DB: db, Catalog: catalog, Jobs: jobs, Template: controllerTemplate(), Concurrency: 1, Logger: slog.New(slog.NewTextHandler(io.Discard, nil))}
	once := func() {
		t.Helper()
		if err := controller.RunOnce(ctx); err != nil {
			t.Fatal(err)
		}
	}
	processing := add("waiting")
	once()
	once()
	_, originalName, _, originalToken := read(processing)
	originalJob := jobs.jobs[originalName]
	canceled, queued := add("canceling"), add("waiting")
	jobs.gone = false
	once()
	if held, _, _, _ := read(canceled); held {
		t.Fatal("cleanup admitted before original pods stopped")
	}
	assertQueued(canceled, true)
	jobs.gone = true
	once()
	once()
	held, cleanupName, cleanup, token := read(canceled)
	if !held || cleanupName != cleanup || !strings.HasPrefix(cleanup, "osm-cleanup-") || jobs.jobs[cleanup] == nil {
		t.Fatal("stopped cancellation did not acquire independent cleanup slot")
	}
	assertQueued(canceled, false)
	if !strings.Contains(string(jobs.jobs[cleanup].Spec), `"name":"OSM_CONTROL_MODE","value":"cleanup-candidate"`) {
		t.Fatal("unsafe cleanup mode")
	}
	var owned bool
	if err := owner.QueryRow(ctx, `SELECT cleanup_uid=$2 AND job_uid IS NULL FROM app.osm_region_updates WHERE id=$1`, canceled, jobs.jobs[cleanup].Metadata.UID).Scan(&owned); err != nil || !owned {
		t.Fatal("cleanup UID was not fenced", err)
	}
	if held, _, _, _ := read(queued); held {
		t.Fatal("cleanup admission increased processing concurrency")
	}
	second := add("canceling")
	once()
	if held, _, _, _ := read(second); held {
		t.Fatal("multiple standalone cleanups admitted")
	}
	assertQueued(second, true)
	// An idle processing slot must not become a second cancellation slot.
	exec(`UPDATE app.osm_region_updates SET state='failed',slot_held=false WHERE id=$1`, processing)
	exec(`UPDATE app.osm_region_updates SET state='paused' WHERE id=$1`, queued)
	once()
	if held, _, _, _ := read(second); held {
		t.Fatal("processing admission bypassed the single cleanup slot")
	}
	exec(`UPDATE app.osm_region_updates SET state='waiting',slot_held=true WHERE id=$1`, processing)
	exec(`UPDATE app.osm_region_updates SET state='waiting' WHERE id=$1`, queued)
	exec(`UPDATE app.osm_region_updates SET state='canceled' WHERE id=$1`, second)
	// A retained pre-upgrade cleanup has a separate original processing identity.
	exec(`UPDATE app.osm_region_updates SET job_name='legacy-processing',job_uid='legacy-stopped-uid' WHERE id=$1`, canceled)
	jobs.jobs[cleanup].Status.Active, jobs.jobs[cleanup].Status.Failed = 0, 1
	once()
	if held, _, _, _ := read(canceled); held {
		t.Fatal("failed cleanup did not release its maintenance slot")
	}
	creates := jobs.creates
	once()
	if jobs.creates != creates {
		t.Fatal("cleanup retry ignored backoff")
	}
	controller.container()["image"] = "harbor.example/workouts-osm:dev@sha256:" + strings.Repeat("b", 64)
	exec(`UPDATE app.osm_region_updates SET enqueued_at=clock_timestamp() WHERE id=$1`, canceled)
	once()
	once()
	_, newName, newCleanup, newToken := read(canceled)
	if newName == cleanupName || newToken == token || newCleanup != newName || jobs.jobs[cleanupName] == nil {
		t.Fatal("cleanup retry did not rotate identity and retain failed logs")
	}
	if !strings.Contains(string(jobs.jobs[newName].Spec), strings.Repeat("b", 64)) {
		t.Fatal("stopped cleanup retained an obsolete executor image")
	}
	region := "geofabrik:admission-" + canceled.String()[:8]
	if _, err := writer.Exec(ctx, `INSERT INTO osm_catalog.regions(id,provider,provider_region_id,display_name,catalog_url,source_url,boundary)
        VALUES($1,'geofabrik',split_part($1,':',2),'Cleanup receipt','https://fixture.invalid/catalog','https://fixture.invalid/source',ST_Multi(ST_GeomFromText('POLYGON((0 0,1 0,1 1,0 0))',4326)))`, region); err != nil {
		t.Fatal(err)
	}
	var generation int64
	if err := writer.QueryRow(ctx, `SELECT nextval(pg_get_serial_sequence('osm_catalog.generations','id'))`).Scan(&generation); err != nil {
		t.Fatal(err)
	}
	if _, err := writer.Exec(ctx, `INSERT INTO osm_catalog.generations(id,region_id,state,schema_name,source_url,importer_version,derivation_version,control_job_id)
        OVERRIDING SYSTEM VALUE VALUES($1,$2,'building',('osm_build_'||$1::bigint)::name,'https://fixture.invalid/source',4,22,$3)`, generation, region, canceled); err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(osm.UpdateProgress{Type: "finish", Outcome: "canceled"})
	if _, err := executor.Exec(ctx, `SELECT app.osm_update_event($1,$2,$3::jsonb)`, canceled, newToken, raw); err != nil {
		t.Fatal(err)
	}
	jobs.jobs[newName].Status.Active, jobs.jobs[newName].Status.Succeeded = 0, 1
	once()
	if held, _, _, _ := read(canceled); held {
		t.Fatal("unverified cleanup was not requeued")
	}
	assertQueued(canceled, true)
	if _, err := writer.Exec(ctx, `UPDATE osm_catalog.generations SET state='failed',failure_summary='Canceled by administrator' WHERE id=$1`, generation); err != nil {
		t.Fatal(err)
	}
	exec(`UPDATE app.osm_region_updates SET enqueued_at=clock_timestamp() WHERE id=$1`, canceled)
	once()
	once()
	_, newName, _, newToken = read(canceled)
	if _, err := executor.Exec(ctx, `SELECT app.osm_update_event($1,$2,$3::jsonb)`, canceled, newToken, raw); err != nil {
		t.Fatal(err)
	}
	jobs.jobs[newName].Status.Active, jobs.jobs[newName].Status.Succeeded = 0, 1
	once()
	var complete bool
	if err := owner.QueryRow(ctx, `SELECT state='canceled' AND NOT slot_held FROM app.osm_region_updates WHERE id=$1`, canceled).Scan(&complete); err != nil || !complete {
		t.Fatal("verified cancellation did not finish", err)
	}
	if held, name, _, token := read(processing); !held || name != originalName || token != originalToken || jobs.jobs[name] != originalJob || originalJob.Status.Active != 1 || jobs.deletes != 0 {
		t.Fatal("cleanup disturbed the unrelated processing job")
	}
	exec(`UPDATE app.osm_region_updates SET state='failed',slot_held=false WHERE id=$1`, processing)
	exec(`UPDATE app.osm_region_updates SET state='canceled' WHERE id=$1`, queued)
}
