package main

import (
	"context"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestCandidateCancellationWhileAnotherUpdaterOwnsWriter(t *testing.T) {
	appURL, osmURL, executorURL := os.Getenv("MIGRATION_DATABASE_URL"), os.Getenv("OSM_CATALOG_TEST_OWNER_URL"), os.Getenv("OSM_EXECUTOR_DATABASE_URL")
	if appURL == "" || osmURL == "" || executorURL == "" {
		t.Skip("isolated cancellation databases required")
	}
	if !strings.Contains(appURL, "workouts_admin_test_") || !strings.Contains(osmURL, "osm_catalog_test_") {
		t.Fatal("refusing non-test databases")
	}
	ctx := context.Background()
	open := func(raw string) *pgxpool.Pool {
		p, err := pgxpool.New(ctx, raw)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(p.Close)
		return p
	}
	app, writer, executor := open(appURL), open(osmURL), open(executorURL)
	var admin uuid.UUID
	if err := app.QueryRow(ctx, `SELECT principal_id FROM app.administrators LIMIT 1`).Scan(&admin); err != nil {
		t.Fatal(err)
	}
	holder, err := writer.Acquire(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer holder.Release()
	if _, err := holder.Exec(ctx, `SET application_name='workouts-osm-update'; SELECT pg_advisory_lock(hashtextextended('workouts-osm-updater',0))`); err != nil {
		t.Fatal(err)
	}
	defer holder.Exec(ctx, `SELECT pg_advisory_unlock(hashtextextended('workouts-osm-updater',0))`)
	for _, scenario := range []string{"retained-empty-unlogged", "missing-schema", "failed", "generation-locked", "foreign-request", "promoted"} {
		t.Run(scenario, func(t *testing.T) {
			exec := func(pool *pgxpool.Pool, query string, args ...any) {
				t.Helper()
				if _, err := pool.Exec(ctx, query, args...); err != nil {
					t.Fatal(err)
				}
			}
			id, token := uuid.New(), strings.Repeat("q", 43)
			region := "geofabrik:cancel-" + id.String()[:8]
			exec(app, `INSERT INTO app.osm_region_updates(id,administrator_id,region_id,operation,state,intent,slot_held,execution_hash)
                VALUES($1,$2,$3,'reprocess','canceling','cancel',true,encode(sha256(convert_to($4,'UTF8')),'hex'))`, id, admin, region, token)
			exec(writer, `INSERT INTO osm_catalog.regions(id,provider,provider_region_id,display_name,catalog_url,source_url,boundary)
                VALUES($1,'geofabrik',split_part($1,':',2),'Cancellation fixture','https://fixture.invalid/catalog','https://fixture.invalid/source',ST_Multi(ST_GeomFromText('POLYGON((0 0,1 0,1 1,0 0))',4326)))`, region)
			var generation int64
			if err := writer.QueryRow(ctx, `SELECT nextval(pg_get_serial_sequence('osm_catalog.generations','id'))`).Scan(&generation); err != nil {
				t.Fatal(err)
			}
			schema := fmt.Sprintf("osm_build_%d", generation)
			owner, status := id, "building"
			if scenario == "foreign-request" {
				owner = uuid.New()
			}
			if scenario == "failed" {
				status = "failed"
			}
			if scenario == "promoted" {
				status = "active"
			}
			exec(writer, `INSERT INTO osm_catalog.generations(id,region_id,state,schema_name,source_url,importer_version,derivation_version,control_job_id,promoted_at,failure_summary)
                OVERRIDING SYSTEM VALUE VALUES($1,$2,$3,$4::name,'https://fixture.invalid/source',4,22,$5,CASE WHEN $3='active' THEN clock_timestamp() END,CASE WHEN $3='failed' THEN 'fixture failure' END)`, generation, region, status, schema, owner)
			if scenario != "missing-schema" {
				exec(writer, "CREATE SCHEMA "+pgx.Identifier{schema}.Sanitize())
				exec(writer, "CREATE UNLOGGED TABLE "+pgx.Identifier{schema, "scratch"}.Sanitize()+"(id integer)")
				exec(writer, "CREATE TABLE "+pgx.Identifier{schema, "logged_sentinel"}.Sanitize()+" AS SELECT 7 AS id")
			}
			store := osm.PostgreSQLUpdateStore{Pool: writer, ControlJobID: id.String(), WaitForLock: true}
			var unlock func()
			if scenario == "generation-locked" {
				unlock, err = store.LockGeneration(ctx, generation)
				if err != nil {
					t.Fatal(err)
				}
				defer unlock()
			}
			control := &managedControl{db: executor, id: id, token: token, candidateCleanup: true}
			control.intent.Store("cancel")
			done := make(chan error, 1)
			go func() { done <- cancelManaged(ctx, control, store, managedState{RegionID: region, Intent: "cancel"}) }()
			select {
			case err = <-done:
			case <-time.After(20 * time.Second):
				_, _ = holder.Exec(ctx, `SELECT pg_advisory_unlock(hashtextextended('workouts-osm-updater',0))`)
				<-done
				t.Fatal("candidate cleanup waited for another region's global writer lock")
			}
			rejected := scenario == "generation-locked" || scenario == "promoted"
			if (err != nil) != rejected {
				t.Fatalf("cleanup outcome: %v", err)
			}
			var remains bool
			var current string
			if err := writer.QueryRow(ctx, `SELECT to_regnamespace(schema_name::text) IS NOT NULL,state FROM osm_catalog.generations WHERE id=$1`, generation).Scan(&remains, &current); err != nil {
				t.Fatal(err)
			}
			preserved := rejected || scenario == "foreign-request"
			if remains != preserved || (!preserved && current != "failed") {
				t.Fatalf("incorrect candidate preservation: exists=%v state=%s", remains, current)
			}
			var reported bool
			if err := app.QueryRow(ctx, `SELECT executor_outcome='canceled' FROM app.osm_region_updates WHERE id=$1 AND executor_outcome IS NOT NULL`, id).Scan(&reported); !rejected && (err != nil || !reported) {
				t.Fatal("cleanup not reported", err)
			}
			if rejected {
				var premature bool
				if err := app.QueryRow(ctx, `SELECT executor_outcome IS NOT NULL FROM app.osm_region_updates WHERE id=$1`, id).Scan(&premature); err != nil || premature {
					t.Fatal("unsafe cleanup reported complete", err)
				}
			}
			if _, err := holder.Exec(ctx, `SELECT 1`); err != nil {
				t.Fatal("unrelated updater backend was terminated", err)
			}
			var stolen bool
			if err := writer.QueryRow(ctx, `SELECT pg_try_advisory_lock(hashtextextended('workouts-osm-updater',0))`).Scan(&stolen); err != nil || stolen {
				t.Fatal("unrelated global writer ownership changed", err)
			}
		})
	}
}
