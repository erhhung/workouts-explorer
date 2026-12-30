package worker

import (
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

type ingestFenceRetryTrace struct {
	contention chan struct{}
	fences     atomic.Int64
	failures   atomic.Int64
	rollbacks  atomic.Int64
}

func (trace *ingestFenceRetryTrace) TraceQueryStart(ctx context.Context, _ *pgx.Conn, query pgx.TraceQueryStartData) context.Context {
	if strings.Contains(query.SQL, "SELECT source_id FROM app.fence_ingest_job") {
		trace.fences.Add(1)
	}
	if query.SQL == "rollback" {
		trace.rollbacks.Add(1)
	}
	return ctx
}

func (trace *ingestFenceRetryTrace) TraceQueryEnd(_ context.Context, _ *pgx.Conn, query pgx.TraceQueryEndData) {
	var postgres *pgconn.PgError
	if errors.As(query.Err, &postgres) && postgres.Code == "55P03" {
		trace.failures.Add(1)
		select {
		case trace.contention <- struct{}{}:
		default:
		}
	}
}

func ingestFenceRetryDatabases(t *testing.T) (context.Context, *pgxpool.Pool, *pgxpool.Pool, *ingestFenceRetryTrace) {
	t.Helper()
	if os.Getenv("INGEST_FENCE_RETRY_INTEGRATION") != "1" {
		t.Skip("explicit disposable fixture opt-in INGEST_FENCE_RETRY_INTEGRATION=1 required")
	}
	workerURL, migrationURL := os.Getenv("WORKER_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL")
	if workerURL == "" || migrationURL == "" {
		t.Fatal("dedicated migrated WORKER_DATABASE_URL and MIGRATION_DATABASE_URL required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	t.Cleanup(cancel)
	trace := &ingestFenceRetryTrace{contention: make(chan struct{}, 1)}
	config, err := pgxpool.ParseConfig(workerURL)
	if err != nil {
		t.Fatal(err)
	}
	config.MaxConns, config.ConnConfig.Tracer = 4, trace
	db, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	setup := openWorkerTestPool(t, ctx, migrationURL)
	if err := ConfigureFileSlotLimits(ctx, db, 2, 4); err != nil {
		t.Fatal(err)
	}
	return ctx, db, setup, trace
}

func waitIngestFenceContention(t *testing.T, ctx context.Context, trace *ingestFenceRetryTrace) {
	t.Helper()
	select {
	case <-trace.contention:
	case <-ctx.Done():
		t.Fatal("fence never encountered the held row", ctx.Err())
	}
}

func TestIngestFenceRetryRowContentionIntegration(t *testing.T) {
	for _, lockKind := range []string{"heartbeat", "source"} {
		t.Run(lockKind, func(t *testing.T) {
			ctx, db, setup, trace := ingestFenceRetryDatabases(t)
			root, keys := t.TempDir(), testKeyring(t)
			writeSyntheticExport(t, filepath.Join(root, "HealthAutoExport-2026-08-01.json"), "60", 0)
			source := insertIngestSource(t, setup, root)
			fixture := enqueueIncrementalIngestJob(t, setup, keys, source)
			runner := testRunner(db, keys, root, io.Discard)
			job := claimCancellationFixture(t, setup, runner, source, fixture)
			job.attempt = 1
			lock := beginWorkerTestAccount(t, setup, source.accountID)
			defer lock.Rollback(context.Background())
			if lockKind == "heartbeat" {
				var alive bool
				if err := lock.QueryRow(ctx, `SELECT app.heartbeat_job($1,$2,$3,$4)`, job.id, runner.workerID, job.lease, runner.leaseDuration).Scan(&alive); err != nil || !alive {
					t.Fatal("heartbeat", alive, err)
				}
			} else if _, err := lock.Exec(ctx, `SELECT 1 FROM app.sources WHERE id=$1 FOR UPDATE`, source.sourceID); err != nil {
				t.Fatal(err)
			}
			done := make(chan error, 1)
			go func() {
				tx, id, err := runner.beginIngestWrite(ctx, job)
				if err == nil {
					if id != source.sourceID {
						err = errors.New("wrong source admitted")
					}
					_ = tx.Rollback(context.Background())
				}
				done <- err
			}()
			waitIngestFenceContention(t, ctx, trace)
			time.Sleep(75 * time.Millisecond)
			if err := lock.Commit(ctx); err != nil {
				t.Fatal(err)
			}
			select {
			case err := <-done:
				if err != nil {
					t.Fatal(err)
				}
			case <-ctx.Done():
				t.Fatal(ctx.Err())
			}
			if trace.failures.Load() == 0 || trace.fences.Load() <= trace.failures.Load() || trace.rollbacks.Load() < trace.failures.Load() {
				t.Fatalf("fences=%d failures=%d rollbacks=%d", trace.fences.Load(), trace.failures.Load(), trace.rollbacks.Load())
			}
			if _, err := runner.execute(ctx, job); err != nil {
				t.Fatal(err)
			}
			tx := beginWorkerTestAccount(t, setup, source.accountID)
			defer tx.Rollback(ctx)
			assertCountQuery(t, tx, 1, `SELECT count(*) FROM app.jobs WHERE id=$1 AND status='succeeded' AND attempt=1`, job.id)
		})
	}
}

func TestIngestFenceRetrySourceContentionCancellationIntegration(t *testing.T) {
	ctx, db, setup, trace := ingestFenceRetryDatabases(t)
	root, keys := t.TempDir(), testKeyring(t)
	source := insertIngestSource(t, setup, root)
	fixture := enqueueIncrementalIngestJob(t, setup, keys, source)
	runner := testRunner(db, keys, root, io.Discard)
	job := claimCancellationFixture(t, setup, runner, source, fixture)
	lock := beginWorkerTestAccount(t, setup, source.accountID)
	defer lock.Rollback(context.Background())
	if _, err := lock.Exec(ctx, `SELECT 1 FROM app.sources WHERE id=$1 FOR UPDATE`, source.sourceID); err != nil {
		t.Fatal(err)
	}
	opCtx, cancel := context.WithCancel(ctx)
	defer cancel()
	done := make(chan error, 1)
	go func() {
		tx, _, err := runner.beginIngestWrite(opCtx, job)
		if tx != nil {
			_ = tx.Rollback(context.Background())
		}
		done <- err
	}()
	waitIngestFenceContention(t, ctx, trace)
	cancel()
	select {
	case err := <-done:
		if !errors.Is(err, context.Canceled) {
			t.Fatal("cancellation masked", err)
		}
	case <-time.After(time.Second):
		t.Fatal("cancellation waited for held source row")
	}
	if err := lock.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	requestCancellationFixture(t, setup, source, fixture)
	if tx, _, err := runner.beginIngestWrite(ctx, job); !errors.Is(err, errLeaseLost) {
		if tx != nil {
			_ = tx.Rollback(ctx)
		}
		t.Fatal("durable cancellation admitted a fence", err)
	}
}

func TestIngestFenceRetryPermanentLeaseIntegration(t *testing.T) {
	ctx, db, setup, trace := ingestFenceRetryDatabases(t)
	root, keys := t.TempDir(), testKeyring(t)
	source := insertIngestSource(t, setup, root)
	fixture := enqueueIncrementalIngestJob(t, setup, keys, source)
	runner := testRunner(db, keys, root, io.Discard)
	job := claimCancellationFixture(t, setup, runner, source, fixture)
	for _, invalid := range []claimedJob{
		{id: job.id, accountID: job.accountID, lease: uuid.New()},
		{id: job.id, accountID: uuid.New(), lease: job.lease},
	} {
		before := trace.fences.Load()
		tx, _, err := runner.beginIngestWrite(ctx, invalid)
		if tx != nil {
			_ = tx.Rollback(ctx)
		}
		if !errors.Is(err, errLeaseLost) || trace.fences.Load() != before+1 {
			t.Fatalf("permanent lease failure retried/masked: err=%v fences=%d", err, trace.fences.Load()-before)
		}
	}
	shortenIngestFenceRetryLease(t, ctx, setup, runner, job)
	if tx, _, err := runner.beginIngestWrite(ctx, job); !errors.Is(err, errLeaseLost) {
		if tx != nil {
			_ = tx.Rollback(ctx)
		}
		t.Fatal("expired lease admitted", err)
	}
}

func shortenIngestFenceRetryLease(t *testing.T, ctx context.Context, setup *pgxpool.Pool, runner *Runner, job claimedJob) {
	t.Helper()
	tx := beginWorkerTestAccount(t, setup, job.accountID)
	defer tx.Rollback(ctx)
	var alive bool
	if err := tx.QueryRow(ctx, `SELECT app.heartbeat_job($1,$2,$3,interval '1 millisecond')`, job.id, runner.workerID, job.lease).Scan(&alive); err != nil || !alive {
		t.Fatal("shorten fixture lease", alive, err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	time.Sleep(10 * time.Millisecond)
}

func TestIngestFenceRetryCompletedReplayIntegration(t *testing.T) {
	ctx, db, setup, trace := ingestFenceRetryDatabases(t)
	root, keys := t.TempDir(), testKeyring(t)
	const completed = 64
	for i := 0; i <= completed; i++ {
		date := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC).AddDate(0, 0, i)
		duration := "60"
		if i == completed {
			duration = "90"
		}
		writeSyntheticExport(t, filepath.Join(root, "HealthAutoExport-"+date.Format(time.DateOnly)+".json"), duration, 0)
	}
	source := insertIngestSource(t, setup, root)
	fixture := enqueueIncrementalIngestJob(t, setup, keys, source)
	runner := testRunner(db, keys, root, io.Discard)
	job := claimCancellationFixture(t, setup, runner, source, fixture)
	directory, err := os.Open(root)
	if err != nil {
		t.Fatal(err)
	}
	files, err := discoverSourceFiles(directory)
	_ = directory.Close()
	if err != nil {
		t.Fatal(err)
	}
	if err := runner.resolveCandidateActions(ctx, job, source.sourceID, files); err != nil {
		t.Fatal(err)
	}
	if state, err := runner.recordFileManifest(ctx, job, files); err != nil || state != "created" {
		t.Fatal("manifest", state, err)
	}
	// Deliberately omit progress writes: recovery must restore committed counters.
	for _, file := range files[:completed] {
		outcome := runner.processSourceFile(ctx, job, source.sourceID, root, file, nil)
		if outcome.fatal != nil || !outcome.succeeded {
			t.Fatal("seed checkpoint", outcome)
		}
	}
	shortenIngestFenceRetryLease(t, ctx, setup, runner, job)
	tx := beginWorkerTestAccount(t, setup, source.accountID)
	var recovered bool
	if err := tx.QueryRow(ctx, `SELECT app.recover_expired_job($1)`, job.id).Scan(&recovered); err != nil || !recovered {
		_ = tx.Rollback(ctx)
		t.Fatal("recover", recovered, err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	job = claimCancellationFixture(t, setup, runner, source, fixture)
	job.attempt = 2
	var lock pgx.Tx
	defer func() {
		if lock != nil {
			_ = lock.Rollback(context.Background())
		}
	}()
	replayed := 0
	failuresBefore := trace.failures.Load()
	runner.beforeProcessFile = func(file sourceFile) {
		if file.name == files[0].name {
			lock = beginWorkerTestAccount(t, setup, source.accountID)
			if _, err := lock.Exec(ctx, `SELECT 1 FROM app.sources WHERE id=$1 FOR UPDATE`, source.sourceID); err != nil {
				t.Fatal(err)
			}
		}
		if file.name == files[completed].name {
			if err := lock.Commit(ctx); err != nil {
				t.Fatal(err)
			}
			lock = nil
		} else {
			replayed++
		}
	}
	if _, err := runner.execute(ctx, job); err != nil {
		t.Fatal("resume never reached unfinished file", err)
	}
	if replayed != completed || trace.failures.Load() != failuresBefore {
		t.Fatalf("terminal replay acquired write locks: replayed=%d failures=%d", replayed, trace.failures.Load()-failuresBefore)
	}
	tx = beginWorkerTestAccount(t, setup, source.accountID)
	defer tx.Rollback(ctx)
	assertCountQuery(t, tx, 1, `SELECT count(*) FROM app.jobs WHERE id=$1 AND status='succeeded' AND attempt=2`, job.id)
	assertCountQuery(t, tx, 1, `SELECT count(*) FROM app.job_progress WHERE job_id=$1 AND files_discovered=$2 AND files_succeeded=$2
		AND files_skipped=0 AND workouts_created=1 AND workouts_updated=1 AND workouts_unchanged=$3`, job.id, completed+1, completed-1)
	assertCountQuery(t, tx, completed+1, `SELECT count(*) FROM app.workout_import_events WHERE job_id=$1`, job.id)
}

func TestIngestFenceRetryCompletedCheckpointValidationIntegration(t *testing.T) {
	ctx, db, setup, trace := ingestFenceRetryDatabases(t)
	root, keys := t.TempDir(), testKeyring(t)
	writeSyntheticExport(t, filepath.Join(root, "HealthAutoExport-2026-08-01.json"), "60", 0)
	source := insertIngestSource(t, setup, root)
	fixture := enqueueIncrementalIngestJob(t, setup, keys, source)
	runner := testRunner(db, keys, root, io.Discard)
	job := claimCancellationFixture(t, setup, runner, source, fixture)
	directory, err := os.Open(root)
	if err != nil {
		t.Fatal(err)
	}
	files, err := discoverSourceFiles(directory)
	_ = directory.Close()
	if err != nil || len(files) != 1 {
		t.Fatal("discover", len(files), err)
	}
	if err := runner.resolveCandidateActions(ctx, job, source.sourceID, files); err != nil {
		t.Fatal(err)
	}
	if state, err := runner.recordFileManifest(ctx, job, files); err != nil || state != "created" {
		t.Fatal("manifest", state, err)
	}
	if outcome := runner.processSourceFile(ctx, job, source.sourceID, root, files[0], nil); outcome.fatal != nil || !outcome.succeeded {
		t.Fatal("seed", outcome)
	}
	file := files[0]
	file.manifestVerified = true
	fencesBefore := trace.fences.Load()
	if checkpoint, complete, err := runner.completedSourceFileCheckpoint(ctx, job, file); err != nil || !complete || checkpoint.state != "succeeded" {
		t.Fatal("immutable success not reusable", checkpoint, complete, err)
	}
	for _, mutation := range []string{"unverified", "size", "modified", "upload"} {
		changed := file
		switch mutation {
		case "unverified":
			changed.manifestVerified = false
		case "size":
			changed.size++
		case "modified":
			changed.modified = changed.modified.Add(time.Second)
		case "upload":
			changed.upload = &uploadJobInput{}
		}
		if _, complete, err := runner.completedSourceFileCheckpoint(ctx, job, changed); err != nil || complete {
			t.Fatalf("%s reused an unverified checkpoint: complete=%t err=%v", mutation, complete, err)
		}
	}
	stale := job
	stale.lease = uuid.New()
	if _, complete, err := runner.completedSourceFileCheckpoint(ctx, stale, file); err != nil || complete {
		t.Fatal("stale lease reused checkpoint", complete, err)
	}
	if trace.fences.Load() != fencesBefore {
		t.Fatal("read-only validation acquired an ingest write fence")
	}
	// Equal size/mtime is insufficient when any exact frozen identity changes.
	files[0].inode++
	results := newIngestResults()
	err = runner.ingestFiles(ctx, job, source.sourceID, root, nil, files, &results)
	var failure *ingestFailure
	if !errors.As(err, &failure) || failure.code != "source-files-changed" {
		t.Fatal("changed frozen identity accepted", err)
	}
	requestCancellationFixture(t, setup, source, fixture)
	if _, complete, err := runner.completedSourceFileCheckpoint(ctx, job, file); err != nil || complete {
		t.Fatal("canceled job reused checkpoint", complete, err)
	}
}
