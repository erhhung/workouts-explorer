package accounts_test

import (
	"context"
	"os"
	"strings"
	"testing"

	readinessimpl "github.com/erhhung/workouts-explorer/internal/database/internal/readiness"
	coveragecheck "github.com/erhhung/workouts-explorer/internal/database/internal/readiness/coverage"
	ingestcheck "github.com/erhhung/workouts-explorer/internal/database/internal/readiness/ingest"
	mapcheck "github.com/erhhung/workouts-explorer/internal/database/internal/readiness/maps"
	sourcecheck "github.com/erhhung/workouts-explorer/internal/database/internal/readiness/sources"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestAccountDeletionReadinessIntegration(t *testing.T) {
	if os.Getenv("M10_ADMIN_TEST_DISPOSABLE") != "1" {
		t.Skip("owned disposable database required")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, os.Getenv("API_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	for name, query := range map[string]string{"core": readinessimpl.CoreSQL, "deferred": coveragecheck.RuntimeDeferredReadinessSQL, "cohort": coveragecheck.RuntimeCohortReadinessSQL, "display": mapcheck.RuntimeCoverageDisplayReadinessSQL, "canonical": mapcheck.RuntimeCanonicalCoverageDisplayReadinessSQL, "phase": ingestcheck.RuntimeIngestPhaseReadinessSQL, "tiles": mapcheck.RuntimeTileReadinessSQL, "lod": mapcheck.RuntimeTileLODReadinessSQL, "metadata": coveragecheck.RuntimeCoverageMetadataReadinessSQL, "gaps": coveragecheck.RuntimeRouteGapReadinessSQL, "checks": sourcecheck.RuntimeSourceCheckReadinessSQL} {
		var good bool
		var args []any
		if strings.Contains(query, "$1") {
			args = []any{readinessimpl.SupportedSchemaVersion}
		}
		if err := db.QueryRow(ctx, "SELECT ("+query+")", args...).Scan(&good); err != nil || !good {
			t.Errorf("%s readiness good=%t err=%v", name, good, err)
		}
	}
}
