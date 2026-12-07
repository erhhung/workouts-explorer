package testsupport

import (
	"bytes"
	"context"
	"net/http"
	"strings"
	"testing"

	apiapp "github.com/erhhung/workouts-explorer/api"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func AssertManualIngestArtifacts(t *testing.T, server *apiapp.Server, adminDB *pgxpool.Pool, accountID, sourceID, parentID uuid.UUID, path string) (uuid.UUID, []byte, []byte) {
	t.Helper()
	tx, err := server.AccountTransaction(context.Background(), accountID)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	var parentKind, parentStatus string
	var parentPriority, parentSnapshots int
	var parentParameters map[string]any
	if err := tx.QueryRow(context.Background(), `SELECT kind,status,priority,parameters,(SELECT count(*) FROM app.job_config_snapshots WHERE job_id=j.id) FROM app.jobs j WHERE id=$1`, parentID).Scan(&parentKind, &parentStatus, &parentPriority, &parentParameters, &parentSnapshots); err != nil {
		t.Fatal(err)
	}
	var childID uuid.UUID
	var childKind, childStatus, scope string
	var childPriority, coalescingVersion int
	var childParameters map[string]any
	var key []byte
	var generation int64
	if err := tx.QueryRow(context.Background(), `SELECT j.id,j.kind,j.status,j.priority,j.parameters,COALESCE(j.coalescing_version,0),COALESCE(j.coalescing_scope,''),COALESCE(j.coalescing_key,''::bytea),s.source_generation FROM app.jobs j JOIN app.job_config_snapshots s ON s.job_id=j.id WHERE j.parent_job_id=$1`, parentID).Scan(&childID, &childKind, &childStatus, &childPriority, &childParameters, &coalescingVersion, &scope, &key, &generation); err != nil {
		t.Fatal(err)
	}
	if len(parentParameters) != 2 || parentParameters["mode"] != "incremental" {
		t.Fatalf("parent unsafe parameters=%#v", parentParameters)
	}
	if len(childParameters) != 3 || childParameters["sourceId"] != apicore.CompactUUID(sourceID) || childParameters["generation"] != float64(1) || childParameters["mode"] != "incremental" {
		t.Fatalf("child unsafe parameters=%#v", childParameters)
	}
	if parentKind != "manual_ingest" || parentStatus != "queued" || parentPriority != 80 || parentSnapshots != 0 || childKind != "manual_ingest_source" || childStatus != "queued" || childPriority != 80 || generation != 1 || coalescingVersion != 0 || scope != "" || len(key) != 0 {
		t.Fatalf("invalid artifacts parent=%s/%s/%d snapshots=%d child=%s/%s/%d generation=%d coalescing=%d/%s", parentKind, parentStatus, parentPriority, parentSnapshots, childKind, childStatus, childPriority, generation, coalescingVersion, scope)
	}
	_ = tx.Rollback(context.Background())

	admin := IntegrationAccountTransaction(t, adminDB, accountID)
	defer admin.Rollback(context.Background())
	var sourceEnvelope, snapshotEnvelope []byte
	if err := admin.QueryRow(context.Background(), `SELECT s.config_envelope,js.config_envelope FROM app.sources s JOIN app.job_config_snapshots js ON js.source_id=s.id WHERE s.id=$1 AND js.job_id=$2`, sourceID, childID).Scan(&sourceEnvelope, &snapshotEnvelope); err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(snapshotEnvelope, []byte(path)) {
		t.Fatal("snapshot envelope contains source path")
	}
	return childID, sourceEnvelope, snapshotEnvelope
}

func RouteIngest(handler http.Handler, body, credential, csrf string, cookie bool) EndpointCall {
	call := CallEndpoint(http.MethodPost, "/api/ingest", body, "", csrf)
	if cookie {
		call.Request.AddCookie(&http.Cookie{Name: apicore.SessionCookieName, Value: credential})
	} else if credential != "" {
		call.Request.Header.Set("Authorization", "Bearer "+credential)
	}
	handler.ServeHTTP(call.Recorder, call.Request)
	return call
}

func SetIntegrationSourceStatus(t *testing.T, db *pgxpool.Pool, accountID, sourceID uuid.UUID, status string) {
	t.Helper()
	tx := IntegrationAccountTransaction(t, db, accountID)
	defer tx.Rollback(context.Background())
	if _, err := tx.Exec(context.Background(), `UPDATE app.sources SET status=$1,status_code=NULL,status_summary=NULL,checked_at=transaction_timestamp() WHERE id=$2`, status, sourceID); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(context.Background()); err != nil {
		t.Fatal(err)
	}
}

func UpdateIntegrationSourceEnvelope(t *testing.T, db *pgxpool.Pool, accountID, sourceID uuid.UUID, envelope []byte) {
	t.Helper()
	tx := IntegrationAccountTransaction(t, db, accountID)
	defer tx.Rollback(context.Background())
	if _, err := tx.Exec(context.Background(), `UPDATE app.sources SET config_envelope=$1 WHERE id=$2`, envelope, sourceID); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(context.Background()); err != nil {
		t.Fatal(err)
	}
}

func ReadSnapshotEnvelope(t *testing.T, db *pgxpool.Pool, accountID, jobID uuid.UUID) []byte {
	t.Helper()
	tx := IntegrationAccountTransaction(t, db, accountID)
	defer tx.Rollback(context.Background())
	var envelope []byte
	if err := tx.QueryRow(context.Background(), `SELECT config_envelope FROM app.job_config_snapshots WHERE job_id=$1`, jobID).Scan(&envelope); err != nil {
		t.Fatal(err)
	}
	return envelope
}

func AssertManualIngestJobCount(t *testing.T, server *apiapp.Server, accountID, sourceID uuid.UUID, want int) {
	t.Helper()
	tx, err := server.AccountTransaction(context.Background(), accountID)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	var count int
	if err := tx.QueryRow(context.Background(), `SELECT count(*) FROM app.jobs WHERE kind='manual_ingest_source' AND parameters->>'sourceId'=$1`, apicore.CompactUUID(sourceID)).Scan(&count); err != nil {
		t.Fatal(err)
	}
	if count != want {
		t.Fatalf("manual ingest artifact count=%d want=%d", count, want)
	}
}

func IntegrationAccountTransaction(t *testing.T, db *pgxpool.Pool, accountID uuid.UUID) pgx.Tx {
	t.Helper()
	tx, err := db.Begin(context.Background())
	if err == nil {
		_, err = tx.Exec(context.Background(), `SELECT set_config('app.account_id',$1,true)`, accountID.String())
	}
	if err != nil {
		if tx != nil {
			_ = tx.Rollback(context.Background())
		}
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = tx.Rollback(context.Background()) })
	return tx
}

func InsertIngestTestAdministrator(t *testing.T, db *pgxpool.Pool) uuid.UUID {
	t.Helper()
	id := uuid.Must(uuid.NewV7())
	suffix := strings.ToLower(strings.ReplaceAll(id.String(), "-", ""))
	tx, err := db.Begin(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	if _, err := tx.Exec(context.Background(), `INSERT INTO app.authentication_principals(id,role,username,canonical_username,email,canonical_email,canonicalization_version,password_hash,full_name) VALUES($1,'administrator',$2,$2,$3,$3,1,'test-only-hash','Ingest Administrator')`, id, "ingestadmin"+suffix, "ingestadmin"+suffix+"@example.test"); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(context.Background(), `INSERT INTO app.administrators(principal_id) VALUES($1)`, id); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(context.Background()); err != nil {
		t.Fatal(err)
	}
	return id
}

func InsertLegacyActiveIngest(t *testing.T, db *pgxpool.Pool, accountID, sourceID uuid.UUID) (uuid.UUID, uuid.UUID) {
	t.Helper()
	parentID, childID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	key := make([]byte, 32)
	key[0] = 1
	tx := IntegrationAccountTransaction(t, db, accountID)
	defer tx.Rollback(context.Background())
	if _, err := tx.Exec(context.Background(), `INSERT INTO app.jobs(id,account_id,kind,priority) VALUES($1,$2,'manual_ingest',80)`, parentID, accountID); err != nil {
		t.Fatal(err)
	}
	parameters := `{"sourceId":"` + apicore.CompactUUID(sourceID) + `","generation":1}`
	if _, err := tx.Exec(context.Background(), `INSERT INTO app.jobs
		(id,parent_job_id,account_id,kind,priority,parameters,coalescing_version,coalescing_scope,coalescing_key)
		VALUES($1,$2,$3,'manual_ingest_source',80,$4,1,'manual-ingest-source',$5)`, childID, parentID, accountID, parameters, key); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(context.Background(), `INSERT INTO app.job_config_snapshots
		(job_id,account_id,source_id,source_generation,config_envelope) VALUES($1,$2,$3,1,$4)`, childID, accountID, sourceID, []byte("legacy-snapshot")); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(context.Background(), `SET CONSTRAINTS ALL IMMEDIATE`); err != nil {
		t.Fatal(err)
	}
	var mode string
	var legacySchema6 bool
	var contexts, progress int
	if err := tx.QueryRow(context.Background(), `SELECT child.parameters->>'mode',child.parameters->'legacySchema6'='true'::jsonb,
		(SELECT count(*) FROM app.job_source_contexts WHERE job_id=$1),
		(SELECT count(*) FROM app.job_progress WHERE job_id IN ($1,$2))
		FROM app.jobs child WHERE child.id=$1`, childID, parentID).Scan(&mode, &legacySchema6, &contexts, &progress); err != nil {
		t.Fatal(err)
	}
	if mode != "bounded" || !legacySchema6 || contexts != 1 || progress != 2 {
		t.Fatalf("legacy ingest compatibility mode/marker/context/progress=%s/%t/%d/%d", mode, legacySchema6, contexts, progress)
	}
	if err := tx.Commit(context.Background()); err != nil {
		t.Fatal(err)
	}
	return parentID, childID
}
