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

func TestUploadAbandonedStatusIntegration(t *testing.T) {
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
	call := func(method, path string) *httptest.ResponseRecorder {
		t.Helper()
		request := httptest.NewRequest(method, path, nil)
		request.Header.Set("Authorization", "Bearer "+token)
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		return response
	}
	var abandonedID, canceledID, abandonedSession uuid.UUID
	for _, abandoned := range []bool{true, false} {
		session, batch, parent := uuid.New(), uuid.New(), uuid.New()
		tx := apitestutil.IntegrationAccountTransaction(t, setup, account)
		defer tx.Rollback(ctx)
		exec := func(query string, args ...any) {
			t.Helper()
			if _, err := tx.Exec(ctx, query, args...); err != nil {
				t.Fatal(err)
			}
		}
		exec(`INSERT INTO app.workout_upload_sessions(id,account_id,created_by,username_snapshot,file_count,max_concurrent_uploads,created_at,last_activity_at,expires_at)VALUES($1,$2,$3,'abandon-fixture',30,2,clock_timestamp()-interval '5 minutes',clock_timestamp()-interval '3 minutes',clock_timestamp()+CASE WHEN $4 THEN interval '-1 second' ELSE interval '1 hour' END)`, session, account, principal, abandoned)
		exec(`INSERT INTO app.jobs(id,account_id,kind,priority,parameters,progress_total)VALUES($1,$2,'manual-ingest',80,jsonb_build_object('uploadBatchId',upper(replace($3::uuid::text,'-',''))),30)`, parent, account, batch)
		exec(`INSERT INTO app.job_progress(job_id,account_id)VALUES($1,$2)`, parent, account)
		exec(`INSERT INTO app.workout_upload_batches(id,account_id,session_id,ordinal,provider_format,file_count,input_state,job_id)VALUES($1,$2,$3,1,'health-auto-export-json',30,'receiving',$4)`, batch, account, session, parent)
		exec(`INSERT INTO app.workout_upload_files(id,account_id,session_id,batch_id,ordinal,filename,expected_bytes,received_bytes,transfer_state,accepted_at,checksum_sha256,processing_state)
 SELECT gen_random_uuid(),$1,$2,$3,n,'HealthAutoExport-'||(date '2026-01-01'+n-1)::text||'.json',2,
 CASE WHEN n<=20 THEN 2 ELSE 0 END,CASE WHEN n<=20 THEN 'accepted' ELSE 'pending' END,
 CASE WHEN n<=20 THEN clock_timestamp() ELSE NULL END,CASE WHEN n<=20 THEN decode(repeat('00',32),'hex') ELSE NULL END,
 CASE WHEN n<=3 THEN 'succeeded' ELSE 'pending' END FROM generate_series(1,30)n`, account, session, batch)
		exec(`SELECT app.refresh_workout_upload_job($1)`, batch)
		if !abandoned {
			exec(`SELECT app.request_owned_upload_cancellation($1,$2)`, session, principal)
		}
		exec(`SELECT app.reconcile_workout_upload_sessions(34)`)
		if err := tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
		response := call("GET", "/api/jobs/"+apicore.CompactUUID(parent))
		var detail generated.JobDetail
		if response.Code != 200 || json.Unmarshal(response.Body.Bytes(), &detail) != nil {
			t.Fatal(response.Code, response.Body.String())
		}
		if detail.Status != "canceled" || detail.Progress.Current != 3 || detail.Progress.Total != 30 {
			t.Fatalf("stop execution/counts changed: %+v", detail)
		}
		if abandoned {
			abandonedID, abandonedSession = parent, session
			if detail.DisplayStatus == nil || *detail.DisplayStatus != generated.JobDisplayStatusAbandoned {
				t.Fatal("abandonment cause lost", response.Body.String())
			}
		} else {
			canceledID = parent
			if detail.DisplayStatus != nil && *detail.DisplayStatus == generated.JobDisplayStatusAbandoned {
				t.Fatal("explicit cancellation was labeled abandoned")
			}
		}
		apitestutil.ValidateRecordedResponse(t, http.MethodGet, "/api/jobs/"+detail.Id, response)
	}
	for status, want := range map[string]uuid.UUID{"abandoned": abandonedID, "canceled": canceledID} {
		path := "/api/jobs?page=1&pageSize=25&operation=manual-upload&status=" + status
		response := call("GET", path)
		var list generated.JobList
		if response.Code != 200 || json.Unmarshal(response.Body.Bytes(), &list) != nil || len(list.Items) != 1 || list.Pagination.TotalItems != 1 || list.Items[0].Id != apicore.CompactUUID(want) {
			t.Fatal("status filter mixed abandoned and canceled", status, response.Body.String())
		}
		if status == "abandoned" && (list.Items[0].DisplayStatus == nil || *list.Items[0].DisplayStatus != generated.JobDisplayStatusAbandoned) {
			t.Fatal("history lost abandonment")
		}
		apitestutil.ValidateRecordedResponse(t, http.MethodGet, path, response)
	}
	tx := apitestutil.IntegrationAccountTransaction(t, setup, account)
	defer tx.Rollback(ctx)
	var accepted bool
	if err := tx.QueryRow(ctx, `SELECT app.request_owned_upload_cancellation($1,$2)`, abandonedSession, principal).Scan(&accepted); err != nil || !accepted {
		t.Fatal(err)
	}
	var state string
	if err := tx.QueryRow(ctx, `SELECT state FROM app.workout_upload_sessions WHERE id=$1`, abandonedSession).Scan(&state); err != nil || state != "abandoned" {
		t.Fatal("late cancel overwrote abandonment", state, err)
	}
	var requests int
	if err := tx.QueryRow(ctx, `SELECT count(*)FROM app.workout_upload_cancellations WHERE session_id=$1`, abandonedSession).Scan(&requests); err != nil || requests != 0 {
		t.Fatal(requests, err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	other := apitestutil.IntegrationAccountTransaction(t, apiDB, uuid.New())
	defer other.Rollback(ctx)
	var leaked *string
	if err := other.QueryRow(ctx, `SELECT app.read_owned_upload_job_display_status($1)`, abandonedID).Scan(&leaked); err != nil || leaked != nil {
		t.Fatal("abandoned projection leaked", leaked, err)
	}
}
