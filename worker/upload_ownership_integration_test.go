package worker

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/erhhung/workouts-explorer/internal/database"
	"github.com/google/uuid"
)

func TestUploadOwnerRoutingIntegration(t *testing.T) {
	workerURL, setupURL, apiURL := os.Getenv("WORKER_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL"), os.Getenv("API_DATABASE_URL")
	if workerURL == "" || setupURL == "" || apiURL == "" {
		t.Skip("dedicated worker, migration and API databases are required")
	}
	ctx := context.Background()
	db := openWorkerTestPool(t, ctx, workerURL)
	setup := openWorkerTestPool(t, ctx, setupURL)
	apiDB := openWorkerTestPool(t, ctx, apiURL)
	if _, err := setup.Exec(ctx, `INSERT INTO app.auto_sync_policy(singleton,cadence,stale_days)VALUES(true,interval '24 hours',3)ON CONFLICT DO NOTHING`); err != nil {
		t.Fatal(err)
	}
	if err := ConfigureFileSlotLimits(ctx, db, 2, 4); err != nil {
		t.Fatal(err)
	}
	if err := ConfigureAutoSyncPolicy(ctx, db, 24*time.Hour, 3); err != nil {
		t.Fatal(err)
	}
	if _, err := setup.Exec(ctx, `INSERT INTO app.coverage_batch_policy(singleton,batch_size)VALUES(true,25)ON CONFLICT DO NOTHING`); err != nil {
		t.Fatal(err)
	}
	if err := ConfigureCoverageBatchSize(ctx, db, 25); err != nil {
		t.Fatal(err)
	}
	keys := testKeyring(t)
	root := t.TempDir()
	filename := "HealthAutoExport-2026-08-01.json"
	writeSyntheticExport(t, filepath.Join(root, filename), "60", 0)
	fixture := insertIngestSource(t, setup, root)
	_ = enqueueIngestJob(t, setup, keys, fixture)
	runner := testRunner(db, keys, root, io.Discard)
	assertRanIngest(t, runner, ctx)

	principal, session, batch, file, token := uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New()
	t.Cleanup(func() {
		cleanup := beginWorkerTestAccount(t, setup, fixture.accountID)
		defer cleanup.Rollback(context.Background())
		_, _ = cleanup.Exec(context.Background(), `UPDATE app.workout_upload_files SET dispatch_token=NULL,dispatch_lease_expires_at=NULL,processing_state='canceled' WHERE id=$1`, file)
		_, _ = cleanup.Exec(context.Background(), `UPDATE app.workout_upload_batches SET input_state='canceled' WHERE id=$1`, batch)
		_ = cleanup.Commit(context.Background())
	})
	tx := beginWorkerTestAccount(t, setup, fixture.accountID)
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := tx.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	name := "uploadowner" + strings.ReplaceAll(principal.String(), "-", "")
	exec(`INSERT INTO app.authentication_principals(id,role,username,canonical_username,email,canonical_email,canonicalization_version,password_hash,full_name)VALUES($1,'user',$2,$2,$3,$3,1,'synthetic','Upload Owner')`, principal, name, name+"@example.test")
	exec(`INSERT INTO app.users(principal_id,account_id)VALUES($1,$2)`, principal, fixture.accountID)
	exec(`INSERT INTO app.workout_upload_sessions(id,account_id,created_by,username_snapshot,file_count,max_concurrent_uploads,expires_at)VALUES($1,$2,$3,$4,1,2,clock_timestamp()+interval '1 hour')`, session, fixture.accountID, principal, name)
	exec(`INSERT INTO app.workout_upload_batches(id,account_id,session_id,ordinal,provider_format,file_count,input_state)VALUES($1,$2,$3,1,'health-auto-export-json',1,'receiving')`, batch, fixture.accountID, session)
	checksum := sha256.Sum256([]byte("{}"))
	exec(`INSERT INTO app.workout_upload_files(id,account_id,session_id,batch_id,ordinal,filename,expected_bytes,received_bytes,transfer_state,accepted_at,checksum_sha256)VALUES($1,$2,$3,$4,1,'HealthAutoExport-2026-08-01.json',2,2,'accepted',clock_timestamp(),$5)`, file, fixture.accountID, session, batch, checksum[:])
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	var claimed uuid.UUID
	if err := db.QueryRow(ctx, `SELECT file_id FROM app.claim_workout_upload_input($1,$2)`, token, database.SupportedSchemaVersion).Scan(&claimed); err != nil || claimed != file {
		t.Fatal(claimed, err)
	}
	var source uuid.UUID
	var generation int64
	var sourceType string
	if err := db.QueryRow(ctx, `SELECT source_id,source_generation,source_type FROM app.resolve_workout_upload_owner($1,$2,$3,NULL,NULL)`, file, token, "synthetic-provider").Scan(&source, &generation, &sourceType); err != nil || source != fixture.sourceID {
		t.Fatal("live configured owner changed", source, err)
	}
	if err := db.QueryRow(ctx, `SELECT source_id,source_generation,source_type FROM app.resolve_workout_upload_owner($1,$2,$3,NULL,NULL)`, file, token, "new-upload-workout").Scan(&source, &generation, &sourceType); err != nil || source == fixture.sourceID {
		t.Fatal("upload origin not created", source, err)
	}
	origin := source
	apiTx := beginWorkerTestAccount(t, apiDB, fixture.accountID)
	assertCountQuery(t, apiTx, 0, `SELECT count(*) FROM app.sources WHERE id=$1`, origin)
	assertCountQuery(t, apiTx, 1, `SELECT count(*) FROM app.sources`)
	_ = apiTx.Rollback(ctx)

	originRoot := t.TempDir()
	writeSyntheticExport(t, filepath.Join(originRoot, filename), "75", 0)
	data, err := os.ReadFile(filepath.Join(originRoot, filename))
	if err != nil {
		t.Fatal(err)
	}
	data = []byte(strings.ReplaceAll(string(data), "synthetic-provider", "new-upload-workout"))
	if err = os.WriteFile(filepath.Join(originRoot, filename), data, 0600); err != nil {
		t.Fatal(err)
	}
	originFixture := ingestSourceFixture{accountID: fixture.accountID, sourceID: origin, root: originRoot}
	_ = enqueueIngestJob(t, setup, keys, originFixture)
	assertRanIngest(t, testRunner(db, keys, originRoot, io.Discard), ctx)
	tx = beginWorkerTestAccount(t, setup, fixture.accountID)
	var priorID uuid.UUID
	if err = tx.QueryRow(ctx, `SELECT id FROM app.workouts WHERE provider_id='new-upload-workout'`).Scan(&priorID); err != nil {
		t.Fatal(err)
	}
	_ = tx.Rollback(ctx)
	if err = os.WriteFile(filepath.Join(root, filename), data, 0600); err != nil {
		t.Fatal(err)
	}
	_ = enqueueIngestJob(t, setup, keys, fixture)
	assertRanIngest(t, runner, ctx)
	tx = beginWorkerTestAccount(t, setup, fixture.accountID)
	defer tx.Rollback(ctx)
	var actualID, actualOwner uuid.UUID
	if err = tx.QueryRow(ctx, `SELECT id,source_id FROM app.workouts WHERE provider_id='new-upload-workout'`).Scan(&actualID, &actualOwner); err != nil || actualID != priorID || actualOwner != fixture.sourceID {
		t.Fatal("configured source did not adopt uploaded identity", actualID, actualOwner, err)
	}
	assertCountQuery(t, tx, 1, `SELECT count(*) FROM app.workouts WHERE provider_id='new-upload-workout'`)
	_ = tx.Rollback(ctx)
	var envelope map[string]map[string][]map[string]any
	if err = json.Unmarshal(data, &envelope); err != nil {
		t.Fatal(err)
	}
	delete(envelope["data"]["workouts"][0], "id")
	withoutID, err := json.Marshal(envelope)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(originRoot, filename), withoutID, 0600); err != nil {
		t.Fatal(err)
	}
	_ = enqueueIngestJob(t, setup, keys, originFixture)
	assertRanIngest(t, testRunner(db, keys, originRoot, io.Discard), ctx)
	tx = beginWorkerTestAccount(t, setup, fixture.accountID)
	if err = tx.QueryRow(ctx, `SELECT id FROM app.workouts WHERE provider_id IS NULL`).Scan(&priorID); err != nil {
		t.Fatal(err)
	}
	_ = tx.Rollback(ctx)
	if err = os.WriteFile(filepath.Join(root, filename), withoutID, 0600); err != nil {
		t.Fatal(err)
	}
	_ = enqueueIngestJob(t, setup, keys, fixture)
	assertRanIngest(t, runner, ctx)
	tx = beginWorkerTestAccount(t, setup, fixture.accountID)
	defer tx.Rollback(ctx)
	if err = tx.QueryRow(ctx, `SELECT id,source_id FROM app.workouts WHERE provider_id IS NULL`).Scan(&actualID, &actualOwner); err != nil || actualID != priorID || actualOwner != fixture.sourceID {
		t.Fatal("configured source did not adopt uploaded fallback identity", actualID, actualOwner, err)
	}
	assertCountQuery(t, tx, 1, `SELECT count(*) FROM app.workouts WHERE provider_id IS NULL`)
}
