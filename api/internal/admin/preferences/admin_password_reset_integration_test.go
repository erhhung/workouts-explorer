package preferences_test

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	apiapp "github.com/erhhung/workouts-explorer/api"
	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestAuthenticatedAdminPasswordResetPostgreSQL(t *testing.T) {
	if os.Getenv("M10_ADMIN_TEST_DISPOSABLE") != "1" {
		t.Skip("owned admin-password fixture required")
	}
	ctx := context.Background()
	cfg, err := pgxpool.ParseConfig(os.Getenv("MIGRATION_DATABASE_URL"))
	if err != nil || cfg.ConnConfig.Host != "127.0.0.1" || !strings.HasPrefix(cfg.ConnConfig.Database, "workouts_admin_test_") {
		t.Fatal("refusing non-test administrator database")
	}
	owner, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer owner.Close()
	db, err := pgxpool.New(ctx, os.Getenv("API_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	file := filepath.Join(t.TempDir(), "password")
	initial := "initial synthetic administrator password"
	_ = os.WriteFile(file, []byte(initial), 0600)
	options := apiapp.BootstrapAdminOptions{Username: "admin", Email: "reset-admin@example.test", PasswordFile: file, PasswordMin: 12}
	if err = apiapp.BootstrapAdmin(ctx, owner, options); err != nil {
		t.Fatal(err)
	}
	var administrator uuid.UUID
	if err = owner.QueryRow(ctx, `SELECT id FROM app.authentication_principals WHERE canonical_username='admin'`).Scan(&administrator); err != nil {
		t.Fatal(err)
	}
	adminCookie := apitestutil.InsertTestSession(t, db, administrator, "cookie", "reset-csrf")
	adminBearer := apitestutil.InsertTestSession(t, db, administrator, "bearer", "")
	principal, _ := apitestutil.InsertSourceTestUser(t, owner)
	userBearer := apitestutil.InsertTestSession(t, db, principal, "bearer", "")
	var userSession uuid.UUID
	if err = owner.QueryRow(ctx, `SELECT id FROM app.sessions WHERE principal_id=$1`, principal).Scan(&userSession); err != nil {
		t.Fatal(err)
	}
	sender := &apitestutil.RecordingSender{}
	server := apitestutil.IntegrationServer(t, db, sender)
	handler, err := apiapp.NewHandlerContext(ctx, server.Config, db, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	call := func(method, path, body, cookie, csrf, bearer string) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		if body != "" {
			r.Header.Set("Content-Type", "application/json")
		}
		if cookie != "" {
			r.AddCookie(&http.Cookie{Name: apicore.AdminSessionCookieName, Value: cookie})
		}
		if csrf != "" {
			r.Header.Set("X-CSRF-Token", csrf)
		}
		if bearer != "" {
			r.Header.Set("Authorization", "Bearer "+bearer)
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}
	replacement := "changed from administrator reset form"
	body := `{"password":"` + replacement + `","passwordConfirmation":"` + replacement + `"}`
	if r := call("POST", "/api/admin/me/password", body, "", "", userBearer); r.Code != 403 {
		t.Fatal("ordinary session reset administrator", r.Code)
	}
	if r := call("POST", "/api/admin/me/password", body, adminCookie, "", ""); r.Code != 403 {
		t.Fatal("password reset accepted missing CSRF", r.Code)
	}
	if r := call("POST", "/api/admin/me/password", `{"password":"long synthetic password","passwordConfirmation":"different"}`, adminCookie, "reset-csrf", ""); r.Code != 400 {
		t.Fatal("mismatched password confirmation accepted", r.Code)
	}
	if r := call("POST", "/api/admin/me/password", `{"password":"short","passwordConfirmation":"short"}`, adminCookie, "reset-csrf", ""); r.Code != 400 {
		t.Fatal("password policy ignored", r.Code)
	}
	if _, err = owner.Exec(ctx, `INSERT INTO app.password_resets(principal_id,verifier) VALUES($1,decode(repeat('ab',32),'hex'))`, administrator); err != nil {
		t.Fatal(err)
	}
	var originalHash string
	_ = owner.QueryRow(ctx, `SELECT password_hash FROM app.authentication_principals WHERE id=$1`, administrator).Scan(&originalHash)
	if _, err = owner.Exec(ctx, `CREATE FUNCTION app.synthetic_replacement_session_failure() RETURNS trigger LANGUAGE plpgsql AS $fixture$ BEGIN RAISE EXCEPTION 'synthetic replacement-session failure'; END; $fixture$; CREATE TRIGGER synthetic_replacement_session_failure BEFORE INSERT ON app.sessions FOR EACH ROW EXECUTE FUNCTION app.synthetic_replacement_session_failure();`); err != nil {
		t.Fatal(err)
	}
	failed := call("POST", "/api/admin/me/password", body, adminCookie, "reset-csrf", "")
	if _, err = owner.Exec(ctx, `DROP TRIGGER synthetic_replacement_session_failure ON app.sessions;DROP FUNCTION app.synthetic_replacement_session_failure();`); err != nil {
		t.Fatal(err)
	}
	if failed.Code != 503 {
		t.Fatal("replacement-session failure was not reported", failed.Code, failed.Body.String())
	}
	var rollbackHash string
	_ = owner.QueryRow(ctx, `SELECT password_hash FROM app.authentication_principals WHERE id=$1`, administrator).Scan(&rollbackHash)
	if rollbackHash != originalHash || call("GET", "/api/admin/session", "", adminCookie, "", "").Code != 200 {
		t.Fatal("failed replacement revoked the old session or changed the password")
	}
	result := call("POST", "/api/admin/me/password", body, adminCookie, "reset-csrf", "")
	if result.Code != 200 {
		t.Fatal(result.Code, result.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, "POST", "/api/admin/me/password", result)
	cookies := result.Result().Cookies()
	if len(cookies) != 1 || cookies[0].Name != apicore.AdminSessionCookieName || cookies[0].Value == "" || cookies[0].Value == adminCookie || cookies[0].MaxAge < 0 {
		t.Fatal("administrator cookie was not replaced independently")
	}
	var renewed generated.BrowserSession
	if err = json.Unmarshal(result.Body.Bytes(), &renewed); err != nil || renewed.CsrfToken == "" || renewed.CsrfToken == "reset-csrf" {
		t.Fatal("fresh CSRF session was not returned", err)
	}
	if check := call("GET", "/api/admin/session", "", cookies[0].Value, "", ""); check.Code != 200 {
		t.Fatal("replacement cookie was not usable", check.Code)
	}
	if r := call("GET", "/api/admin/session", "", adminCookie, "", ""); r.Code != 401 {
		t.Fatal("current administrator session survived reset", r.Code)
	}
	if r := call("GET", "/api/admin/session", "", "", "", adminBearer); r.Code != 401 {
		t.Fatal("other administrator bearer session survived reset", r.Code)
	}
	if r := call("GET", "/api/session", "", "", "", userBearer); r.Code != 200 {
		t.Fatal("reset revoked another user's session", r.Code)
	}
	var hash string
	var outstanding int
	if err = owner.QueryRow(ctx, `SELECT password_hash FROM app.authentication_principals WHERE id=$1`, administrator).Scan(&hash); err != nil {
		t.Fatal(err)
	}
	valid, _, err := apicore.NewPasswordHasher(12).Verify(ctx, replacement, hash)
	if err != nil || !valid {
		t.Fatal("new password was not saved", err)
	}
	if err = owner.QueryRow(ctx, `SELECT count(*) FROM app.password_resets WHERE principal_id=$1 AND revoked_at IS NULL AND used_at IS NULL`, administrator).Scan(&outstanding); err != nil || outstanding != 0 {
		t.Fatal("outstanding email links survived direct reset", err)
	}
	if content, _ := os.ReadFile(file); string(content) != initial {
		t.Fatal("reset changed initialization password material")
	}
	if err = apiapp.BootstrapAdmin(ctx, owner, options); err != nil {
		t.Fatal("stale bootstrap password blocked existing administrator", err)
	}
	var preserved string
	_ = owner.QueryRow(ctx, `SELECT password_hash FROM app.authentication_principals WHERE id=$1`, administrator).Scan(&preserved)
	if preserved != hash {
		t.Fatal("bootstrap reset the newly selected password")
	}
	if _, err = db.Exec(ctx, `SELECT app.reset_admin_console_password($1,$2,$3,$4)`, userSession, hash, uuid.New(), "fixture"); err == nil {
		t.Fatal("database accepted owner-session password reset")
	}
	if len(sender.Messages) != 0 {
		t.Fatal("direct administrator reset sent email")
	}
	newBearer := apitestutil.InsertTestSession(t, db, administrator, "bearer", "")
	bearerResult := call("POST", "/api/admin/me/password", body, "", "", newBearer)
	if bearerResult.Code != 200 || len(bearerResult.Result().Cookies()) != 0 {
		t.Fatal("bearer reset did not replace its own credential kind", bearerResult.Code)
	}
	var bearerReplacement generated.TokenSession
	if err = json.Unmarshal(bearerResult.Body.Bytes(), &bearerReplacement); err != nil || bearerReplacement.AccessToken == "" {
		t.Fatal("bearer replacement missing", err)
	}
	if check := call("GET", "/api/admin/session", "", "", "", bearerReplacement.AccessToken); check.Code != 200 {
		t.Fatal("replacement bearer was not usable", check.Code)
	}
	login := call("POST", "/api/session", `{"username":"admin","password":"`+replacement+`"}`, "", "", "")
	if login.Code != 200 && login.Code != 201 {
		t.Fatal("administrator could not sign in with reset password", login.Code, login.Body.String())
	}
}
