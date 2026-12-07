package maps_test

import (
	"crypto/md5"
	"fmt"
	"regexp"
	"strings"
	"testing"

	"github.com/erhhung/workouts-explorer/api/migrations"
	mapcheck "github.com/erhhung/workouts-explorer/internal/database/internal/readiness/maps"
)

func TestLanguageReadinessPreservesExactAdditiveContracts(t *testing.T) {
	rows := regexp.MustCompile(`\('app\.(\w+)\([^']*\)','([a-f0-9]{32})'`).FindAllStringSubmatch(mapcheck.RuntimeLanguageReadinessSQL, -1)
	if len(rows) != 10 {
		t.Fatalf("language/persistence contracts=%d, want 10", len(rows))
	}
	for _, row := range rows {
		source := canonicalDisplayMigration(t)
		if row[1] == "persist_coverage_route_with_statistics" {
			data, err := migrations.Files.ReadFile("016_durable_route_coverage.sql")
			if err != nil {
				t.Fatal(err)
			}
			source = string(data)
		}
		body := regexp.MustCompile(`(?s)CREATE FUNCTION app\.` + row[1] + `\s*\(.*?\$function\$(.*?)\$function\$;`).FindStringSubmatch(source)
		if len(body) != 2 || fmt.Sprintf("%x", md5.Sum([]byte(body[1]))) != row[2] {
			t.Errorf("language body fingerprint mismatch for %s", row[1])
		}
	}
	for _, required := range []string{"coverage_language_contexts", "coverage_language_entities", "relforcerowsecurity", "pg_policy", "has_any_column_privilege", "ON DELETE CASCADE", "prefer_english_map_labels", "md5(p.prosrc)<>expected.body_hash"} {
		if !strings.Contains(mapcheck.RuntimeLanguageReadinessSQL, required) {
			t.Errorf("missing language guard %q", required)
		}
	}
	for _, table := range []string{"coverage_language_contexts", "coverage_language_entities", "coverage_paths", "coverage_parks", "preferences"} {
		if strings.Contains(mapcheck.RuntimeLanguageReadinessSQL, "FROM app."+table+" ") {
			t.Errorf("readiness must inspect catalogs, not private rows in %s", table)
		}
	}
}
