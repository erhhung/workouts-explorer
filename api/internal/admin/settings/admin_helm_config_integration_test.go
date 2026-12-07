package settings_test

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	apiapp "github.com/erhhung/workouts-explorer/api"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/erhhung/workouts-explorer/internal/helmconfig"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestAdminHelmConfigurationPostgreSQL(t *testing.T) {
	if os.Getenv("M10_ADMIN_TEST_DISPOSABLE") != "1" {
		t.Skip("owned administrator fixture required")
	}
	ctx := context.Background()
	cfg, err := pgxpool.ParseConfig(os.Getenv("MIGRATION_DATABASE_URL"))
	if err != nil || cfg.ConnConfig.Host != "127.0.0.1" || !strings.HasPrefix(cfg.ConnConfig.Database, "workouts_admin_test_") {
		t.Fatal("refusing non-disposable database")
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
	password := filepath.Join(t.TempDir(), "password")
	_ = os.WriteFile(password, []byte("synthetic administrator password"), 0600)
	if err = apiapp.BootstrapAdmin(ctx, owner, apiapp.BootstrapAdminOptions{Username: "admin", Email: "helm-admin@example.test", PasswordFile: password, PasswordMin: 12}); err != nil {
		t.Fatal(err)
	}
	var admin uuid.UUID
	if err = owner.QueryRow(ctx, `SELECT id FROM app.authentication_principals WHERE canonical_username='admin'`).Scan(&admin); err != nil {
		t.Fatal(err)
	}
	user, _ := apitestutil.InsertSourceTestUser(t, owner)
	adminToken := apitestutil.InsertTestSession(t, db, admin, "bearer", "")
	userToken := apitestutil.InsertTestSession(t, db, user, "bearer", "")
	file := filepath.Join(t.TempDir(), "snapshot.json")
	server := apitestutil.IntegrationServer(t, db, &apitestutil.RecordingSender{})
	server.Config.HelmConfigurationFile = file
	handler, err := apiapp.NewHandlerContext(t.Context(), server.Config, db, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	call := func(token string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("GET", "/api/admin/helm-config", nil)
		if token != "" {
			r.Header.Set("Authorization", "Bearer "+token)
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}
	if r := call(""); r.Code != 401 {
		t.Fatal("anonymous access", r.Code)
	}
	if r := call(userToken); r.Code != 403 {
		t.Fatal("owner access", r.Code)
	}
	if r := call(adminToken); r.Code != 503 {
		t.Fatal("missing snapshot did not fail closed", r.Code)
	}
	for _, revision := range []int{1, 2} {
		s := helmconfig.Build(helmconfig.Reference{ReleaseName: "fixture", Namespace: "fixture", Revision: revision, ChartVersion: "0.1.0"}, map[string]any{"limit": 100}, map[string]any{"limit": 50, "unknownPassword": "never-return"}, helmconfig.Documentation{}, helmconfig.Policy{RedactedKeyPaths: []string{"unknownPassword"}})
		data, _ := json.Marshal(s)
		if err = os.WriteFile(file, data, 0600); err != nil {
			t.Fatal(err)
		}
		r := call(adminToken)
		if r.Code != 200 || r.Header().Get("Cache-Control") != "private, no-store" || strings.Contains(r.Body.String(), "never-return") {
			t.Fatal("administrator snapshot boundary", r.Code, r.Body.String())
		}
		apitestutil.ValidateRecordedResponse(t, "GET", "/api/admin/helm-config", r)
		var actual helmconfig.Snapshot
		if err = json.Unmarshal(r.Body.Bytes(), &actual); err != nil || actual.Revision != revision {
			t.Fatal("running API did not observe updated snapshot", err)
		}
	}
}
