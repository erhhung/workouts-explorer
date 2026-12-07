package readiness

import (
	"context"

	accountcheck "github.com/erhhung/workouts-explorer/internal/database/internal/readiness/accounts"
	basecheck "github.com/erhhung/workouts-explorer/internal/database/internal/readiness/base"
	coveragecheck "github.com/erhhung/workouts-explorer/internal/database/internal/readiness/coverage"
	ingestcheck "github.com/erhhung/workouts-explorer/internal/database/internal/readiness/ingest"
	mapcheck "github.com/erhhung/workouts-explorer/internal/database/internal/readiness/maps"
	osmcheck "github.com/erhhung/workouts-explorer/internal/database/internal/readiness/osm"
	sourcecheck "github.com/erhhung/workouts-explorer/internal/database/internal/readiness/sources"
	taskcheck "github.com/erhhung/workouts-explorer/internal/database/internal/readiness/tasks"
	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/jackc/pgx/v5/pgxpool"
)

const SupportedSchemaVersion = 33

const CoreSQL = `SELECT (` + basecheck.RuntimeBaseReadinessSQL + `) AND (` + accountcheck.RuntimeAdminAccountsReadinessSQL + `)`

const FullSQL = `SELECT (` + CoreSQL + `) AND (` + coveragecheck.RuntimeDeferredReadinessSQL + `) AND (` + coveragecheck.RuntimeCohortReadinessSQL + `) AND (` + mapcheck.RuntimeCoverageDisplayReadinessSQL + `) AND (` + mapcheck.RuntimeCanonicalCoverageDisplayReadinessSQL + `) AND (` + ingestcheck.RuntimeIngestPhaseReadinessSQL + `) AND (` + mapcheck.RuntimeTileReadinessSQL + `) AND (` + mapcheck.RuntimeTileLODReadinessSQL + `) AND (` + coveragecheck.RuntimeCoverageMetadataReadinessSQL + `) AND (` + sourcecheck.RuntimeSourceCheckReadinessSQL + `) AND (` + accountcheck.RuntimeAccountDeletionReadinessSQL + `) AND (` + osmcheck.RuntimeOSMCatalogReadinessSQL + `) AND (` + coveragecheck.RuntimeRouteGapReadinessSQL + `) AND (` + taskcheck.RuntimeTaskHistoryReadinessSQL + `) AND (` + mapcheck.RuntimeLanguageReadinessSQL + `) AND (` + accountcheck.RuntimeAnnouncementsReadinessSQL + `)`

func Ready(ctx context.Context, pool *pgxpool.Pool) bool {
	var ready bool
	err := pool.QueryRow(ctx, FullSQL, SupportedSchemaVersion).Scan(&ready)
	return err == nil && ready
}

func OSMReady(ctx context.Context, pool *pgxpool.Pool) bool {
	return osm.Ready(ctx, pool)
}
