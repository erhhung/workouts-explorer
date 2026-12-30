package preferences_test

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/erhhung/workouts-explorer/api/generated"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestBrowserOnlyTablePageSizePostgreSQL(t *testing.T) {
	dsn := os.Getenv("PROJECT_TABLE_PAGE_SIZE_TEST_DATABASE_URL")
	if dsn == "" || os.Getenv("PROJECT_TABLE_PAGE_SIZE_TEST_DISPOSABLE") != "1" {
		t.Skip("requires an explicitly disposable, migrated preference database")
	}
	config, err := pgxpool.ParseConfig(dsn)
	if err != nil || !strings.HasPrefix(config.ConnConfig.Database, "workouts_table_page_size_test_") ||
		(config.ConnConfig.Host != "127.0.0.1" && config.ConnConfig.Host != "localhost" && config.ConnConfig.Host != "::1") {
		t.Fatal("requires a named loopback preference database")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	config.MaxConns = 1
	owner, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer owner.Close()
	tx, err := owner.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := tx.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	var absent bool
	if err := tx.QueryRow(ctx, `SELECT NOT EXISTS(SELECT 1 FROM pg_attribute
		WHERE attrelid IN('app.preferences'::regclass,'app.administrator_preferences'::regclass)
		AND attname='page_size' AND NOT attisdropped)`).Scan(&absent); err != nil || !absent {
		t.Fatal("account-level table page size remains", err)
	}
	// Fixtures and all preference writes roll back, including the login trigger's timestamps.
	admin, session := uuid.New(), uuid.New()
	exec(`UPDATE app.authentication_principals SET canonical_username=$1 WHERE canonical_username='admin'`, "fixture-"+admin.String())
	exec(`INSERT INTO app.authentication_principals(id,role,username,canonical_username,email,canonical_email,canonicalization_version,password_hash,full_name)
		VALUES($1,'administrator','admin','admin',$2,$2,1,'unused','Preference Fixture')`, admin, admin.String()+"@example.test")
	exec(`INSERT INTO app.administrators(principal_id) VALUES($1)`, admin)
	exec(`INSERT INTO app.sessions(id,principal_id,credential_kind,credential_verifier,expires_at)
		VALUES($1::uuid,$2,'bearer',decode(replace(($1::uuid)::text,'-','')||replace(($1::uuid)::text,'-',''),'hex'),transaction_timestamp()+interval '1 hour')`, session, admin)
	exec("SET LOCAL ROLE workouts_api")
	read := func(query, want string, args ...any) {
		t.Helper()
		var actual string
		if err := tx.QueryRow(ctx, query, args...).Scan(&actual); err != nil || actual != want {
			t.Fatalf("preference result=%s want=%s err=%v", actual, want, err)
		}
	}
	read(`SELECT row_to_json(p)::text FROM app.read_admin_console_preferences($1) p`,
		`{"theme":"dark","units":"imperial","timezone":"UTC","clock_format":"12h","date_format":"mm/dd/yyyy","initialized":false}`, session)
	read(`SELECT row_to_json(p)::text FROM app.update_admin_console_preferences($1,$2,true,'fixture-init') p`,
		`{"theme":"light","units":"metric","timezone":"America/Denver","clock_format":"24h","date_format":"yyyy/mm/dd","initialized":true}`,
		session, `{"theme":"light","units":"metric","timezone":"America/Denver","clockFormat":"24h","dateFormat":"yyyy/mm/dd"}`)
	read(`SELECT row_to_json(p)::text FROM app.update_admin_console_preferences($1,'{"theme":"dark"}',true,'fixture-noop') p`,
		`{"theme":"light","units":"metric","timezone":"America/Denver","clock_format":"24h","date_format":"yyyy/mm/dd","initialized":true}`, session)
	for _, requested := range []string{`{}`, `{"theme":"dark"}`} {
		read(`SELECT initialized::text FROM app.update_admin_console_preferences($1,$2,false,'fixture-update')`, "true", session, requested)
	}
	reject := func(query, code string, args ...any) {
		t.Helper()
		exec("SAVEPOINT invalid_preference")
		_, err := tx.Exec(ctx, query, args...)
		var pgerr *pgconn.PgError
		if !errors.As(err, &pgerr) || pgerr.Code != code {
			t.Fatalf("expected SQLSTATE %s, got %v", code, err)
		}
		exec("ROLLBACK TO SAVEPOINT invalid_preference")
		exec("RELEASE SAVEPOINT invalid_preference")
	}
	for _, requested := range []string{
		`{"pageSize":10}`, `{"pageSize":100}`, `{"pageSize":null}`, `{"theme":"light","pageSize":25}`,
		`{"units":"unknown"}`, `{"timezone":"../UTC"}`, `{"clockFormat":"unknown"}`,
		`{"dateFormat":"unknown"}`, `{"theme":null}`, `[]`, `null`,
	} {
		reject(`SELECT * FROM app.update_admin_console_preferences($1,$2,false,'fixture-invalid')`, "22023", session, requested)
	}
	reject(`SELECT * FROM app.update_admin_console_preferences($1,'{}',false,'fixture-unauthorized')`, "42501", uuid.New())
	reject(`SELECT * FROM app.administrator_preferences`, "42501")
	reject(`UPDATE app.administrator_preferences SET theme='dark'`, "42501")
	exec("RESET ROLE")
	var initialized, updated time.Time
	if err := tx.QueryRow(ctx, `SELECT initialized_at,updated_at FROM app.administrator_preferences WHERE principal_id=$1`, admin).Scan(&initialized, &updated); err != nil || initialized.IsZero() || updated.IsZero() {
		t.Fatal("retained preference timestamps missing", err)
	}
}

func TestBrowserOnlyTablePageSizeHTTPPostgreSQL(t *testing.T) {
	ownerURL, apiURL := os.Getenv("PROJECT_TABLE_PAGE_SIZE_TEST_DATABASE_URL"), os.Getenv("PROJECT_TABLE_PAGE_SIZE_API_TEST_DATABASE_URL")
	if ownerURL == "" || apiURL == "" || os.Getenv("PROJECT_TABLE_PAGE_SIZE_TEST_DISPOSABLE") != "1" {
		t.Skip("requires an owned preference fixture and its restricted API login")
	}
	ownerConfig, ownerErr := pgxpool.ParseConfig(ownerURL)
	apiConfig, apiErr := pgxpool.ParseConfig(apiURL)
	if ownerErr != nil || apiErr != nil || !strings.HasPrefix(ownerConfig.ConnConfig.Database, "workouts_table_page_size_test_") ||
		(ownerConfig.ConnConfig.Host != "127.0.0.1" && ownerConfig.ConnConfig.Host != "localhost" && ownerConfig.ConnConfig.Host != "::1") ||
		apiConfig.ConnConfig.Host != ownerConfig.ConnConfig.Host || apiConfig.ConnConfig.Port != ownerConfig.ConnConfig.Port ||
		apiConfig.ConnConfig.Database != ownerConfig.ConnConfig.Database || apiConfig.ConnConfig.User != "workouts_api" {
		t.Fatal("requires matched loopback fixture endpoints and the real restricted API role")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	owner, err := pgxpool.NewWithConfig(ctx, ownerConfig)
	if err != nil {
		t.Fatal(err)
	}
	defer owner.Close()
	api, err := pgxpool.NewWithConfig(ctx, apiConfig)
	if err != nil {
		t.Fatal(err)
	}
	defer api.Close()
	var occupied bool
	if err := owner.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM app.authentication_principals WHERE canonical_username='admin')`).Scan(&occupied); err != nil || occupied {
		t.Fatal("HTTP preference test requires a fresh owned administrator fixture", err)
	}
	admin := apitestutil.InsertIngestTestAdministrator(t, owner)
	if _, err := owner.Exec(ctx, `UPDATE app.authentication_principals SET username='admin',canonical_username='admin' WHERE id=$1`, admin); err != nil {
		t.Fatal(err)
	}
	token := apitestutil.InsertTestSession(t, api, admin, "bearer", "")
	server := apitestutil.IntegrationServer(t, api, &apitestutil.RecordingSender{})
	handler := generated.Handler(server)
	call := func(method, body string, status int) map[string]any {
		t.Helper()
		request := apitestutil.CallEndpoint(method, "/api/admin/me/preferences", body, token, "")
		handler.ServeHTTP(request.Recorder, request.Request)
		if request.Recorder.Code != status {
			t.Fatalf("administrator preference HTTP status=%d want=%d", request.Recorder.Code, status)
		}
		if status != http.StatusOK {
			return nil
		}
		var value map[string]any
		if err := json.Unmarshal(request.Recorder.Body.Bytes(), &value); err != nil {
			t.Fatal(err)
		}
		if len(value) != 6 {
			t.Fatalf("administrator preference DTO has %d fields, want six", len(value))
		}
		for _, field := range []string{"theme", "units", "timezone", "clockFormat", "dateFormat", "initialized"} {
			if _, exists := value[field]; !exists {
				t.Fatal("administrator preference DTO lacks retained field", field)
			}
		}
		apitestutil.ValidateRecordedResponse(t, method, "/api/admin/me/preferences", request.Recorder)
		return value
	}
	if value := call(http.MethodGet, "", http.StatusOK); value["initialized"] != false {
		t.Fatal("fresh administrator preferences unexpectedly initialized")
	}
	saved := call(http.MethodPatch, `{"theme":"light","units":"metric","timezone":"America/Denver","clockFormat":"24h","dateFormat":"yyyy/mm/dd"}`, http.StatusOK)
	if saved["initialized"] != true || saved["theme"] != "light" || saved["dateFormat"] != "yyyy/mm/dd" {
		t.Fatal("retained administrator preference patch was not persisted")
	}
	snapshot := func() string {
		t.Helper()
		var value string
		if err := owner.QueryRow(ctx, `SELECT jsonb_build_object('preference',to_jsonb(p),
			'audits',(SELECT count(*) FROM app.audit_records WHERE actor_principal_id=$1),
			'jobs',(SELECT count(*) FROM app.jobs))::text FROM app.administrator_preferences p WHERE principal_id=$1`, admin).Scan(&value); err != nil {
			t.Fatal(err)
		}
		return value
	}
	before := snapshot()
	for _, body := range []string{`{"pageSize":10}`, `{"pageSize":25}`, `{"pageSize":50}`, `{"pageSize":75}`, `{"pageSize":100}`, `{"pageSize":null}`, `{"theme":"dark","pageSize":25}`} {
		call(http.MethodPatch, body, http.StatusBadRequest)
	}
	if before != snapshot() {
		t.Fatal("rejected pageSize patches changed preferences, timestamps, audit records or jobs")
	}
	if value := call(http.MethodGet, "", http.StatusOK); value["theme"] != "light" || value["timezone"] != "America/Denver" {
		t.Fatal("rejected pageSize patches changed the retained administrator response")
	}
}
