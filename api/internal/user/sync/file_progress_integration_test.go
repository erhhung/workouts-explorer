package sync_test

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"os"
	"testing"

	apiapp "github.com/erhhung/workouts-explorer/api"
	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestIngestProcessingProgressIntegration(t *testing.T) {
	apiURL, migrationURL := os.Getenv("API_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL")
	if apiURL == "" || migrationURL == "" {
		t.Skip("dedicated API and migration databases required")
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	apiDB, err := pgxpool.New(ctx, apiURL)
	if err != nil {
		t.Fatal(err)
	}
	defer apiDB.Close()
	setup, err := pgxpool.New(ctx, migrationURL)
	if err != nil {
		t.Fatal(err)
	}
	defer setup.Close()
	server := apitestutil.IntegrationServer(t, apiDB, &apitestutil.RecordingSender{})
	handler, err := apiapp.NewHandlerContext(ctx, server.Config, apiDB, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	principal, account := apitestutil.InsertSourceTestUser(t, setup)
	bearer := apitestutil.InsertTestSession(t, apiDB, principal, "bearer", "")
	cookie := apitestutil.InsertTestSession(t, apiDB, principal, "cookie", "scope-csrf")
	source := apitestutil.CreateIntegrationSource(t, server, bearer, "Processing scope", "/data/workouts/processing")
	sourceID, _ := apicore.ParseCompactUUID(source.Id)
	apitestutil.SetIntegrationSourceStatus(t, setup, account, sourceID, "connected")
	read := func(id string) generated.JobDetail {
		t.Helper()
		call := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+id, "", bearer, "", false)
		var detail generated.JobDetail
		if call.Recorder.Code != http.StatusOK || json.Unmarshal(call.Recorder.Body.Bytes(), &detail) != nil {
			t.Fatalf("detail: %d %s", call.Recorder.Code, call.Recorder.Body.String())
		}
		apitestutil.ValidateRecordedResponse(t, http.MethodGet, "/api/jobs/"+id, call.Recorder)
		return detail
	}
	for _, allSkipped := range []bool{false, true} {
		call := apitestutil.RouteIngest(handler, `{"sourceIds":["`+source.Id+`"]}`, cookie, "scope-csrf", true)
		var accepted generated.IngestAccepted
		if call.Recorder.Code != http.StatusAccepted || json.Unmarshal(call.Recorder.Body.Bytes(), &accepted) != nil {
			t.Fatalf("enqueue: %s", call.Recorder.Body.String())
		}
		detail := read(accepted.JobId)
		childID, _ := apicore.ParseCompactUUID(detail.Children[0].Id)
		parentID, _ := apicore.ParseCompactUUID(accepted.JobId)
		lease := uuid.New()
		tx := apitestutil.IntegrationAccountTransaction(t, setup, account)
		var claimed bool
		if err := tx.QueryRow(ctx, `SELECT app.claim_job($1,'processing-scope',$2,interval '1 minute')`, childID, lease).Scan(&claimed); err != nil || !claimed {
			t.Fatal("claim", claimed, err)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO app.job_file_candidate_sets(job_id,account_id,source_id,candidate_count)VALUES($1,$2,$3,1709)`, childID, account, sourceID); err != nil {
			t.Fatal(err)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO app.job_file_candidates(job_id,account_id,source_id,relative_name,export_date,observed_size,modified_sec,modified_ns,device,inode,ctime_sec,ctime_ns,action)
		 SELECT $1,$2,$3,'HealthAutoExport-'||(date '2020-01-01'+n)::text||'.json',date '2020-01-01'+n,2,0,0,0,0,0,0,
		 CASE WHEN $4 OR n<=1705 THEN 'skip' ELSE 'process' END FROM generate_series(1,1709)n`, childID, account, sourceID, allSkipped); err != nil {
			t.Fatal(err)
		}
		var recorded bool
		if err := tx.QueryRow(ctx, `SELECT app.record_ingest_progress($1,'processing-scope',$2,1709,0,0,0,0,0,0,0)`, childID, lease).Scan(&recorded); err != nil || !recorded {
			t.Fatal("progress", recorded, err)
		}
		if err := tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
		wantTotal := int64(4)
		if allSkipped {
			wantTotal = 0
		}
		detail = read(accepted.JobId)
		for _, p := range []generated.JobProgress{detail.Progress, detail.Children[0].Progress} {
			if p.Current != 0 || p.Total != wantTotal || p.TotalKnown == nil || !*p.TotalKnown || p.FilesSkipped != 0 {
				t.Fatalf("frozen scope before skip traversal: %+v", p)
			}
		}
		tx = apitestutil.IntegrationAccountTransaction(t, setup, account)
		if !allSkipped {
			if err := tx.QueryRow(ctx, `SELECT app.record_ingest_progress($1,'processing-scope',$2,1709,1705,2,1,1,0,1,0)`, childID, lease).Scan(&recorded); err != nil || !recorded {
				t.Fatal("partial progress", recorded, err)
			}
		}
		if err := tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
		call = apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs?page=1&pageSize=25", "", bearer, "", false)
		var history generated.JobList
		if call.Recorder.Code != http.StatusOK || json.Unmarshal(call.Recorder.Body.Bytes(), &history) != nil {
			t.Fatalf("history: %s", call.Recorder.Body.String())
		}
		for _, item := range history.Items {
			if item.Id == accepted.JobId && (!allSkipped && (item.Progress.Current != 3 || item.Progress.Total != 4)) {
				t.Fatalf("history scope: %+v", item.Progress)
			}
		}
		call = apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/jobs/"+accepted.JobId+"/cancellation", `{}`, cookie, "scope-csrf", true)
		if call.Recorder.Code != http.StatusOK {
			t.Fatalf("cancel: %s", call.Recorder.Body.String())
		}
		tx = apitestutil.IntegrationAccountTransaction(t, setup, account)
		var finished bool
		if err := tx.QueryRow(ctx, `SELECT app.finish_job($1,'processing-scope',$2,'canceled')`, childID, lease).Scan(&finished); err != nil || !finished {
			t.Fatal("finish", finished, err)
		}
		if err := tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
		detail = read(accepted.JobId)
		if !allSkipped && (detail.Progress.Current != 3 || detail.Progress.Total != 4 || detail.Progress.FilesSucceeded != 2 || detail.Progress.FilesFailed != 1) {
			t.Fatalf("canceled scope: %+v", detail.Progress)
		}
		other := apitestutil.IntegrationAccountTransaction(t, apiDB, uuid.New())
		var leaked int
		if err := other.QueryRow(ctx, `SELECT count(*)FROM app.read_owned_ingest_processing_totals($1)`, []uuid.UUID{parentID, childID}).Scan(&leaked); err != nil || leaked != 0 {
			t.Fatal("processing scope ownership", leaked, err)
		}
		_ = other.Rollback(ctx)
	}
}
