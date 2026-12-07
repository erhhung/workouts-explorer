package sources_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	apiapp "github.com/erhhung/workouts-explorer/api"
	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/erhhung/workouts-explorer/internal/sourceconfig"
	"github.com/erhhung/workouts-explorer/internal/sourcecrypto"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestICloudSourceLifecycleIntegration(t *testing.T) {
	databaseURL, migrationURL := os.Getenv("API_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL")
	if databaseURL == "" || migrationURL == "" {
		t.Skip("API_DATABASE_URL and MIGRATION_DATABASE_URL are required")
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	db, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	adminDB, err := pgxpool.New(ctx, migrationURL)
	if err != nil {
		t.Fatal(err)
	}
	defer adminDB.Close()
	server := apitestutil.IntegrationServer(t, db, &apitestutil.RecordingSender{})
	var logs bytes.Buffer
	handler, err := apiapp.NewHandlerContext(ctx, server.Config, db, slog.New(slog.NewJSONHandler(&logs, nil)))
	if err != nil {
		t.Fatal(err)
	}
	principalID, accountID := apitestutil.InsertSourceTestUser(t, adminDB)
	bearer := apitestutil.InsertTestSession(t, db, principalID, "bearer", "")
	route := func(method, path, body, token string, want int) apitestutil.EndpointCall {
		t.Helper()
		call := apitestutil.CallEndpoint(method, path, body, token, "")
		handler.ServeHTTP(call.Recorder, call.Request)
		apitestutil.AssertICloudRedacted(t, call.Recorder.Body.Bytes())
		if strings.Contains(call.Recorder.Body.String(), "rotated-cookie-canary") {
			t.Fatal("response leaked rotated credentials")
		}
		if call.Recorder.Code != want {
			t.Fatalf("%s %s: status=%d want=%d body=%s", method, path, call.Recorder.Code, want, call.Recorder.Body.String())
		}
		apitestutil.ValidateRecordedResponse(t, method, path, call.Recorder)
		return call
	}
	config := apitestutil.TestICloudConfig()
	_, original, err := sourceconfig.CanonicalizeICloud(config)
	if err != nil {
		t.Fatal(err)
	}
	body := `{"displayName":"Synthetic iCloud","type":"health-auto-export-icloud","autoSyncEnabled":false,"config":` + string(original) + `}`
	route(http.MethodPost, "/api/sources", body, "", http.StatusUnauthorized)
	created := route(http.MethodPost, "/api/sources", body, bearer, http.StatusCreated)
	var source generated.Source
	if err := json.Unmarshal(created.Recorder.Body.Bytes(), &source); err != nil {
		t.Fatal(err)
	}
	sourceID, valid := apicore.ParseCompactUUID(source.Id)
	if !valid || source.Generation != 1 || source.Type != generated.SourceType(sourceconfig.ICloudType) {
		t.Fatal("unexpected created source identity or generation")
	}
	sourcePath := "/api/sources/" + source.Id
	route(http.MethodGet, sourcePath, "", bearer, http.StatusOK)
	route(http.MethodGet, "/api/sources", "", bearer, http.StatusOK)
	record, err := server.ReadSource(ctx, accountID, sourceID, false)
	if err != nil {
		t.Fatal(err)
	}
	tx := apitestutil.IntegrationAccountTransaction(t, adminDB, accountID)
	var checkID uuid.UUID
	var checkSnapshot []byte
	if err := tx.QueryRow(ctx, `SELECT j.id,s.config_envelope FROM app.jobs j JOIN app.job_config_snapshots s ON s.job_id=j.id WHERE s.source_id=$1 AND j.kind='source_connection_check'`, sourceID).Scan(&checkID, &checkSnapshot); err != nil {
		t.Fatal(err)
	}
	_ = tx.Rollback(ctx)
	checkPlaintext, err := server.SourceKeys.Decrypt(sourcecrypto.Context{Purpose: sourcecrypto.JobConfigSnapshot, AccountID: accountID, RecordID: checkID}, checkSnapshot)
	if err != nil || !bytes.Equal(checkPlaintext, original) || bytes.Equal(checkSnapshot, record.ConfigEnvelope) {
		t.Fatal("connection snapshot was not independently encrypted with canonical config")
	}
	for _, field := range []string{config.AppleID, config.Password, config.Cookies, config.TrustToken} {
		if bytes.Contains(record.ConfigEnvelope, []byte(field)) || bytes.Contains(checkSnapshot, []byte(field)) {
			t.Fatal("stored envelope contains plaintext credential")
		}
	}
	if _, err := server.SourceKeys.Decrypt(sourcecrypto.Context{Purpose: sourcecrypto.SourceConfig, AccountID: accountID, RecordID: sourceID}, checkSnapshot); !errors.Is(err, sourcecrypto.ErrAuthentication) {
		t.Fatal("snapshot accepted source context")
	}

	route(http.MethodPatch, sourcePath, `{"autoSyncEnabled":true}`, bearer, http.StatusOK)
	route(http.MethodPatch, sourcePath, `{"config":{"path":"Auto Export/Example"}}`, bearer, http.StatusOK)
	apitestutil.AssertSourceGenerationAndJobs(t, server, accountID, sourceID, 1, 1)
	for _, patch := range []string{
		`{"config":{"appleId":null}}`, `{"config":{"password":""}}`, `{"config":{"cookies":null}}`,
		`{"config":{"trustToken":""}}`, `{"config":{"_auth_session":"secret-canary"}}`,
		`{"config":{"path":"../escape"}}`, `{"config":{"path":"remote:exports"}}`,
		`{"config":{"cookies":"first","cookies":"second"}}`, `{"config":{"path":"Changed"}} {}`,
	} {
		route(http.MethodPatch, sourcePath, patch, bearer, http.StatusBadRequest)
	}
	apitestutil.AssertSourceGenerationAndJobs(t, server, accountID, sourceID, 1, 1)
	route(http.MethodPatch, sourcePath, `{"displayName":"Renamed iCloud","config":{"path":"Auto Export/Changed"}}`, bearer, http.StatusOK)
	apitestutil.AssertSourceGenerationAndJobs(t, server, accountID, sourceID, 2, 2)
	config.Path = "Auto Export/Changed"
	apitestutil.AssertCurrentICloudConfig(t, server, accountID, sourceID, config)

	ingestBody := `{"sourceIds":["` + source.Id + `"]}`
	route(http.MethodPost, "/api/ingest", ingestBody, bearer, http.StatusConflict)
	apitestutil.SetIntegrationSourceStatus(t, adminDB, accountID, sourceID, "connected")
	accepted := route(http.MethodPost, "/api/ingest", ingestBody, bearer, http.StatusAccepted)
	var ingest generated.IngestAccepted
	if err := json.Unmarshal(accepted.Recorder.Body.Bytes(), &ingest); err != nil {
		t.Fatal(err)
	}
	parentID, _ := apicore.ParseCompactUUID(ingest.JobId)
	tx = apitestutil.IntegrationAccountTransaction(t, adminDB, accountID)
	var childID uuid.UUID
	var childSnapshot, parameters []byte
	var capturedGeneration int64
	if err := tx.QueryRow(ctx, `SELECT j.id,s.config_envelope,s.source_generation,j.parameters FROM app.jobs j JOIN app.job_config_snapshots s ON s.job_id=j.id WHERE j.parent_job_id=$1`, parentID).Scan(&childID, &childSnapshot, &capturedGeneration, &parameters); err != nil {
		t.Fatal(err)
	}
	_ = tx.Rollback(ctx)
	apitestutil.AssertICloudRedacted(t, parameters)
	_, expectedSnapshot, _ := sourceconfig.CanonicalizeICloud(config)
	childPlaintext, err := server.SourceKeys.Decrypt(sourcecrypto.Context{Purpose: sourcecrypto.JobConfigSnapshot, AccountID: accountID, RecordID: childID}, childSnapshot)
	record, readErr := server.ReadSource(ctx, accountID, sourceID, false)
	if err != nil || readErr != nil || capturedGeneration != 2 || !bytes.Equal(childPlaintext, expectedSnapshot) || bytes.Equal(childSnapshot, record.ConfigEnvelope) {
		t.Fatal("manual ingest failed to capture an independent iCloud snapshot")
	}
	coalesced := route(http.MethodPost, "/api/ingest", ingestBody, bearer, http.StatusAccepted)
	var reused generated.IngestAccepted
	if err := json.Unmarshal(coalesced.Recorder.Body.Bytes(), &reused); err != nil || reused.JobId != ingest.JobId || !reused.Reused {
		t.Fatal("iCloud manual enqueue did not preserve coalescing")
	}
	route(http.MethodPatch, sourcePath, `{"config":{"cookies":"rotated-cookie-canary"}}`, bearer, http.StatusOK)
	config.Cookies = "rotated-cookie-canary"
	apitestutil.AssertCurrentICloudConfig(t, server, accountID, sourceID, config)
	apitestutil.AssertSourceGenerationAndJobs(t, server, accountID, sourceID, 3, 4)
	if !bytes.Equal(apitestutil.ReadSnapshotEnvelope(t, adminDB, accountID, checkID), checkSnapshot) ||
		!bytes.Equal(apitestutil.ReadSnapshotEnvelope(t, adminDB, accountID, childID), childSnapshot) {
		t.Fatal("owner patch mutated a captured snapshot")
	}
	route(http.MethodPost, "/api/ingest", ingestBody, bearer, http.StatusConflict)

	foreignPrincipal, foreignAccount := apitestutil.InsertSourceTestUser(t, adminDB)
	foreignBearer := apitestutil.InsertTestSession(t, db, foreignPrincipal, "bearer", "")
	route(http.MethodGet, sourcePath, "", foreignBearer, http.StatusNotFound)
	route(http.MethodPatch, sourcePath, `{"config":{"cookies":"foreign"}}`, foreignBearer, http.StatusNotFound)
	route(http.MethodDelete, sourcePath, "", foreignBearer, http.StatusNotFound)
	route(http.MethodPost, "/api/ingest", ingestBody, foreignBearer, http.StatusNotFound)
	foreignList := route(http.MethodGet, "/api/sources", "", foreignBearer, http.StatusOK)
	if strings.Contains(foreignList.Recorder.Body.String(), source.Id) {
		t.Fatal("foreign source list exposed owner source")
	}
	if _, err := server.SourceKeys.Decrypt(sourcecrypto.Context{Purpose: sourcecrypto.JobConfigSnapshot, AccountID: foreignAccount, RecordID: childID}, childSnapshot); !errors.Is(err, sourcecrypto.ErrAuthentication) {
		t.Fatal("foreign account authenticated owner snapshot")
	}
	adminID := apitestutil.InsertIngestTestAdministrator(t, adminDB)
	adminBearer := apitestutil.InsertTestSession(t, db, adminID, "bearer", "")
	route(http.MethodPost, "/api/sources", body, adminBearer, http.StatusForbidden)
	cookie := apitestutil.InsertTestSession(t, db, principalID, "cookie", "icloud-csrf")
	missingCSRF := apitestutil.CallCookieEndpoint(http.MethodPatch, sourcePath, `{"config":{"path":"Other"}}`, cookie)
	handler.ServeHTTP(missingCSRF.Recorder, missingCSRF.Request)
	if missingCSRF.Recorder.Code != http.StatusForbidden {
		t.Fatal("iCloud patch bypassed CSRF")
	}
	route(http.MethodDelete, sourcePath, "", bearer, http.StatusNoContent)
	route(http.MethodGet, sourcePath, "", bearer, http.StatusNotFound)
	apitestutil.AssertICloudRedacted(t, logs.Bytes())
	if bytes.Contains(logs.Bytes(), []byte("rotated-cookie-canary")) {
		t.Fatal("logs leaked rotated credentials")
	}
}

func TestICloudRootAndRequiredSourceInputsIntegration(t *testing.T) {
	databaseURL, migrationURL := os.Getenv("API_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL")
	if databaseURL == "" || migrationURL == "" {
		t.Skip("source fixture required")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	owner, err := pgxpool.New(ctx, migrationURL)
	if err != nil {
		t.Fatal(err)
	}
	defer owner.Close()
	server := apitestutil.IntegrationServer(t, db, &apitestutil.RecordingSender{})
	handler, err := apiapp.NewHandlerContext(ctx, server.Config, db, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	principal, account := apitestutil.InsertSourceTestUser(t, owner)
	token := apitestutil.InsertTestSession(t, db, principal, "bearer", "")
	counts := func() (int, int) {
		tx := apitestutil.IntegrationAccountTransaction(t, owner, account)
		defer tx.Rollback(ctx)
		var sources, jobs int
		if err := tx.QueryRow(ctx, `SELECT (SELECT count(*) FROM app.sources WHERE account_id=$1),(SELECT count(*) FROM app.jobs WHERE account_id=$1 AND kind='source_connection_check')`, account).Scan(&sources, &jobs); err != nil {
			t.Fatal(err)
		}
		return sources, jobs
	}
	call := func(method, url string, body any, want int) *httptest.ResponseRecorder {
		encoded, _ := json.Marshal(body)
		request := apitestutil.CallEndpoint(method, url, string(encoded), token, "")
		handler.ServeHTTP(request.Recorder, request.Request)
		if request.Recorder.Code != want {
			t.Fatal(method, url, request.Recorder.Code, request.Recorder.Body.String())
		}
		apitestutil.AssertICloudRedacted(t, request.Recorder.Body.Bytes())
		return request.Recorder
	}
	original := apitestutil.TestICloudConfig()
	original.Path = ""
	encoded, _ := json.Marshal(original)
	var fields map[string]any
	_ = json.Unmarshal(encoded, &fields)
	for _, name := range []string{"appleId", "password", "cookies", "trustToken"} {
		for _, blank := range []bool{false, true} {
			candidate := map[string]any{}
			for key, value := range fields {
				candidate[key] = value
			}
			if blank {
				candidate[name] = ""
			} else {
				delete(candidate, name)
			}
			call("POST", "/api/sources", map[string]any{"displayName": "Incomplete source", "type": sourceconfig.ICloudType, "autoSyncEnabled": false, "config": candidate}, 400)
		}
	}
	for _, path := range []string{"", "   "} {
		call("POST", "/api/sources", map[string]any{"displayName": "Incomplete local", "type": sourceconfig.LocalType, "autoSyncEnabled": false, "config": map[string]any{"version": 1, "path": path}}, 400)
	}
	if sources, jobs := counts(); sources != 0 || jobs != 0 {
		t.Fatal("incomplete fields created connection work", sources, jobs)
	}
	for index, omit := range []bool{false, true} {
		candidate := map[string]any{}
		for key, value := range fields {
			candidate[key] = value
		}
		if omit {
			delete(candidate, "path")
		}
		created := call("POST", "/api/sources", map[string]any{"displayName": fmt.Sprintf("Root source %d", index), "type": sourceconfig.ICloudType, "autoSyncEnabled": false, "config": candidate}, 201)
		var source generated.Source
		if err := json.Unmarshal(created.Body.Bytes(), &source); err != nil {
			t.Fatal(err)
		}
		apitestutil.ValidateRecordedResponse(t, "POST", "/api/sources", created)
		if source.Config.Path != "" {
			t.Fatal("root was not reflected in the public config")
		}
		sourceID, _ := apicore.ParseCompactUUID(source.Id)
		apitestutil.AssertCurrentICloudConfig(t, server, account, sourceID, original)
		call("PATCH", "/api/sources/"+source.Id+"?checkConnection=true", map[string]any{"config": map[string]any{"path": "Exports"}}, 200)
		folder := original
		folder.Path = "Exports"
		apitestutil.AssertCurrentICloudConfig(t, server, account, sourceID, folder)
		response := call("PATCH", "/api/sources/"+source.Id+"?checkConnection=true", map[string]any{"config": map[string]any{"path": ""}}, 200)
		apitestutil.ValidateRecordedResponse(t, "PATCH", "/api/sources/"+source.Id+"?checkConnection=true", response)
		apitestutil.AssertCurrentICloudConfig(t, server, account, sourceID, original)
	}
}
