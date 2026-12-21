package sync_test

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"os"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	apiapp "github.com/erhhung/workouts-explorer/api"
	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	syncapi "github.com/erhhung/workouts-explorer/api/internal/user/sync"
	"github.com/erhhung/workouts-explorer/internal/database"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestJobFilesRejectInvalidFailuresOnly(t *testing.T) {
	handler := apitestutil.TestHandler(t)
	for _, value := range []string{"invalid", "2", "null"} {
		path := "/api/jobs/" + apicore.CompactUUID(uuid.New()) + "/files?failuresOnly=" + value
		call := apitestutil.RouteJobRequest(handler, http.MethodGet, path, "", "", "", false)
		if call.Recorder.Code != http.StatusBadRequest {
			t.Fatalf("failuresOnly=%s status=%d body=%s", value, call.Recorder.Code, call.Recorder.Body.String())
		}
		apitestutil.ValidateRecordedResponse(t, http.MethodGet, path, call.Recorder)
	}
}

// Malformed failed paths are synthetic legacy read-model rows for redaction,
// not schema-29 discovery inputs. Successful rows use real frozen candidates.
func TestJobFailedFilePaginationIntegration(t *testing.T) {
	databaseURL, migrationURL := os.Getenv("API_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL")
	if databaseURL == "" || migrationURL == "" {
		t.Skip("API_DATABASE_URL and MIGRATION_DATABASE_URL are required")
	}
	ctx := context.Background()
	apiDB, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	defer apiDB.Close()
	adminDB, err := pgxpool.New(ctx, migrationURL)
	if err != nil {
		t.Fatal(err)
	}
	defer adminDB.Close()
	server := apitestutil.IntegrationServer(t, apiDB, &apitestutil.RecordingSender{})
	routerContext, cancel := context.WithCancel(ctx)
	defer cancel()
	handler, err := apiapp.NewHandlerContext(routerContext, server.Config, apiDB, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	principal, account := apitestutil.InsertSourceTestUser(t, adminDB)
	bearer := apitestutil.InsertTestSession(t, apiDB, principal, "bearer", "")
	sourceIDs := make([]string, 0, 3)
	for _, name := range []string{"A", "B", "Empty"} {
		source := apitestutil.CreateIntegrationSource(t, server, bearer, "File pagination "+name, "/data/workouts/file-pagination-"+name)
		id, _ := apicore.ParseCompactUUID(source.Id)
		apitestutil.SetIntegrationSourceStatus(t, adminDB, account, id, "connected")
		sourceIDs = append(sourceIDs, source.Id)
	}
	body, err := json.Marshal(map[string]any{"sourceIds": sourceIDs})
	if err != nil {
		t.Fatal(err)
	}
	enqueued := apitestutil.RouteIngest(handler, string(body), bearer, "", false)
	var accepted generated.IngestAccepted
	if enqueued.Recorder.Code != http.StatusAccepted || json.Unmarshal(enqueued.Recorder.Body.Bytes(), &accepted) != nil {
		t.Fatalf("enqueue status=%d body=%s", enqueued.Recorder.Code, enqueued.Recorder.Body.String())
	}
	detailed := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+accepted.JobId, "", bearer, "", false)
	var detail generated.JobDetail
	if detailed.Recorder.Code != http.StatusOK || json.Unmarshal(detailed.Recorder.Body.Bytes(), &detail) != nil || len(detail.Children) != 3 {
		t.Fatalf("detail status=%d body=%s", detailed.Recorder.Code, detailed.Recorder.Body.String())
	}
	children := make(map[string]string)
	for _, child := range detail.Children {
		children[child.Source.SourceId] = child.Id
	}
	var failedIDs []string
	ordinal := 0
	for index, counts := range [][2]int{{30, 3}, {1, 2}} {
		childID, _ := apicore.ParseCompactUUID(children[sourceIDs[index]])
		sourceID, _ := apicore.ParseCompactUUID(sourceIDs[index])
		lease := uuid.New()
		tx := apitestutil.IntegrationAccountTransaction(t, adminDB, account)
		defer tx.Rollback(ctx)
		var claimed bool
		if err := tx.QueryRow(ctx, `SELECT app.claim_job($1,'failed-file-pagination',$2,interval '5 minutes')`, childID, lease).Scan(&claimed); err != nil || !claimed {
			t.Fatalf("claim=%t err=%v", claimed, err)
		}
		var fenced uuid.UUID
		if err := tx.QueryRow(ctx, `SELECT source_id FROM app.fence_ingest_job($1,'failed-file-pagination',$2,$3)`, childID, lease, database.SupportedSchemaVersion).Scan(&fenced); err != nil || fenced != sourceID {
			t.Fatalf("fence source=%s err=%v", fenced, err)
		}
		names, modified := apitestutil.RecordIngestReceiptFixtureManifest(t, ctx, tx, childID, "failed-file-pagination", lease,
			time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC), counts[0])
		for n := range counts[0] + counts[1] {
			fileID := uuid.New()
			state := "succeeded"
			if n >= counts[0] {
				state = "failed"
				failedIDs = append(failedIDs, apicore.CompactUUID(fileID))
			}
			created := time.Date(2026, 1, 1, 0, 0, ordinal, 0, time.UTC)
			ordinal++
			name := "private-directory/file-" + strconv.Itoa(ordinal) + ".json"
			if state == "succeeded" {
				name = names[n]
			}
			if _, err := tx.Exec(ctx, `INSERT INTO app.source_files(id,account_id,source_id,job_id,relative_name,size_bytes,modified_at,state,processing_started_at,created_at)
				VALUES($1,$2,$3,$4,$5,1,$7,'processing',$6,$6)`, fileID, account, sourceID, childID, name, created, modified); err != nil {
				t.Fatal(err)
			}
			if _, err := tx.Exec(ctx, `UPDATE app.source_files SET state=$2,processed_at=clock_timestamp(),
				checksum_sha256=CASE WHEN $2='succeeded' THEN decode(repeat('ab',32),'hex') END,
				failure_code=CASE WHEN $2='failed' THEN 'private-failure-code' END,
				failure_summary=CASE WHEN $2='failed' THEN 'private failure details' END WHERE id=$1`, fileID, state); err != nil {
				t.Fatal(err)
			}
		}
		var recorded bool
		if err := tx.QueryRow(ctx, `SELECT app.record_ingest_progress($1,'failed-file-pagination',$2,$3,0,$4,$5,1,0,0,0)`,
			childID, lease, counts[0]+counts[1], counts[0], counts[1]).Scan(&recorded); err != nil || !recorded {
			t.Fatalf("record synthetic imported workout=%t err=%v", recorded, err)
		}
		if err := tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
		tx = apitestutil.IntegrationAccountTransaction(t, adminDB, account)
		defer tx.Rollback(ctx)
		var finished bool
		if err := tx.QueryRow(ctx, `SELECT app.finish_job($1,'failed-file-pagination',$2,'failed','source-file-invalid','Synthetic file failures.')`, childID, lease).Scan(&finished); err != nil || !finished {
			t.Fatalf("finish=%t err=%v", finished, err)
		}
		if err := tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
	}
	read := func(jobID, query string, total int64, count int) generated.JobFileList {
		t.Helper()
		path := "/api/jobs/" + jobID + "/files" + query
		call := apitestutil.RouteJobRequest(handler, http.MethodGet, path, "", bearer, "", false)
		var result generated.JobFileList
		if call.Recorder.Code != http.StatusOK || json.Unmarshal(call.Recorder.Body.Bytes(), &result) != nil {
			t.Fatalf("%s status=%d body=%s", path, call.Recorder.Code, call.Recorder.Body.String())
		}
		apitestutil.ValidateRecordedResponse(t, http.MethodGet, path, call.Recorder)
		if result.Pagination.TotalItems != total || len(result.Items) != count || result.Pagination != apicore.Pagination(result.Pagination.Page, result.Pagination.PageSize, total) {
			t.Fatalf("%s pagination=%+v count=%d, want total=%d count=%d", path, result.Pagination, len(result.Items), total, count)
		}
		for _, secret := range []string{"private-directory", "private-failure-code", "private failure details"} {
			if strings.Contains(call.Recorder.Body.String(), secret) {
				t.Fatalf("%s leaks %s", path, secret)
			}
		}
		return result
	}
	all := read(accepted.JobId, "", 36, 25)
	for _, item := range all.Items {
		if item.State != generated.JobFileState("succeeded") {
			t.Fatal("fixture must put failures beyond the first unfiltered page")
		}
	}
	explicitFalse := read(accepted.JobId, "?failuresOnly=false", 36, 25)
	if !slices.EqualFunc(all.Items, explicitFalse.Items, func(a, b generated.JobFile) bool { return a.Id == b.Id }) {
		t.Fatal("false filter changes unfiltered ordering")
	}
	read(accepted.JobId, "?page=2&failuresOnly=false", 36, 11)
	read(accepted.JobId, "?page=3", 36, 0)
	filtered := read(accepted.JobId, "?failuresOnly=true", 5, 5)
	for index, item := range filtered.Items {
		if item.Id != failedIDs[index] || string(item.State) != "failed" || item.FailureCode == nil || *item.FailureCode != "source-file-invalid" ||
			item.FailureSummary == nil || *item.FailureSummary != "A source file could not be processed." {
			t.Fatalf("unexpected safe failed file: %+v", item)
		}
	}
	var pagedIDs []string
	for page, count := range []int{2, 2, 1, 0} {
		result := read(accepted.JobId, "?failuresOnly=true&pageSize=2&page="+strconv.Itoa(page+1), 5, count)
		for _, item := range result.Items {
			pagedIDs = append(pagedIDs, item.Id)
		}
	}
	if !slices.Equal(pagedIDs, failedIDs) {
		t.Fatalf("filtered pages=%v want=%v", pagedIDs, failedIDs)
	}
	for index, counts := range [][2]int{{33, 3}, {3, 2}, {0, 0}} {
		child := children[sourceIDs[index]]
		read(child, "?failuresOnly=true", int64(counts[1]), counts[1])
		read(child, "?failuresOnly=true&page=2", int64(counts[1]), 0)
		read(child, "?failuresOnly=false&pageSize=100", int64(counts[0]), counts[0])
	}
	foreignPrincipal, foreignAccount := apitestutil.InsertSourceTestUser(t, adminDB)
	foreignBearer := apitestutil.InsertTestSession(t, apiDB, foreignPrincipal, "bearer", "")
	for _, jobID := range []string{accepted.JobId, children[sourceIDs[0]], children[sourceIDs[1]], apicore.CompactUUID(uuid.New())} {
		path := "/api/jobs/" + jobID + "/files?failuresOnly=true"
		call := apitestutil.RouteJobRequest(handler, http.MethodGet, path, "", foreignBearer, "", false)
		if call.Recorder.Code != http.StatusNotFound {
			t.Fatalf("foreign files status=%d body=%s", call.Recorder.Code, call.Recorder.Body.String())
		}
		id, _ := apicore.ParseCompactUUID(jobID)
		tx := apitestutil.IntegrationAccountTransaction(t, apiDB, foreignAccount)
		var rows, total int64
		if err := tx.QueryRow(ctx, `SELECT (SELECT count(*) FROM app.read_owned_job_files($1,100,0,true)), app.count_owned_job_rows($1,'failed_file')`, id).Scan(&rows, &total); err != nil || rows != 0 || total != 0 {
			t.Fatalf("foreign helper rows=%d total=%d err=%v", rows, total, err)
		}
		_ = tx.Rollback(ctx)
	}
	parentID, _ := apicore.ParseCompactUUID(accepted.JobId)
	tx := apitestutil.IntegrationAccountTransaction(t, apiDB, account)
	defer tx.Rollback(ctx)
	var legacy, unfiltered, failures, windowTotal int64
	if err := tx.QueryRow(ctx, `SELECT (SELECT count(*) FROM app.read_owned_job_files($1,100,0)),
		(SELECT count(*) FROM app.read_owned_job_files($1,100,0,false)),
		(SELECT count(*) FROM app.read_owned_job_files($1,100,0,true)),
		(SELECT total_count FROM app.read_owned_job_files($1,1,4,true))`, parentID).Scan(&legacy, &unfiltered, &failures, &windowTotal); err != nil || legacy != 36 || unfiltered != 36 || failures != 5 || windowTotal != 5 {
		t.Fatalf("read ABIs legacy=%d unfiltered=%d failures=%d windowTotal=%d err=%v", legacy, unfiltered, failures, windowTotal, err)
	}
	_ = tx.Rollback(ctx)

	// Imported workouts must keep failed sources retryable without rerunning
	// the successful source sibling or losing the original failure evidence.
	emptyChildID, _ := apicore.ParseCompactUUID(children[sourceIDs[2]])
	lease := uuid.New()
	tx = apitestutil.IntegrationAccountTransaction(t, adminDB, account)
	var claimed, finished bool
	if err := tx.QueryRow(ctx, `SELECT app.claim_job($1,'failed-file-pagination',$2,interval '5 minutes')`, emptyChildID, lease).Scan(&claimed); err != nil || !claimed {
		t.Fatalf("empty source claim=%t err=%v", claimed, err)
	}
	if err := tx.QueryRow(ctx, `SELECT app.finish_job($1,'failed-file-pagination',$2,'succeeded')`, emptyChildID, lease).Scan(&finished); err != nil || !finished {
		t.Fatalf("empty source finish=%t err=%v", finished, err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	partial := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+accepted.JobId, "", bearer, "", false)
	var partialDetail generated.JobDetail
	if partial.Recorder.Code != http.StatusOK || json.Unmarshal(partial.Recorder.Body.Bytes(), &partialDetail) != nil || string(partialDetail.Status) != "partially_succeeded" {
		t.Fatalf("file partial parent status=%d body=%s", partial.Recorder.Code, partial.Recorder.Body.String())
	}
	retried := apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/jobs/"+accepted.JobId+"/retry", `{}`, bearer, "", false)
	var retry generated.IngestAccepted
	if retried.Recorder.Code != http.StatusAccepted || json.Unmarshal(retried.Recorder.Body.Bytes(), &retry) != nil {
		t.Fatalf("partial retry status=%d body=%s", retried.Recorder.Code, retried.Recorder.Body.String())
	}
	retryCall := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+retry.JobId, "", bearer, "", false)
	var retryDetail generated.JobDetail
	if retryCall.Recorder.Code != http.StatusOK || json.Unmarshal(retryCall.Recorder.Body.Bytes(), &retryDetail) != nil || len(retryDetail.Children) != 2 {
		t.Fatalf("partial retry children status=%d body=%s", retryCall.Recorder.Code, retryCall.Recorder.Body.String())
	}
	for _, child := range retryDetail.Children {
		if child.Source.SourceId == sourceIDs[2] || child.RetryOfJobId == nil || *child.RetryOfJobId != children[child.Source.SourceId] {
			t.Fatalf("partial retry includes successful source or loses child lineage: %+v", child)
		}
	}
	read(accepted.JobId, "?failuresOnly=true", 5, 5)
}

func TestJobHistoryCancellationIntentIntegration(t *testing.T) {
	databaseURL, migrationURL := os.Getenv("API_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL")
	if databaseURL == "" || migrationURL == "" {
		t.Skip("dedicated API and migration databases required")
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	apiDB, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	defer apiDB.Close()
	adminDB, err := pgxpool.New(ctx, migrationURL)
	if err != nil {
		t.Fatal(err)
	}
	defer adminDB.Close()
	server := apitestutil.IntegrationServer(t, apiDB, &apitestutil.RecordingSender{})
	handler, err := apiapp.NewHandlerContext(ctx, server.Config, apiDB, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	principal, account := apitestutil.InsertSourceTestUser(t, adminDB)
	bearer := apitestutil.InsertTestSession(t, apiDB, principal, "bearer", "")
	cookie := apitestutil.InsertTestSession(t, apiDB, principal, "cookie", "cancel-csrf")
	source := apitestutil.CreateIntegrationSource(t, server, bearer, "Cancellation source", "/data/workouts/cancellation")
	sourceID, _ := apicore.ParseCompactUUID(source.Id)
	apitestutil.SetIntegrationSourceStatus(t, adminDB, account, sourceID, "connected")
	acceptedCall := apitestutil.RouteIngest(handler, `{"sourceIds":["`+source.Id+`"]}`, cookie, "cancel-csrf", true)
	var accepted generated.IngestAccepted
	if acceptedCall.Recorder.Code != http.StatusAccepted || json.Unmarshal(acceptedCall.Recorder.Body.Bytes(), &accepted) != nil {
		t.Fatalf("enqueue failed: %s", acceptedCall.Recorder.Body.String())
	}
	call := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+accepted.JobId, "", cookie, "", true)
	var detail generated.JobDetail
	if call.Recorder.Code != http.StatusOK || json.Unmarshal(call.Recorder.Body.Bytes(), &detail) != nil || len(detail.Children) != 1 {
		t.Fatalf("detail failed: %s", call.Recorder.Body.String())
	}
	child, _ := apicore.ParseCompactUUID(detail.Children[0].Id)
	lease := uuid.New()
	tx := apitestutil.IntegrationAccountTransaction(t, adminDB, account)
	defer tx.Rollback(ctx)
	var claimed bool
	if err = tx.QueryRow(ctx, `SELECT app.claim_job($1,'cancel-history',$2,interval '1 minute')`, child, lease).Scan(&claimed); err != nil || !claimed {
		t.Fatal("claim", claimed, err)
	}
	if err = tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	call = apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/jobs/"+accepted.JobId+"/cancellation", `{}`, cookie, "cancel-csrf", true)
	if call.Recorder.Code != http.StatusOK {
		t.Fatalf("cancellation failed: %s", call.Recorder.Body.String())
	}
	call = apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs?page=1&pageSize=25", "", cookie, "", true)
	var list generated.JobList
	if call.Recorder.Code != http.StatusOK || json.Unmarshal(call.Recorder.Body.Bytes(), &list) != nil {
		t.Fatalf("history failed: %s", call.Recorder.Body.String())
	}
	if len(list.Items) != 1 || list.Items[0].Id != accepted.JobId || list.Items[0].Status != "running" || list.Items[0].CancelRequested == nil || !*list.Items[0].CancelRequested {
		t.Fatalf("active cancellation intent missing from history: %s", call.Recorder.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodGet, "/api/jobs?page=1&pageSize=25", call.Recorder)
	tx = apitestutil.IntegrationAccountTransaction(t, adminDB, account)
	defer tx.Rollback(ctx)
	var finished bool
	if err = tx.QueryRow(ctx, `SELECT app.finish_job($1,'cancel-history',$2,'canceled')`, child, lease).Scan(&finished); err != nil || !finished {
		t.Fatal("finish", finished, err)
	}
	if err = tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
}

func TestJobOwnerAPIsIntegration(t *testing.T) {
	databaseURL, migrationURL := os.Getenv("API_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL")
	if databaseURL == "" || migrationURL == "" {
		t.Skip("API_DATABASE_URL and MIGRATION_DATABASE_URL are required")
	}
	ctx := context.Background()
	apiDB, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	defer apiDB.Close()
	adminDB, err := pgxpool.New(ctx, migrationURL)
	if err != nil {
		t.Fatal(err)
	}
	defer adminDB.Close()
	server := apitestutil.IntegrationServer(t, apiDB, &apitestutil.RecordingSender{})
	routerContext, cancel := context.WithCancel(ctx)
	defer cancel()
	handler, err := apiapp.NewHandlerContext(routerContext, server.Config, apiDB, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}

	principalID, accountID := apitestutil.InsertSourceTestUser(t, adminDB)
	bearer := apitestutil.InsertTestSession(t, apiDB, principalID, "bearer", "")
	sourceA := apitestutil.CreateIntegrationSource(t, server, bearer, "Job source A", "/data/workouts/job-source-a")
	sourceB := apitestutil.CreateIntegrationSource(t, server, bearer, "Job source B", "/data/workouts/job-source-b")
	for _, source := range []generated.Source{sourceA, sourceB} {
		id, _ := apicore.ParseCompactUUID(source.Id)
		apitestutil.SetIntegrationSourceStatus(t, adminDB, accountID, id, "connected")
	}
	cookie := apitestutil.InsertTestSession(t, apiDB, principalID, "cookie", "jobs-csrf")
	enqueued := apitestutil.RouteIngest(handler, `{"sourceIds":["`+sourceB.Id+`","`+sourceA.Id+`"]}`, cookie, "jobs-csrf", true)
	if enqueued.Recorder.Code != http.StatusAccepted {
		t.Fatalf("enqueue status=%d body=%s", enqueued.Recorder.Code, enqueued.Recorder.Body.String())
	}
	var accepted generated.IngestAccepted
	if err := json.Unmarshal(enqueued.Recorder.Body.Bytes(), &accepted); err != nil {
		t.Fatal(err)
	}

	listed := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs?page=1&pageSize=1", "", bearer, "", false)
	if listed.Recorder.Code != http.StatusOK {
		t.Fatalf("list status=%d body=%s", listed.Recorder.Code, listed.Recorder.Body.String())
	}
	var list generated.JobList
	if err := json.Unmarshal(listed.Recorder.Body.Bytes(), &list); err != nil {
		t.Fatal(err)
	}
	if len(list.Items) != 1 || list.Items[0].Id != accepted.JobId || list.Pagination.PageSize != 1 || list.Pagination.TotalItems < 1 {
		t.Fatalf("unexpected list=%#v", list)
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodGet, "/api/jobs?page=1&pageSize=1", listed.Recorder)

	detailed := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+accepted.JobId, "", bearer, "", false)
	if detailed.Recorder.Code != http.StatusOK {
		t.Fatalf("detail status=%d body=%s", detailed.Recorder.Code, detailed.Recorder.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodGet, "/api/jobs/"+accepted.JobId, detailed.Recorder)
	var detail generated.JobDetail
	if err := json.Unmarshal(detailed.Recorder.Body.Bytes(), &detail); err != nil {
		t.Fatal(err)
	}
	if len(detail.Children) != 2 || detail.Children[0].Source == nil || detail.Children[1].Source == nil ||
		detail.Children[0].Source.SourceId != sourceA.Id || detail.Children[1].Source.SourceId != sourceB.Id ||
		detail.RetryRootJobId == nil || *detail.RetryRootJobId != detail.Id || detail.RetryOrdinal == nil || *detail.RetryOrdinal != 1 ||
		detail.Children[0].RetryRootJobId == nil || *detail.Children[0].RetryRootJobId != detail.Children[0].Id ||
		detail.Children[0].RetryOrdinal == nil || *detail.Children[0].RetryOrdinal != 1 ||
		detail.Children[1].RetryRootJobId == nil || *detail.Children[1].RetryRootJobId != detail.Children[1].Id ||
		detail.Children[1].RetryOrdinal == nil || *detail.Children[1].RetryOrdinal != 1 {
		t.Fatalf("children are not safely source-sorted: %#v", detail.Children)
	}
	directFiles := apitestutil.IntegrationAccountTransaction(t, apiDB, accountID)
	defer directFiles.Rollback(ctx)
	var directFileRows int
	acceptedID, _ := apicore.ParseCompactUUID(accepted.JobId)
	if err := directFiles.QueryRow(ctx, `SELECT count(*) FROM app.read_owned_job_files($1,10,0)`, acceptedID).Scan(&directFileRows); err != nil {
		t.Fatalf("direct owned files reader: %v", err)
	}
	if err := directFiles.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	for _, suffix := range []string{"files", "events", "logs"} {
		call := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+accepted.JobId+"/"+suffix+"?page=1&pageSize=10", "", bearer, "", false)
		if call.Recorder.Code != http.StatusOK {
			t.Fatalf("%s status=%d body=%s", suffix, call.Recorder.Code, call.Recorder.Body.String())
		}
		apitestutil.ValidateRecordedResponse(t, http.MethodGet, "/api/jobs/"+accepted.JobId+"/"+suffix+"?page=1&pageSize=10", call.Recorder)
	}
	childDetail := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+detail.Children[0].Id, "", bearer, "", false)
	if childDetail.Recorder.Code != http.StatusOK {
		t.Fatalf("child detail status=%d body=%s", childDetail.Recorder.Code, childDetail.Recorder.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodGet, "/api/jobs/"+detail.Children[0].Id, childDetail.Recorder)

	foreignPrincipal, _ := apitestutil.InsertSourceTestUser(t, adminDB)
	foreignBearer := apitestutil.InsertTestSession(t, apiDB, foreignPrincipal, "bearer", "")
	foreign := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+accepted.JobId, "", foreignBearer, "", false)
	if foreign.Recorder.Code != http.StatusNotFound {
		t.Fatalf("foreign detail status=%d body=%s", foreign.Recorder.Code, foreign.Recorder.Body.String())
	}
	administrator := apitestutil.InsertIngestTestAdministrator(t, adminDB)
	adminBearer := apitestutil.InsertTestSession(t, apiDB, administrator, "bearer", "")
	admin := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs", "", adminBearer, "", false)
	if admin.Recorder.Code != http.StatusForbidden {
		t.Fatalf("administrator list status=%d body=%s", admin.Recorder.Code, admin.Recorder.Body.String())
	}

	canceled := apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/jobs/"+accepted.JobId+"/cancellation", `{}`, cookie, "jobs-csrf", true)
	if canceled.Recorder.Code != http.StatusOK {
		t.Fatalf("cancellation status=%d body=%s", canceled.Recorder.Code, canceled.Recorder.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodPost, "/api/jobs/"+accepted.JobId+"/cancellation", canceled.Recorder)
	detail = generated.JobDetail{}
	if err := json.Unmarshal(canceled.Recorder.Body.Bytes(), &detail); err != nil {
		t.Fatal(err)
	}
	if detail.Status != generated.JobStatus("canceled") || len(detail.Children) != 2 ||
		detail.Children[0].Status != generated.JobStatus("canceled") || detail.Children[1].Status != generated.JobStatus("canceled") {
		t.Fatalf("unexpected cancellation detail=%#v", detail)
	}
	originalChildren := append([]generated.JobDetail(nil), detail.Children...)
	notifications := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/notifications?page=1&pageSize=10", "", bearer, "", false)
	if notifications.Recorder.Code != http.StatusOK {
		t.Fatalf("notifications status=%d body=%s", notifications.Recorder.Code, notifications.Recorder.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodGet, "/api/notifications?page=1&pageSize=10", notifications.Recorder)
	var notificationList generated.NotificationList
	if err := json.Unmarshal(notifications.Recorder.Body.Bytes(), &notificationList); err != nil || len(notificationList.Items) == 0 {
		t.Fatalf("notifications=%#v err=%v", notificationList, err)
	}
	dismissal := apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/notifications/"+notificationList.Items[0].Id+"/dismissal", `{}`, cookie, "jobs-csrf", true)
	if dismissal.Recorder.Code != http.StatusOK {
		t.Fatalf("dismissal status=%d body=%s", dismissal.Recorder.Code, dismissal.Recorder.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodPost, "/api/notifications/"+notificationList.Items[0].Id+"/dismissal", dismissal.Recorder)
	seedNotifications := apitestutil.IntegrationAccountTransaction(t, adminDB, accountID)
	defer seedNotifications.Rollback(ctx)
	if _, err := seedNotifications.Exec(ctx, `INSERT INTO app.notifications
		(id,account_id,type,severity,condition_key,subject_type,title,message)
		SELECT gen_random_uuid(),$1,'test-terminal','info','truncation:'||value,'account','Test notification','Safe test message.'
		FROM generate_series(1,101) value`, accountID); err != nil {
		t.Fatalf("seed valid terminal notifications: %v", err)
	}
	if err := seedNotifications.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	dataSync := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/data-sync", "", bearer, "", false)
	if dataSync.Recorder.Code != http.StatusOK {
		t.Fatalf("data sync status=%d body=%s", dataSync.Recorder.Code, dataSync.Recorder.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodGet, "/api/data-sync", dataSync.Recorder)
	var syncSnapshot generated.DataSync
	if err := json.Unmarshal(dataSync.Recorder.Body.Bytes(), &syncSnapshot); err != nil ||
		len(syncSnapshot.Notifications) != 100 || !syncSnapshot.NotificationsTruncated {
		t.Fatalf("data sync notification truncation=%d/%t err=%v", len(syncSnapshot.Notifications), syncSnapshot.NotificationsTruncated, err)
	}
	parentID, _ := apicore.ParseCompactUUID(accepted.JobId)
	tx := apitestutil.IntegrationAccountTransaction(t, adminDB, accountID)
	defer tx.Rollback(ctx)
	var snapshots int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM app.job_config_snapshots snapshot
		JOIN app.jobs child ON child.id=snapshot.job_id WHERE child.parent_job_id=$1`, parentID).Scan(&snapshots); err != nil {
		t.Fatal(err)
	}
	if snapshots != 0 {
		t.Fatalf("canceled queued children retained %d snapshots", snapshots)
	}
	_ = tx.Rollback(ctx)

	terminal := apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/jobs/"+accepted.JobId+"/cancellation", `{}`, bearer, "", false)
	if terminal.Recorder.Code != http.StatusConflict {
		t.Fatalf("terminal cancellation status=%d body=%s", terminal.Recorder.Code, terminal.Recorder.Body.String())
	}
	retried := apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/jobs/"+accepted.JobId+"/retry", `{}`, cookie, "jobs-csrf", true)
	if retried.Recorder.Code != http.StatusAccepted {
		t.Fatalf("retry status=%d body=%s", retried.Recorder.Code, retried.Recorder.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodPost, "/api/jobs/"+accepted.JobId+"/retry", retried.Recorder)
	var retryAccepted generated.IngestAccepted
	if err := json.Unmarshal(retried.Recorder.Body.Bytes(), &retryAccepted); err != nil {
		t.Fatal(err)
	}
	retryDetailCall := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+retryAccepted.JobId, "", bearer, "", false)
	apitestutil.ValidateRecordedResponse(t, http.MethodGet, "/api/jobs/"+retryAccepted.JobId, retryDetailCall.Recorder)
	detail = generated.JobDetail{}
	if err := json.Unmarshal(retryDetailCall.Recorder.Body.Bytes(), &detail); err != nil || detail.RetryOfJobId == nil ||
		*detail.RetryOfJobId != accepted.JobId || detail.RetryRootJobId == nil || *detail.RetryRootJobId != accepted.JobId ||
		detail.RetryOrdinal == nil || *detail.RetryOrdinal != 2 || len(detail.Children) != 2 {
		t.Fatalf("retry lineage detail=%#v err=%v", detail, err)
	}
	for index := range detail.Children {
		if detail.Children[index].RetryOfJobId == nil || *detail.Children[index].RetryOfJobId != originalChildren[index].Id ||
			detail.Children[index].RetryRootJobId == nil || *detail.Children[index].RetryRootJobId != originalChildren[index].Id ||
			detail.Children[index].RetryOrdinal == nil || *detail.Children[index].RetryOrdinal != 2 {
			t.Fatalf("child retry lineage=%#v", detail.Children)
		}
	}
	mutatedChildID, valid := apicore.ParseCompactUUID(detail.Children[0].Id)
	originalChildID, originalValid := apicore.ParseCompactUUID(originalChildren[0].Id)
	if !valid || !originalValid {
		t.Fatal("invalid retry child fixture IDs")
	}
	if _, err := adminDB.Exec(ctx, `UPDATE app.jobs SET retry_of_job_id=NULL WHERE id=$1`, mutatedChildID); err != nil {
		t.Fatal(err)
	}
	malformedChildCall := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+retryAccepted.JobId, "", bearer, "", false)
	var malformedChildDetail generated.JobDetail
	if malformedChildCall.Recorder.Code != http.StatusOK || json.Unmarshal(malformedChildCall.Recorder.Body.Bytes(), &malformedChildDetail) != nil ||
		malformedChildDetail.RetryRootJobId == nil || len(malformedChildDetail.Children) != 2 ||
		malformedChildDetail.Children[0].RetryRootJobId != nil {
		t.Fatalf("invalid child lineage blocked parent detail status=%d detail=%#v", malformedChildCall.Recorder.Code, malformedChildDetail)
	}
	if _, err := adminDB.Exec(ctx, `UPDATE app.jobs SET retry_of_job_id=$2 WHERE id=$1`, mutatedChildID, originalChildID); err != nil {
		t.Fatal(err)
	}
	originalDetailCall := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+accepted.JobId, "", bearer, "", false)
	detail = generated.JobDetail{}
	if err := json.Unmarshal(originalDetailCall.Recorder.Body.Bytes(), &detail); err != nil ||
		len(detail.RetriedByJobIds) != 1 || detail.RetriedByJobIds[0] != retryAccepted.JobId ||
		detail.LatestRetryJobId == nil || *detail.LatestRetryJobId != retryAccepted.JobId ||
		detail.LatestRetryOrdinal == nil || *detail.LatestRetryOrdinal != 2 {
		t.Fatalf("reverse retry lineage=%#v err=%v", detail.RetriedByJobIds, err)
	}
	historyCall := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs?page=1&pageSize=100", "", bearer, "", false)
	var history generated.JobList
	if err := json.Unmarshal(historyCall.Recorder.Body.Bytes(), &history); err != nil {
		t.Fatal(err)
	}
	var originalListed, retryListed bool
	for _, item := range history.Items {
		originalListed = originalListed || item.Id == accepted.JobId
		retryListed = retryListed || item.Id == retryAccepted.JobId
	}
	if historyCall.Recorder.Code != http.StatusOK || originalListed || !retryListed {
		t.Fatalf("retry history original=%t retry=%t status=%d", originalListed, retryListed, historyCall.Recorder.Code)
	}
	foreignRetry := apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/jobs/"+accepted.JobId+"/retry", `{}`, foreignBearer, "", false)
	if foreignRetry.Recorder.Code != http.StatusNotFound {
		t.Fatalf("foreign retry status=%d", foreignRetry.Recorder.Code)
	}
	foreignRetryDetail := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+retryAccepted.JobId, "", foreignBearer, "", false)
	if foreignRetryDetail.Recorder.Code != http.StatusNotFound {
		t.Fatalf("foreign retry detail status=%d body=%s", foreignRetryDetail.Recorder.Code, foreignRetryDetail.Recorder.Body.String())
	}
	adminRetry := apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/jobs/"+accepted.JobId+"/retry", `{}`, adminBearer, "", false)
	if adminRetry.Recorder.Code != http.StatusForbidden {
		t.Fatalf("administrator retry status=%d", adminRetry.Recorder.Code)
	}
	retryCancel := apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/jobs/"+retryAccepted.JobId+"/cancellation", `{}`, cookie, "jobs-csrf", true)
	if retryCancel.Recorder.Code != http.StatusOK {
		t.Fatalf("retry cleanup status=%d body=%s", retryCancel.Recorder.Code, retryCancel.Recorder.Body.String())
	}
	previousRetryID := retryAccepted.JobId
	for ordinal := 3; ordinal <= 4; ordinal++ {
		nextRetry := apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/jobs/"+previousRetryID+"/retry", `{}`, cookie, "jobs-csrf", true)
		var nextAccepted generated.IngestAccepted
		if nextRetry.Recorder.Code != http.StatusAccepted || json.Unmarshal(nextRetry.Recorder.Body.Bytes(), &nextAccepted) != nil {
			t.Fatalf("retry ordinal %d status=%d body=%s", ordinal, nextRetry.Recorder.Code, nextRetry.Recorder.Body.String())
		}
		nextDetailCall := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+nextAccepted.JobId, "", bearer, "", false)
		apitestutil.ValidateRecordedResponse(t, http.MethodGet, "/api/jobs/"+nextAccepted.JobId, nextDetailCall.Recorder)
		var nextDetail generated.JobDetail
		if err := json.Unmarshal(nextDetailCall.Recorder.Body.Bytes(), &nextDetail); err != nil || nextDetail.RetryOfJobId == nil ||
			*nextDetail.RetryOfJobId != previousRetryID || nextDetail.RetryRootJobId == nil || *nextDetail.RetryRootJobId != accepted.JobId ||
			nextDetail.RetryOrdinal == nil || *nextDetail.RetryOrdinal != ordinal || len(nextDetail.Children) != len(originalChildren) {
			t.Fatalf("retry ordinal %d detail=%#v err=%v", ordinal, nextDetail, err)
		}
		for index := range nextDetail.Children {
			child := nextDetail.Children[index]
			if child.RetryRootJobId == nil || *child.RetryRootJobId != originalChildren[index].Id ||
				child.RetryOrdinal == nil || *child.RetryOrdinal != ordinal {
				t.Fatalf("retry ordinal %d child lineage=%#v", ordinal, nextDetail.Children)
			}
		}
		if ordinal == 4 {
			childDetailCall := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+nextDetail.Children[0].Id, "", bearer, "", false)
			apitestutil.ValidateRecordedResponse(t, http.MethodGet, "/api/jobs/"+nextDetail.Children[0].Id, childDetailCall.Recorder)
			var childDetail generated.JobDetail
			if err := json.Unmarshal(childDetailCall.Recorder.Body.Bytes(), &childDetail); err != nil || childDetail.RetryRootJobId == nil ||
				*childDetail.RetryRootJobId != originalChildren[0].Id || childDetail.RetryOrdinal == nil || *childDetail.RetryOrdinal != ordinal {
				t.Fatalf("direct retry child detail=%#v err=%v", childDetail, err)
			}
		}
		cleanup := apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/jobs/"+nextAccepted.JobId+"/cancellation", `{}`, cookie, "jobs-csrf", true)
		if cleanup.Recorder.Code != http.StatusOK {
			t.Fatalf("retry ordinal %d cleanup status=%d body=%s", ordinal, cleanup.Recorder.Code, cleanup.Recorder.Body.String())
		}
		previousRetryID = nextAccepted.JobId
	}
	directRetry := apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/jobs/"+originalChildren[0].Id+"/retry", `{}`, cookie, "jobs-csrf", true)
	if directRetry.Recorder.Code != http.StatusAccepted {
		t.Fatalf("direct child retry status=%d body=%s", directRetry.Recorder.Code, directRetry.Recorder.Body.String())
	}
	var directAccepted generated.IngestAccepted
	if err := json.Unmarshal(directRetry.Recorder.Body.Bytes(), &directAccepted); err != nil {
		t.Fatal(err)
	}
	directDetailCall := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+directAccepted.JobId, "", bearer, "", false)
	detail = generated.JobDetail{}
	if err := json.Unmarshal(directDetailCall.Recorder.Body.Bytes(), &detail); err != nil || detail.RetryOfJobId == nil ||
		*detail.RetryOfJobId != accepted.JobId || detail.RetryRootJobId == nil || *detail.RetryRootJobId != accepted.JobId ||
		detail.RetryOrdinal == nil || *detail.RetryOrdinal != 2 || len(detail.Children) != 1 || detail.Children[0].RetryOfJobId == nil ||
		*detail.Children[0].RetryOfJobId != originalChildren[0].Id || detail.Children[0].RetryRootJobId == nil ||
		*detail.Children[0].RetryRootJobId != originalChildren[0].Id || detail.Children[0].RetryOrdinal == nil ||
		*detail.Children[0].RetryOrdinal != 2 {
		t.Fatalf("direct child retry lineage=%#v err=%v", detail, err)
	}
	originalChildCall := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+originalChildren[0].Id, "", bearer, "", false)
	var originalChild generated.JobDetail
	if err := json.Unmarshal(originalChildCall.Recorder.Body.Bytes(), &originalChild); err != nil ||
		!slices.Contains(originalChild.RetriedByJobIds, detail.Children[0].Id) {
		t.Fatalf("direct child reverse lineage=%#v err=%v", originalChild.RetriedByJobIds, err)
	}
	directCancel := apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/jobs/"+directAccepted.JobId+"/cancellation", `{}`, cookie, "jobs-csrf", true)
	if directCancel.Recorder.Code != http.StatusOK {
		t.Fatalf("direct retry cleanup status=%d body=%s", directCancel.Recorder.Code, directCancel.Recorder.Body.String())
	}
	concurrent := make([]apitestutil.EndpointCall, 2)
	start := make(chan struct{})
	var wait sync.WaitGroup
	for index := range concurrent {
		wait.Add(1)
		go func(index int) {
			defer wait.Done()
			<-start
			concurrent[index] = apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/jobs/"+accepted.JobId+"/retry", `{}`, cookie, "jobs-csrf", true)
		}(index)
	}
	close(start)
	wait.Wait()
	var concurrentAccepted [2]generated.IngestAccepted
	for index, call := range concurrent {
		if call.Recorder.Code != http.StatusAccepted || json.Unmarshal(call.Recorder.Body.Bytes(), &concurrentAccepted[index]) != nil {
			t.Fatalf("concurrent retry %d status=%d body=%s", index, call.Recorder.Code, call.Recorder.Body.String())
		}
	}
	if concurrentAccepted[0].JobId != concurrentAccepted[1].JobId || concurrentAccepted[0].Reused == concurrentAccepted[1].Reused {
		t.Fatalf("concurrent retry results=%#v", concurrentAccepted)
	}
	concurrentCleanup := apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/jobs/"+concurrentAccepted[0].JobId+"/cancellation", `{}`, cookie, "jobs-csrf", true)
	if concurrentCleanup.Recorder.Code != http.StatusOK {
		t.Fatalf("concurrent retry cleanup status=%d", concurrentCleanup.Recorder.Code)
	}
	changedConfig := apitestutil.CallEndpoint(http.MethodPatch, "/api/sources/"+sourceA.Id,
		`{"config":{"version":1,"path":"/data/workouts/job-source-a-current"}}`, bearer, "")
	server.UpdateSource(changedConfig.Recorder, changedConfig.Request, sourceA.Id, generated.UpdateSourceParams{})
	if changedConfig.Recorder.Code != http.StatusOK {
		t.Fatalf("changed retry config status=%d body=%s", changedConfig.Recorder.Code, changedConfig.Recorder.Body.String())
	}
	var currentSource generated.Source
	if err := json.Unmarshal(changedConfig.Recorder.Body.Bytes(), &currentSource); err != nil {
		t.Fatal(err)
	}
	originalGeneration := originalChildren[0].Source.Generation
	if currentSource.Generation != originalGeneration+1 {
		t.Fatalf("source config generations original/current=%d/%d", originalGeneration, currentSource.Generation)
	}
	currentSourceAID, _ := apicore.ParseCompactUUID(sourceA.Id)
	apitestutil.SetIntegrationSourceStatus(t, adminDB, accountID, currentSourceAID, "connected")
	currentRetry := apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/jobs/"+originalChildren[0].Id+"/retry", `{}`, cookie, "jobs-csrf", true)
	var currentAccepted generated.IngestAccepted
	if currentRetry.Recorder.Code != http.StatusAccepted || json.Unmarshal(currentRetry.Recorder.Body.Bytes(), &currentAccepted) != nil {
		t.Fatalf("current config retry status=%d body=%s", currentRetry.Recorder.Code, currentRetry.Recorder.Body.String())
	}
	currentDetailCall := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+currentAccepted.JobId, "", bearer, "", false)
	detail = generated.JobDetail{}
	if err := json.Unmarshal(currentDetailCall.Recorder.Body.Bytes(), &detail); err != nil || len(detail.Children) != 1 ||
		detail.Children[0].Source == nil || detail.Children[0].Source.Generation != currentSource.Generation || currentAccepted.Reused {
		var currentGeneration int64
		if len(detail.Children) == 1 && detail.Children[0].Source != nil {
			currentGeneration = detail.Children[0].Source.Generation
		}
		t.Fatalf("current config retry generations original/source/job=%d/%d/%d reused=%t detail=%#v err=%v",
			originalGeneration, currentSource.Generation, currentGeneration, currentAccepted.Reused, detail, err)
	}
	currentCleanup := apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/jobs/"+currentAccepted.JobId+"/cancellation", `{}`, cookie, "jobs-csrf", true)
	if currentCleanup.Recorder.Code != http.StatusOK {
		t.Fatalf("current config retry cleanup status=%d", currentCleanup.Recorder.Code)
	}
	deletedSource := apitestutil.CreateIntegrationSource(t, server, bearer, "Deleted retry source", "/data/workouts/deleted-retry-source")
	deletedSourceID, _ := apicore.ParseCompactUUID(deletedSource.Id)
	apitestutil.SetIntegrationSourceStatus(t, adminDB, accountID, deletedSourceID, "connected")
	deletedEnqueue := apitestutil.RouteIngest(handler, `{"sourceIds":["`+deletedSource.Id+`"]}`, bearer, "", false)
	var deletedAccepted generated.IngestAccepted
	if deletedEnqueue.Recorder.Code != http.StatusAccepted || json.Unmarshal(deletedEnqueue.Recorder.Body.Bytes(), &deletedAccepted) != nil {
		t.Fatalf("deleted retry fixture status=%d body=%s", deletedEnqueue.Recorder.Code, deletedEnqueue.Recorder.Body.String())
	}
	deletedCancel := apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/jobs/"+deletedAccepted.JobId+"/cancellation", `{}`, cookie, "jobs-csrf", true)
	if deletedCancel.Recorder.Code != http.StatusOK {
		t.Fatalf("deleted retry fixture cancellation status=%d", deletedCancel.Recorder.Code)
	}
	deleteRequest := apitestutil.CallEndpoint(http.MethodDelete, "/api/sources/"+deletedSource.Id, "", bearer, "")
	server.DeleteSource(deleteRequest.Recorder, deleteRequest.Request, deletedSource.Id, generated.DeleteSourceParams{})
	if deleteRequest.Recorder.Code != http.StatusNoContent {
		t.Fatalf("delete retry source status=%d body=%s", deleteRequest.Recorder.Code, deleteRequest.Recorder.Body.String())
	}
	deletedRetry := apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/jobs/"+deletedAccepted.JobId+"/retry", `{}`, cookie, "jobs-csrf", true)
	if deletedRetry.Recorder.Code != http.StatusConflict || strings.Contains(deletedRetry.Recorder.Body.String(), "/data/workouts") {
		t.Fatalf("deleted source retry status=%d body=%s", deletedRetry.Recorder.Code, deletedRetry.Recorder.Body.String())
	}
	partialEnqueue := apitestutil.RouteIngest(handler, `{"sourceIds":["`+sourceA.Id+`","`+sourceB.Id+`"]}`, bearer, "", false)
	var partialAccepted generated.IngestAccepted
	if partialEnqueue.Recorder.Code != http.StatusAccepted || json.Unmarshal(partialEnqueue.Recorder.Body.Bytes(), &partialAccepted) != nil {
		t.Fatalf("partial fixture status=%d body=%s", partialEnqueue.Recorder.Code, partialEnqueue.Recorder.Body.String())
	}
	partialDetailCall := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+partialAccepted.JobId, "", bearer, "", false)
	detail = generated.JobDetail{}
	if err := json.Unmarshal(partialDetailCall.Recorder.Body.Bytes(), &detail); err != nil || len(detail.Children) != 2 {
		t.Fatalf("partial fixture detail=%#v err=%v", detail, err)
	}
	failedPartialChild := detail.Children[1].Id
	for index, terminalStatus := range []string{"succeeded", "failed"} {
		childID, _ := apicore.ParseCompactUUID(detail.Children[index].Id)
		lease := uuid.New()
		finishPartial := apitestutil.IntegrationAccountTransaction(t, adminDB, accountID)
		defer finishPartial.Rollback(ctx)
		var claimed, finished bool
		if err := finishPartial.QueryRow(ctx, `SELECT app.claim_job($1,'partial-retry-worker',$2,interval '1 minute')`, childID, lease).Scan(&claimed); err != nil || !claimed {
			t.Fatalf("partial child claim=%t err=%v", claimed, err)
		}
		if err := finishPartial.QueryRow(ctx, `SELECT app.finish_job($1,'partial-retry-worker',$2,$3)`, childID, lease, terminalStatus).Scan(&finished); err != nil || !finished {
			t.Fatalf("partial child finish=%t err=%v", finished, err)
		}
		if err := finishPartial.Commit(ctx); err != nil {
			t.Fatal(err)
		}
	}
	partialRetry := apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/jobs/"+partialAccepted.JobId+"/retry", `{}`, cookie, "jobs-csrf", true)
	var partialRetryAccepted generated.IngestAccepted
	if partialRetry.Recorder.Code != http.StatusAccepted || json.Unmarshal(partialRetry.Recorder.Body.Bytes(), &partialRetryAccepted) != nil {
		t.Fatalf("partial retry status=%d body=%s", partialRetry.Recorder.Code, partialRetry.Recorder.Body.String())
	}
	partialRetryDetail := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+partialRetryAccepted.JobId, "", bearer, "", false)
	detail = generated.JobDetail{}
	if err := json.Unmarshal(partialRetryDetail.Recorder.Body.Bytes(), &detail); err != nil || len(detail.Children) != 1 ||
		detail.Children[0].RetryOfJobId == nil || *detail.Children[0].RetryOfJobId != failedPartialChild {
		t.Fatalf("partial retry selected children=%#v err=%v", detail.Children, err)
	}
	partialCleanup := apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/jobs/"+partialRetryAccepted.JobId+"/cancellation", `{}`, cookie, "jobs-csrf", true)
	if partialCleanup.Recorder.Code != http.StatusOK {
		t.Fatalf("partial retry cleanup status=%d", partialCleanup.Recorder.Code)
	}

	runningEnqueue := apitestutil.RouteIngest(handler, `{"sourceIds":["`+sourceA.Id+`"]}`, bearer, "", false)
	if runningEnqueue.Recorder.Code != http.StatusAccepted {
		t.Fatalf("running fixture enqueue status=%d body=%s", runningEnqueue.Recorder.Code, runningEnqueue.Recorder.Body.String())
	}
	if err := json.Unmarshal(runningEnqueue.Recorder.Body.Bytes(), &accepted); err != nil {
		t.Fatal(err)
	}
	runningParent := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+accepted.JobId, "", bearer, "", false)
	detail = generated.JobDetail{}
	if err := json.Unmarshal(runningParent.Recorder.Body.Bytes(), &detail); err != nil || len(detail.Children) != 1 {
		t.Fatalf("running fixture detail=%#v err=%v", detail, err)
	}
	runningChild, _ := apicore.ParseCompactUUID(detail.Children[0].Id)
	lease := uuid.New()
	claim := apitestutil.IntegrationAccountTransaction(t, adminDB, accountID)
	defer claim.Rollback(ctx)
	var claimed bool
	if err := claim.QueryRow(ctx, `SELECT app.claim_job($1,'jobs-running-cancel',$2,interval '1 minute')`, runningChild, lease).Scan(&claimed); err != nil || !claimed {
		t.Fatalf("running child claim=%t err=%v", claimed, err)
	}
	if err := claim.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	runningCancel := apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/jobs/"+detail.Children[0].Id+"/cancellation", `{}`, cookie, "jobs-csrf", true)
	if runningCancel.Recorder.Code != http.StatusOK {
		t.Fatalf("running cancellation status=%d body=%s", runningCancel.Recorder.Code, runningCancel.Recorder.Body.String())
	}
	detail = generated.JobDetail{}
	if err := json.Unmarshal(runningCancel.Recorder.Body.Bytes(), &detail); err != nil || detail.Status != generated.JobStatus("running") || !detail.CancelRequested {
		t.Fatalf("running cancellation detail=%#v err=%v", detail, err)
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodPost, "/api/jobs/"+detail.Id+"/cancellation", runningCancel.Recorder)
	finish := apitestutil.IntegrationAccountTransaction(t, adminDB, accountID)
	defer finish.Rollback(ctx)
	var finished bool
	if err := finish.QueryRow(ctx, `SELECT app.finish_job($1,'jobs-running-cancel',$2,'canceled')`, runningChild, lease).Scan(&finished); err != nil || !finished {
		t.Fatalf("running cancellation cleanup=%t err=%v", finished, err)
	}
	if err := finish.Commit(ctx); err != nil {
		t.Fatal(err)
	}

	coverageParent, coverageChild, workoutID, workoutTypeID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	coverageFixture := apitestutil.IntegrationAccountTransaction(t, adminDB, accountID)
	defer coverageFixture.Rollback(ctx)
	if _, err := coverageFixture.Exec(ctx, `SET LOCAL session_replication_role='replica'`); err != nil {
		t.Fatal(err)
	}
	if _, err := coverageFixture.Exec(ctx, `INSERT INTO app.workout_types(id,account_id,type_key,provider_label)
		VALUES($1,$2,'running','Outdoor Run')`, workoutTypeID, accountID); err != nil {
		t.Fatal(err)
	}
	if _, err := coverageFixture.Exec(ctx, `INSERT INTO app.workouts(id,account_id,source_id,source_file_id,workout_type_id,
		provider_id,content_sha256,provider_label,started_at,ended_at,local_start_date,provider_duration)
		VALUES($1,$2,$3,$4,$5,'coverage-api-fixture',$6,'Outdoor Run','2026-09-10T08:00:00Z','2026-09-10T09:00:00Z','2026-09-10',3600)`,
		workoutID, accountID, uuid.New(), uuid.New(), workoutTypeID, make([]byte, 32)); err != nil {
		t.Fatal(err)
	}
	if _, err := coverageFixture.Exec(ctx, `SET LOCAL session_replication_role='origin'`); err != nil {
		t.Fatal(err)
	}
	if _, err := coverageFixture.Exec(ctx, `INSERT INTO app.workout_coverage_states(account_id,workout_id,route_input_revision,
		route_input_sha256,readiness_state,map_data_ready_at) VALUES($1,$2,1,$3,'map_data_ready',transaction_timestamp())`,
		accountID, workoutID, make([]byte, 32)); err != nil {
		t.Fatal(err)
	}
	if _, err := coverageFixture.Exec(ctx, `INSERT INTO app.workout_coverage_regions(account_id,workout_id,region_id,desired_osm_generation)
		VALUES($1,$2,'geofabrik:test',2),($1,$2,'geofabrik:north',7),($1,$2,'geofabrik:south',10)`, accountID, workoutID); err != nil {
		t.Fatal(err)
	}
	if _, err := coverageFixture.Exec(ctx, `INSERT INTO app.jobs(id,account_id,kind,priority,progress_total)
		VALUES($1,$2,'coverage_update',20,1)`, coverageParent, accountID); err != nil {
		t.Fatal(err)
	}
	if _, err := coverageFixture.Exec(ctx, `INSERT INTO app.coverage_job_contexts(job_id,account_id,region_id,
		target_osm_generation,target_work_revision,rules_version,sampling_version,path_policy_version,minimum_traversal_meters)
		VALUES($1,$2,'geofabrik:test',2,4,'coverage-experimental-v1','coverage-sampling-experimental-v1',
		'coverage-path-policy-experimental-v82',5)`, coverageParent, accountID); err != nil {
		t.Fatal(err)
	}
	if _, err := coverageFixture.Exec(ctx, `INSERT INTO app.jobs(id,parent_job_id,account_id,kind,priority)
		VALUES($1,$2,$3,'coverage_update_route',20)`, coverageChild, coverageParent, accountID); err != nil {
		t.Fatal(err)
	}
	if _, err := coverageFixture.Exec(ctx, `INSERT INTO app.coverage_route_job_contexts(job_id,account_id,workout_id,
		route_input_revision,route_input_sha256,target_generations)
		VALUES($1,$2,$3,1,$4,'[{"regionId":"geofabrik:south","generation":9},{"regionId":"geofabrik:north","generation":2},{"regionId":"geofabrik:north","generation":7}]')`,
		coverageChild, accountID, workoutID, make([]byte, 32)); err != nil {
		t.Fatal(err)
	}
	if _, err := coverageFixture.Exec(ctx, `INSERT INTO app.coverage_job_progress(job_id,account_id,routes_total)
		VALUES($1,$2,1)`, coverageParent, accountID); err != nil {
		t.Fatal(err)
	}
	if _, err := coverageFixture.Exec(ctx, `UPDATE app.jobs SET status='running',worker_id='coverage-test-worker',
		lease_token=$2,claimed_at=transaction_timestamp(),heartbeat_at=transaction_timestamp(),
		lease_expires_at=transaction_timestamp()+interval '2 minutes',started_at=transaction_timestamp()
		WHERE id=$1`, coverageChild, uuid.New()); err != nil {
		t.Fatal(err)
	}
	if err := coverageFixture.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	coverageList := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs?operation=coverage_update", "", bearer, "", false)
	var coverageJobs generated.JobList
	if coverageList.Recorder.Code != http.StatusOK || json.Unmarshal(coverageList.Recorder.Body.Bytes(), &coverageJobs) != nil ||
		len(coverageJobs.Items) != 1 || coverageJobs.Items[0].Id != apicore.CompactUUID(coverageParent) ||
		coverageJobs.Items[0].RouteStats == nil || coverageJobs.Items[0].RouteStats.Running != 1 || coverageJobs.Items[0].Trigger != generated.JobTrigger("system") {
		t.Fatalf("coverage job list status=%d body=%s", coverageList.Recorder.Code, coverageList.Recorder.Body.String())
	}
	coverageDetailCall := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+apicore.CompactUUID(coverageParent), "", bearer, "", false)
	var coverageDetail generated.JobDetail
	if coverageDetailCall.Recorder.Code != http.StatusOK || json.Unmarshal(coverageDetailCall.Recorder.Body.Bytes(), &coverageDetail) != nil ||
		coverageDetail.Coverage == nil || coverageDetail.Coverage.RegionId != "geofabrik:test" || coverageDetail.RouteStats == nil || coverageDetail.RouteStats.Running != 1 ||
		len(coverageDetail.Children) != 1 || coverageDetail.Children[0].CoverageRoute == nil ||
		coverageDetail.Children[0].CoverageRoute.WorkoutId != apicore.CompactUUID(workoutID) ||
		len(coverageDetail.Children[0].CoverageRoute.TargetGenerations) != 3 ||
		coverageDetail.Children[0].CoverageRoute.TargetGenerations[0].RegionId != "geofabrik:north" ||
		coverageDetail.Children[0].CoverageRoute.TargetGenerations[0].Generation != 7 ||
		!coverageDetail.Children[0].CoverageRoute.TargetGenerations[0].Latest ||
		coverageDetail.Children[0].CoverageRoute.TargetGenerations[1].RegionId != "geofabrik:north" ||
		coverageDetail.Children[0].CoverageRoute.TargetGenerations[1].Generation != 2 ||
		coverageDetail.Children[0].CoverageRoute.TargetGenerations[1].Latest ||
		coverageDetail.Children[0].CoverageRoute.TargetGenerations[2].RegionId != "geofabrik:south" ||
		coverageDetail.Children[0].CoverageRoute.TargetGenerations[2].Generation != 9 ||
		coverageDetail.Children[0].CoverageRoute.TargetGenerations[2].Latest ||
		coverageDetail.RetryOrdinal == nil || *coverageDetail.RetryOrdinal != 1 || coverageDetail.RetryRootJobId == nil {
		t.Fatalf("coverage detail status=%d body=%s", coverageDetailCall.Recorder.Code, coverageDetailCall.Recorder.Body.String())
	}
	coverageFiles := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+apicore.CompactUUID(coverageParent)+"/files", "", bearer, "", false)
	if coverageFiles.Recorder.Code != http.StatusNotFound {
		t.Fatalf("coverage files status=%d body=%s", coverageFiles.Recorder.Code, coverageFiles.Recorder.Body.String())
	}
	coverageCancel := apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/jobs/"+apicore.CompactUUID(coverageParent)+"/cancellation", `{}`, cookie, "jobs-csrf", true)
	if coverageCancel.Recorder.Code != http.StatusOK {
		t.Fatalf("coverage cancellation status=%d body=%s", coverageCancel.Recorder.Code, coverageCancel.Recorder.Body.String())
	}
	coverageRetry := apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/jobs/"+apicore.CompactUUID(coverageParent)+"/retry", `{}`, cookie, "jobs-csrf", true)
	var coverageRetryAccepted generated.IngestAccepted
	if coverageRetry.Recorder.Code != http.StatusAccepted || json.Unmarshal(coverageRetry.Recorder.Body.Bytes(), &coverageRetryAccepted) != nil {
		t.Fatalf("coverage retry status=%d body=%s", coverageRetry.Recorder.Code, coverageRetry.Recorder.Body.String())
	}
	coverageRetryDetailCall := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+coverageRetryAccepted.JobId, "", bearer, "", false)
	var coverageRetryDetail generated.JobDetail
	if coverageRetryDetailCall.Recorder.Code != http.StatusOK || json.Unmarshal(coverageRetryDetailCall.Recorder.Body.Bytes(), &coverageRetryDetail) != nil ||
		coverageRetryDetail.RetryOrdinal == nil || *coverageRetryDetail.RetryOrdinal != 2 ||
		coverageRetryDetail.RetryRootJobId == nil || *coverageRetryDetail.RetryRootJobId != apicore.CompactUUID(coverageParent) ||
		coverageRetryDetail.RetryOfJobId == nil || *coverageRetryDetail.RetryOfJobId != apicore.CompactUUID(coverageParent) ||
		len(coverageRetryDetail.Children) != 1 || coverageRetryDetail.Children[0].RetryOfJobId == nil ||
		*coverageRetryDetail.Children[0].RetryOfJobId != apicore.CompactUUID(coverageChild) {
		t.Fatalf("coverage retry detail status=%d body=%s", coverageRetryDetailCall.Recorder.Code, coverageRetryDetailCall.Recorder.Body.String())
	}
}

func TestJobRetryLimitAndSourceLineageIntegration(t *testing.T) {
	databaseURL, migrationURL := os.Getenv("API_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL")
	if databaseURL == "" || migrationURL == "" {
		t.Skip("API_DATABASE_URL and MIGRATION_DATABASE_URL are required")
	}
	ctx := context.Background()
	apiDB, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	defer apiDB.Close()
	adminDB, err := pgxpool.New(ctx, migrationURL)
	if err != nil {
		t.Fatal(err)
	}
	defer adminDB.Close()
	server := apitestutil.IntegrationServer(t, apiDB, &apitestutil.RecordingSender{})
	handler, err := apiapp.NewHandlerContext(ctx, server.Config, apiDB, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	principalID, accountID := apitestutil.InsertSourceTestUser(t, adminDB)
	bearer := apitestutil.InsertTestSession(t, apiDB, principalID, "bearer", "")
	cookie := apitestutil.InsertTestSession(t, apiDB, principalID, "cookie", "retry-limit-csrf")
	sourceA := apitestutil.CreateIntegrationSource(t, server, bearer, "Retry lineage source A", "/data/workouts/retry-lineage-a")
	sourceB := apitestutil.CreateIntegrationSource(t, server, bearer, "Retry lineage source B", "/data/workouts/retry-lineage-b")
	sourceAID, _ := apicore.ParseCompactUUID(sourceA.Id)
	sourceBID, _ := apicore.ParseCompactUUID(sourceB.Id)
	apitestutil.SetIntegrationSourceStatus(t, adminDB, accountID, sourceAID, "connected")
	apitestutil.SetIntegrationSourceStatus(t, adminDB, accountID, sourceBID, "connected")
	parameters := `{"sourceId":"` + sourceA.Id + `","generation":` + strconv.FormatInt(sourceA.Generation, 10) + `,"mode":"incremental"}`

	parentIDs := make([]uuid.UUID, syncapi.MaxJobRetryOrdinal)
	childIDs := make([]uuid.UUID, syncapi.MaxJobRetryOrdinal)
	seed := apitestutil.IntegrationAccountTransaction(t, adminDB, accountID)
	defer seed.Rollback(ctx)
	for index := range parentIDs {
		parentIDs[index], childIDs[index] = uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
		if index == 0 {
			_, err = seed.Exec(ctx, `INSERT INTO app.jobs(id,account_id,kind,priority) VALUES($1,$2,'manual_ingest',80)`, parentIDs[index], accountID)
		} else {
			_, err = seed.Exec(ctx, `INSERT INTO app.jobs(id,account_id,kind,priority,retry_of_job_id)
				VALUES($1,$2,'manual_ingest',80,$3)`, parentIDs[index], accountID, parentIDs[index-1])
		}
		if err != nil {
			t.Fatalf("seed retry parent %d: %v", index, err)
		}
		if index == 0 {
			_, err = seed.Exec(ctx, `INSERT INTO app.jobs(id,parent_job_id,account_id,kind,priority,parameters)
				VALUES($1,$2,$3,'manual_ingest_source',80,$4)`, childIDs[index], parentIDs[index], accountID, parameters)
		} else {
			_, err = seed.Exec(ctx, `INSERT INTO app.jobs(id,parent_job_id,account_id,kind,priority,parameters,retry_of_job_id)
				VALUES($1,$2,$3,'manual_ingest_source',80,$4,$5)`, childIDs[index], parentIDs[index], accountID, parameters, childIDs[index-1])
		}
		if err != nil {
			t.Fatalf("seed retry child %d: %v", index, err)
		}
		if _, err = seed.Exec(ctx, `INSERT INTO app.job_source_contexts(job_id,account_id,source_id,source_generation,display_name,source_type)
			SELECT $1,$2,id,generation,display_name,type FROM app.sources WHERE id=$3`, childIDs[index], accountID, sourceAID); err != nil {
			t.Fatalf("seed retry child context %d: %v", index, err)
		}
	}
	allJobIDs := append(append(make([]uuid.UUID, 0, len(parentIDs)+len(childIDs)), parentIDs...), childIDs...)
	if _, err = seed.Exec(ctx, `SELECT set_config('app.job_transition','cancel',true)`); err != nil {
		t.Fatal(err)
	}
	if _, err = seed.Exec(ctx, `UPDATE app.jobs SET status='canceled',terminal_at=transaction_timestamp(),
		cancel_requested_at=transaction_timestamp(),cancel_requested_by=$1 WHERE id=ANY($2::uuid[])`, principalID, allJobIDs); err != nil {
		t.Fatal(err)
	}
	if err = seed.Commit(ctx); err != nil {
		t.Fatal(err)
	}

	ordinal100 := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+apicore.CompactUUID(parentIDs[syncapi.MaxJobRetryOrdinal-1]), "", bearer, "", false)
	var detail generated.JobDetail
	if ordinal100.Recorder.Code != http.StatusOK || json.Unmarshal(ordinal100.Recorder.Body.Bytes(), &detail) != nil ||
		detail.RetryOrdinal == nil || *detail.RetryOrdinal != syncapi.MaxJobRetryOrdinal {
		t.Fatalf("ordinal 100 detail status=%d body=%s", ordinal100.Recorder.Code, ordinal100.Recorder.Body.String())
	}
	retry101 := apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/jobs/"+apicore.CompactUUID(parentIDs[syncapi.MaxJobRetryOrdinal-1])+"/retry", `{}`, cookie, "retry-limit-csrf", true)
	if retry101.Recorder.Code != http.StatusConflict || !strings.Contains(retry101.Recorder.Body.String(), "job retry limit has been reached") {
		t.Fatalf("101st retry status=%d body=%s", retry101.Recorder.Code, retry101.Recorder.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodPost, "/api/jobs/"+apicore.CompactUUID(parentIDs[syncapi.MaxJobRetryOrdinal-1])+"/retry", retry101.Recorder)

	goodParent, goodChild := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	badParent, badChild := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	adversarial := apitestutil.IntegrationAccountTransaction(t, adminDB, accountID)
	defer adversarial.Rollback(ctx)
	for _, fixture := range []struct {
		parentID uuid.UUID
		childID  uuid.UUID
		sourceID uuid.UUID
	}{{goodParent, goodChild, sourceAID}, {badParent, badChild, sourceBID}} {
		if _, err = adversarial.Exec(ctx, `INSERT INTO app.jobs(id,account_id,kind,priority,retry_of_job_id)
			VALUES($1,$2,'manual_ingest',80,$3)`, fixture.parentID, accountID, parentIDs[0]); err != nil {
			t.Fatal(err)
		}
		if _, err = adversarial.Exec(ctx, `INSERT INTO app.jobs(id,parent_job_id,account_id,kind,priority,parameters,retry_of_job_id)
			VALUES($1,$2,$3,'manual_ingest_source',80,$4,$5)`, fixture.childID, fixture.parentID, accountID, parameters, childIDs[0]); err != nil {
			t.Fatal(err)
		}
		if _, err = adversarial.Exec(ctx, `INSERT INTO app.job_source_contexts(job_id,account_id,source_id,source_generation,display_name,source_type)
			SELECT $1,$2,id,generation,display_name,type FROM app.sources WHERE id=$3`, fixture.childID, accountID, fixture.sourceID); err != nil {
			t.Fatal(err)
		}
		if _, err = adversarial.Exec(ctx, `INSERT INTO app.job_config_snapshots(job_id,account_id,source_id,source_generation,config_envelope)
			SELECT $1,$2,id,generation,$4 FROM app.sources WHERE id=$3`, fixture.childID, accountID, fixture.sourceID, []byte("lineage-fixture")); err != nil {
			t.Fatal(err)
		}
	}
	if err = adversarial.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	good := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+apicore.CompactUUID(goodChild), "", bearer, "", false)
	detail = generated.JobDetail{}
	if good.Recorder.Code != http.StatusOK || json.Unmarshal(good.Recorder.Body.Bytes(), &detail) != nil ||
		detail.RetryRootJobId == nil || *detail.RetryRootJobId != apicore.CompactUUID(childIDs[0]) ||
		detail.RetryOrdinal == nil || *detail.RetryOrdinal != 2 {
		t.Fatalf("same-source child lineage status=%d body=%s", good.Recorder.Code, good.Recorder.Body.String())
	}
	bad := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+apicore.CompactUUID(badChild), "", bearer, "", false)
	if bad.Recorder.Code != http.StatusServiceUnavailable {
		t.Fatalf("cross-source child lineage status=%d body=%s", bad.Recorder.Code, bad.Recorder.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodGet, "/api/jobs/"+apicore.CompactUUID(badChild), bad.Recorder)
	badRetry := apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/jobs/"+apicore.CompactUUID(badChild)+"/retry", `{}`, cookie, "retry-limit-csrf", true)
	if badRetry.Recorder.Code != http.StatusServiceUnavailable {
		t.Fatalf("cross-source child retry status=%d body=%s", badRetry.Recorder.Code, badRetry.Recorder.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodPost, "/api/jobs/"+apicore.CompactUUID(badChild)+"/retry", badRetry.Recorder)
}

func TestJobRetryCycleFailsSafelyIntegration(t *testing.T) {
	databaseURL, migrationURL := os.Getenv("API_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL")
	if databaseURL == "" || migrationURL == "" {
		t.Skip("API_DATABASE_URL and MIGRATION_DATABASE_URL are required")
	}
	ctx := context.Background()
	apiDB, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	defer apiDB.Close()
	adminDB, err := pgxpool.New(ctx, migrationURL)
	if err != nil {
		t.Fatal(err)
	}
	defer adminDB.Close()
	server := apitestutil.IntegrationServer(t, apiDB, &apitestutil.RecordingSender{})
	handler, err := apiapp.NewHandlerContext(ctx, server.Config, apiDB, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	principalID, accountID := apitestutil.InsertSourceTestUser(t, adminDB)
	bearer := apitestutil.InsertTestSession(t, apiDB, principalID, "bearer", "")
	cookie := apitestutil.InsertTestSession(t, apiDB, principalID, "cookie", "retry-cycle-csrf")
	firstID, secondID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())

	tx, err := adminDB.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `SELECT set_config('app.account_id',$1,true)`, accountID.String()); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `ALTER TABLE app.jobs DISABLE TRIGGER jobs_retry_lineage_before_insert`); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `INSERT INTO app.jobs(id,account_id,kind,priority,retry_of_job_id) VALUES
		($1,$3,'manual_ingest',80,$2),($2,$3,'manual_ingest',80,$1)`, firstID, secondID, accountID); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `SET CONSTRAINTS ALL IMMEDIATE`); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `ALTER TABLE app.jobs ENABLE TRIGGER jobs_retry_lineage_before_insert`); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	response := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+apicore.CompactUUID(firstID), "", bearer, "", false)
	if response.Recorder.Code != http.StatusServiceUnavailable {
		t.Fatalf("cyclic retry detail status=%d body=%s", response.Recorder.Code, response.Recorder.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodGet, "/api/jobs/"+apicore.CompactUUID(firstID), response.Recorder)
	retry := apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/jobs/"+apicore.CompactUUID(firstID)+"/retry", `{}`, cookie, "retry-cycle-csrf", true)
	if retry.Recorder.Code != http.StatusServiceUnavailable {
		t.Fatalf("cyclic retry status=%d body=%s", retry.Recorder.Code, retry.Recorder.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodPost, "/api/jobs/"+apicore.CompactUUID(firstID)+"/retry", retry.Recorder)
}
