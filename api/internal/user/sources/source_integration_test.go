package sources_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"strings"
	"sync"
	"testing"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	sourcesapi "github.com/erhhung/workouts-explorer/api/internal/user/sources"
	"github.com/erhhung/workouts-explorer/internal/sourcecrypto"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestSourceLifecycleIntegration(t *testing.T) {
	databaseURL, migrationURL := os.Getenv("API_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL")
	if databaseURL == "" || migrationURL == "" {
		t.Skip("API_DATABASE_URL and MIGRATION_DATABASE_URL are required")
	}
	ctx := context.Background()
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
	unauthenticated := apitestutil.CallEndpoint(http.MethodGet, "/api/sources", "", "", "")
	server.ListSources(unauthenticated.Recorder, unauthenticated.Request)
	if unauthenticated.Recorder.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated list: %d", unauthenticated.Recorder.Code)
	}
	principalID, accountID := apitestutil.InsertSourceTestUser(t, adminDB)
	bearer := apitestutil.InsertTestSession(t, db, principalID, "bearer", "")

	createBody := `{"displayName":" Foo ","type":"health-auto-export-local","autoSyncEnabled":false,"config":{"version":1,"path":"/data/workouts/inbox"}}`
	create := apitestutil.CallEndpoint(http.MethodPost, "/api/sources", createBody, bearer, "")
	server.CreateSource(create.Recorder, create.Request, generated.CreateSourceParams{})
	if create.Recorder.Code != http.StatusCreated {
		t.Fatalf("create: %d %s", create.Recorder.Code, create.Recorder.Body.String())
	}
	var source generated.Source
	if err := json.Unmarshal(create.Recorder.Body.Bytes(), &source); err != nil {
		t.Fatal(err)
	}
	sourceID, ok := apicore.ParseCompactUUID(source.Id)
	if !ok || source.DisplayName != "Foo" || source.Generation != 1 || source.Status != generated.SourceStatusCheckingConnection {
		t.Fatalf("unexpected source: %#v", source)
	}
	if create.Recorder.Header().Get("Location") != "/api/sources/"+source.Id {
		t.Fatalf("source location = %q", create.Recorder.Header().Get("Location"))
	}
	get := apitestutil.CallEndpoint(http.MethodGet, "/api/sources/"+source.Id, "", bearer, "")
	server.GetSource(get.Recorder, get.Request, source.Id)
	if get.Recorder.Code != http.StatusOK || !strings.Contains(get.Recorder.Body.String(), `"path":"/data/workouts/inbox"`) {
		t.Fatalf("get: %d %s", get.Recorder.Code, get.Recorder.Body.String())
	}
	list := apitestutil.CallEndpoint(http.MethodGet, "/api/sources", "", bearer, "")
	server.ListSources(list.Recorder, list.Request)
	if list.Recorder.Code != http.StatusOK || !strings.Contains(list.Recorder.Body.String(), source.Id) {
		t.Fatalf("list: %d %s", list.Recorder.Code, list.Recorder.Body.String())
	}

	tx, err := adminDB.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `SELECT set_config('app.account_id',$1,true)`, accountID.String()); err != nil {
		_ = tx.Rollback(ctx)
		t.Fatal(err)
	}
	var jobID uuid.UUID
	var sourceEnvelope, snapshotEnvelope []byte
	var parameters map[string]any
	var priority, coalescingVersion int
	var coalescingScope string
	var coalescingKey []byte
	err = tx.QueryRow(ctx, `SELECT s.config_envelope,j.id,j.parameters,j.priority,j.coalescing_version,j.coalescing_scope,j.coalescing_key,js.config_envelope FROM app.sources s JOIN app.job_config_snapshots js ON js.source_id=s.id JOIN app.jobs j ON j.id=js.job_id WHERE s.id=$1`, sourceID).Scan(&sourceEnvelope, &jobID, &parameters, &priority, &coalescingVersion, &coalescingScope, &coalescingKey, &snapshotEnvelope)
	_ = tx.Rollback(ctx)
	if err != nil {
		t.Fatal(err)
	}
	expectedKey := sourcesapi.SourceConnectionCheckKey(sourceID, 1)
	if string(sourceEnvelope) == string(snapshotEnvelope) || parameters["sourceId"] != source.Id || parameters["generation"] != float64(1) || priority != 100 || coalescingVersion != 1 || coalescingScope != sourcesapi.SourceConnectionCheckScope || !bytes.Equal(coalescingKey, expectedKey[:]) {
		t.Fatalf("source job snapshot or parameters are invalid: %#v", parameters)
	}
	sourcePlaintext, err := server.SourceKeys.Decrypt(sourcecrypto.Context{Purpose: sourcecrypto.SourceConfig, AccountID: accountID, RecordID: sourceID}, sourceEnvelope)
	if err != nil {
		t.Fatal(err)
	}
	snapshotPlaintext, err := server.SourceKeys.Decrypt(sourcecrypto.Context{Purpose: sourcecrypto.JobConfigSnapshot, AccountID: accountID, RecordID: jobID}, snapshotEnvelope)
	if err != nil || string(sourcePlaintext) != string(snapshotPlaintext) {
		t.Fatalf("independent envelope plaintext mismatch: %v", err)
	}
	if _, err := server.SourceKeys.Decrypt(sourcecrypto.Context{Purpose: sourcecrypto.JobConfigSnapshot, AccountID: accountID, RecordID: jobID}, sourceEnvelope); !errors.Is(err, sourcecrypto.ErrAuthentication) {
		t.Fatalf("source envelope accepted snapshot context: %v", err)
	}
	if _, err := server.SourceKeys.Decrypt(sourcecrypto.Context{Purpose: sourcecrypto.SourceConfig, AccountID: uuid.Must(uuid.NewV7()), RecordID: sourceID}, sourceEnvelope); !errors.Is(err, sourcecrypto.ErrAuthentication) {
		t.Fatalf("source envelope accepted foreign account context: %v", err)
	}

	duplicate := apitestutil.CallEndpoint(http.MethodPost, "/api/sources", strings.Replace(createBody, `" Foo "`, `"ＦＯＯ"`, 1), bearer, "")
	server.CreateSource(duplicate.Recorder, duplicate.Request, generated.CreateSourceParams{})
	if duplicate.Recorder.Code != http.StatusConflict {
		t.Fatalf("duplicate canonical name: %d %s", duplicate.Recorder.Code, duplicate.Recorder.Body.String())
	}
	metadata := apitestutil.CallEndpoint(http.MethodPatch, "/api/sources/"+source.Id, `{"autoSyncEnabled":true}`, bearer, "")
	server.UpdateSource(metadata.Recorder, metadata.Request, source.Id, generated.UpdateSourceParams{})
	if metadata.Recorder.Code != http.StatusOK {
		t.Fatalf("metadata patch: %d %s", metadata.Recorder.Code, metadata.Recorder.Body.String())
	}
	apitestutil.AssertSourceGenerationAndJobs(t, server, accountID, sourceID, 1, 1)
	sameConfig := apitestutil.CallEndpoint(http.MethodPatch, "/api/sources/"+source.Id, `{"config":{"version":1,"path":"/data/workouts/./inbox"}}`, bearer, "")
	server.UpdateSource(sameConfig.Recorder, sameConfig.Request, source.Id, generated.UpdateSourceParams{})
	if sameConfig.Recorder.Code != http.StatusOK {
		t.Fatalf("canonical no-op config patch: %d %s", sameConfig.Recorder.Code, sameConfig.Recorder.Body.String())
	}
	apitestutil.AssertSourceGenerationAndJobs(t, server, accountID, sourceID, 1, 1)
	changed := apitestutil.CallEndpoint(http.MethodPatch, "/api/sources/"+source.Id, `{"config":{"version":1,"path":"/data/workouts/other"}}`, bearer, "")
	server.UpdateSource(changed.Recorder, changed.Request, source.Id, generated.UpdateSourceParams{})
	if changed.Recorder.Code != http.StatusOK {
		t.Fatalf("config patch: %d %s", changed.Recorder.Code, changed.Recorder.Body.String())
	}
	apitestutil.AssertSourceGenerationAndJobs(t, server, accountID, sourceID, 2, 2)

	badPath := "/private/secret-marker"
	invalid := apitestutil.CallEndpoint(http.MethodPatch, "/api/sources/"+source.Id, `{"config":{"version":1,"path":"`+badPath+`"}}`, bearer, "")
	server.UpdateSource(invalid.Recorder, invalid.Request, source.Id, generated.UpdateSourceParams{})
	if invalid.Recorder.Code != http.StatusBadRequest || strings.Contains(invalid.Recorder.Body.String(), badPath) {
		t.Fatalf("config validation leaked path: %d %s", invalid.Recorder.Code, invalid.Recorder.Body.String())
	}
	cookie := apitestutil.InsertTestSession(t, db, principalID, "cookie", "csrf-value")
	missingCSRF := apitestutil.CallCookieEndpoint(http.MethodPatch, "/api/sources/"+source.Id, `{"autoSyncEnabled":false}`, cookie)
	server.UpdateSource(missingCSRF.Recorder, missingCSRF.Request, source.Id, generated.UpdateSourceParams{})
	if missingCSRF.Recorder.Code != http.StatusForbidden {
		t.Fatalf("missing CSRF: %d", missingCSRF.Recorder.Code)
	}

	_, foreignAccount := apitestutil.InsertSourceTestUser(t, adminDB)
	foreignPrincipal := apitestutil.PrincipalForAccount(t, adminDB, foreignAccount)
	foreignBearer := apitestutil.InsertTestSession(t, db, foreignPrincipal, "bearer", "")
	foreign := apitestutil.CallEndpoint(http.MethodGet, "/api/sources/"+source.Id, "", foreignBearer, "")
	server.GetSource(foreign.Recorder, foreign.Request, source.Id)
	if foreign.Recorder.Code != http.StatusNotFound {
		t.Fatalf("cross-account get: %d %s", foreign.Recorder.Code, foreign.Recorder.Body.String())
	}
	malformed := apitestutil.CallEndpoint(http.MethodGet, "/api/sources/not-an-id", "", bearer, "")
	server.GetSource(malformed.Recorder, malformed.Request, "not-an-id")
	if malformed.Recorder.Code != http.StatusBadRequest {
		t.Fatalf("malformed source ID: %d", malformed.Recorder.Code)
	}

	runningJob, leaseToken := apitestutil.MarkSourceJobRunning(t, adminDB, accountID, sourceID, 2)
	deleteCall := apitestutil.CallEndpoint(http.MethodDelete, "/api/sources/"+source.Id, "", bearer, "")
	server.DeleteSource(deleteCall.Recorder, deleteCall.Request, source.Id, generated.DeleteSourceParams{})
	if deleteCall.Recorder.Code != http.StatusNoContent {
		t.Fatalf("delete: %d %s", deleteCall.Recorder.Code, deleteCall.Recorder.Body.String())
	}
	check, err := server.AccountTransaction(ctx, accountID)
	if err != nil {
		t.Fatal(err)
	}
	defer check.Rollback(ctx)
	var activeSources, activeJobs, snapshots int
	var cancellationPending bool
	if err := check.QueryRow(ctx, `SELECT count(*) FROM app.sources WHERE id=$1`, sourceID).Scan(&activeSources); err != nil {
		t.Fatal(err)
	}
	if err := check.QueryRow(ctx, `SELECT count(*) FROM app.jobs j JOIN app.job_config_snapshots s ON s.job_id=j.id WHERE s.source_id=$1 AND j.status IN ('queued','running')`, sourceID).Scan(&activeJobs); err != nil {
		t.Fatal(err)
	}
	if err := check.QueryRow(ctx, `SELECT count(*) FROM app.job_config_snapshots WHERE source_id=$1`, sourceID).Scan(&snapshots); err != nil {
		t.Fatal(err)
	}
	if err := check.QueryRow(ctx, `SELECT cancel_requested_at IS NOT NULL FROM app.jobs WHERE id=$1`, runningJob).Scan(&cancellationPending); err != nil {
		t.Fatal(err)
	}
	if activeSources != 0 || activeJobs != 1 || snapshots != 1 || !cancellationPending {
		t.Fatalf("delete cleanup sources=%d jobs=%d snapshots=%d", activeSources, activeJobs, snapshots)
	}
	deleted := apitestutil.CallEndpoint(http.MethodGet, "/api/sources/"+source.Id, "", bearer, "")
	server.GetSource(deleted.Recorder, deleted.Request, source.Id)
	if deleted.Recorder.Code != http.StatusNotFound {
		t.Fatalf("deleted source get: %d %s", deleted.Recorder.Code, deleted.Recorder.Body.String())
	}
	apitestutil.FinishSourceJob(t, adminDB, accountID, runningJob, leaseToken)
}

func TestSourceConcurrentMutationsAndRollbackIntegration(t *testing.T) {
	databaseURL, migrationURL := os.Getenv("API_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL")
	if databaseURL == "" || migrationURL == "" {
		t.Skip("API_DATABASE_URL and MIGRATION_DATABASE_URL are required")
	}
	ctx := context.Background()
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
	principalID, accountID := apitestutil.InsertSourceTestUser(t, adminDB)
	bearer := apitestutil.InsertTestSession(t, db, principalID, "bearer", "")

	patched := apitestutil.CreateIntegrationSource(t, server, bearer, "Concurrent patches", "/data/workouts/concurrent-initial")
	patchBodies := []string{
		`{"config":{"version":1,"path":"/data/workouts/concurrent-a"}}`,
		`{"config":{"version":1,"path":"/data/workouts/concurrent-b"}}`,
	}
	patchResponses := make([]apitestutil.EndpointCall, len(patchBodies))
	start := make(chan struct{})
	var wait sync.WaitGroup
	for index := range patchBodies {
		patchResponses[index] = apitestutil.CallEndpoint(http.MethodPatch, "/api/sources/"+patched.Id, patchBodies[index], bearer, "")
		wait.Add(1)
		go func(index int) {
			defer wait.Done()
			<-start
			server.UpdateSource(patchResponses[index].Recorder, patchResponses[index].Request, patched.Id, generated.UpdateSourceParams{})
		}(index)
	}
	close(start)
	wait.Wait()
	for index, response := range patchResponses {
		if response.Recorder.Code != http.StatusOK {
			t.Fatalf("concurrent patch %d: %d %s", index, response.Recorder.Code, response.Recorder.Body.String())
		}
	}
	patchedID, _ := apicore.ParseCompactUUID(patched.Id)
	apitestutil.AssertSourceGenerationAndJobs(t, server, accountID, patchedID, 3, 3)

	rollback := apitestutil.CreateIntegrationSource(t, server, bearer, "Rollback", "/data/workouts/rollback-initial")
	rollbackID, _ := apicore.ParseCompactUUID(rollback.Id)
	blockerID := uuid.Must(uuid.NewV7())
	blockerKey := sourcesapi.SourceConnectionCheckKey(rollbackID, 2)
	tx, err := server.AccountTransaction(ctx, accountID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, `INSERT INTO app.jobs(id,account_id,kind,priority,coalescing_version,coalescing_scope,coalescing_key) VALUES($1,$2,'workout_deletion',100,1,$3,$4)`, blockerID, accountID, sourcesapi.SourceConnectionCheckScope, blockerKey[:]); err == nil {
		err = tx.Commit(ctx)
	} else {
		_ = tx.Rollback(ctx)
	}
	if err != nil {
		t.Fatal(err)
	}
	failingPatch := apitestutil.CallEndpoint(http.MethodPatch, "/api/sources/"+rollback.Id, `{"config":{"version":1,"path":"/data/workouts/rollback-new"}}`, bearer, "")
	server.UpdateSource(failingPatch.Recorder, failingPatch.Request, rollback.Id, generated.UpdateSourceParams{})
	if failingPatch.Recorder.Code != http.StatusServiceUnavailable {
		t.Fatalf("enqueue failure patch: %d %s", failingPatch.Recorder.Code, failingPatch.Recorder.Body.String())
	}
	apitestutil.AssertSourceGenerationAndJobs(t, server, accountID, rollbackID, 1, 1)
	rolledBack := apitestutil.CallEndpoint(http.MethodGet, "/api/sources/"+rollback.Id, "", bearer, "")
	server.GetSource(rolledBack.Recorder, rolledBack.Request, rollback.Id)
	if rolledBack.Recorder.Code != http.StatusOK || !strings.Contains(rolledBack.Recorder.Body.String(), `"path":"/data/workouts/rollback-initial"`) {
		t.Fatalf("failed enqueue did not roll back source: %d %s", rolledBack.Recorder.Code, rolledBack.Recorder.Body.String())
	}
	cancel, err := server.AccountTransaction(ctx, accountID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = cancel.Exec(ctx, `SELECT app.request_owned_job_cancellation($1,$2)`, blockerID, principalID); err == nil {
		err = cancel.Commit(ctx)
	} else {
		_ = cancel.Rollback(ctx)
	}
	if err != nil {
		t.Fatal(err)
	}

	raced := apitestutil.CreateIntegrationSource(t, server, bearer, "Patch delete race", "/data/workouts/race-initial")
	racedID, _ := apicore.ParseCompactUUID(raced.Id)
	patchRace := apitestutil.CallEndpoint(http.MethodPatch, "/api/sources/"+raced.Id, `{"config":{"version":1,"path":"/data/workouts/race-new"}}`, bearer, "")
	deleteRace := apitestutil.CallEndpoint(http.MethodDelete, "/api/sources/"+raced.Id, "", bearer, "")
	start = make(chan struct{})
	wait = sync.WaitGroup{}
	wait.Add(2)
	go func() {
		defer wait.Done()
		<-start
		server.UpdateSource(patchRace.Recorder, patchRace.Request, raced.Id, generated.UpdateSourceParams{})
	}()
	go func() {
		defer wait.Done()
		<-start
		server.DeleteSource(deleteRace.Recorder, deleteRace.Request, raced.Id, generated.DeleteSourceParams{})
	}()
	close(start)
	wait.Wait()
	if deleteRace.Recorder.Code != http.StatusNoContent {
		t.Fatalf("concurrent delete: %d %s", deleteRace.Recorder.Code, deleteRace.Recorder.Body.String())
	}
	if patchRace.Recorder.Code != http.StatusOK && patchRace.Recorder.Code != http.StatusNotFound {
		t.Fatalf("concurrent patch/delete patch: %d %s", patchRace.Recorder.Code, patchRace.Recorder.Body.String())
	}
	check, err := server.AccountTransaction(ctx, accountID)
	if err != nil {
		t.Fatal(err)
	}
	defer check.Rollback(ctx)
	var activeSources, snapshots, activeJobs int
	if err := check.QueryRow(ctx, `SELECT count(*) FROM app.sources WHERE id=$1`, racedID).Scan(&activeSources); err != nil {
		t.Fatal(err)
	}
	if err := check.QueryRow(ctx, `SELECT count(*) FROM app.job_config_snapshots WHERE source_id=$1`, racedID).Scan(&snapshots); err != nil {
		t.Fatal(err)
	}
	if err := check.QueryRow(ctx, `SELECT count(*) FROM app.jobs WHERE parameters->>'sourceId'=$1 AND status IN ('queued','running')`, raced.Id).Scan(&activeJobs); err != nil {
		t.Fatal(err)
	}
	if activeSources != 0 || snapshots != 0 || activeJobs != 0 {
		t.Fatalf("patch/delete race sources=%d snapshots=%d activeJobs=%d", activeSources, snapshots, activeJobs)
	}
}
