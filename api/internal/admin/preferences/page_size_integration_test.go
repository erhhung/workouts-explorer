package preferences_test

import (
	"context"
	"encoding/json"
	"os"
	"regexp"
	"strings"
	"testing"

	"github.com/erhhung/workouts-explorer/api/generated"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/erhhung/workouts-explorer/api/migrations"
	"github.com/erhhung/workouts-explorer/internal/database"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestTenRowPreferencePostgreSQL(t *testing.T) {
	if os.Getenv("TEN_ROWS_TEST_DISPOSABLE") != "1" {
		t.Skip("requires owned disposable preference database")
	}
	ctx := context.Background()
	connect := func(key string) *pgxpool.Pool {
		t.Helper()
		config, err := pgxpool.ParseConfig(os.Getenv(key))
		if err != nil || config.ConnConfig.Host != "127.0.0.1" || !strings.HasPrefix(config.ConnConfig.Database, "workouts_admin_test_") {
			t.Fatal("refusing non-test preference database")
		}
		pool, err := pgxpool.NewWithConfig(ctx, config)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(pool.Close)
		return pool
	}
	owner, api := connect("MIGRATION_DATABASE_URL"), connect("API_DATABASE_URL")
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := owner.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	var admin uuid.UUID
	if err := owner.QueryRow(ctx, `SELECT id FROM app.authentication_principals WHERE role='administrator' AND canonical_username='admin'`).Scan(&admin); err != nil {
		admin = apitestutil.InsertIngestTestAdministrator(t, owner)
		exec(`UPDATE app.authentication_principals SET username='admin',canonical_username='admin' WHERE id=$1`, admin)
	}
	exec(`INSERT INTO app.administrator_preferences(principal_id,page_size,theme,initialized_at) VALUES($1,75,'light',clock_timestamp()) ON CONFLICT(principal_id) DO UPDATE SET page_size=75,theme='light'`, admin)
	file, err := migrations.Files.ReadFile("032_admin_accounts.sql")
	if err != nil {
		t.Fatal(err)
	}
	function := regexp.MustCompile(`(?s)CREATE FUNCTION app\.update_admin_console_preferences\(.*?\$function\$;`).FindString(string(file))
	if function == "" {
		t.Fatal("canonical administrator preference function missing")
	}
	function = strings.Replace(function, "CREATE FUNCTION", "CREATE OR REPLACE FUNCTION", 1)
	old := strings.Replace(function, "IN ('10','25','50','75','100')", "IN ('25','50','75','100')", 1)
	exec(old)
	exec(`ALTER TABLE app.administrator_preferences DROP CONSTRAINT administrator_preferences_page_size_check;
        ALTER TABLE app.administrator_preferences ADD CONSTRAINT administrator_preferences_page_size_check CHECK(page_size IN(25,50,75,100))`)
	var before, after string
	const identity = `SELECT jsonb_build_object('oid',p.oid,'owner',p.proowner,'acl',p.proacl,'config',p.proconfig,'definer',p.prosecdef,'volatile',p.provolatile,
        'table',c.oid,'tableOwner',c.relowner,'tableAcl',c.relacl,'rls',c.relrowsecurity,'forceRls',c.relforcerowsecurity,
        'metadata',(SELECT to_jsonb(metadata) FROM app.schema_metadata metadata WHERE singleton),
        'ledger',(SELECT jsonb_agg(to_jsonb(ledger) ORDER BY id) FROM public.goose_db_version ledger))::text
        FROM pg_proc p CROSS JOIN pg_class c WHERE p.oid='app.update_admin_console_preferences(uuid,jsonb,boolean,text)'::regprocedure
        AND c.oid='app.administrator_preferences'::regclass`
	if err := owner.QueryRow(ctx, identity).Scan(&before); err != nil {
		t.Fatal(err)
	}
	var hash string
	if err := owner.QueryRow(ctx, `SELECT md5(prosrc) FROM pg_proc WHERE oid='app.update_admin_console_preferences(uuid,jsonb,boolean,text)'::regprocedure`).Scan(&hash); err != nil || hash != "3a7f752a1e4969dda6905992c6ed8270" {
		t.Fatal("unexpected upgrade preimage", hash, err)
	}
	exec(`ALTER TABLE app.administrator_preferences DROP CONSTRAINT administrator_preferences_page_size_check;
        ALTER TABLE app.administrator_preferences ADD CONSTRAINT administrator_preferences_page_size_check CHECK(page_size IN(10,25,50,75,100))`)
	exec(function)
	if err := owner.QueryRow(ctx, identity).Scan(&after); err != nil || before != after {
		t.Fatal("preference expansion changed identity/security/schema/ledger", err)
	}
	var saved int
	var theme string
	if err := owner.QueryRow(ctx, `SELECT page_size,theme FROM app.administrator_preferences WHERE principal_id=$1`, admin).Scan(&saved, &theme); err != nil || saved != 75 || theme != "light" {
		t.Fatal("existing preferences changed", err)
	}
	if !database.Ready(ctx, api) {
		t.Fatal("expanded preference contract is not ready")
	}
	token := apitestutil.InsertTestSession(t, api, admin, "bearer", "")
	server := apitestutil.IntegrationServer(t, api, &apitestutil.RecordingSender{})
	handler := generated.Handler(server)
	for _, size := range []int{10, 25, 50, 75, 100} {
		body, _ := json.Marshal(map[string]int{"pageSize": size})
		call := apitestutil.CallEndpoint("PATCH", "/api/admin/me/preferences", string(body), token, "")
		handler.ServeHTTP(call.Recorder, call.Request)
		var response struct {
			PageSize int `json:"pageSize"`
		}
		if call.Recorder.Code != 200 || json.Unmarshal(call.Recorder.Body.Bytes(), &response) != nil || response.PageSize != size {
			t.Fatalf("administrator rows %d: %d %s", size, call.Recorder.Code, call.Recorder.Body.String())
		}
	}
	invalid := apitestutil.CallEndpoint("PATCH", "/api/admin/me/preferences", `{"pageSize":15}`, token, "")
	handler.ServeHTTP(invalid.Recorder, invalid.Request)
	if invalid.Recorder.Code != 400 {
		t.Fatal("unsupported preference accepted", invalid.Recorder.Code)
	}
	user, _ := apitestutil.InsertSourceTestUser(t, owner)
	userToken := apitestutil.InsertTestSession(t, api, user, "bearer", "")
	userPatch := apitestutil.CallEndpoint("PATCH", "/api/me/preferences", `{"pageSize":10}`, userToken, "")
	handler.ServeHTTP(userPatch.Recorder, userPatch.Request)
	var userPreferences struct {
		PageSize int `json:"pageSize"`
	}
	if userPatch.Recorder.Code != 200 || json.Unmarshal(userPatch.Recorder.Body.Bytes(), &userPreferences) != nil || userPreferences.PageSize != 10 {
		t.Fatal("owner could not save ten-row preference", userPatch.Recorder.Code, userPatch.Recorder.Body.String())
	}
	var session uuid.UUID
	if err := owner.QueryRow(ctx, `SELECT id FROM app.sessions WHERE principal_id=$1 ORDER BY created_at DESC LIMIT 1`, admin).Scan(&session); err != nil {
		t.Fatal(err)
	}
	if _, err := api.Exec(ctx, `SELECT * FROM app.update_admin_console_preferences($1,'{"pageSize":15}'::jsonb,false,'invalid')`, session); err == nil {
		t.Fatal("database accepted unsupported preference")
	}
	if _, err := api.Exec(ctx, `UPDATE app.administrator_preferences SET page_size=10 WHERE principal_id=$1`, admin); err == nil {
		t.Fatal("API gained direct administrator preference access")
	}
	var defaultValue string
	if err := owner.QueryRow(ctx, `SELECT pg_get_expr(d.adbin,d.adrelid) FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum WHERE d.adrelid='app.administrator_preferences'::regclass AND a.attname='page_size'`).Scan(&defaultValue); err != nil || defaultValue != "25" {
		t.Fatal("database default changed", defaultValue, err)
	}
}
