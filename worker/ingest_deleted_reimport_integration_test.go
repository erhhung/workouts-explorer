package worker

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/erhhung/workouts-explorer/internal/workoutuploads"
	"github.com/google/uuid"
)

func TestDeletedWorkoutsReimportIntegration(t *testing.T) {
	if os.Getenv("WORKER_DATABASE_URL") == "" || os.Getenv("MIGRATION_DATABASE_URL") == "" {
		t.Skip("dedicated worker and migration databases required")
	}
	ctx := context.Background()
	db := openWorkerTestPool(t, ctx, os.Getenv("WORKER_DATABASE_URL"))
	setup := openWorkerTestPool(t, ctx, os.Getenv("MIGRATION_DATABASE_URL"))
	keys := testKeyring(t)
	if err := ConfigureFileSlotLimits(ctx, db, 2, 4); err != nil {
		t.Fatal(err)
	}
	for _, method := range []string{"manual-sync", "automated-sync", "manual-upload"} {
		for _, scenario := range []struct {
			missing int
			updateC bool
		}{{1, false}, {2, false}, {3, false}, {2, true}} {
			missing := scenario.missing
			t.Run(fmt.Sprintf("%s/missing-%d/update-C-%t", method, missing, scenario.updateC), func(t *testing.T) {
				root := t.TempDir()
				filename := "HealthAutoExport-2026-08-01.json"
				path := filepath.Join(root, filename)
				writeSyntheticExport(t, path, "60", 2)
				raw, err := os.ReadFile(path)
				if err != nil {
					t.Fatal(err)
				}
				var document map[string]map[string][]map[string]any
				if err := json.Unmarshal(raw, &document); err != nil {
					t.Fatal(err)
				}
				workouts := document["data"]["workouts"]
				for _, id := range []string{"B", "C"} {
					copy := make(map[string]any)
					for key, value := range workouts[0] {
						copy[key] = value
					}
					copy["id"] = id
					workouts = append(workouts, copy)
				}
				workouts[0]["id"] = "A"
				document["data"]["workouts"] = workouts
				raw, err = json.Marshal(document)
				if err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(path, raw, 0600); err != nil {
					t.Fatal(err)
				}
				writeSyntheticExport(t, filepath.Join(root, "HealthAutoExport-2026-08-02.json"), "60", 0)
				fixture := insertIngestSource(t, setup, root)
				runner := testRunner(db, keys, root, io.Discard)
				enqueueIncrementalIngestJob(t, setup, keys, fixture)
				assertRanIngest(t, runner, ctx)
				principal := uuid.New()
				username := "reimport" + principal.String()
				tx := beginWorkerTestAccount(t, setup, fixture.accountID)
				defer tx.Rollback(ctx)
				if _, err := tx.Exec(ctx, `INSERT INTO app.authentication_principals(id,role,username,canonical_username,email,canonical_email,canonicalization_version,password_hash,full_name)
					VALUES($1,'user',$2,$2,$3,$3,1,'synthetic','Reimport fixture');`, principal, username, username+"@example.test"); err != nil {
					t.Fatal(err)
				}
				if _, err := tx.Exec(ctx, `INSERT INTO app.users(principal_id,account_id)VALUES($1,$2)`, principal, fixture.accountID); err != nil {
					t.Fatal(err)
				}
				original := make(map[string]uuid.UUID)
				for i, id := range []string{"A", "B", "C"} {
					var workout uuid.UUID
					if err := tx.QueryRow(ctx, `SELECT id FROM app.workouts WHERE account_id=$1 AND provider_id=$2`, fixture.accountID, id).Scan(&workout); err != nil {
						t.Fatal(err)
					}
					original[id] = workout
					if i < missing {
						if _, err := tx.Exec(ctx, `SELECT * FROM app.enqueue_workout_deletion($1,$2)`, workout, principal); err != nil {
							t.Fatal(err)
						}
					}
				}
				if err := tx.Commit(ctx); err != nil {
					t.Fatal(err)
				}
				tx = beginWorkerTestAccount(t, setup, fixture.accountID)
				defer tx.Rollback(ctx)
				assertCountQuery(t, tx, 1, `SELECT count(*)WHERE app.workout_deletion_suppressed($1,'A',NULL,NULL)`, fixture.sourceID)
				assertCountQuery(t, tx, 0, `SELECT count(*)FROM app.source_files WHERE source_id=$1 AND relative_name=$2 AND app.ingest_file_workouts_available(id)`, fixture.sourceID, filename)
				_ = tx.Rollback(ctx)
				for i := 0; i < missing; i++ {
					assertRanIngest(t, runner, ctx)
				}
				updated := 0
				if scenario.updateC {
					updated = 1
					workouts[2]["duration"] = 90
					raw, err = json.Marshal(document)
					if err != nil {
						t.Fatal(err)
					}
					if err := os.WriteFile(path, raw, 0600); err != nil {
						t.Fatal(err)
					}
				}
				var job ingestJobFixture
				if method == "manual-upload" {
					uploadRoot := t.TempDir()
					storage, err := workoutuploads.OpenStorage(uploadRoot)
					if err != nil {
						t.Fatal(err)
					}
					defer storage.Close()
					session, batch, file := uuid.New(), uuid.New(), uuid.New()
					receipt, err := storage.Receive(ctx, username, batch, filename, int64(len(raw)), bytes.NewReader(raw))
					if err != nil {
						t.Fatal(err)
					}
					tx = beginWorkerTestAccount(t, setup, fixture.accountID)
					defer tx.Rollback(ctx)
					for _, statement := range []struct {
						query string
						args  []any
					}{
						{`INSERT INTO app.workout_upload_sessions(id,account_id,created_by,username_snapshot,file_count,max_concurrent_uploads,state,expires_at)VALUES($1,$2,$3,$4,1,2,'finished',clock_timestamp()+interval '1 hour')`, []any{session, fixture.accountID, principal, username}},
						{`INSERT INTO app.workout_upload_batches(id,account_id,session_id,ordinal,provider_format,file_count,input_state)VALUES($1,$2,$3,1,'health-auto-export-json',1,'sealed')`, []any{batch, fixture.accountID, session}},
						{`INSERT INTO app.workout_upload_files(id,account_id,session_id,batch_id,ordinal,filename,expected_bytes,received_bytes,transfer_state,accepted_at,checksum_sha256)VALUES($1,$2,$3,$4,1,$5,$6,$6,'accepted',clock_timestamp(),$7)`, []any{file, fixture.accountID, session, batch, filename, len(raw), receipt.Checksum[:]}},
					} {
						if _, err := tx.Exec(ctx, statement.query, statement.args...); err != nil {
							t.Fatal(err)
						}
					}
					if err := tx.Commit(ctx); err != nil {
						t.Fatal(err)
					}
					dispatcher := NewUploadIngestDispatcher(db, uploadRoot, keys, runner.logger)
					if worked, err := dispatcher.RunOnce(ctx); err != nil || !worked {
						t.Fatal("dispatch", worked, err)
					}
					runner.uploadRoot = uploadRoot
					tx = beginWorkerTestAccount(t, setup, fixture.accountID)
					defer tx.Rollback(ctx)
					var children int
					if err := tx.QueryRow(ctx, `SELECT batch.job_id,count(child.id)FROM app.workout_upload_batches batch JOIN app.jobs child ON child.parent_job_id=batch.job_id WHERE batch.id=$1 GROUP BY batch.job_id`, batch).Scan(&job.parentID, &children); err != nil {
						t.Fatal(err)
					}
					_ = tx.Rollback(ctx)
					for i := 0; i < children; i++ {
						assertRanIngest(t, runner, ctx)
					}
				} else {
					parent, child := "manual-ingest", "manual-ingest-source"
					if method == "automated-sync" {
						parent, child = "scheduled-ingest", "scheduled-ingest-source"
					}
					parameters := fmt.Sprintf(`{"sourceId":"%s","generation":1,"mode":"incremental"}`, strings.ToUpper(strings.ReplaceAll(fixture.sourceID.String(), "-", "")))
					job = enqueueIngestJobWithParameters(t, setup, keys, fixture, parent, child, parameters)
					assertRanIngest(t, runner, ctx)
				}
				tx = beginWorkerTestAccount(t, setup, fixture.accountID)
				defer tx.Rollback(ctx)
				assertCountQuery(t, tx, 4, `SELECT count(*)FROM app.workouts WHERE account_id=$1 AND deletion_requested_at IS NULL`, fixture.accountID)
				assertCountQuery(t, tx, 1, `SELECT count(*)FROM app.job_progress WHERE job_id=$1 AND workouts_created=$2 AND workouts_updated=$4 AND workouts_unchanged=$3 AND workouts_created_with_route=$2 AND workouts_updated_with_route=$4`, job.parentID, missing, 3-missing-updated, updated)
				for i, id := range []string{"A", "B", "C"} {
					var current uuid.UUID
					if err := tx.QueryRow(ctx, `SELECT id FROM app.workouts WHERE account_id=$1 AND provider_id=$2`, fixture.accountID, id).Scan(&current); err != nil {
						t.Fatal(err)
					}
					if (current == original[id]) == (i < missing) {
						t.Fatal("recreated identity or retained workout UUID incorrect", id)
					}
				}
				if method != "manual-upload" {
					assertCountQuery(t, tx, 1, `SELECT count(*)FROM app.job_progress WHERE job_id=$1 AND files_succeeded=1 AND files_skipped=1`, job.parentID)
				}
				var recreated uuid.UUID
				if err := tx.QueryRow(ctx, `SELECT id FROM app.workouts WHERE account_id=$1 AND provider_id='A'`, fixture.accountID).Scan(&recreated); err != nil {
					t.Fatal(err)
				}
				if _, err := tx.Exec(ctx, `SELECT * FROM app.enqueue_workout_deletion($1,$2)`, recreated, principal); err != nil {
					t.Fatal("recreated workouts must remain deletable", err)
				}
				if err := tx.Commit(ctx); err != nil {
					t.Fatal(err)
				}
				assertRanIngest(t, runner, ctx)
			})
		}
	}
}
