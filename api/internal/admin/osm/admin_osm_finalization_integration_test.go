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

func TestAdminOSMFinalizationVisibilityPostgreSQL(t *testing.T) {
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
	request, region := uuid.New(), "geofabrik:finalization-"+uuid.NewString()[:8]
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := owner.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`INSERT INTO app.osm_region_catalog(id,provider,payload) VALUES($1,'geofabrik',
        jsonb_build_object('id',$1::text,'provider','geofabrik','name','Finalization fixture','available',true,
            'status','Ready','buildId',42,'generation',18,'promotionNumbers','{"41":17,"42":18}'::jsonb))`, region)
	exec(`INSERT INTO app.osm_region_updates(id,administrator_id,region_id,operation,state,generation_id,promoted)
        VALUES($1,$2,$3,'download','processing',42,true)`, request, admin, region)
	exec(`INSERT INTO app.osm_region_update_steps(update_id,task_order,name,repeated,state)
        VALUES($1,57,'validate/education',false,'completed'),($1,58,'validate/finalize',false,'failed')`, request)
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
	for _, state := range []string{"processing", "failed", "waiting"} {
		exec(`UPDATE app.osm_region_updates SET state=$2 WHERE id=$1`, request, state)
		value := read()
		if value.Generation != nil || value.PromotedAt != nil || value.Status == "Ready" || value.PromotionNumbers["42"] != 0 || value.PromotionNumbers["41"] != 17 {
			t.Fatalf("unfinished activation leaked administrative promotion: %+v", value)
		}
	}
	exec(`UPDATE app.osm_region_updates SET state='failed' WHERE id=$1`, request)
	clear := apitestutil.CallEndpoint("POST", "/api/admin/osm/region-updates/"+strings.ToUpper(strings.ReplaceAll(request.String(), "-", ""))+"/commands", `{"action":"clear"}`, token, "")
	handler.ServeHTTP(clear.Recorder, clear.Request)
	if clear.Recorder.Code != 409 {
		t.Fatal("unfinished finalization could be cleared instead of retried", clear.Recorder.Code)
	}
	exec(`INSERT INTO app.osm_region_update_events(update_id,event_type) VALUES($1,'osm.region_update_clear')`, request)
	if value := read(); value.Update == nil || value.Update.Cleared || value.Generation != nil || value.Status != "Failed" {
		t.Fatal("legacy clear hid required finalization or published its generation", value)
	}
	call := apitestutil.CallEndpoint("POST", "/api/admin/osm/region-updates/"+strings.ToUpper(strings.ReplaceAll(request.String(), "-", ""))+"/commands", `{"action":"resume"}`, token, "")
	handler.ServeHTTP(call.Recorder, call.Request)
	if call.Recorder.Code != 202 {
		t.Fatalf("finalization retry: %d %s", call.Recorder.Code, call.Recorder.Body.String())
	}
	if value := read(); value.Update == nil || value.Update.Cleared || value.Update.State != "waiting" {
		t.Fatal("the retained clear audit hid the resumed execution", value)
	}
	var retained bool
	if err := owner.QueryRow(ctx, `SELECT u.state='waiting' AND u.generation_id=42 AND u.promoted
        AND (SELECT state='completed' FROM app.osm_region_update_steps WHERE update_id=u.id AND task_order=57)
        AND (SELECT state='failed' FROM app.osm_region_update_steps WHERE update_id=u.id AND task_order=58)
        FROM app.osm_region_updates u WHERE id=$1`, request).Scan(&retained); err != nil || !retained {
		t.Fatal("retry reset the activation or committed validation work", err)
	}
	exec(`UPDATE app.osm_region_updates SET state='succeeded' WHERE id=$1`, request)
	if value := read(); value.Generation == nil || *value.Generation != 18 || value.Status != "Ready" || value.PromotionNumbers["42"] != 18 {
		t.Fatal("completed finalization did not publish the generation", value)
	}
}
