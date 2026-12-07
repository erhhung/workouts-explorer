package sync_test

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"os"
	"strings"
	"testing"

	apiapp "github.com/erhhung/workouts-explorer/api"
	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/erhhung/workouts-explorer/internal/config"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestTaskHistoryVisibilityPostgreSQL(t *testing.T) {
	if os.Getenv("M10_ADMIN_TEST_DISPOSABLE") != "1" {
		t.Skip("owned task-history fixture required")
	}
	ctx := context.Background()
	ownerConfig, err := pgxpool.ParseConfig(os.Getenv("MIGRATION_DATABASE_URL"))
	if err != nil || ownerConfig.ConnConfig.Host != "127.0.0.1" || !strings.HasPrefix(ownerConfig.ConnConfig.Database, "workouts_admin_test_") {
		t.Fatal("refusing non-test task-history database")
	}
	ownerConfig.ConnConfig.User, ownerConfig.ConnConfig.Password = "postgres", ""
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
	server := apitestutil.IntegrationServer(t, db, &apitestutil.RecordingSender{})
	principal, account := apitestutil.InsertSourceTestUser(t, owner)
	_, other := apitestutil.InsertSourceTestUser(t, owner)
	bearer := apitestutil.InsertTestSession(t, db, principal, "bearer", "")
	seed := func(account uuid.UUID, kind, status, createdAgo string, startedAgo *string, retry, parent *uuid.UUID) uuid.UUID {
		t.Helper()
		id := uuid.New()
		tx, err := owner.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer tx.Rollback(ctx)
		// Synthetic historical states bypass write transitions only during fixture seeding.
		if _, err := tx.Exec(ctx, `SET LOCAL session_replication_role=replica`); err != nil {
			t.Fatal(err)
		}
		_, err = tx.Exec(ctx, `INSERT INTO app.jobs(id,account_id,kind,priority,status,created_at,started_at,terminal_at,retry_of_job_id,parent_job_id)
            VALUES($1,$2,$3,10,$4,clock_timestamp()-$5::text::interval,
                CASE WHEN $6::text IS NOT NULL THEN clock_timestamp()-$6::text::interval END,
                CASE WHEN $4 IN ('succeeded','failed','canceled','partially_succeeded') THEN clock_timestamp()-COALESCE($6::text,$5::text)::interval+interval '1 second' END,$7,$8)`, id, account, kind, status, createdAgo, startedAgo, retry, parent)
		if err != nil {
			t.Fatal(err)
		}
		if err := tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
		return id
	}
	ago := func(value string) *string { return &value }
	old := seed(account, "manual_ingest", "succeeded", "200 days", ago("200 days"), nil, nil)
	late := seed(account, "manual_ingest", "succeeded", "200 days", ago("1 minute"), nil, nil)
	seed(account, "manual_ingest", "succeeded", "3 days", ago("3 days"), nil, nil)
	queued := seed(account, "scheduled_ingest", "queued", "2 days", nil, nil, nil)
	original := seed(account, "manual_ingest", "failed", "3 hours", ago("3 hours"), nil, nil)
	latest := seed(account, "manual_ingest", "succeeded", "1 hour", ago("1 hour"), &original, nil)
	newest := seed(account, "scheduled_ingest", "succeeded", "30 minutes", ago("30 minutes"), nil, nil)
	seed(account, "manual_ingest_source", "succeeded", "5 minutes", ago("5 minutes"), nil, &latest)
	foreign := seed(other, "manual_ingest", "succeeded", "1 minute", ago("1 minute"), nil, nil)
	stateHash := func() string {
		t.Helper()
		var hash string
		if err := owner.QueryRow(ctx, `SELECT md5(jsonb_agg(to_jsonb(j) ORDER BY id)::text) FROM app.jobs j WHERE account_id=$1`, account).Scan(&hash); err != nil {
			t.Fatal(err)
		}
		return hash
	}
	before := stateHash()
	list := func(policy config.TaskHistory, query string) generated.JobList {
		t.Helper()
		cfg := server.Config
		cfg.TaskHistory = &policy
		cfg.PageSizeMaximum = 1000
		handler, err := apiapp.NewHandlerContext(ctx, cfg, db, slog.New(slog.NewTextHandler(io.Discard, nil)))
		if err != nil {
			t.Fatal(err)
		}
		response := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs?"+query, "", bearer, "", false)
		if response.Recorder.Code != http.StatusOK {
			t.Fatalf("history: %d %s", response.Recorder.Code, response.Recorder.Body.String())
		}
		apitestutil.ValidateRecordedResponse(t, http.MethodGet, "/api/jobs", response.Recorder)
		var result generated.JobList
		if err := json.Unmarshal(response.Recorder.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		for _, item := range result.Items {
			if item.Id == apicore.CompactUUID(foreign) || item.Id == apicore.CompactUUID(original) {
				t.Fatal("history exposed a foreign account or consumed a row for an earlier retry")
			}
		}
		return result
	}
	policy := config.TaskHistory{MaxVisible: 3, MaxAgeDays: 180}
	first := list(policy, "page=1&pageSize=2")
	second := list(policy, "page=2&pageSize=2")
	if first.Pagination.TotalItems != 3 || first.Pagination.TotalPages != 2 || len(first.Items) != 2 || first.Items[0].Id != apicore.CompactUUID(newest) || first.Items[1].Id != apicore.CompactUUID(latest) || len(second.Items) != 1 || second.Items[0].Id != apicore.CompactUUID(queued) {
		t.Fatalf("visibility/pagination incorrect: first=%+v second=%+v", first, second)
	}
	manual := list(policy, "page=1&pageSize=50&operation=manual_sync")
	if manual.Pagination.TotalItems != 1 || len(manual.Items) != 1 || manual.Items[0].Id != apicore.CompactUUID(latest) {
		t.Fatal("operation filter reopened rows outside the configured history window")
	}
	large := list(policy, "page=1&pageSize=1000&maxVisible=0&maxAgeDays=0")
	if large.Pagination.TotalItems != 3 || large.Pagination.PageSize != 1000 || len(large.Items) != 3 {
		t.Fatal("page size or client parameters changed the server-controlled window")
	}
	aged := list(config.TaskHistory{MaxAgeDays: 180}, "page=1&pageSize=75")
	if aged.Pagination.TotalItems != 5 {
		t.Fatalf("age-only window=%d want5", aged.Pagination.TotalItems)
	}
	lateVisible, oldVisible := false, false
	for _, job := range aged.Items {
		lateVisible = lateVisible || job.Id == apicore.CompactUUID(late)
		oldVisible = oldVisible || job.Id == apicore.CompactUUID(old)
	}
	if !lateVisible || oldVisible {
		t.Fatal("age limit did not use started time, with creation fallback for queued jobs")
	}
	unlimited := list(config.TaskHistory{}, "page=1&pageSize=100")
	if unlimited.Pagination.TotalItems != 6 {
		t.Fatal("disabling visibility limits did not restore retained history")
	}
	hidden := apitestutil.CallEndpoint(http.MethodGet, "/api/jobs/"+apicore.CompactUUID(old), "", bearer, "")
	server.GetJob(hidden.Recorder, hidden.Request, apicore.CompactUUID(old))
	if hidden.Recorder.Code != http.StatusOK {
		t.Fatal("history visibility limit blocked direct access to a retained job")
	}
	if stateHash() != before {
		t.Fatal("reading limited history mutated or purged job records")
	}
	for _, role := range []string{"workouts_worker", "workouts_coverage_worker", "workouts_tiles"} {
		var granted bool
		if err := owner.QueryRow(ctx, `SELECT has_function_privilege($1,'app.read_job_history(text,text,integer,bigint,integer,integer,integer)','EXECUTE')`, role).Scan(&granted); err != nil || granted {
			t.Fatal("history helper exposed to another runtime role", role, err)
		}
	}
}
