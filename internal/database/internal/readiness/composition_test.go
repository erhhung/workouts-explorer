package readiness

import (
	"strings"
	"testing"

	accountcheck "github.com/erhhung/workouts-explorer/internal/database/internal/readiness/accounts"
	coveragecheck "github.com/erhhung/workouts-explorer/internal/database/internal/readiness/coverage"
	ingestcheck "github.com/erhhung/workouts-explorer/internal/database/internal/readiness/ingest"
	mapcheck "github.com/erhhung/workouts-explorer/internal/database/internal/readiness/maps"
	osmcheck "github.com/erhhung/workouts-explorer/internal/database/internal/readiness/osm"
	sourcecheck "github.com/erhhung/workouts-explorer/internal/database/internal/readiness/sources"
	taskcheck "github.com/erhhung/workouts-explorer/internal/database/internal/readiness/tasks"
)

func TestCanonicalCoverageDisplayReadinessComposition(t *testing.T) {
	if SupportedSchemaVersion != 33 {
		t.Fatalf("supported schema=%d, want 33", SupportedSchemaVersion)
	}
	want := "SELECT (" + CoreSQL + ") AND (" + coveragecheck.RuntimeDeferredReadinessSQL + ") AND (" + coveragecheck.RuntimeCohortReadinessSQL + ") AND (" + mapcheck.RuntimeCoverageDisplayReadinessSQL + ") AND (" + mapcheck.RuntimeCanonicalCoverageDisplayReadinessSQL + ") AND (" + ingestcheck.RuntimeIngestPhaseReadinessSQL + ") AND (" + mapcheck.RuntimeTileReadinessSQL + ") AND (" + mapcheck.RuntimeTileLODReadinessSQL + ") AND (" + coveragecheck.RuntimeCoverageMetadataReadinessSQL + ") AND (" + sourcecheck.RuntimeSourceCheckReadinessSQL + ") AND (" + accountcheck.RuntimeAccountDeletionReadinessSQL + ") AND (" + osmcheck.RuntimeOSMCatalogReadinessSQL + ") AND (" + coveragecheck.RuntimeRouteGapReadinessSQL + ")"
	want += " AND (" + taskcheck.RuntimeTaskHistoryReadinessSQL + ")"
	want += " AND (" + mapcheck.RuntimeLanguageReadinessSQL + ")"
	want += " AND (" + accountcheck.RuntimeAnnouncementsReadinessSQL + ")"
	if FullSQL != want || !strings.Contains(mapcheck.RuntimeCanonicalCoverageDisplayReadinessSQL, "SELECT $1 < 30 OR (") {
		t.Fatal("Ready must compose all previous contracts and the version-gated canonical contract")
	}
	for _, required := range []string{
		"schema_version>=30", "minimum_runtime_version>=30", "migration_baseline=27", "BETWEEN 180000 AND 189999",
		"current_setting('server_encoding')='UTF8'", "to_regcollation('pg_catalog.pg_c_utf8')", "collprovider='b'",
		"collencoding=pg_char_to_encoding('UTF8')", "coverage-display-identity-v1",
	} {
		if !strings.Contains(mapcheck.RuntimeCanonicalCoverageDisplayReadinessSQL, required) {
			t.Errorf("missing policy/runtime guard %q", required)
		}
	}
	for _, forbidden := range []string{"regexp_replace(p.prosrc", "postcss", "styles.css", "coverage_display_policy"} {
		if strings.Contains(strings.ToLower(mapcheck.RuntimeCanonicalCoverageDisplayReadinessSQL), forbidden) {
			t.Errorf("unexpected readiness dependency %q", forbidden)
		}
	}
}
