package sync_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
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
	"github.com/erhhung/workouts-explorer/internal/sourcecrypto"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestManualIngestIntegration(t *testing.T) {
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
	routerContext, cancel := context.WithCancel(ctx)
	defer cancel()
	handler, err := apiapp.NewHandlerContext(routerContext, server.Config, db, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}

	principalID, accountID := apitestutil.InsertSourceTestUser(t, adminDB)
	bearer := apitestutil.InsertTestSession(t, db, principalID, "bearer", "")
	sourcePath := "/data/workouts/manual-ingest-original"
	source := apitestutil.CreateIntegrationSource(t, server, bearer, "Manual ingest", sourcePath)
	sourceID, _ := apicore.ParseCompactUUID(source.Id)
	apitestutil.SetIntegrationSourceStatus(t, adminDB, accountID, sourceID, "connected")

	unauthenticated := apitestutil.RouteIngest(handler, `{"sourceIds":["`+source.Id+`"]}`, "", "", false)
	if unauthenticated.Recorder.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated status=%d", unauthenticated.Recorder.Code)
	}
	adminID := apitestutil.InsertIngestTestAdministrator(t, adminDB)
	adminBearer := apitestutil.InsertTestSession(t, db, adminID, "bearer", "")
	admin := apitestutil.RouteIngest(handler, `{"sourceIds":["`+source.Id+`"]}`, adminBearer, "", false)
	if admin.Recorder.Code != http.StatusForbidden {
		t.Fatalf("administrator status=%d body=%s", admin.Recorder.Code, admin.Recorder.Body.String())
	}
	cookie := apitestutil.InsertTestSession(t, db, principalID, "cookie", "ingest-csrf")
	missingCSRF := apitestutil.RouteIngest(handler, `{"sourceIds":["`+source.Id+`"]}`, cookie, "", true)
	if missingCSRF.Recorder.Code != http.StatusForbidden {
		t.Fatalf("missing CSRF status=%d", missingCSRF.Recorder.Code)
	}
	badCSRF := apitestutil.RouteIngest(handler, `{"sourceIds":["`+source.Id+`"]}`, cookie, "wrong", true)
	if badCSRF.Recorder.Code != http.StatusForbidden {
		t.Fatalf("invalid CSRF status=%d", badCSRF.Recorder.Code)
	}
	legacyParent, legacyChild := apitestutil.InsertLegacyActiveIngest(t, adminDB, accountID, sourceID)
	legacyConflict := apitestutil.RouteIngest(handler, `{"sourceIds":["`+source.Id+`"]}`, bearer, "", false)
	if legacyConflict.Recorder.Code != http.StatusConflict || !strings.Contains(legacyConflict.Recorder.Body.String(), "an earlier ingest is still active") {
		t.Fatalf("legacy conflict status=%d body=%s", legacyConflict.Recorder.Code, legacyConflict.Recorder.Body.String())
	}
	legacyCleanup := apitestutil.IntegrationAccountTransaction(t, adminDB, accountID)
	defer legacyCleanup.Rollback(ctx)
	var legacyCanceled bool
	if err := legacyCleanup.QueryRow(ctx, `SELECT app.request_job_cancellation($1,$2)`, legacyParent, principalID).Scan(&legacyCanceled); err != nil || !legacyCanceled {
		t.Fatalf("legacy cleanup parent=%s child=%s canceled=%t err=%v", legacyParent, legacyChild, legacyCanceled, err)
	}
	if _, err := legacyCleanup.Exec(ctx, `DELETE FROM app.jobs WHERE id=$1`, legacyChild); err != nil {
		t.Fatalf("delete terminal legacy fixture child=%s: %v", legacyChild, err)
	}
	if _, err := legacyCleanup.Exec(ctx, `DELETE FROM app.jobs WHERE id=$1`, legacyParent); err != nil {
		t.Fatalf("delete terminal legacy fixture parent=%s: %v", legacyParent, err)
	}
	if err := legacyCleanup.Commit(ctx); err != nil {
		t.Fatal(err)
	}

	accepted := apitestutil.RouteIngest(handler, `{"sourceIds":["`+source.Id+`"]}`, cookie, "ingest-csrf", true)
	if accepted.Recorder.Code != http.StatusAccepted {
		t.Fatalf("accepted status=%d body=%s", accepted.Recorder.Code, accepted.Recorder.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodPost, "/api/ingest", accepted.Recorder)
	var response generated.IngestAccepted
	if err := json.Unmarshal(accepted.Recorder.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	parentID, valid := apicore.ParseCompactUUID(response.JobId)
	if !valid || response.Status != generated.IngestAcceptedStatus("queued") || accepted.Recorder.Header().Get("Location") != "/api/jobs/"+response.JobId {
		t.Fatalf("invalid accepted response=%#v location=%q", response, accepted.Recorder.Header().Get("Location"))
	}

	childID, sourceEnvelope, snapshotEnvelope := apitestutil.AssertManualIngestArtifacts(t, server, adminDB, accountID, sourceID, parentID, sourcePath)
	plaintext, err := server.SourceKeys.Decrypt(sourcecrypto.Context{Purpose: sourcecrypto.JobConfigSnapshot, AccountID: accountID, RecordID: childID}, snapshotEnvelope)
	if err != nil || string(plaintext) != `{"version":1,"path":"`+sourcePath+`"}` {
		t.Fatalf("snapshot plaintext=%q err=%v", plaintext, err)
	}
	if bytes.Equal(sourceEnvelope, snapshotEnvelope) || bytes.Contains(snapshotEnvelope, []byte(sourcePath)) {
		t.Fatal("snapshot was not independently encrypted or contains plaintext configuration")
	}
	if _, err := server.SourceKeys.Decrypt(sourcecrypto.Context{Purpose: sourcecrypto.JobConfigSnapshot, AccountID: accountID, RecordID: parentID}, snapshotEnvelope); !errors.Is(err, sourcecrypto.ErrAuthentication) {
		t.Fatalf("snapshot accepted parent AAD: %v", err)
	}
	if _, err := server.SourceKeys.Decrypt(sourcecrypto.Context{Purpose: sourcecrypto.SourceConfig, AccountID: accountID, RecordID: sourceID}, snapshotEnvelope); !errors.Is(err, sourcecrypto.ErrAuthentication) {
		t.Fatalf("snapshot accepted source AAD: %v", err)
	}

	conflict := apitestutil.RouteIngest(handler, `{"sourceIds":["`+source.Id+`"]}`, bearer, "", false)
	if conflict.Recorder.Code != http.StatusAccepted || strings.Contains(conflict.Recorder.Body.String(), sourcePath) {
		t.Fatalf("coalescing status=%d body=%s", conflict.Recorder.Code, conflict.Recorder.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodPost, "/api/ingest", conflict.Recorder)
	apitestutil.AssertManualIngestJobCount(t, server, accountID, sourceID, 1)
	metadata := apitestutil.CallEndpoint(http.MethodPatch, "/api/sources/"+source.Id, `{"displayName":"Renamed after ingest"}`, bearer, "")
	server.UpdateSource(metadata.Recorder, metadata.Request, source.Id, generated.UpdateSourceParams{})
	if metadata.Recorder.Code != http.StatusOK {
		t.Fatalf("metadata update status=%d body=%s", metadata.Recorder.Code, metadata.Recorder.Body.String())
	}
	updatedPath := "/data/workouts/manual-ingest-updated"
	configUpdate := apitestutil.CallEndpoint(http.MethodPatch, "/api/sources/"+source.Id, `{"config":{"version":1,"path":"`+updatedPath+`"}}`, bearer, "")
	server.UpdateSource(configUpdate.Recorder, configUpdate.Request, source.Id, generated.UpdateSourceParams{})
	if configUpdate.Recorder.Code != http.StatusOK {
		t.Fatalf("config update status=%d body=%s", configUpdate.Recorder.Code, configUpdate.Recorder.Body.String())
	}
	oldSnapshot := apitestutil.ReadSnapshotEnvelope(t, adminDB, accountID, childID)
	oldPlaintext, err := server.SourceKeys.Decrypt(sourcecrypto.Context{Purpose: sourcecrypto.JobConfigSnapshot, AccountID: accountID, RecordID: childID}, oldSnapshot)
	if err != nil || string(oldPlaintext) != `{"version":1,"path":"`+sourcePath+`"}` || bytes.Contains(oldPlaintext, []byte(updatedPath)) {
		t.Fatalf("source update changed captured snapshot: plaintext=%q err=%v", oldPlaintext, err)
	}

	foreignPrincipal, _ := apitestutil.InsertSourceTestUser(t, adminDB)
	foreignBearer := apitestutil.InsertTestSession(t, db, foreignPrincipal, "bearer", "")
	foreign := apitestutil.RouteIngest(handler, `{"sourceIds":["`+source.Id+`"]}`, foreignBearer, "", false)
	if foreign.Recorder.Code != http.StatusNotFound || strings.Contains(foreign.Recorder.Body.String(), sourcePath) {
		t.Fatalf("foreign status=%d body=%s", foreign.Recorder.Code, foreign.Recorder.Body.String())
	}

	notConnected := apitestutil.CreateIntegrationSource(t, server, bearer, "Not connected ingest", "/data/workouts/not-connected-ingest")
	notConnectedCall := apitestutil.RouteIngest(handler, `{"sourceIds":["`+notConnected.Id+`"]}`, bearer, "", false)
	if notConnectedCall.Recorder.Code != http.StatusConflict {
		t.Fatalf("not-connected status=%d body=%s", notConnectedCall.Recorder.Code, notConnectedCall.Recorder.Body.String())
	}
	deleted := apitestutil.CreateIntegrationSource(t, server, bearer, "Deleted ingest", "/data/workouts/deleted-ingest")
	deleteCall := apitestutil.CallEndpoint(http.MethodDelete, "/api/sources/"+deleted.Id, "", bearer, "")
	server.DeleteSource(deleteCall.Recorder, deleteCall.Request, deleted.Id, generated.DeleteSourceParams{})
	if deleteCall.Recorder.Code != http.StatusNoContent {
		t.Fatalf("delete status=%d", deleteCall.Recorder.Code)
	}
	deletedCall := apitestutil.RouteIngest(handler, `{"sourceIds":["`+deleted.Id+`"]}`, bearer, "", false)
	if deletedCall.Recorder.Code != http.StatusNotFound {
		t.Fatalf("deleted status=%d body=%s", deletedCall.Recorder.Code, deletedCall.Recorder.Body.String())
	}

	fault := apitestutil.CreateIntegrationSource(t, server, bearer, "Canonical fault", "/data/workouts/canonical-fault")
	faultID, _ := apicore.ParseCompactUUID(fault.Id)
	apitestutil.SetIntegrationSourceStatus(t, adminDB, accountID, faultID, "connected")
	noncanonical := []byte(`{"version":1, "path":"/data/workouts/canonical-fault"}`)
	faultEnvelope, err := server.SourceKeys.Encrypt(sourcecrypto.Context{Purpose: sourcecrypto.SourceConfig, AccountID: accountID, RecordID: faultID}, noncanonical)
	if err != nil {
		t.Fatal(err)
	}
	apitestutil.UpdateIntegrationSourceEnvelope(t, adminDB, accountID, faultID, faultEnvelope)
	faultCall := apitestutil.RouteIngest(handler, `{"sourceIds":["`+fault.Id+`"]}`, bearer, "", false)
	if faultCall.Recorder.Code != http.StatusServiceUnavailable || strings.Contains(faultCall.Recorder.Body.String(), "canonical-fault") {
		t.Fatalf("canonical fault status=%d body=%s", faultCall.Recorder.Code, faultCall.Recorder.Body.String())
	}
	apitestutil.AssertManualIngestJobCount(t, server, accountID, faultID, 0)
}
