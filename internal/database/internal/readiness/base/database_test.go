package base_test

import (
	"strings"
	"testing"

	readinessimpl "github.com/erhhung/workouts-explorer/internal/database/internal/readiness"
)

func TestRuntimeReadinessCurrentSchema(t *testing.T) {
	sql := strings.Join(strings.Fields(readinessimpl.CoreSQL), " ")
	for _, required := range []string{
		"COALESCE(max(version_id) FILTER (WHERE is_applied), 0) = $1",
		"SELECT schema_version = $1 FROM app.schema_metadata WHERE singleton",
		"NOT EXISTS(SELECT 1 FROM public.goose_db_version WHERE version_id > $1)",
		"WHERE singleton AND schema_version >= $1 AND minimum_runtime_version <= $1",
		"migration_baseline = 27",
		"has_column_privilege('workouts_coverage_worker','app.jobs','created_at','SELECT')",
		"has_column_privilege('workouts_coverage_worker','app.jobs','attempt','SELECT')",
		"has_column_privilege('workouts_coverage_worker','app.jobs','retry_of_job_id','SELECT')",
		"NOT has_table_privilege('workouts_coverage_worker','app.jobs','SELECT')",
	} {
		if !strings.Contains(sql, required) {
			t.Errorf("runtime readiness SQL is missing %q", required)
		}
	}
}
