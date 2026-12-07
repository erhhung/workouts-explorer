package sync_test

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	apiapp "github.com/erhhung/workouts-explorer/api"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

// This projection check consumes the owned worker completion fixture, not production jobs.
func TestDurableCoverageLimitProjectionPostgreSQL(t *testing.T) {
	if os.Getenv("M10_ADMIN_TEST_DISPOSABLE") != "1" {
		t.Skip("owned durable limit fixture required")
	}
	config, err := pgxpool.ParseConfig(os.Getenv("TILE_FIXTURE_ADMIN_DATABASE_URL"))
	if err != nil || config.ConnConfig.Host != "127.0.0.1" || config.ConnConfig.Database != "workouts_admin_test_durable_limit" {
		t.Fatal("refusing non-fixture database")
	}
	ctx := context.Background()
	admin, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer admin.Close()
	var account, parent, child, principal uuid.UUID
	err = admin.QueryRow(ctx, `SELECT j.account_id,j.parent_job_id,j.id,u.principal_id FROM app.job_events e JOIN app.jobs j ON j.id=e.job_id AND j.account_id=e.account_id JOIN app.users u ON u.account_id=j.account_id WHERE e.code='coverage-route-limit' ORDER BY e.id DESC LIMIT 1`).Scan(&account, &parent, &child, &principal)
	if err != nil {
		t.Fatal("seed the worker completion fixture first", err)
	}
	db, err := pgxpool.New(ctx, os.Getenv("API_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	token := apitestutil.InsertTestSession(t, db, principal, "bearer", "")
	server := apitestutil.IntegrationServer(t, db, &apitestutil.RecordingSender{})
	handler, err := apiapp.NewHandlerContext(t.Context(), server.Config, db, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range []uuid.UUID{parent, child} {
		for _, suffix := range []string{"", "/logs", "/events"} {
			path := "/api/jobs/" + apicore.CompactUUID(id) + suffix
			r := httptest.NewRequest("GET", path, nil)
			r.Header.Set("Authorization", "Bearer "+token)
			w := httptest.NewRecorder()
			handler.ServeHTTP(w, r)
			if w.Code != 200 || !strings.Contains(w.Body.String(), "query_incident_edges") || !strings.Contains(w.Body.String(), "60") {
				t.Fatalf("guard not visible for %s: %d %s", path, w.Code, w.Body.String())
			}
			apitestutil.ValidateRecordedResponse(t, "GET", path, w)
			if output := os.Getenv("DURABLE_LIMIT_REVIEW_OUTPUT"); output != "" && id == parent {
				var body any
				_ = json.Unmarshal(w.Body.Bytes(), &body)
				encoded, _ := json.MarshalIndent(body, "", "  ")
				name := "detail"
				if suffix == "/logs" {
					name = "logs"
				}
				if suffix == "/events" {
					name = "events"
				}
				if err = os.WriteFile(output+"/"+name+".json", encoded, 0600); err != nil {
					t.Fatal(err)
				}
			}
		}
	}
	other, _ := apitestutil.InsertSourceTestUser(t, admin)
	foreign := apitestutil.InsertTestSession(t, db, other, "bearer", "")
	r := httptest.NewRequest("GET", "/api/jobs/"+apicore.CompactUUID(parent), nil)
	r.Header.Set("Authorization", "Bearer "+foreign)
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, r)
	if w.Code != 404 {
		t.Fatal("foreign account could observe limit detail", w.Code)
	}
}
