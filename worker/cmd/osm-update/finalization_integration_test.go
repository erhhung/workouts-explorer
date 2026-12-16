package main

import (
	"context"
	"errors"
	"io"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestManagedFinalizationRetryWithoutRebuildPostgreSQL(t *testing.T) {
	if os.Getenv("OSM_FINALIZATION_TEST_DISPOSABLE") != "1" {
		t.Skip("requires owned disposable finalization databases")
	}
	appURL, catalogURL := os.Getenv("MIGRATION_DATABASE_URL"), os.Getenv("OSM_CATALOG_TEST_OWNER_URL")
	if !strings.Contains(appURL, "127.0.0.1:") || !strings.Contains(appURL, "workouts_admin_test_") || !strings.Contains(catalogURL, "osm_catalog_test_") {
		t.Fatal("refusing non-test finalization databases")
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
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
	exec := func(pool *pgxpool.Pool, query string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	var admin uuid.UUID
	if err := app.QueryRow(ctx, `SELECT principal_id FROM app.administrators LIMIT 1`).Scan(&admin); err != nil {
		t.Fatal(err)
	}
	request, token := uuid.New(), strings.Repeat("f", 43)
	region := "geofabrik:finalization-" + request.String()[:8]
	exec(catalog, `INSERT INTO osm_catalog.regions(id,provider,provider_region_id,display_name,catalog_url,source_url,boundary)
        VALUES($1,'geofabrik',split_part($1,':',2),'Finalization retry','https://fixture.invalid/catalog','https://fixture.invalid/source',ST_Multi(ST_MakeEnvelope(0,0,1,1,4326)))`, region)
	var build int64
	if err := catalog.QueryRow(ctx, `WITH candidate AS(SELECT nextval('osm_catalog.generations_id_seq') AS id)
        INSERT INTO osm_catalog.generations(id,region_id,state,schema_name,source_url,importer_version,derivation_version,promoted_at,control_job_id)
        OVERRIDING SYSTEM VALUE SELECT id,$1,'active',('osm_build_'||id)::name,'https://fixture.invalid/source',4,$2,clock_timestamp(),$3 FROM candidate RETURNING id`, region, osm.DerivationVersion, request).Scan(&build); err != nil {
		t.Fatal(err)
	}
	exec(app, `INSERT INTO app.osm_region_updates(id,administrator_id,region_id,operation,state,generation_id,promoted,slot_held,execution_hash)
        VALUES($1,$2,$3,'download','waiting',$4,true,true,encode(sha256(convert_to($5,'UTF8')),'hex'))`, request, admin, region, build, token)
	for _, task := range osm.UpdateTasks {
		exec(app, `INSERT INTO app.osm_region_update_steps(update_id,task_order,name,repeated,state)
            VALUES($1,$2::integer,$3,$4,CASE WHEN $2::integer=$5::integer THEN 'failed' ELSE 'completed' END)`, request, task.Order, task.Name, task.Repeated, len(osm.UpdateTasks))
	}
	getenv := func(key string) string {
		return map[string]string{"OSM_CONTROL_JOB_ID": request.String(), "OSM_CONTROL_TOKEN": token, "OSM_REGION_ID": region,
			"OSM_CONTROL_MODE": "run", "OSM_EXECUTOR_DATABASE_URL": os.Getenv("OSM_EXECUTOR_DATABASE_URL"),
			"OSM_PIPELINE_ROOT": "/must-not-run-the-pipeline", "OSM_UPDATE_SCRATCH": "/must-not-download"}[key]
	}
	blocker, err := catalog.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer blocker.Rollback(context.Background())
	if _, err = blocker.Exec(ctx, `LOCK TABLE ONLY osm_canonical.path_segments IN SHARE UPDATE EXCLUSIVE MODE`); err != nil {
		t.Fatal(err)
	}
	err = runManaged(ctx, getenv, io.Discard, catalog)
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "55P03" {
		t.Fatalf("expected retryable statistics lock failure, got %v", err)
	}
	var valid bool
	if err = app.QueryRow(ctx, `SELECT promoted AND generation_id=$2 AND executor_outcome='failed'
        AND (SELECT state='failed' FROM app.osm_region_update_steps WHERE update_id=u.id AND task_order=$3)
        FROM app.osm_region_updates u WHERE id=$1`, request, build, len(osm.UpdateTasks)).Scan(&valid); err != nil || !valid {
		t.Fatal("statistics failure lost the finalization retry boundary", err)
	}
	if err = blocker.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	// A resumed Kubernetes execution starts with a fresh writer pool.
	catalog.Close()
	catalog = connect(catalogURL)
	token = strings.Repeat("r", 43)
	exec(app, `UPDATE app.osm_region_updates SET state='waiting',executor_outcome=NULL,
        execution_hash=encode(sha256(convert_to($2,'UTF8')),'hex') WHERE id=$1`, request, token)
	if err = runManaged(ctx, getenv, io.Discard, catalog); err != nil {
		t.Fatal("finalization-only retry failed", err)
	}
	if err = app.QueryRow(ctx, `SELECT generation_id=$2 AND promoted AND executor_outcome='succeeded'
        AND (SELECT bool_and(state='completed') FROM app.osm_region_update_steps WHERE update_id=u.id)
        FROM app.osm_region_updates u WHERE id=$1`, request, build).Scan(&valid); err != nil || !valid {
		t.Fatal("retry did not settle the same build's final task", err)
	}
	if err = catalog.QueryRow(ctx, `SELECT count(*)=1 AND bool_and(state='active') FROM osm_catalog.generations WHERE control_job_id=$1`, request).Scan(&valid); err != nil || !valid {
		t.Fatal("retry rebuilt or failed the activated generation", err)
	}
}
