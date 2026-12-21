package worker

import (
	"context"
	"io"
	"os"
	"path/filepath"
	"testing"
)

func TestCanceledIngestCommittedReceiptsIntegration(t *testing.T) {
	workerURL, migrationURL := os.Getenv("WORKER_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL")
	if workerURL == "" || migrationURL == "" {
		t.Skip("dedicated worker and migration databases required")
	}
	ctx := context.Background()
	db, setup := openWorkerTestPool(t, ctx, workerURL), openWorkerTestPool(t, ctx, migrationURL)
	prepareCancellationFixtures(t, setup)
	if err := ConfigureFileSlotLimits(ctx, db, 2, 4); err != nil {
		t.Fatal(err)
	}
	keys, root := testKeyring(t), t.TempDir()
	writeSyntheticExport(t, filepath.Join(root, "HealthAutoExport-2026-12-17.json"), "60", 3)
	source := insertIngestSource(t, setup, root)
	fixture := enqueueIngestJob(t, setup, keys, source)
	runner := testRunner(db, keys, root, io.Discard)
	job := claimCancellationFixture(t, setup, runner, source, fixture)
	directory, err := os.Open(root)
	if err != nil {
		t.Fatal(err)
	}
	defer directory.Close()
	files, err := discoverSourceFiles(directory)
	if err != nil || len(files) != 1 {
		t.Fatal(files, err)
	}
	files[0].action = "process"
	if _, err := runner.recordFileManifest(ctx, job, files); err != nil {
		t.Fatal(err)
	}
	outcome := runner.processSourceFile(ctx, job, source.sourceID, root, files[0], nil)
	if outcome.fatal != nil || outcome.failed || outcome.workouts.created != 1 || outcome.workouts.createdWithRoute != 1 {
		t.Fatalf("file did not commit: %+v", outcome)
	}
	// No applyFileOutcome/recordIngestProgress call: cancellation can interrupt
	// that reporting step after the workout and import receipt are committed.
	tx := beginWorkerTestAccount(t, setup, source.accountID)
	defer tx.Rollback(ctx)
	assertCountQuery(t, tx, 1, `SELECT count(*)FROM app.workout_import_events WHERE job_id=$1 AND kind='created' AND has_route`, job.id)
	assertCountQuery(t, tx, 1, `SELECT count(*)FROM app.job_progress WHERE job_id=$1 AND workouts_created=0`, job.id)
	_ = tx.Rollback(ctx)
	requestCancellationFixture(t, setup, source, fixture)
	if finished, err := runner.finishCanceled(ctx, job); err != nil || !finished {
		t.Fatal("finish", finished, err)
	}
	tx = beginWorkerTestAccount(t, setup, source.accountID)
	defer tx.Rollback(ctx)
	assertCountQuery(t, tx, 2, `SELECT count(*)FROM app.job_progress WHERE job_id IN($1,$2) AND workouts_created=1 AND workouts_created_with_route=1`, job.id, fixture.parentID)
	assertCountQuery(t, tx, 1, `SELECT count(*)FROM app.ingest_coverage_handoffs WHERE ingest_job_id=$1`, job.id)
}
