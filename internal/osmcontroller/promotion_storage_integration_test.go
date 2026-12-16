package osmcontroller

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestPromotionStorageHandoffPostgreSQL(t *testing.T) {
	appURL, catalogURL := os.Getenv("MIGRATION_DATABASE_URL"), os.Getenv("OSM_CATALOG_TEST_OWNER_URL")
	if appURL == "" || catalogURL == "" {
		t.Skip("owned promotion storage fixtures required")
	}
	if !strings.Contains(appURL, "workouts_admin_test_") || !strings.Contains(catalogURL, "osm_catalog_test_") {
		t.Fatal("refusing non-test promotion storage databases")
	}
	ctx := context.Background()
	connect := func(url string) *pgxpool.Pool {
		t.Helper()
		pool, err := pgxpool.New(ctx, url)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(pool.Close)
		return pool
	}
	app, catalog := connect(appURL), connect(catalogURL)
	controller, reader := connect(os.Getenv("OSM_CONTROLLER_DATABASE_URL")), connect(os.Getenv("OSM_CATALOG_DATABASE_URL"))
	exec := func(pool *pgxpool.Pool, query string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	request := uuid.New()
	prefix := "storage-handoff-" + request.String()[:8]
	region := "geofabrik:" + prefix
	exec(catalog, `INSERT INTO osm_catalog.regions(id,provider,provider_region_id,display_name,catalog_url,source_url,boundary)
        VALUES($1,'geofabrik',$2,'Storage handoff','https://fixture.invalid/catalog','https://fixture.invalid/source',ST_Multi(ST_MakeEnvelope(0,0,1,1,4326)))`, region, prefix)
	reserve := func(state string) int64 {
		t.Helper()
		var build int64
		if err := catalog.QueryRow(ctx, `WITH next AS(SELECT nextval('osm_catalog.generations_id_seq') AS id)
            INSERT INTO osm_catalog.generations(id,region_id,state,schema_name,source_url,importer_version,derivation_version,promoted_at,control_job_id)
			OVERRIDING SYSTEM VALUE SELECT next.id,$1,$2,('osm_build_'||next.id)::name,'https://fixture.invalid/source',4,$4,
				CASE WHEN $2='active' THEN clock_timestamp() END,$3 FROM next RETURNING id`, region, state, request, osm.DerivationVersion).Scan(&build); err != nil {
			t.Fatal(err)
		}
		exec(catalog, "CREATE SCHEMA "+pgx.Identifier{fmt.Sprintf("osm_build_%d", build)}.Sanitize())
		return build
	}
	old, build := reserve("active"), reserve("building")
	var tables []string
	for _, kind := range []string{"ways", "localities", "segments"} {
		name := kind + "_" + strings.ReplaceAll(prefix, "-", "_")
		tables = append(tables, name)
		exec(catalog, "CREATE TABLE "+pgx.Identifier{"osm_canonical", name}.Sanitize()+" AS SELECT n,md5(n::text) AS payload FROM generate_series(1,1000)n")
	}
	t.Cleanup(func() {
		_, _ = app.Exec(ctx, `DELETE FROM app.osm_region_catalog WHERE id=$1`, region)
		_, _ = catalog.Exec(ctx, `DELETE FROM osm_catalog.region_storage WHERE region_id=$1`, region)
		_, _ = catalog.Exec(ctx, `DELETE FROM osm_catalog.storage_gc WHERE region_id=$1`, region)
		for _, name := range tables {
			_, _ = catalog.Exec(ctx, "DROP TABLE IF EXISTS "+pgx.Identifier{"osm_canonical", name}.Sanitize())
		}
		for _, id := range []int64{old, build} {
			_, _ = catalog.Exec(ctx, "DROP SCHEMA IF EXISTS "+pgx.Identifier{fmt.Sprintf("osm_build_%d", id)}.Sanitize()+" CASCADE")
		}
		_, _ = catalog.Exec(ctx, `DELETE FROM osm_catalog.generations WHERE region_id=$1`, region)
		_, _ = catalog.Exec(ctx, `DELETE FROM osm_catalog.regions WHERE id=$1`, region)
	})
	exec(catalog, `INSERT INTO osm_catalog.region_storage(region_id,generation_id,ways_relation,localities_relation,path_segments_relation,build_schema)
        VALUES($1,$2,$3,$4,$5,$6)`, region, old, tables[0], tables[1], tables[2], fmt.Sprintf("osm_build_%d", old))
	exec(catalog, `UPDATE osm_catalog.generations SET build_database_bytes=987654,build_database_measured_at=clock_timestamp() WHERE id=$1`, build)
	exec(app, `INSERT INTO app.osm_region_catalog(id,provider,payload)
        VALUES($1,'geofabrik',jsonb_build_object('id',$1::text,'buildId',$2::bigint,'databaseBytes',1234,'databaseMeasuredAt',clock_timestamp()))`, region, old)
	c := Controller{DB: controller, Catalog: reader}
	e := execution{ID: request, Region: region, Generation: &build}
	read := func() osm.CatalogRegion {
		t.Helper()
		var raw []byte
		var projected osm.CatalogRegion
		if err := app.QueryRow(ctx, `SELECT payload FROM app.osm_region_catalog WHERE id=$1`, region).Scan(&raw); err != nil {
			t.Fatal(err)
		}
		if err := json.Unmarshal(raw, &projected); err != nil {
			t.Fatal(err)
		}
		return projected
	}
	if err := c.syncBuildSize(ctx, e); err != nil {
		t.Fatal(err)
	}
	before := read()
	if before.BuildID == nil || *before.BuildID != old || before.BuildDatabaseID == nil || *before.BuildDatabaseID != build || before.BuildDatabaseBytes == nil || *before.BuildDatabaseBytes != 987654 {
		t.Fatalf("candidate measurement missing: %+v", before)
	}
	exec(catalog, `UPDATE osm_catalog.generations SET state='retired',retired_at=clock_timestamp() WHERE id=$1`, old)
	exec(catalog, `UPDATE osm_catalog.generations SET state='active',promoted_at=clock_timestamp() WHERE id=$1`, build)
	exec(catalog, `UPDATE osm_catalog.region_storage SET generation_id=$2,build_schema=$3 WHERE region_id=$1`, region, build, fmt.Sprintf("osm_build_%d", build))
	foreign := e
	foreign.ID = uuid.New()
	if err := c.syncBuildSize(ctx, foreign); err != nil || *read().BuildID != old {
		t.Fatal("foreign execution projected another request's promotion", err)
	}
	// The partition swap alone must not publish the administrator's generation number.
	if err := c.syncBuildSize(ctx, e); err != nil {
		t.Fatal(err)
	}
	if pending := read(); pending.Generation != nil || pending.Status != "Processing" || pending.PromotionNumbers[fmt.Sprint(build)] != 0 {
		t.Fatal("activation published Ready before finalization", pending)
	}
	var administrator uuid.UUID
	if err := app.QueryRow(ctx, `SELECT principal_id FROM app.administrators LIMIT 1`).Scan(&administrator); err != nil {
		t.Fatal("administrator fixture required", err)
	}
	exec(app, `INSERT INTO app.osm_region_updates(id,administrator_id,region_id,operation,state,generation_id,promoted,slot_held,executor_outcome)
        VALUES($1,$2,$3,'download','processing',$4,true,true,'succeeded')`, request, administrator, region, build)
	exec(app, `INSERT INTO app.osm_region_update_steps(update_id,task_order,name,repeated,state,started_at)
        VALUES($1,58,'validate/finalize',false,'running',clock_timestamp())`, request)
	t.Cleanup(func() {
		_, _ = app.Exec(ctx, `DELETE FROM app.osm_region_update_events WHERE update_id=$1`, request)
		_, _ = app.Exec(ctx, `DELETE FROM app.osm_region_update_steps WHERE update_id=$1`, request)
		_, _ = app.Exec(ctx, `DELETE FROM app.osm_region_updates WHERE id=$1`, request)
	})
	c.Jobs = &fakeJobs{jobs: map[string]*Job{}, gone: true}
	c.Logger = slog.New(slog.NewTextHandler(io.Discard, nil))
	e.Intent, e.State, e.Outcome, e.UID = "run", "processing", "succeeded", uuid.NewString()
	if err := c.reconcile(ctx, e); err != nil {
		t.Fatal(err)
	}
	var rejected bool
	if err := app.QueryRow(ctx, `SELECT state='failed' AND promoted AND NOT slot_held FROM app.osm_region_updates WHERE id=$1`, request).Scan(&rejected); err != nil || !rejected {
		t.Fatal("executor success bypassed unfinished finalization", err)
	}
	exec(catalog, `INSERT INTO osm_catalog.storage_gc(region_id,generation_id,object_kind,schema_name)
        VALUES($1,$2,'build_schema',$3)`, region, build, fmt.Sprintf("osm_build_%d", build))
	exec(catalog, `UPDATE osm_catalog.statistics_maintenance SET analyzed_generations=COALESCE(analyzed_generations,'{}'::jsonb)||jsonb_build_object($1::text,$2::bigint),policy_version=1,analyzed_at=clock_timestamp() WHERE singleton`, region, build)
	if err := c.syncBuildSize(ctx, e); err != nil || read().Generation != nil {
		t.Fatal("statistics receipt bypassed pending required cleanup", err)
	}
	exec(catalog, `UPDATE osm_catalog.storage_gc SET state='dropped',finished_at=clock_timestamp() WHERE region_id=$1`, region)
	if err := c.syncBuildSize(ctx, e); err != nil {
		t.Fatal(err)
	}
	after := read()
	var expected int64
	if err := catalog.QueryRow(ctx, `SELECT osm_catalog.region_database_bytes($1)`, region).Scan(&expected); err != nil {
		t.Fatal(err)
	}
	if after.BuildID == nil || *after.BuildID != build || after.Generation == nil || after.Status != "Ready" || after.DatabaseBytes == nil || *after.DatabaseBytes != expected || expected <= 0 || after.DatabaseMeasuredAt == nil || after.BuildDatabaseID != nil {
		t.Fatalf("promoted identity/size not published together: %+v", after)
	}
	measured := *after.DatabaseMeasuredAt
	if err := c.syncBuildSize(ctx, e); err != nil || !read().DatabaseMeasuredAt.Equal(measured) {
		t.Fatal("repeated reconciliation unnecessarily remeasured promoted storage", err)
	}
	if time.Since(measured) > time.Minute {
		t.Fatal("promotion handoff waited for a periodic catalog refresh")
	}
	exec(app, `UPDATE app.osm_region_updates SET state='processing',slot_held=true,executor_outcome='succeeded' WHERE id=$1`, request)
	exec(app, `UPDATE app.osm_region_update_steps SET state='running',finished_at=NULL WHERE update_id=$1`, request)
	e.Name = "finalization-executor"
	job := &Job{}
	job.Metadata.UID = e.UID
	job.Metadata.Labels = map[string]string{"workouts-explorer/region-update": strings.ReplaceAll(request.String(), "-", "")}
	job.Spec = json.RawMessage(`{"ttlSecondsAfterFinished":21600}`)
	job.Status.Failed = 1
	c.Jobs.(*fakeJobs).jobs[e.Name] = job
	if err := c.reconcile(ctx, e); err != nil {
		t.Fatal(err)
	}
	if err := app.QueryRow(ctx, `SELECT state='failed' AND NOT slot_held FROM app.osm_region_updates WHERE id=$1`, request).Scan(&rejected); err != nil || !rejected {
		t.Fatal("executor acknowledgement hid a failed Kubernetes Job", err)
	}
	job.Status.Failed, job.Status.Succeeded = 0, 1
	exec(app, `UPDATE app.osm_region_updates SET state='processing',slot_held=true WHERE id=$1`, request)
	exec(app, `UPDATE app.osm_region_update_steps SET state='running',finished_at=NULL WHERE update_id=$1`, request)
	if err := c.reconcile(ctx, e); err != nil {
		t.Fatal(err)
	}
	if err := app.QueryRow(ctx, `SELECT state='succeeded' AND NOT slot_held AND promoted FROM app.osm_region_updates WHERE id=$1`, request).Scan(&rejected); err != nil || !rejected {
		t.Fatal("completed finalization did not settle successfully", err)
	}
	if _, err := osm.CatalogRegionByID(ctx, reader, region+"-missing"); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("single-region lookup accepted a different region: %v", err)
	}
}
