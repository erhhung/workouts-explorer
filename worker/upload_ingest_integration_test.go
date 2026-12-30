package worker

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/erhhung/workouts-explorer/internal/workoutuploads"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

func TestUploadDispatchAndIngestIntegration(t *testing.T) {
	if os.Getenv("WORKER_DATABASE_URL") == "" || os.Getenv("MIGRATION_DATABASE_URL") == "" {
		t.Skip("dedicated worker and migration databases are required")
	}
	ctx := context.Background()
	db := openWorkerTestPool(t, ctx, os.Getenv("WORKER_DATABASE_URL"))
	setup := openWorkerTestPool(t, ctx, os.Getenv("MIGRATION_DATABASE_URL"))
	if _, err := setup.Exec(ctx, `INSERT INTO app.auto_sync_policy(singleton,cadence,stale_days)VALUES(true,interval '24 hours',3)ON CONFLICT DO NOTHING; INSERT INTO app.coverage_batch_policy(singleton)VALUES(true)ON CONFLICT DO NOTHING`); err != nil {
		t.Fatal(err)
	}
	if err := ConfigureFileSlotLimits(ctx, db, 2, 4); err != nil {
		t.Fatal(err)
	}
	root := t.TempDir()
	storage, err := workoutuploads.OpenStorage(root)
	if err != nil {
		t.Fatal(err)
	}
	defer storage.Close()
	keys := testKeyring(t)
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	dispatcher := NewUploadIngestDispatcher(db, root, keys, logger)
	runner := NewRunnerWithOptions(db, logger, keys, nil, RunnerOptions{UploadRoot: root, FileConcurrency: 1})
	principal, account := uuid.New(), uuid.New()
	username := "browser" + strings.ReplaceAll(principal.String(), "-", "")
	tx := beginWorkerTestAccount(t, setup, account)
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, `INSERT INTO app.authentication_principals(id,role,username,canonical_username,email,canonical_email,canonicalization_version,password_hash,full_name)VALUES($1,'user',$2,$2,$3,$3,1,'synthetic','Browser Upload')`, principal, username, username+"@example.test"); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, `INSERT INTO app.accounts(id)VALUES($1)`, account); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, `INSERT INTO app.users(principal_id,account_id)VALUES($1,$2)`, principal, account); err != nil {
		t.Fatal(err)
	}
	if err = tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	var prior uuid.UUID
	for attempt, duration := range []string{"60", "90", "90"} {
		input := filepath.Join(t.TempDir(), "HealthAutoExport-2026-08-01.json")
		writeSyntheticExport(t, input, duration, 0)
		data, err := os.ReadFile(input)
		if err != nil {
			t.Fatal(err)
		}
		session, batch, file := uuid.New(), uuid.New(), uuid.New()
		receipt, err := storage.Receive(ctx, username, batch, filepath.Base(input), int64(len(data)), bytes.NewReader(data))
		if err != nil {
			t.Fatal(err)
		}
		tx = beginWorkerTestAccount(t, setup, account)
		defer tx.Rollback(ctx)
		if _, err = tx.Exec(ctx, `INSERT INTO app.workout_upload_sessions(id,account_id,created_by,username_snapshot,file_count,max_concurrent_uploads,state,expires_at)VALUES($1,$2,$3,$4,1,2,'finished',clock_timestamp()+interval '1 hour')`, session, account, principal, username); err != nil {
			t.Fatal(err)
		}
		if _, err = tx.Exec(ctx, `INSERT INTO app.workout_upload_batches(id,account_id,session_id,ordinal,provider_format,file_count,input_state)VALUES($1,$2,$3,1,'health-auto-export-json',1,'sealed')`, batch, account, session); err != nil {
			t.Fatal(err)
		}
		if _, err = tx.Exec(ctx, `INSERT INTO app.workout_upload_files(id,account_id,session_id,batch_id,ordinal,filename,expected_bytes,received_bytes,transfer_state,accepted_at,checksum_sha256)VALUES($1,$2,$3,$4,1,$5,$6,$6,'accepted',clock_timestamp(),$7)`, file, account, session, batch, filepath.Base(input), len(data), receipt.Checksum[:]); err != nil {
			t.Fatal(err)
		}
		if err = tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
		before := beginWorkerTestAccount(t, setup, account)
		assertCountQuery(t, before, 0, `SELECT count(*) FROM app.notifications WHERE account_id=$1 AND condition_key=$2`, account, "upload-session:"+session.String())
		_ = before.Rollback(ctx)
		originalRoot := dispatcher.root
		if attempt == 2 { dispatcher.root = filepath.Join(root, "must-not-read-a-reused-input") }
		worked, err := dispatcher.RunOnce(ctx)
		dispatcher.root = originalRoot
		if err != nil || !worked {
			t.Fatal("dispatch", worked, err)
		}
		if attempt < 2 {
			worked, err = runner.RunOnce(ctx)
			if err != nil || !worked {
				t.Fatal("ingest", worked, err)
			}
		} else {
			read := beginWorkerTestAccount(t, setup, account)
			assertCountQuery(t, read, 1, `SELECT count(*)FROM app.workout_upload_files WHERE id=$1 AND processing_skipped`, file)
			assertCountQuery(t, read, 0, `SELECT count(*)FROM app.job_source_contexts WHERE upload_file_id=$1`, file)
			assertCountQuery(t, read, 1, `SELECT count(*)FROM app.job_progress progress JOIN app.workout_upload_batches batch ON batch.job_id=progress.job_id WHERE batch.id=$1 AND progress.files_skipped=1 AND progress.files_succeeded=0 AND progress.workouts_created=0`, batch)
			_ = read.Rollback(ctx)
		}
		tx = beginWorkerTestAccount(t, setup, account)
		defer tx.Rollback(ctx)
		var state, jobState, storedDuration string
		var id uuid.UUID
		if err = tx.QueryRow(ctx, `SELECT file.processing_state,job.status FROM app.workout_upload_files file JOIN app.jobs job ON job.id=file.processing_job_id WHERE file.id=$1`, file).Scan(&state, &jobState); err != nil {
			t.Fatal(err)
		}
		if state != "succeeded" || jobState != "succeeded" {
			t.Fatal("upload did not finish", state, jobState)
		}
		if err = tx.QueryRow(ctx, `SELECT id,provider_duration::text FROM app.workouts WHERE account_id=$1 AND provider_id='synthetic-provider'`, account).Scan(&id, &storedDuration); err != nil || storedDuration != duration {
			t.Fatal(id, storedDuration, err)
		}
		if prior != uuid.Nil && prior != id {
			t.Fatal("reupload replaced workout ID")
		}
		prior = id
		assertCountQuery(t, tx, 1, `SELECT count(*) FROM app.job_events WHERE job_id=(SELECT job_id FROM app.workout_upload_batches WHERE id=$1) AND code='ingest-discovery-summary' AND fields='{"filesSelected":1,"uploadsFailed":0,"filesProcessed":0,"filesRemaining":1}'::jsonb`, batch)
		assertCountQuery(t, tx, 1, `SELECT count(*) FROM app.job_logs WHERE job_id=(SELECT job_id FROM app.workout_upload_batches WHERE id=$1) AND code='ingest-discovery-summary'`, batch)
		assertCountQuery(t, tx, 0, `SELECT count(*) FROM app.job_events event JOIN app.job_source_contexts context ON context.job_id=event.job_id WHERE context.upload_file_id=$1 AND (event.code='ingest-discovery-summary' OR (event.code='ingest-progress' AND event.fields ? 'scanned'))`, file)
		assertCountQuery(t, tx, 0, `SELECT count(*) FROM app.job_logs log JOIN app.job_source_contexts context ON context.job_id=log.job_id WHERE context.upload_file_id=$1 AND (log.code='ingest-discovery-summary' OR (log.code='ingest-progress' AND log.fields ? 'scanned'))`, file)
		assertCountQuery(t, tx, 1, `SELECT count(*) FROM app.workouts WHERE account_id=$1`, account)
		assertCountQuery(t, tx, 1, `SELECT count(*) FROM app.notifications WHERE account_id=$1 AND condition_key=$2 AND title='Workout import completed.' AND message='Your requested upload and import completed successfully.'`, account, "upload-session:"+session.String())
		assertCountQuery(t, tx, 0, `SELECT count(*) FROM app.notifications WHERE account_id=$1 AND condition_key=$2`, account, "job:"+func() string {
			var id uuid.UUID
			_ = tx.QueryRow(ctx, `SELECT job_id FROM app.workout_upload_batches WHERE id=$1`, batch).Scan(&id)
			return id.String()
		}())
		if err = tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
		maintenance := NewUploadMaintenanceRunner(db, root, 30*time.Minute, logger)
		// Other disposable upload fixtures can leave cleanup ahead of this batch.
		for i := 0; i < 200; i++ {
			_, err = maintenance.RunOnce(ctx)
			if err != nil {
				t.Fatal(err)
			}
			path, _ := workoutuploads.ScratchBatchPath(root, username, batch)
			if _, err = os.Stat(path); os.IsNotExist(err) {
				break
			}
			if i == 199 {
				t.Fatal("processed upload not cleaned")
			}
		}
	}
	t.Run("partial discovery never replaces selected file total", func(t *testing.T) {
		input := filepath.Join(t.TempDir(), "HealthAutoExport-2026-08-01.json")
		writeSyntheticExport(t, input, "91", 0)
		data, err := os.ReadFile(input)
		if err != nil {
			t.Fatal(err)
		}
		session, batch := uuid.New(), uuid.New()
		receipt, err := storage.Receive(ctx, username, batch, filepath.Base(input), int64(len(data)), bytes.NewReader(data))
		if err != nil {
			t.Fatal(err)
		}
		tx := beginWorkerTestAccount(t, setup, account)
		defer tx.Rollback(ctx)
		for _, statement := range []struct {
			query string
			args  []any
		}{
			{`INSERT INTO app.workout_upload_sessions(id,account_id,created_by,username_snapshot,file_count,max_concurrent_uploads,expires_at)VALUES($1,$2,$3,$4,90,2,clock_timestamp()+interval '1 hour')`, []any{session, account, principal, username}},
			{`INSERT INTO app.workout_upload_batches(id,account_id,session_id,ordinal,provider_format,file_count,input_state)VALUES($1,$2,$3,1,'health-auto-export-json',90,'receiving')`, []any{batch, account, session}},
			{`INSERT INTO app.workout_upload_files(id,account_id,session_id,batch_id,ordinal,filename,expected_bytes)SELECT gen_random_uuid(),$1,$2,$3,n,'HealthAutoExport-'||(date '2026-08-01'+n-1)::text||'.json',CASE WHEN n=1 THEN $4 ELSE 2 END FROM generate_series(1,90)n`, []any{account, session, batch, len(data)}},
			{`UPDATE app.workout_upload_files SET transfer_state='accepted',received_bytes=expected_bytes,accepted_at=clock_timestamp(),checksum_sha256=$2 WHERE batch_id=$1 AND ordinal=1`, []any{batch, receipt.Checksum[:]}},
		} {
			if _, err := tx.Exec(ctx, statement.query, statement.args...); err != nil {
				t.Fatal(err)
			}
		}
		if err := tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
		if worked, err := dispatcher.RunOnce(ctx); err != nil || !worked {
			t.Fatal("dispatch", worked, err)
		}
		observed := false
		runner.beforeProcessFile = func(sourceFile) {
			observed = true
			read := beginWorkerTestAccount(t, setup, account)
			defer read.Rollback(ctx)
			assertCountQuery(t, read, 1, `SELECT count(*)FROM app.jobs job JOIN app.workout_upload_batches batch ON batch.job_id=job.id WHERE batch.id=$1 AND job.progress_total=90 AND job.progress_current=0`, batch)
		}
		defer func() { runner.beforeProcessFile = nil }()
		assertRanIngest(t, runner, ctx)
		runner.beforeProcessFile = nil
		if !observed {
			t.Fatal("did not observe progress between child discovery and upload refresh")
		}
		tx = beginWorkerTestAccount(t, setup, account)
		defer tx.Rollback(ctx)
		assertCountQuery(t, tx, 1, `SELECT count(*)FROM app.jobs job JOIN app.workout_upload_batches batch ON batch.job_id=job.id WHERE batch.id=$1 AND job.progress_total=90 AND job.progress_current=1`, batch)
		if _, err := tx.Exec(ctx, `SELECT app.request_owned_upload_cancellation($1,$2)`, session, principal); err != nil {
			t.Fatal(err)
		}
		if err := tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
	})
	t.Run("canceled uploads settle on an idle worker without counting unprocessed input", func(t *testing.T) {
		input := filepath.Join(t.TempDir(), "HealthAutoExport-2026-01-05.json")
		writeSyntheticExport(t, input, "120", 0)
		data, err := os.ReadFile(input)
		if err != nil {
			t.Fatal(err)
		}
		session, batch := uuid.New(), uuid.New()
		receipt, err := storage.Receive(ctx, username, batch, filepath.Base(input), int64(len(data)), bytes.NewReader(data))
		if err != nil {
			t.Fatal(err)
		}
		tx := beginWorkerTestAccount(t, setup, account)
		defer tx.Rollback(ctx)
		exec := func(sql string, args ...any) {
			t.Helper()
			if _, err := tx.Exec(ctx, sql, args...); err != nil {
				t.Fatal(err)
			}
		}
		exec(`INSERT INTO app.workout_upload_sessions(id,account_id,created_by,username_snapshot,file_count,max_concurrent_uploads,expires_at)VALUES($1,$2,$3,$4,80,2,clock_timestamp()+interval '1 hour')`, session, account, principal, username)
		exec(`INSERT INTO app.workout_upload_batches(id,account_id,session_id,ordinal,provider_format,file_count,input_state)VALUES($1,$2,$3,1,'health-auto-export-json',80,'receiving')`, batch, account, session)
		for i := 1; i <= 80; i++ {
			name := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC).AddDate(0, 0, i-1).Format("HealthAutoExport-2006-01-02.json")
			if i <= 58 {
				state := "pending"
				if i <= 4 {
					state = "succeeded"
				}
				exec(`INSERT INTO app.workout_upload_files(id,account_id,session_id,batch_id,ordinal,filename,expected_bytes,received_bytes,transfer_state,accepted_at,checksum_sha256,processing_state)VALUES($1,$2,$3,$4,$5,$6,$7,$7,'accepted',clock_timestamp(),$8,$9)`, uuid.New(), account, session, batch, i, name, len(data), receipt.Checksum[:], state)
			} else {
				exec(`INSERT INTO app.workout_upload_files(id,account_id,session_id,batch_id,ordinal,filename,expected_bytes)VALUES($1,$2,$3,$4,$5,$6,$7)`, uuid.New(), account, session, batch, i, name, len(data))
			}
		}
		if err = tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
		if worked, err := dispatcher.RunOnce(ctx); err != nil || !worked {
			t.Fatal("dispatch", worked, err)
		}
		runner.leaseDuration = time.Second
		job, err := runner.claimNext(ctx)
		if err != nil {
			t.Fatal("claim canceled upload child", err)
		}
		tx = beginWorkerTestAccount(t, setup, account)
		var parent uuid.UUID
		if err = tx.QueryRow(ctx, `SELECT job_id FROM app.workout_upload_batches WHERE id=$1`, batch).Scan(&parent); err != nil {
			t.Fatal(err)
		}
		var requested bool
		if err = tx.QueryRow(ctx, `SELECT app.request_owned_job_cancellation($1,$2)`, parent, principal).Scan(&requested); err != nil || !requested {
			t.Fatal("request cancellation", requested, err)
		}
		if err = tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
		// Maintenance must skip a parent held by finish/recovery, rather than holding
		// the batch and waiting for the parent in the reverse lock order.
		holder := beginWorkerTestAccount(t, setup, account)
		defer holder.Rollback(ctx)
		if _, err = holder.Exec(ctx, `SELECT id FROM app.jobs WHERE id=$1 FOR UPDATE`, parent); err != nil {
			t.Fatal(err)
		}
		refreshCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
		_, err = db.Exec(refreshCtx, `SELECT app.reconcile_workout_upload_sessions(34)`)
		cancel()
		if err != nil {
			t.Fatal("maintenance waited on locked parent", err)
		}
		if err = holder.Rollback(ctx); err != nil {
			t.Fatal(err)
		}
		time.Sleep(1100 * time.Millisecond)
		if _, err = runner.claimNext(ctx); !errors.Is(err, pgx.ErrNoRows) {
			t.Fatal("idle recovery unexpectedly returned work", err)
		}
		tx = beginWorkerTestAccount(t, setup, account)
		defer tx.Rollback(ctx)
		assertCountQuery(t, tx, 1, `SELECT count(*)FROM app.jobs WHERE id=$1 AND status='canceled' AND terminal_at IS NOT NULL AND worker_id IS NULL`, job.id)
		assertCountQuery(t, tx, 1, `SELECT count(*)FROM app.jobs WHERE id=$1 AND status='canceled' AND progress_current=4 AND progress_total=80`, parent)
		assertCountQuery(t, tx, 58, `SELECT count(*)FROM app.workout_upload_files WHERE batch_id=$1 AND transfer_state='accepted'`, batch)
		assertCountQuery(t, tx, 22, `SELECT count(*)FROM app.workout_upload_files WHERE batch_id=$1 AND accepted_at IS NULL AND transfer_state='canceled'`, batch)
		assertCountQuery(t, tx, 1, `SELECT count(*)FROM app.workouts WHERE account_id=$1 AND provider_id='synthetic-provider' AND provider_duration=91`, account)
		assertCountQuery(t, tx, 0, `SELECT count(*)FROM app.notifications WHERE account_id=$1 AND condition_key=$2 AND title='Workout import completed.'`, account, fmt.Sprintf("upload-session:%s", session))
	})
	for _, transferFailures := range []int{5, 0, 3} {
		t.Run(fmt.Sprintf("five failures count once including %d failed transfers", transferFailures), func(t *testing.T) {
			tx := beginWorkerTestAccount(t, setup, account)
			defer tx.Rollback(ctx)
			session, batch, parent := uuid.New(), uuid.New(), uuid.New()
			exec := func(sql string, args ...any) {
				t.Helper()
				if _, err := tx.Exec(ctx, sql, args...); err != nil {
					t.Fatal(err)
				}
			}
			exec(`INSERT INTO app.workout_upload_sessions(id,account_id,created_by,username_snapshot,file_count,max_concurrent_uploads,state,expires_at)VALUES($1,$2,$3,$4,80,2,'finished',clock_timestamp()+interval '1 hour')`, session, account, principal, username)
			exec(`INSERT INTO app.jobs(id,account_id,kind,priority,parameters)VALUES($1,$2,'manual-ingest',80,jsonb_build_object('uploadBatchId',upper(replace($3::uuid::text,'-',''))))`, parent, account, batch)
			exec(`INSERT INTO app.job_progress(job_id,account_id)VALUES($1,$2)`, parent, account)
			exec(`INSERT INTO app.workout_upload_batches(id,account_id,session_id,ordinal,provider_format,file_count,input_state,job_id)VALUES($1,$2,$3,1,'health-auto-export-json',80,'sealed',$4)`, batch, account, session, parent)
			exec(`INSERT INTO app.workout_upload_files(id,account_id,session_id,batch_id,ordinal,filename,expected_bytes,received_bytes,transfer_state,accepted_at,checksum_sha256,processing_state)
			 SELECT gen_random_uuid(),$1,$2,$3,n,'HealthAutoExport-'||(date '2026-01-01'+n-1)::text||'.json',2,
			 CASE WHEN n>80-$4 THEN 0 ELSE 2 END,
			 CASE WHEN n>80-$4 THEN 'failed' ELSE 'accepted' END,
			 CASE WHEN n>80-$4 THEN NULL ELSE clock_timestamp() END,
			 CASE WHEN n>80-$4 THEN NULL ELSE decode(repeat('00',32),'hex') END,
			 CASE WHEN n<=75 THEN 'succeeded' WHEN n>80-$4 THEN 'pending' ELSE 'failed' END
			 FROM generate_series(1,80)n`, account, session, batch, transferFailures)
			exec(`SELECT app.refresh_workout_upload_job($1)`, batch)
			assertCountQuery(t, tx, 1, `SELECT count(*) FROM app.jobs WHERE id=$1 AND progress_current=80 AND progress_total=80`, parent)
			assertCountQuery(t, tx, 75, `SELECT count(*) FROM app.workout_upload_files WHERE batch_id=$1 AND processing_state='succeeded'`, batch)
			assertCountQuery(t, tx, 5, `SELECT count(*) FROM app.workout_upload_files WHERE batch_id=$1 AND (processing_state='failed' OR transfer_state='failed')`, batch)
		})
	}
}
