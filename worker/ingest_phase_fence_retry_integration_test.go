package worker

import (
	"context"
	"errors"
	"io"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

type ingestPhaseFenceRetryTrace struct {
	*ingestFenceRetryTrace
	phases atomic.Int64
}

func (trace *ingestPhaseFenceRetryTrace) TraceQueryStart(ctx context.Context, conn *pgx.Conn, query pgx.TraceQueryStartData) context.Context {
	if strings.Contains(query.SQL, "SELECT app.record_ingest_phase(") {
		trace.phases.Add(1)
	}
	return trace.ingestFenceRetryTrace.TraceQueryStart(ctx, conn, query)
}

type ingestPhaseFenceRetryFixture struct {
	ctx    context.Context
	setup  *pgxpool.Pool
	runner *Runner
	job    claimedJob
	source ingestSourceFixture
	jobs   ingestJobFixture
	trace  *ingestPhaseFenceRetryTrace
}

func newIngestPhaseFenceRetryFixture(t *testing.T) ingestPhaseFenceRetryFixture {
	t.Helper()
	ctx, db, setup, trace := ingestFenceRetryDatabases(t)
	phaseTrace := &ingestPhaseFenceRetryTrace{ingestFenceRetryTrace: trace}
	config := db.Config()
	config.ConnConfig.Tracer = phaseTrace
	phaseDB, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(phaseDB.Close)
	root, keys := t.TempDir(), testKeyring(t)
	source := insertIngestSource(t, setup, root)
	jobs := enqueueIncrementalIngestJob(t, setup, keys, source)
	runner := testRunner(phaseDB, keys, root, io.Discard)
	job := claimCancellationFixture(t, setup, runner, source, jobs)
	job.attempt, job.ingestPhase = 1, &ingestPhaseProgress{}
	if err := runner.recordIngestPhase(ctx, job, phasePreparing, nil, nil); err != nil {
		t.Fatal(err)
	}
	return ingestPhaseFenceRetryFixture{ctx: ctx, setup: setup, runner: runner, job: job, source: source, jobs: jobs, trace: phaseTrace}
}

func holdIngestPhaseHeartbeat(t *testing.T, fixture ingestPhaseFenceRetryFixture) pgx.Tx {
	t.Helper()
	tx := beginWorkerTestAccount(t, fixture.setup, fixture.source.accountID)
	t.Cleanup(func() { _ = tx.Rollback(context.Background()) })
	var alive bool
	if err := tx.QueryRow(fixture.ctx, `SELECT app.heartbeat_job($1,$2,$3,$4)`, fixture.job.id,
		fixture.runner.workerID, fixture.job.lease, fixture.runner.leaseDuration).Scan(&alive); err != nil || !alive {
		t.Fatal("held heartbeat", alive, err)
	}
	return tx
}

func TestIngestPhaseFenceRetryHeartbeatIntegration(t *testing.T) {
	f := newIngestPhaseFenceRetryFixture(t)
	lock := holdIngestPhaseHeartbeat(t, f)
	current := int64(1)
	before := f.trace.phases.Load()
	done := make(chan error, 1)
	go func() {
		done <- f.runner.recordIngestPhase(f.ctx, f.job, phaseAnalyzingImportedRoutes, &current, nil)
	}()
	waitIngestFenceContention(t, f.ctx, f.trace.ingestFenceRetryTrace)
	time.Sleep(75 * time.Millisecond)
	if err := lock.Commit(f.ctx); err != nil {
		t.Fatal(err)
	}
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-f.ctx.Done():
		t.Fatal(f.ctx.Err())
	}
	if f.trace.phases.Load()-before < 2 || f.trace.rollbacks.Load() < f.trace.failures.Load() {
		t.Fatalf("phase acquisition did not roll back/retry: phases=%d failures=%d rollbacks=%d",
			f.trace.phases.Load()-before, f.trace.failures.Load(), f.trace.rollbacks.Load())
	}
	if f.job.ingestPhase.phase != phaseAnalyzingImportedRoutes {
		t.Fatal("committed phase was not published locally", f.job.ingestPhase.phase)
	}
	// Identical required snapshots remain idempotent after acquisition retries.
	if err := f.runner.recordIngestPhase(f.ctx, f.job, phaseAnalyzingImportedRoutes, &current, nil); err != nil {
		t.Fatal(err)
	}
	before = f.trace.phases.Load()
	regressed := int64(0)
	err := f.runner.recordIngestPhase(f.ctx, f.job, phaseAnalyzingImportedRoutes, &regressed, nil)
	var postgres *pgconn.PgError
	if !errors.As(err, &postgres) || postgres.Code != "22023" || f.trace.phases.Load() != before+1 {
		t.Fatal("phase monotonicity failure was retried or masked", err)
	}
	tx := beginWorkerTestAccount(t, f.setup, f.source.accountID)
	defer tx.Rollback(f.ctx)
	assertCountQuery(t, tx, 1, `SELECT count(*) FROM app.jobs WHERE id=$1 AND status='running' AND attempt=1
		AND worker_id=$2 AND lease_token=$3`, f.job.id, f.runner.workerID, f.job.lease)
	assertCountQuery(t, tx, 1, `SELECT count(*) FROM app.job_events WHERE job_id=$1
		AND code='ingest-phase-analyzing-imported-routes' AND fields='{"current":1,"attempt":1}'::jsonb`, f.job.id)
}

func TestIngestPhaseFenceRetryCancellationIntegration(t *testing.T) {
	f := newIngestPhaseFenceRetryFixture(t)
	lock := holdIngestPhaseHeartbeat(t, f)
	ctx, cancel := context.WithCancel(f.ctx)
	defer cancel()
	done := make(chan error, 1)
	go func() {
		done <- f.runner.recordIngestPhase(ctx, f.job, phaseCleanup, nil, nil)
	}()
	waitIngestFenceContention(t, f.ctx, f.trace.ingestFenceRetryTrace)
	cancel()
	select {
	case err := <-done:
		if !errors.Is(err, context.Canceled) {
			t.Fatal("phase cancellation was masked", err)
		}
	case <-time.After(time.Second):
		t.Fatal("phase cancellation waited for the heartbeat row")
	}
	if err := lock.Rollback(f.ctx); err != nil {
		t.Fatal(err)
	}
	requestCancellationFixture(t, f.setup, f.source, f.jobs)
	before := f.trace.phases.Load()
	if err := f.runner.recordIngestPhase(f.ctx, f.job, phaseCleanup, nil, nil); !errors.Is(err, errLeaseLost) || f.trace.phases.Load() != before+1 {
		t.Fatal("false phase fence was retried or masked", err)
	}
	if f.job.ingestPhase.phase != phasePreparing {
		t.Fatal("canceled phase changed local state", f.job.ingestPhase.phase)
	}
	tx := beginWorkerTestAccount(t, f.setup, f.source.accountID)
	defer tx.Rollback(f.ctx)
	assertCountQuery(t, tx, 0, `SELECT count(*) FROM app.job_events WHERE job_id=$1 AND code='ingest-phase-cleanup'`, f.job.id)
}

func TestIngestPhaseFenceRetryAuthorityLossIntegration(t *testing.T) {
	f := newIngestPhaseFenceRetryFixture(t)
	for _, invalid := range []claimedJob{
		{id: f.job.id, accountID: f.job.accountID, lease: uuid.New(), ingestPhase: f.job.ingestPhase},
		{id: f.job.id, accountID: uuid.New(), lease: f.job.lease, ingestPhase: f.job.ingestPhase},
	} {
		before := f.trace.phases.Load()
		if err := f.runner.recordIngestPhase(f.ctx, invalid, phaseCleanup, nil, nil); !errors.Is(err, errLeaseLost) || f.trace.phases.Load() != before+1 {
			t.Fatal("lost phase authority was retried or masked", err)
		}
	}
	shortenIngestFenceRetryLease(t, f.ctx, f.setup, f.runner, f.job)
	before := f.trace.phases.Load()
	if err := f.runner.recordIngestPhase(f.ctx, f.job, phaseCleanup, nil, nil); !errors.Is(err, errLeaseLost) || f.trace.phases.Load() != before+1 {
		t.Fatal("expired phase lease was retried or masked", err)
	}
	if f.job.ingestPhase.phase != phasePreparing || f.trace.failures.Load() != 0 {
		t.Fatalf("permanent loss changed phase or entered contention retry: phase=%s failures=%d", f.job.ingestPhase.phase, f.trace.failures.Load())
	}
	tx := beginWorkerTestAccount(t, f.setup, f.source.accountID)
	defer tx.Rollback(f.ctx)
	assertCountQuery(t, tx, 0, `SELECT count(*) FROM app.job_events WHERE job_id=$1 AND code='ingest-phase-cleanup'`, f.job.id)
}
