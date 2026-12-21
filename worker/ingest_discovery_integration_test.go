package worker

import (
	"context"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestIngestDiscoveryDiagnosticsIntegration(t *testing.T) {
	workerURL, migrationURL := os.Getenv("WORKER_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL")
	if workerURL == "" || migrationURL == "" {
		t.Skip("dedicated worker and migration databases required")
	}
	ctx := context.Background()
	db := openWorkerTestPool(t, ctx, workerURL)
	setup := openWorkerTestPool(t, ctx, migrationURL)
	keys := testKeyring(t)
	for _, mode := range []string{"manual", "scheduled"} {
		t.Run(mode, func(t *testing.T) {
			root := t.TempDir()
			source := insertIngestSource(t, setup, root)
			write := func(day int) {
				t.Helper()
				if err := os.WriteFile(filepath.Join(root, fmt.Sprintf("HealthAutoExport-2026-01-%02d.json", day)), []byte(`{"data":{"workouts":[]}}`), 0600); err != nil {
					t.Fatal(err)
				}
			}
			write(1)
			write(2)
			runner := testRunner(db, keys, root, io.Discard)
			enqueueIngestJobKind(t, setup, keys, source, mode+"_ingest", mode+"_ingest_source")
			if worked, err := runner.RunOnce(ctx); err != nil || !worked {
				t.Fatal("initial ingest", worked, err)
			}
			write(3)
			params := fmt.Sprintf(`{"sourceId":"%s","generation":1,"mode":"incremental"}`, strings.ToUpper(strings.ReplaceAll(source.sourceID.String(), "-", "")))
			job := enqueueIngestJobWithParameters(t, setup, keys, source, mode+"_ingest", mode+"_ingest_source", params)
			runner.beforeProcessFile = func(sourceFile) {
				tx := beginWorkerTestAccount(t, setup, source.accountID)
				defer tx.Rollback(ctx)
				assertCountQuery(t, tx, 1, `SELECT count(*) FROM app.job_events WHERE job_id=$1 AND code='ingest-discovery-summary' AND fields='{"scanned":3,"skipped":2,"processing":1}'::jsonb AND safe_message='scanned: 3; skipped: 2; processing: 1.'`, job.childID)
				assertCountQuery(t, tx, 1, `SELECT count(*) FROM app.job_logs WHERE job_id=$1 AND code='ingest-discovery-summary' AND severity='info' AND fields='{"scanned":3,"skipped":2,"processing":1}'::jsonb AND redacted_message='scanned: 3; skipped: 2; processing: 1.'`, job.childID)
				assertCountQuery(t, tx, 1, `SELECT count(*) FROM app.job_events summary WHERE summary.job_id=$1 AND summary.code='ingest-discovery-summary' AND summary.id>(SELECT max(id)FROM app.job_events WHERE job_id=$1 AND code='ingest-progress') AND summary.id>(SELECT max(id)FROM app.job_events WHERE job_id=$1 AND code='ingest-phase-discovering')`, job.childID)
			}
			if worked, err := runner.RunOnce(ctx); err != nil || !worked {
				t.Fatal("incremental ingest", worked, err)
			}
		})
	}
}
