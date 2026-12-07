package readiness

import (
	"strings"
	"testing"

	ingestcheck "github.com/erhhung/workouts-explorer/internal/database/internal/readiness/ingest"
	mapcheck "github.com/erhhung/workouts-explorer/internal/database/internal/readiness/maps"
)

func TestSupportedSchemaVersion(t *testing.T) {
	if SupportedSchemaVersion != 33 {
		t.Fatalf("SupportedSchemaVersion = %d, want 33", SupportedSchemaVersion)
	}
}

func TestRuntimeReadinessFeatureThresholds(t *testing.T) {

	for _, check := range []struct {
		name, sql, predicate string
	}{
		{"pipeline", CoreSQL, "minimum_runtime_version >= 28"},
		{"ingest status", CoreSQL, "AND ($1 < 29 OR"},
		{"phase", ingestcheck.RuntimeIngestPhaseReadinessSQL, "SELECT $1 < 29 OR ("},
		{"precomputations", mapcheck.RuntimeCoverageDisplayReadinessSQL, "SELECT $1 < 30 OR ("},
		{"canonical", mapcheck.RuntimeCanonicalCoverageDisplayReadinessSQL, "SELECT $1 < 30 OR ("},
	} {
		t.Run(check.name, func(t *testing.T) {
			if !strings.Contains(check.sql, check.predicate) {
				t.Fatalf("missing feature threshold %q", check.predicate)
			}
		})
	}
	if got := strings.Count(CoreSQL, "AND ($1 < 29 OR"); got != 3 {
		t.Fatalf("partial success, outcomes and reprocessing must all start at 29, got %d gates", got)
	}
	if strings.Contains(CoreSQL, "AND ($1 < 30 OR") {
		t.Fatal("ingest outcomes must not remain gated at the display checkpoint")
	}
}
