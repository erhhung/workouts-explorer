package accounts_test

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

func TestUnifiedPasswordResetPostgreSQL(t *testing.T) {
	if os.Getenv("M10_ADMIN_TEST_DISPOSABLE") != "1" {
		t.Skip("owned password-reset fixture required")
	}
	ctx := context.Background()
	cfg, err := pgxpool.ParseConfig(os.Getenv("MIGRATION_DATABASE_URL"))
	if err != nil || cfg.ConnConfig.Host != "127.0.0.1" || !strings.HasPrefix(cfg.ConnConfig.Database, "workouts_admin_test_") {
		t.Fatal("refusing non-test password-reset database")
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
	if err = os.WriteFile(file, []byte("initial synthetic reset password"), 0600); err != nil {
		t.Fatal(err)
	}
	if err = apiapp.BootstrapAdmin(ctx, owner, apiapp.BootstrapAdminOptions{Username: "admin", Email: "reset-admin@example.test", PasswordFile: file, PasswordMin: 12}); err != nil {
		t.Fatal(err)
	}
	server := apitestutil.IntegrationServer(t, db, &apitestutil.RecordingSender{})
	server.Config.RateLimitKey = []byte(uuid.NewString())
	handler, err := apiapp.NewHandlerContext(ctx, server.Config, db, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	call := func(path, body, cookie, csrf, bearer, origin string) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest("POST", path, strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		if cookie != "" {
			r.AddCookie(&http.Cookie{Name: apicore.SessionCookieName, Value: cookie})
		}
		if csrf != "" {
			r.Header.Set("X-CSRF-Token", csrf)
		}
		if bearer != "" {
			r.Header.Set("Authorization", "Bearer "+bearer)
		}
		if origin != "" {
			r.Header.Set("Origin", origin)
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}
	issue := func(principal uuid.UUID) string {
		t.Helper()
		token, verifier, err := apicore.RandomToken()
		if err != nil {
			t.Fatal(err)
		}
		if _, err = owner.Exec(ctx, `UPDATE app.password_resets SET revoked_at=clock_timestamp() WHERE principal_id=$1 AND used_at IS NULL AND revoked_at IS NULL`, principal); err != nil {
			t.Fatal(err)
		}
		if _, err = owner.Exec(ctx, `INSERT INTO app.password_resets(principal_id,verifier,delivery_state) VALUES($1,$2,'delivered')`, principal, verifier); err != nil {
			t.Fatal(err)
		}
		return token
	}
	principal, account := apitestutil.InsertSourceTestUser(t, owner)
	other, _ := apitestutil.InsertSourceTestUser(t, owner)
	oldCookie := apitestutil.InsertTestSession(t, db, principal, "cookie", "old-csrf")
	oldBearer := apitestutil.InsertTestSession(t, db, principal, "bearer", "")
	otherBearer := apitestutil.InsertTestSession(t, db, other, "bearer", "")
	password := "a newly chosen synthetic password"
	body := `{"password":"` + password + `","passwordConfirmation":"` + password + `"}`
	if result := call("/api/me/password", body, oldCookie, "", "", ""); result.Code != 403 {
		t.Fatal("missing CSRF accepted", result.Code)
	}
	if result := call("/api/me/password", `{"password":"short","passwordConfirmation":"short"}`, oldCookie, "old-csrf", "", ""); result.Code != 400 {
		t.Fatal("policy ignored", result.Code)
	}
	if result := call("/api/me/password", `{"password":"long enough password","passwordConfirmation":"mismatched password"}`, oldCookie, "old-csrf", "", ""); result.Code != 400 {
		t.Fatal("mismatch accepted", result.Code)
	}
	link := issue(principal)
	reset := call("/api/me/password", body, oldCookie, "old-csrf", "", "")
	if reset.Code != 200 {
		t.Fatal(reset.Code, reset.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, "POST", "/api/me/password", reset)
	var replacement generated.BrowserSession
	if err = json.Unmarshal(reset.Body.Bytes(), &replacement); err != nil || replacement.CsrfToken == "old-csrf" {
		t.Fatal("missing fresh session", err)
	}
	if len(reset.Result().Cookies()) != 1 || reset.Result().Cookies()[0].Name != apicore.SessionCookieName || reset.Result().Cookies()[0].Value == oldCookie {
		t.Fatal("owner cookie not renewed")
	}
	checkSession := func(bearer string) int {
		r := httptest.NewRequest("GET", "/api/session", nil)
		r.Header.Set("Authorization", "Bearer "+bearer)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w.Code
	}
	if checkSession(oldBearer) != 401 || checkSession(otherBearer) != 200 {
		t.Fatal("session revocation crossed identity boundary")
	}
	if result := call("/api/password-resets/identity", `{"token":"`+link+`"}`, "", "", "", ""); result.Code != 404 {
		t.Fatal("direct reset left email link usable", result.Code)
	}

	t.Run("email capability identity and atomic session", func(t *testing.T) {
		link = issue(principal)
		identity := call("/api/password-resets/identity", `{"token":"`+link+`"}`, "", "", "", "")
		if identity.Code != 200 || identity.Header().Get("Cache-Control") != "private, no-store" {
			t.Fatal(identity.Code, identity.Body.String())
		}
		var disclosed map[string]any
		_ = json.Unmarshal(identity.Body.Bytes(), &disclosed)
		if len(disclosed) != 1 || disclosed["username"] == nil {
			t.Fatal("identity leaked more than username")
		}
		payload := `{"token":"` + link + `","password":"` + password + `","passwordConfirmation":"` + password + `"}`
		if result := call("/api/password-resets", payload, "", "", "", "https://outside.example.test"); result.Code != 403 {
			t.Fatal("cross-origin session accepted", result.Code)
		}
		var original string
		_ = owner.QueryRow(ctx, `SELECT password_hash FROM app.authentication_principals WHERE id=$1`, principal).Scan(&original)
		_, err = owner.Exec(ctx, `CREATE FUNCTION app.synthetic_reset_failure() RETURNS trigger LANGUAGE plpgsql AS $fixture$ BEGIN RAISE EXCEPTION 'synthetic session failure'; END; $fixture$;CREATE TRIGGER synthetic_reset_failure BEFORE INSERT ON app.sessions FOR EACH ROW EXECUTE FUNCTION app.synthetic_reset_failure();`)
		if err != nil {
			t.Fatal(err)
		}
		failed := call("/api/password-resets", payload, "", "", "", "")
		_, err = owner.Exec(ctx, `DROP TRIGGER synthetic_reset_failure ON app.sessions;DROP FUNCTION app.synthetic_reset_failure();`)
		if err != nil {
			t.Fatal(err)
		}
		var preserved string
		_ = owner.QueryRow(ctx, `SELECT password_hash FROM app.authentication_principals WHERE id=$1`, principal).Scan(&preserved)
		if failed.Code != 503 || original != preserved {
			t.Fatal("session insertion failure did not roll back password")
		}
		if result := call("/api/password-resets/identity", `{"token":"`+link+`"}`, "", "", "", ""); result.Code != 200 {
			t.Fatal("failed session consumed reset token", result.Code)
		}
		result := call("/api/password-resets", payload, "", "", "", "")
		if result.Code != 200 {
			t.Fatal(result.Code, result.Body.String())
		}
		apitestutil.ValidateRecordedResponse(t, "POST", "/api/password-resets", result)
		if len(result.Result().Cookies()) != 1 || result.Result().Cookies()[0].Name != apicore.SessionCookieName {
			t.Fatal("recovery did not sign in owner")
		}
		if replay := call("/api/password-resets", payload, "", "", "", ""); replay.Code != 400 {
			t.Fatal("single-use token replay accepted", replay.Code)
		}
		if used := call("/api/password-resets/identity", `{"token":"`+link+`"}`, "", "", "", ""); used.Code != 404 {
			t.Fatal("used token disclosed identity", used.Code)
		}
	})
	t.Run("expired and disabled identities", func(t *testing.T) {
		_, err = owner.Exec(ctx, `DELETE FROM app.rate_limits WHERE operation='password_reset'`)
		if err != nil {
			t.Fatal(err)
		}
		link = issue(principal)
		verifier, _ := apicore.TokenVerifier(link)
		_, err = owner.Exec(ctx, `UPDATE app.password_resets SET issued_at=issued_at-interval '1 hour',expires_at=expires_at-interval '1 hour' WHERE verifier=$1`, verifier)
		if err != nil {
			t.Fatal(err)
		}
		if result := call("/api/password-resets/identity", `{"token":"`+link+`"}`, "", "", "", ""); result.Code != 404 {
			t.Fatal("expired token disclosed identity", result.Code)
		}
		link = issue(principal)
		_, err = owner.Exec(ctx, `UPDATE app.accounts SET state='disabled' WHERE id=$1`, account)
		if err != nil {
			t.Fatal(err)
		}
		if result := call("/api/password-resets/identity", `{"token":"`+link+`"}`, "", "", "", ""); result.Code != 404 {
			t.Fatal("disabled account disclosed identity", result.Code)
		}
		payload := `{"token":"` + link + `","password":"` + password + `","passwordConfirmation":"` + password + `"}`
		if result := call("/api/password-resets", payload, "", "", "", ""); result.Code != 400 {
			t.Fatal("disabled account recovered", result.Code)
		}
		_, err = owner.Exec(ctx, `UPDATE app.accounts SET state='active' WHERE id=$1`, account)
		if err != nil {
			t.Fatal(err)
		}
	})
	t.Run("bearer and administrator recovery", func(t *testing.T) {
		bearer := apitestutil.InsertTestSession(t, db, principal, "bearer", "")
		result := call("/api/me/password", body, "", "", bearer, "")
		var token generated.TokenSession
		if result.Code != 200 || json.Unmarshal(result.Body.Bytes(), &token) != nil || token.AccessToken == "" || len(result.Result().Cookies()) != 0 || checkSession(token.AccessToken) != 200 {
			t.Fatal("bearer replacement unavailable", result.Code)
		}
		var admin uuid.UUID
		if err = owner.QueryRow(ctx, `SELECT id FROM app.authentication_principals WHERE canonical_username='admin'`).Scan(&admin); err != nil {
			t.Fatal(err)
		}
		if result := call("/api/me/password", body, "", "", apitestutil.InsertTestSession(t, db, admin, "bearer", ""), ""); result.Code != 403 {
			t.Fatal("administrator accepted as owner", result.Code)
		}
		link = issue(admin)
		result = call("/api/password-resets", `{"token":"`+link+`","password":"`+password+`","passwordConfirmation":"`+password+`"}`, "", "", "", "")
		if result.Code != 200 || len(result.Result().Cookies()) != 1 || result.Result().Cookies()[0].Name != apicore.AdminSessionCookieName {
			t.Fatal("administrator recovery did not issue isolated cookie", result.Code, result.Body.String())
		}
		if checkSession(otherBearer) != 200 {
			t.Fatal("administrator recovery revoked owner sessions")
		}
	})
}
