package sync_test

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	apiapp "github.com/erhhung/workouts-explorer/api"
	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestUploadJobInventoryFilesIntegration(t *testing.T) {
	apiURL, migrationURL := os.Getenv("API_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL")
	if apiURL == "" || migrationURL == "" {
		t.Skip("dedicated API and migration databases required")
	}
	ctx := context.Background()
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
	token := apitestutil.InsertTestSession(t, apiDB, principal, "bearer", "")
	other, _ := apitestutil.InsertSourceTestUser(t, setup)
	foreign := apitestutil.InsertTestSession(t, apiDB, other, "bearer", "")
	call := func(path, auth string) *httptest.ResponseRecorder {
		request := httptest.NewRequest("GET", path, nil)
		request.Header.Set("Authorization", "Bearer "+auth)
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		return response
	}
	for _, reason := range []string{"receiving", "canceled", "abandoned"} {
		t.Run(reason, func(t *testing.T) {
			session, batch, parent := uuid.New(), uuid.New(), uuid.New()
			tx := apitestutil.IntegrationAccountTransaction(t, setup, account)
			defer tx.Rollback(ctx)
			exec := func(query string, args ...any) {
				t.Helper()
				if _, err := tx.Exec(ctx, query, args...); err != nil {
					t.Fatal(err)
				}
			}
			exec(`INSERT INTO app.workout_upload_sessions(id,account_id,created_by,username_snapshot,file_count,max_concurrent_uploads,created_at,last_activity_at,expires_at)VALUES($1,$2,$3,'inventory-fixture',7,2,clock_timestamp()-interval '10 minutes',clock_timestamp()-interval '6 minutes',clock_timestamp()+CASE WHEN $4='abandoned' THEN interval '-1 second' ELSE interval '1 hour' END)`, session, account, principal, reason)
			// A stale general-ingest writer must not replace the upload manifest's scope.
			exec(`INSERT INTO app.jobs(id,account_id,kind,priority,parameters,progress_total)VALUES($1,$2,'manual-ingest',80,jsonb_build_object('uploadBatchId',upper(replace($3::uuid::text,'-',''))),3)`, parent, account, batch)
			exec(`INSERT INTO app.job_progress(job_id,account_id)VALUES($1,$2)`, parent, account)
			exec(`INSERT INTO app.workout_upload_batches(id,account_id,session_id,ordinal,provider_format,file_count,input_state,job_id)VALUES($1,$2,$3,1,'health-auto-export-json',7,'receiving',$4)`, batch, account, session, parent)
			exec(`INSERT INTO app.workout_upload_files(id,account_id,session_id,batch_id,ordinal,filename,expected_bytes,received_bytes,transfer_state,accepted_at,checksum_sha256,processing_state,receive_token,receive_lease_expires_at)
 SELECT gen_random_uuid(),$1,$2,$3,n,'HealthAutoExport-'||(date '2026-12-20'-n)::text||'.json',2,
 CASE WHEN n IN(1,3,4,7)THEN 2 ELSE 0 END,
 CASE WHEN n=2 THEN 'failed' WHEN n=5 THEN 'receiving' WHEN n=6 THEN 'pending' ELSE 'accepted' END,
 CASE WHEN n IN(1,3,4,7)THEN clock_timestamp() ELSE NULL END,
 CASE WHEN n IN(1,3,4,7)THEN decode(repeat('00',32),'hex') ELSE NULL END,
 CASE WHEN n=1 THEN 'succeeded' WHEN n=3 THEN 'failed' WHEN n=4 THEN 'processing' ELSE 'pending' END,
  CASE WHEN n=5 THEN gen_random_uuid() ELSE NULL END,CASE WHEN n=5 THEN clock_timestamp()+interval '15 minutes' ELSE NULL END FROM generate_series(1,7)n`, account, session, batch)
			exec(`UPDATE app.workout_upload_files SET receive_attempt=2,failure_code='upload-interrupted',failure_summary='The file could not be transferred. Upload it again to retry.' WHERE batch_id=$1 AND ordinal=2`, batch)
			exec(`UPDATE app.workout_upload_files SET processing_state='succeeded',processing_skipped=true,processed_at=clock_timestamp()WHERE batch_id=$1 AND ordinal=7`, batch)
			if reason == "canceled" {
				exec(`SELECT app.request_owned_upload_cancellation($1,$2)`, session, principal)
			}
			if reason != "receiving" {
				exec(`SELECT app.reconcile_workout_upload_sessions(34)`)
			}
			if err := tx.Commit(ctx); err != nil {
				t.Fatal(err)
			}
			base := "/api/jobs/" + apicore.CompactUUID(parent) + "/files"
			var detail generated.JobDetail
			progressResponse := call("/api/jobs/"+apicore.CompactUUID(parent), token)
			if progressResponse.Code != 200 || json.Unmarshal(progressResponse.Body.Bytes(), &detail) != nil || detail.Progress.Total != 7 || detail.Progress.FilesSkipped != 1 || detail.Progress.FilesSucceeded != 1 {
				t.Fatal("upload progress lost manifest denominator", progressResponse.Code, progressResponse.Body.String())
			}
			response := call(base+"?page=1&pageSize=25", token)
			var list generated.JobFileList
			if response.Code != 200 || json.Unmarshal(response.Body.Bytes(), &list) != nil || len(list.Items) != 7 || list.Pagination.TotalItems != 7 {
				t.Fatal(response.Code, response.Body.String())
			}
			want := []string{"succeeded", "upload-failed", "processing-failed", "processing", "uploading", "upload-pending", "skipped"}
			if reason == "canceled" {
				want = []string{"succeeded", "upload-failed", "processing-failed", "processing-canceled", "upload-canceled", "upload-canceled", "skipped"}
			}
			if reason == "abandoned" {
				want = []string{"succeeded", "upload-failed", "processing-failed", "processing-canceled", "upload-failed", "upload-failed", "skipped"}
			}
			failures := int64(2)
			if reason == "abandoned" {
				failures = 4
			}
			if list.FailureCount == nil || *list.FailureCount != failures {
				t.Fatal("failure count", response.Body.String())
			}
			for i, file := range list.Items {
				if file.UploadOrdinal == nil || *file.UploadOrdinal != i+1 || file.Source.SourceId != nil || file.Source.DisplayName != "Browser uploads" || string(file.State) != want[i] || file.JobId != apicore.CompactUUID(parent) {
					t.Fatalf("inventory order/outcome lost: %+v want %s", file, want[i])
				}
			}
			apitestutil.ValidateRecordedResponse(t, http.MethodGet, base+"?page=1&pageSize=25", response)
			if list.Items[1].FailureSummary == nil || *list.Items[1].FailureSummary != "File could not be transferred after 2 tries. Upload it again to retry." {
				t.Fatal("final upload attempts not included in Files detail", response.Body.String())
			}
			wording := apitestutil.IntegrationAccountTransaction(t, setup, account)
			if _, err := wording.Exec(ctx, `UPDATE app.workout_upload_files SET receive_attempt=1 WHERE batch_id=$1 AND ordinal=2`, batch); err != nil {
				t.Fatal(err)
			}
			if err := wording.Commit(ctx); err != nil {
				t.Fatal(err)
			}
			response = call(base+"?page=1&pageSize=25", token)
			if json.Unmarshal(response.Body.Bytes(), &list) != nil || list.Items[1].FailureSummary == nil || *list.Items[1].FailureSummary != "File could not be transferred after 1 try. Upload it again to retry." {
				t.Fatal("singular attempt", response.Body.String())
			}
			wording = apitestutil.IntegrationAccountTransaction(t, setup, account)
			if _, err := wording.Exec(ctx, `UPDATE app.workout_upload_files SET failure_code='upload-transfer-interrupted',failure_summary='The file transfer was interrupted by a lost connection. Select it again in a new upload to retry.'WHERE batch_id=$1 AND ordinal=2`, batch); err != nil {
				t.Fatal(err)
			}
			if err := wording.Commit(ctx); err != nil {
				t.Fatal(err)
			}
			response = call(base+"?page=1&pageSize=25", token)
			if json.Unmarshal(response.Body.Bytes(), &list) != nil || list.Items[1].FailureSummary == nil || *list.Items[1].FailureSummary != "Connection was lost during file transfer. Upload it again to retry." {
				t.Fatal("shortened historical network failure", response.Body.String())
			}
			response = call(base+"?page=1&pageSize=2&failuresOnly=true", token)
			if response.Code != 200 || json.Unmarshal(response.Body.Bytes(), &list) != nil || list.Pagination.TotalItems != failures || len(list.Items) != 2 {
				t.Fatal("failure filter", response.Code, response.Body.String())
			}
			for _, file := range list.Items {
				if file.State != generated.JobFileStateUploadFailed && file.State != generated.JobFileStateProcessingFailed {
					t.Fatal("canceled entry leaked into failure filter", file.State)
				}
			}
			response = call(base+"?page=20&pageSize=2&failuresOnly=true", token)
			if response.Code != 200 || json.Unmarshal(response.Body.Bytes(), &list) != nil || list.Pagination.TotalItems != failures || len(list.Items) != 0 {
				t.Fatal("empty page lost totals", response.Code, response.Body.String())
			}
			response = call(base+"?page=2&pageSize=2", token)
			if response.Code != 200 || json.Unmarshal(response.Body.Bytes(), &list) != nil || len(list.Items) != 2 || *list.Items[0].UploadOrdinal != 3 || *list.Items[1].UploadOrdinal != 4 {
				t.Fatal("ordinal paging", response.Body.String())
			}
			if response := call(base, foreign); response.Code != 404 {
				t.Fatal("foreign inventory exposed", response.Code, response.Body.String())
			}
			if reason == "receiving" {
				cleanup := apitestutil.IntegrationAccountTransaction(t, setup, account)
				defer cleanup.Rollback(ctx)
				if _, err := cleanup.Exec(ctx, `SELECT app.request_owned_upload_cancellation($1,$2)`, session, principal); err != nil {
					t.Fatal(err)
				}
				if _, err := cleanup.Exec(ctx, `SELECT app.reconcile_workout_upload_sessions(34)`); err != nil {
					t.Fatal(err)
				}
				if err := cleanup.Commit(ctx); err != nil {
					t.Fatal(err)
				}
			}
		})
	}
}
