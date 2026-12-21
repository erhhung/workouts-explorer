package worker

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/erhhung/workouts-explorer/internal/workoutuploads"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func claimCancellationFixture(t *testing.T, setup *pgxpool.Pool, runner *Runner, source ingestSourceFixture, fixture ingestJobFixture) claimedJob {
	t.Helper()
	job := claimedJob{id: fixture.childID, accountID: source.accountID, kind: "manual_ingest_source", lease: uuid.New()}
	tx := beginWorkerTestAccount(t, setup, source.accountID)
	defer tx.Rollback(context.Background())
	var claimed bool
	if err := tx.QueryRow(context.Background(), `SELECT app.claim_job($1,$2,$3,$4::bigint * interval '1 microsecond')`, job.id, runner.workerID, job.lease, runner.leaseDuration.Microseconds()).Scan(&claimed); err != nil || !claimed {
		t.Fatal("fixture claim", claimed, err)
	}
	if err := tx.Commit(context.Background()); err != nil {
		t.Fatal(err)
	}
	return job
}

func prepareCancellationFixtures(t *testing.T, setup *pgxpool.Pool) {
	t.Helper()
	if _, err := setup.Exec(context.Background(), `INSERT INTO app.auto_sync_policy(singleton,cadence,stale_days)VALUES(true,interval '24 hours',3)ON CONFLICT DO NOTHING; INSERT INTO app.coverage_batch_policy(singleton)VALUES(true)ON CONFLICT DO NOTHING`); err != nil {
		t.Fatal(err)
	}
}

func requestCancellationFixture(t *testing.T, setup *pgxpool.Pool, source ingestSourceFixture, fixture ingestJobFixture) {
	t.Helper()
	tx := beginWorkerTestAccount(t, setup, source.accountID)
	defer tx.Rollback(context.Background())
	principal := uuid.New()
	name := fmt.Sprintf("cancel-%x", principal[:6])
	if _, err := tx.Exec(context.Background(), `INSERT INTO app.authentication_principals(id,role,username,canonical_username,email,canonical_email,canonicalization_version,password_hash,full_name)VALUES($1,'user',$2,$2,$3,$3,1,'synthetic','Cancellation Test')`, principal, name, name+"@example.test"); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(context.Background(), `INSERT INTO app.users(principal_id,account_id)VALUES($1,$2)`, principal, source.accountID); err != nil {
		t.Fatal(err)
	}
	var requested bool
	if err := tx.QueryRow(context.Background(), `SELECT app.request_job_cancellation($1,$2)`, fixture.parentID, principal).Scan(&requested); err != nil || !requested {
		t.Fatal("cancel", requested, err)
	}
	if err := tx.Commit(context.Background()); err != nil {
		t.Fatal(err)
	}
}

func TestInterruptedIngestLateCancellationIntegration(t *testing.T) {
	workerURL, migrationURL := os.Getenv("WORKER_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL")
	if workerURL == "" || migrationURL == "" {
		t.Skip("dedicated worker and migration databases required")
	}
	ctx := context.Background()
	db, setup := openWorkerTestPool(t, ctx, workerURL), openWorkerTestPool(t, ctx, migrationURL)
	prepareCancellationFixtures(t, setup)
	keys := testKeyring(t)
	root := t.TempDir()
	source := insertIngestSource(t, setup, root)
	fixture := enqueueIngestJob(t, setup, keys, source)
	runner := testRunner(db, keys, root, io.Discard)
	runner.pollInterval = 20 * time.Millisecond
	job := claimCancellationFixture(t, setup, runner, source, fixture)
	if err := runner.executeLogged(ctx, job, func(context.Context, claimedJob) (executionResult, error) {
		return executionResult{}, errJobInterrupted
	}); !errors.Is(err, errJobInterrupted) {
		t.Fatal("interruption", err)
	}
	if err := runner.reconcileInterruptedIngestCancellations(ctx); err != nil {
		t.Fatal(err)
	}
	tx := beginWorkerTestAccount(t, setup, source.accountID)
	defer tx.Rollback(ctx)
	assertCountQuery(t, tx, 1, `SELECT count(*)FROM app.jobs WHERE id=$1 AND status='running' AND cancel_requested_at IS NULL`, job.id)
	_ = tx.Rollback(ctx)

	// A subsequent execution must not block settlement of the stopped one.
	otherSource := insertIngestSource(t, setup, root)
	otherFixture := enqueueIngestJob(t, setup, keys, otherSource)
	other := claimCancellationFixture(t, setup, runner, otherSource, otherFixture)
	release, entered, completed := make(chan struct{}), make(chan struct{}), make(chan error, 1)
	go func() {
		completed <- runner.executeLogged(ctx, other, func(context.Context, claimedJob) (executionResult, error) {
			close(entered)
			<-release
			return executionResult{}, nil
		})
	}()
	<-entered
	defer func() { close(release); <-completed }()
	stop := runner.watchInterruptedIngestCancellations(ctx)
	defer stop()
	requestCancellationFixture(t, setup, source, fixture)
	deadline := time.Now().Add(10 * time.Second)
	for {
		tx = beginWorkerTestAccount(t, setup, source.accountID)
		var status string
		err := tx.QueryRow(ctx, `SELECT status FROM app.jobs WHERE id=$1`, job.id).Scan(&status)
		_ = tx.Rollback(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if status == "canceled" {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("late cancellation waited for lease expiry")
		}
		time.Sleep(20 * time.Millisecond)
	}
	tx = beginWorkerTestAccount(t, setup, source.accountID)
	defer tx.Rollback(ctx)
	assertTerminalIngest(t, tx, fixture, "canceled", "canceled")
	_ = tx.Rollback(ctx)
	tx = beginWorkerTestAccount(t, setup, otherSource.accountID)
	defer tx.Rollback(ctx)
	assertCountQuery(t, tx, 1, `SELECT count(*)FROM app.jobs WHERE id=$1 AND status='running' AND lease_expires_at>clock_timestamp()`, other.id)
	_ = tx.Rollback(ctx)
	if finished, err := runner.finishCanceled(ctx, other); err != nil || !finished {
		t.Fatal("other cleanup", finished, err)
	}
}

func TestInterruptedIngestCancellationRejectsReclaimedLeaseIntegration(t *testing.T) {
	workerURL, migrationURL := os.Getenv("WORKER_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL")
	if workerURL == "" || migrationURL == "" {
		t.Skip("dedicated worker and migration databases required")
	}
	ctx := context.Background()
	db, setup := openWorkerTestPool(t, ctx, workerURL), openWorkerTestPool(t, ctx, migrationURL)
	prepareCancellationFixtures(t, setup)
	keys, root := testKeyring(t), t.TempDir()
	source := insertIngestSource(t, setup, root)
	fixture := enqueueIngestJob(t, setup, keys, source)
	old := testRunner(db, keys, root, io.Discard)
	old.leaseDuration = 10 * time.Millisecond
	job := claimCancellationFixture(t, setup, old, source, fixture)
	old.leaseDuration = 2 * time.Minute
	_ = old.executeLogged(ctx, job, func(context.Context, claimedJob) (executionResult, error) {
		return executionResult{}, errJobInterrupted
	})
	time.Sleep(20 * time.Millisecond)
	tx := beginWorkerTestAccount(t, setup, source.accountID)
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `SELECT app.recover_expired_job($1)`, job.id); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	replacement := testRunner(db, keys, root, io.Discard)
	current := claimCancellationFixture(t, setup, replacement, source, fixture)
	requestCancellationFixture(t, setup, source, fixture)
	if err := old.reconcileInterruptedIngestCancellations(ctx); err != nil {
		t.Fatal(err)
	}
	tx = beginWorkerTestAccount(t, setup, source.accountID)
	defer tx.Rollback(ctx)
	assertCountQuery(t, tx, 1, `SELECT count(*)FROM app.jobs WHERE id=$1 AND status='running' AND lease_token=$2`, job.id, current.lease)
	_ = tx.Rollback(ctx)
	if finished, err := replacement.finishCanceled(ctx, current); err != nil || !finished {
		t.Fatal("replacement cleanup", finished, err)
	}
}

func TestUploadCancellationObservedBeforeLockedHeartbeatIntegration(t *testing.T) {
	workerURL, migrationURL := os.Getenv("WORKER_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL")
	if workerURL == "" || migrationURL == "" {
		t.Skip("dedicated worker and migration databases required")
	}
	ctx := context.Background()
	db, setup := openWorkerTestPool(t, ctx, workerURL), openWorkerTestPool(t, ctx, migrationURL)
	prepareCancellationFixtures(t, setup)
	keys, root := testKeyring(t), t.TempDir()
	source := insertIngestSource(t, setup, root)
	runner := testRunner(db, keys, root, io.Discard)
	runner.heartbeatInterval = 20 * time.Millisecond
	principal, session, batch, file := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	name := fmt.Sprintf("cancel-%x", principal[:6])
	filename := "HealthAutoExport-2026-12-17.json"
	writeSyntheticExport(t, filepath.Join(root, filename), "60", 0)
	data, err := os.ReadFile(filepath.Join(root, filename))
	if err != nil {
		t.Fatal(err)
	}
	storage, err := workoutuploads.OpenStorage(root)
	if err != nil {
		t.Fatal(err)
	}
	defer storage.Close()
	receipt, err := storage.Receive(ctx, name, batch, filename, int64(len(data)), bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	tx := beginWorkerTestAccount(t, setup, source.accountID)
	defer tx.Rollback(ctx)
	for _, statement := range []struct {
		sql  string
		args []any
	}{
		{`INSERT INTO app.authentication_principals(id,role,username,canonical_username,email,canonical_email,canonicalization_version,password_hash,full_name)VALUES($1,'user',$2,$2,$3,$3,1,'synthetic','Cancellation Test')`, []any{principal, name, name + "@example.test"}},
		{`INSERT INTO app.users(principal_id,account_id)VALUES($1,$2)`, []any{principal, source.accountID}},
		{`INSERT INTO app.workout_upload_sessions(id,account_id,created_by,username_snapshot,file_count,max_concurrent_uploads,expires_at)VALUES($1,$2,$3,$4,1,2,clock_timestamp()+interval '1 hour')`, []any{session, source.accountID, principal, name}},
		{`INSERT INTO app.workout_upload_batches(id,account_id,session_id,ordinal,provider_format,file_count,input_state)VALUES($1,$2,$3,1,'health-auto-export-json',1,'receiving')`, []any{batch, source.accountID, session}},
		{`INSERT INTO app.workout_upload_files(id,account_id,session_id,batch_id,ordinal,filename,expected_bytes,received_bytes,transfer_state,accepted_at,checksum_sha256)VALUES($1,$2,$3,$4,1,$5,$6,$6,'accepted',clock_timestamp(),$7)`, []any{file, source.accountID, session, batch, filename, len(data), receipt.Checksum[:]}},
	} {
		if _, err := tx.Exec(ctx, statement.sql, statement.args...); err != nil {
			t.Fatal(err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	dispatcher := NewUploadIngestDispatcher(db, root, keys, runner.logger)
	if worked, err := dispatcher.RunOnce(ctx); err != nil || !worked {
		t.Fatal(worked, err)
	}
	tx = beginWorkerTestAccount(t, setup, source.accountID)
	defer tx.Rollback(ctx)
	var fixture ingestJobFixture
	if err := tx.QueryRow(ctx, `SELECT batch.job_id,context.job_id,context.source_id FROM app.workout_upload_batches batch JOIN app.workout_upload_files file ON file.batch_id=batch.id JOIN app.job_source_contexts context ON context.upload_file_id=file.id WHERE batch.id=$1`, batch).Scan(&fixture.parentID, &fixture.childID, &source.sourceID); err != nil {
		t.Fatal(err)
	}
	_ = tx.Rollback(ctx)
	job := claimCancellationFixture(t, setup, runner, source, fixture)
	held := beginWorkerTestAccount(t, setup, source.accountID)
	defer held.Rollback(ctx)
	if _, err := held.Exec(ctx, `SELECT id FROM app.jobs WHERE id=$1 FOR UPDATE`, job.id); err != nil {
		t.Fatal(err)
	}
	if _, err := held.Exec(ctx, `SELECT id FROM app.workout_upload_sessions WHERE id=$1 FOR SHARE`, session); err != nil {
		t.Fatal(err)
	}
	request := beginWorkerTestAccount(t, setup, source.accountID)
	defer request.Rollback(ctx)
	if _, err := request.Exec(ctx, `SELECT app.request_owned_upload_cancellation($1,$2)`, session, principal); err != nil {
		t.Fatal(err)
	}
	if err := request.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	check, cancel := context.WithTimeout(ctx, time.Second)
	defer cancel()
	if err := runner.heartbeatLoop(check, job); !errors.Is(err, errCancellationRequested) {
		t.Fatalf("cancellation was blocked behind heartbeat renewal: %v", err)
	}
	_ = held.Rollback(ctx)
	if finished, err := runner.finishCanceled(ctx, job); err != nil || !finished {
		t.Fatal(finished, err)
	}
}
