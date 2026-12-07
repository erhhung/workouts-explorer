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
	"reflect"
	"strings"
	"testing"

	apiapp "github.com/erhhung/workouts-explorer/api"
	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestAdminConsolePreferencesPostgreSQL(t *testing.T) {
	if os.Getenv("M10_ADMIN_TEST_DISPOSABLE") != "1" {
		t.Skip("requires owned administrator-console fixture")
	}
	ctx := context.Background()
	ownerConfig, err := pgxpool.ParseConfig(os.Getenv("MIGRATION_DATABASE_URL"))
	if err != nil || ownerConfig.ConnConfig.Host != "127.0.0.1" || !strings.HasPrefix(ownerConfig.ConnConfig.Database, "workouts_admin_test_") {
		t.Fatal("refusing non-test administrator database")
	}
	owner, err := pgxpool.NewWithConfig(ctx, ownerConfig)
	if err != nil {
		t.Fatal(err)
	}
	defer owner.Close()
	db, err := pgxpool.New(ctx, os.Getenv("API_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	password := filepath.Join(t.TempDir(), "admin-password")
	if err = os.WriteFile(password, []byte("synthetic administrator console password"), 0600); err != nil {
		t.Fatal(err)
	}
	if err = apiapp.BootstrapAdmin(ctx, owner, apiapp.BootstrapAdminOptions{Username: "admin", Email: "bootstrap-admin@example.test", PasswordFile: password, PasswordMin: 12}); err != nil {
		t.Fatal(err)
	}
	var principal uuid.UUID
	if err = owner.QueryRow(ctx, `SELECT id FROM app.authentication_principals WHERE canonical_username='admin'`).Scan(&principal); err != nil {
		t.Fatal(err)
	}
	adminToken := apitestutil.InsertTestSession(t, db, principal, "cookie", "admin-console-csrf")
	sender := &apitestutil.RecordingSender{}
	server := apitestutil.IntegrationServer(t, db, sender)
	adminBearer := apitestutil.InsertTestSession(t, db, principal, "bearer", "")
	invite := apitestutil.CallEndpoint(http.MethodPost, "/api/admin/invitations", `{"email":"console-owner@example.test"}`, adminBearer, "")
	server.CreateInvitation(invite.Recorder, invite.Request, generated.CreateInvitationParams{})
	if invite.Recorder.Code != 201 {
		t.Fatal(invite.Recorder.Code, invite.Recorder.Body.String())
	}
	registration := apitestutil.CallEndpoint(http.MethodPost, "/api/registrations", `{"token":"`+apitestutil.MessageToken(t, sender.Last())+`","username":"consoleowner","fullName":"Owner Fixture","password":"synthetic owner console password","passwordConfirmation":"synthetic owner console password","timezone":"Pacific/Auckland"}`, "", "")
	server.CreateRegistration(registration.Recorder, registration.Request)
	if registration.Recorder.Code != 201 {
		t.Fatal(registration.Recorder.Code, registration.Recorder.Body.String())
	}
	var registered generated.Profile
	if err = json.Unmarshal(registration.Recorder.Body.Bytes(), &registered); err != nil {
		t.Fatal(err)
	}
	ownerToken := apitestutil.InsertTestSession(t, db, uuid.MustParse(registered.Id), "bearer", "")
	ownerPreferences := apitestutil.GetPreferences(t, server, ownerToken)
	handler, err := apiapp.NewHandlerContext(ctx, server.Config, db, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	call := func(method, path, body, cookie, csrf, bearer string) *httptest.ResponseRecorder {
		t.Helper()
		request := httptest.NewRequest(method, path, strings.NewReader(body))
		if body != "" {
			request.Header.Set("Content-Type", "application/json")
		}
		if cookie != "" {
			request.AddCookie(&http.Cookie{Name: apicore.AdminSessionCookieName, Value: cookie})
		}
		if csrf != "" {
			request.Header.Set("X-CSRF-Token", csrf)
		}
		if bearer != "" {
			request.Header.Set("Authorization", "Bearer "+bearer)
		}
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		return response
	}
	profile := call("GET", "/api/admin/me", "", adminToken, "", "")
	if profile.Code != 200 {
		t.Fatal(profile.Code, profile.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, "GET", "/api/admin/me", profile)
	var beforeProfile generated.AdminProfile
	if err = json.Unmarshal(profile.Body.Bytes(), &beforeProfile); err != nil {
		t.Fatal(err)
	}
	if beforeProfile.Username == nil || *beforeProfile.Username != "admin" || beforeProfile.Email == nil || string(*beforeProfile.Email) != "bootstrap-admin@example.test" || beforeProfile.FullName != "Administrator" {
		t.Fatal("bootstrap profile not used")
	}
	initial := call("GET", "/api/admin/me/preferences", "", adminToken, "", "")
	apitestutil.ValidateRecordedResponse(t, "GET", "/api/admin/me/preferences", initial)
	if !strings.Contains(initial.Body.String(), `"initialized":false`) {
		t.Fatal("administrator preferences borrowed initialized owner state")
	}
	if r := call("PATCH", "/api/admin/me", `{"fullName":"Riley Admin"}`, adminToken, "", ""); r.Code != 403 {
		t.Fatal("admin profile accepted missing CSRF", r.Code)
	}
	if r := call("PATCH", "/api/admin/me", `{"email":"changed@example.test"}`, adminToken, "admin-console-csrf", ""); r.Code != 400 {
		t.Fatal("read-only admin email was editable", r.Code)
	}
	updated := call("PATCH", "/api/admin/me", `{"fullName":"  Riley Admin  "}`, adminToken, "admin-console-csrf", "")
	if updated.Code != 200 || !strings.Contains(updated.Body.String(), `"fullName":"Riley Admin"`) {
		t.Fatal(updated.Code, updated.Body.String())
	}
	saved := call("PATCH", "/api/admin/me/preferences?initializeOnly=true", `{"theme":"light","units":"metric","timezone":"America/Denver","clockFormat":"24h","dateFormat":"dd/mm/yyyy","pageSize":50}`, adminToken, "admin-console-csrf", "")
	if saved.Code != 200 {
		t.Fatal(saved.Code, saved.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, "PATCH", "/api/admin/me/preferences", saved)
	var prefs generated.AdminPreferences
	if err = json.Unmarshal(saved.Body.Bytes(), &prefs); err != nil {
		t.Fatal(err)
	}
	if prefs.Initialized == nil || !*prefs.Initialized || prefs.Theme != "light" || prefs.Units != "metric" || prefs.Timezone != "America/Denver" || prefs.ClockFormat != "24h" || prefs.DateFormat != "dd/mm/yyyy" || prefs.PageSize != 50 {
		t.Fatalf("admin settings not persisted: %+v", prefs)
	}
	ignored := call("PATCH", "/api/admin/me/preferences?initializeOnly=true", `{"theme":"dark","timezone":"Asia/Tokyo"}`, adminToken, "admin-console-csrf", "")
	if ignored.Code != 200 || ignored.Body.String() != saved.Body.String() {
		t.Fatal("initialization replaced saved administrator preferences")
	}
	if got := apitestutil.GetPreferences(t, server, ownerToken); !reflect.DeepEqual(got, ownerPreferences) {
		t.Fatal("admin preferences altered ordinary user preferences")
	}
	if r := call("GET", "/api/admin/me/preferences", "", "", "", ownerToken); r.Code != 403 {
		t.Fatal("ordinary user read administrator preferences", r.Code)
	}
	if r := call("PATCH", "/api/admin/me/preferences", `{"workoutColumns":[]}`, adminToken, "admin-console-csrf", ""); r.Code != 400 {
		t.Fatal("owner-only preference accepted", r.Code)
	}
	if r := call("PATCH", "/api/admin/me/preferences", `{"timezone":"../UTC"}`, adminToken, "admin-console-csrf", ""); r.Code != 400 {
		t.Fatal("invalid administrator timezone accepted", r.Code)
	}
	avatar := call("GET", "/api/admin/me/avatar?fallback=true", "", adminToken, "", "")
	if avatar.Code != 200 || !strings.Contains(avatar.Body.String(), ">R</text>") {
		t.Fatal("administrator avatar did not use saved full name", avatar.Code)
	}
	if _, err = db.Exec(ctx, `SELECT * FROM app.administrator_preferences`); err == nil {
		t.Fatal("API can read raw administrator preferences without the session-bound routine")
	}
	var ownerSession uuid.UUID
	if err = owner.QueryRow(ctx, `SELECT id FROM app.sessions WHERE principal_id=$1 ORDER BY created_at DESC LIMIT 1`, uuid.MustParse(registered.Id)).Scan(&ownerSession); err != nil {
		t.Fatal(err)
	}
	var count int
	if err = db.QueryRow(ctx, `SELECT count(*) FROM app.read_admin_console_preferences($1)`, ownerSession).Scan(&count); err != nil || count != 0 {
		t.Fatal("database routine accepted an ordinary session", err)
	}
}
