package osm_test

import (
	"context"
	"encoding/json"
	"os"
	"strings"
	"testing"

	"github.com/erhhung/workouts-explorer/api/generated"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestAdminOSMClearedProgressHistoryPostgreSQL(t *testing.T) {
	if os.Getenv("OSM_FINALIZATION_TEST_DISPOSABLE") != "1" {
		t.Skip("requires owned disposable administrator database")
	}
	ctx := context.Background()
	connect := func(key string) *pgxpool.Pool {
		t.Helper()
		config, err := pgxpool.ParseConfig(os.Getenv(key))
		if err != nil || config.ConnConfig.Host != "127.0.0.1" || !strings.HasPrefix(config.ConnConfig.Database, "workouts_admin_test_") {
			t.Fatal("requires loopback workouts_admin_test_* database")
		}
		pool, err := pgxpool.NewWithConfig(ctx, config)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(pool.Close)
		return pool
	}
	owner, api := connect("MIGRATION_DATABASE_URL"), connect("API_DATABASE_URL")
	admin := apitestutil.InsertIngestTestAdministrator(t, owner)
	token := apitestutil.InsertTestSession(t, api, admin, "bearer", "")
	server := apitestutil.IntegrationServer(t, api, &apitestutil.RecordingSender{})
	server.Config.OSMUpdatesEnabled = true
	handler := generated.Handler(server)
	encodedID := func(id uuid.UUID) string { return strings.ToUpper(strings.ReplaceAll(id.String(), "-", "")) }
	for _, scenario := range []string{"ready", "available", "No matching history"} {
		t.Run(scenario, func(t *testing.T) {
			exec := func(sql string, args ...any) {
				t.Helper()
				if _, err := owner.Exec(ctx, sql, args...); err != nil {
					t.Fatal(err)
				}
			}
			region, previous, other, canceled := "geofabrik:history-"+uuid.NewString()[:8], uuid.New(), uuid.New(), uuid.New()
			payload := map[string]any{"id": region, "provider": "geofabrik", "name": "History fixture", "available": true, "status": "ready", "buildId": 42, "generation": 18}
			operation, promoted := "reprocess", true
			if scenario == "available" {
				payload["status"] = "available"
				delete(payload, "buildId")
				delete(payload, "generation")
				operation, promoted = "delete", false
			}
			raw, _ := json.Marshal(payload)
			exec(`INSERT INTO app.osm_region_catalog(id,provider,payload) VALUES($1,'geofabrik',$2::jsonb)`, region, raw)
			if scenario != "No matching history" {
				exec(`INSERT INTO app.osm_region_updates(id,administrator_id,region_id,operation,state,generation_id,promoted,created_at,finished_at)
					VALUES($1,$2,$3,$4,'succeeded',42,$5,now()-interval '3 hours',now()-interval '2 hours')`, previous, admin, region, operation, promoted)
				exec(`INSERT INTO app.osm_region_update_steps(update_id,task_order,name,repeated,state) VALUES($1,1,'prepare',false,'completed')`, previous)
			}
			exec(`INSERT INTO app.osm_region_updates(id,administrator_id,region_id,operation,state,generation_id,promoted,created_at,finished_at)
				VALUES($1,$2,$3,'reprocess','succeeded',43,true,now()-interval '90 minutes',now()-interval '1 hour'),
				($4,$2,$3,'reprocess','canceled',44,false,now(),now())`, other, admin, region, canceled)
			read := func() osm.CatalogRegion {
				t.Helper()
				call := apitestutil.CallEndpoint("GET", "/api/admin/osm/regions", "", token, "")
				handler.ServeHTTP(call.Recorder, call.Request)
				var body struct{ Regions []osm.CatalogRegion }
				if call.Recorder.Code != 200 || json.Unmarshal(call.Recorder.Body.Bytes(), &body) != nil {
					t.Fatalf("catalog: %d %s", call.Recorder.Code, call.Recorder.Body.String())
				}
				for _, value := range body.Regions {
					if value.ID == region {
						return value
					}
				}
				t.Fatal("region missing")
				return osm.CatalogRegion{}
			}
			if value := read(); value.Update == nil || value.Update.ID != encodedID(canceled) || value.Status != "canceled" {
				t.Fatalf("uncleared cancellation did not remain the progress owner: %+v", value)
			}
			clear := apitestutil.CallEndpoint("POST", "/api/admin/osm/region-updates/"+encodedID(canceled)+"/commands", `{"action":"clear"}`, token, "")
			handler.ServeHTTP(clear.Recorder, clear.Request)
			if clear.Recorder.Code != 202 {
				t.Fatalf("clear: %d %s", clear.Recorder.Code, clear.Recorder.Body.String())
			}
			value := read()
			if value.Status != payload["status"] {
				t.Fatalf("restored status changed: %+v", value)
			}
			if scenario == "No matching history" {
				if value.Update != nil {
					t.Fatal("unrelated generation supplied progress", value.Update)
				}
			} else {
				if value.Update == nil || value.Update.ID != encodedID(previous) || value.Update.State != "succeeded" || value.Update.Cleared {
					t.Fatalf("matching status history was not restored: %+v", value.Update)
				}
				detail := apitestutil.CallEndpoint("GET", "/api/admin/osm/region-updates/"+encodedID(previous), "", token, "")
				handler.ServeHTTP(detail.Recorder, detail.Request)
				if detail.Recorder.Code != 200 || !strings.Contains(detail.Recorder.Body.String(), `"name":"prepare"`) {
					t.Fatal("restored progress could not be read", detail.Recorder.Body.String())
				}
			}
			retained := apitestutil.CallEndpoint("GET", "/api/admin/osm/region-updates/"+encodedID(canceled), "", token, "")
			handler.ServeHTTP(retained.Recorder, retained.Request)
			if retained.Recorder.Code != 200 || !strings.Contains(retained.Recorder.Body.String(), `"cleared":true`) {
				t.Fatal("clearing removed canceled history", retained.Recorder.Body.String())
			}
		})
	}
}
