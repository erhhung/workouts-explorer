package migrations_test

import (
	"fmt"
	"go/parser"
	"go/token"
	"io/fs"
	"iter"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	stdstrings "strings"
	"testing"
	"testing/fstest"

	"github.com/erhhung/workouts-explorer/api/migrations"
	"github.com/erhhung/workouts-explorer/internal/healthautoexport"
	"github.com/erhhung/workouts-explorer/internal/testutil/migrationfixture"
	"github.com/pressly/goose/v3"
)

var sqlStrings = struct {
	Contains  func(string, string) bool
	Count     func(string, string) int
	HasPrefix func(string, string) bool
	HasSuffix func(string, string) bool
	Index     func(string, string) int
	Join      func([]string, string) string
	Split     func(string, string) []string
	SplitSeq  func(string, string) iter.Seq[string]
	TrimSpace func(string) string
}{
	Contains: func(sql, fragment string) bool {
		return stdstrings.Contains(compactSQL(sql), compactSQL(fragment))
	},
	Count: stdstrings.Count, HasPrefix: stdstrings.HasPrefix, HasSuffix: stdstrings.HasSuffix,
	Index: stdstrings.Index, Join: stdstrings.Join, Split: stdstrings.Split, SplitSeq: stdstrings.SplitSeq,
	TrimSpace: stdstrings.TrimSpace,
}

func compactSQL(value string) string {
	return stdstrings.ToLower(stdstrings.Join(stdstrings.Fields(value), ""))
}

var migrationFiles = []string{
	"001_job_foundations.sql",
	"002_account_lifecycle.sql",
	"003_sources_and_job_snapshots.sql",
	"004_ingest_workouts.sql",
	"005_worker_job_log_context.sql",
	"006_durable_data_sync.sql",
	"007_workout_route_summaries.sql",
	"008_durable_workout_deletion.sql",
	"009_raw_route_map.sql",
	"010_segment_route_geometry.sql",
	"011_workout_split_paces.sql",
	"012_workout_timezones.sql",
	"013_coverage_matcher_diagnostics.sql",
	"014_martin_tile_contract.sql",
	"015_coverage_route_jobs.sql",
	"016_durable_route_coverage.sql",
	"017_coverage_reconciliation.sql",
	"018_park_attribution.sql",
	"019_coverage_explorer_reads.sql",
	"020_facility_coverage_identity.sql",
	"021_icloud_sources.sql",
	"022_legacy_coverage_bootstrap.sql",
	"023_coordinated_coverage_readers.sql",
	"024_provider_workout_identity.sql",
	"025_owner_aware_source_inventory.sql",
	"026_adopted_workout_coverage.sql",
	"027_coverage_recovery_baseline.sql",
	"028_ingest_coverage_pipeline.sql",
	"029_ingest_status_reporting.sql",
	"030_coverage_display.sql",
	"031_tile_rendering.sql",
	"032_admin_accounts.sql",
	"033_osm_region_management.sql",
	"034_manual_uploads.sql",
}

func TestMigrationFilesAreSequential(t *testing.T) {
	entries, err := migrations.Files.ReadDir(".")
	if err != nil {
		t.Fatal(err)
	}
	actual := make([]string, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() || !sqlStrings.HasSuffix(entry.Name(), ".sql") {
			t.Fatalf("unexpected embedded root entry %q", entry.Name())
		}
		actual = append(actual, entry.Name())
	}
	if sqlStrings.Join(actual, "\n") != sqlStrings.Join(migrationFiles, "\n") {
		t.Fatalf("migration files are not the expected sequential set:\n%s", sqlStrings.Join(actual, "\n"))
	}
}

func TestStatusAndDisplayMigrationCheckpoints(t *testing.T) {
	for _, checkpoint := range []struct {
		file      string
		version   int
		functions int
	}{
		{"029_ingest_status_reporting.sql", 29, 35},
		{"030_coverage_display.sql", 30, 42},
	} {
		t.Run(checkpoint.file, func(t *testing.T) {
			raw, err := migrations.Files.ReadFile(checkpoint.file)
			if err != nil {
				t.Fatal(err)
			}
			parts := stdstrings.Split(string(raw), "-- +goose Down")
			if len(parts) != 2 {
				t.Fatal("expected exactly one Up/Down boundary")
			}
			up, down := parts[0], parts[1]
			metadata := fmt.Sprintf("UPDATE app.schema_metadata SET schema_version = %d, minimum_runtime_version = %d WHERE singleton;", checkpoint.version, checkpoint.version)
			if stdstrings.Count(up, "UPDATE app.schema_metadata") != 1 || !sqlStrings.Contains(up, metadata) || sqlStrings.Contains(up, "migration_baseline =") {
				t.Fatal("publish schema/minimum once at the final checkpoint and preserve baseline27")
			}
			definitions := regexp.MustCompile(`(?ms)^CREATE (?:OR REPLACE )?FUNCTION app\.(\w+)\s*\((.*?)\)\s+RETURNS\b`).FindAllStringSubmatch(up, -1)
			seen := map[string]bool{}
			for _, definition := range definitions {
				signature := definition[1] + "(" + stdstrings.Join(stdstrings.Fields(definition[2]), " ") + ")"
				if seen[signature] {
					t.Fatalf("intermediate replacement definition retained: %s", signature)
				}
				seen[signature] = true
			}
			if len(definitions) != checkpoint.functions {
				t.Fatalf("function inventory=%d, want %d", len(definitions), checkpoint.functions)
			}
			if !sqlStrings.Contains(down, "forward-only") || !sqlStrings.Contains(down, "ERRCODE = '55000'") || !sqlStrings.Contains(down, "restore the pre-migration backup") {
				t.Fatal("Down must explicitly reject unsafe downgrade")
			}
			for _, forbidden := range []string{"DROP ", "DELETE FROM", "UPDATE app.", "ALTER "} {
				if stdstrings.Contains(down, forbidden) {
					t.Fatalf("forward-only Down contains mutation %q", forbidden)
				}
			}
		})
	}
}

func TestEmbeddedMigrationFilesystem(t *testing.T) {
	var _ fs.ReadFileFS = migrations.Files
	var _ fs.ReadDirFS = migrations.Files
	if err := fstest.TestFS(migrations.Files, migrationFiles...); err != nil {
		t.Fatal(err)
	}
	entries, err := os.ReadDir("../sql")
	if err != nil {
		t.Fatal(err)
	}
	var actual []string
	for _, entry := range entries {
		if entry.IsDir() {
			t.Fatalf("unexpected SQL directory %q", entry.Name())
		}
		actual = append(actual, entry.Name())
		physical, err := os.ReadFile(filepath.Join("../sql", entry.Name()))
		if err != nil {
			t.Fatal(err)
		}
		embedded, err := migrations.Files.ReadFile(entry.Name())
		if err != nil {
			t.Fatal(err)
		}
		if string(physical) != string(embedded) {
			t.Fatalf("embedded bytes differ from SQL file %q", entry.Name())
		}
	}
	if !slices.Equal(actual, migrationFiles) {
		t.Fatalf("physical SQL inventory = %v, want %v", actual, migrationFiles)
	}
	goose.SetBaseFS(migrations.Files)
	t.Cleanup(func() { goose.SetBaseFS(nil) })
	active, err := goose.CollectMigrations(".", 0, 1<<62)
	if err != nil {
		t.Fatal(err)
	}
	if len(active) != len(migrationFiles) {
		t.Fatalf("Goose found %d migrations, want %d", len(active), len(migrationFiles))
	}
	for i, migration := range active {
		if migration.Version != int64(i+1) || migration.Source != migrationFiles[i] {
			t.Errorf("Goose migration %d = %d %q, want %q", i, migration.Version, migration.Source, migrationFiles[i])
		}
	}
}

func TestMigrationTestLayout(t *testing.T) {
	entries, err := os.ReadDir("..")
	if err != nil {
		t.Fatal(err)
	}
	for _, entry := range entries {
		if stdstrings.HasSuffix(entry.Name(), ".sql") || stdstrings.HasSuffix(entry.Name(), "_test.go") {
			t.Fatalf("migration SQL and tests must be in their dedicated directories: %s", entry.Name())
		}
	}
	entries, err = os.ReadDir(".")
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) == 0 {
		t.Fatal("migration test directory is empty")
	}
	for _, entry := range entries {
		if entry.IsDir() && entry.Name() == "testdata" {
			continue
		}
		if entry.IsDir() || !stdstrings.HasSuffix(entry.Name(), "_test.go") {
			t.Fatalf("unexpected test directory entry %q", entry.Name())
		}
		source, err := parser.ParseFile(token.NewFileSet(), entry.Name(), nil, parser.PackageClauseOnly)
		if err != nil {
			t.Fatal(err)
		}
		if source.Name.Name != "migrations_test" {
			t.Errorf("%s uses package %s, want migrations_test", entry.Name(), source.Name.Name)
		}
	}
}

func TestCanonicalCoveragePhasesAreOrderedStaticSQL(t *testing.T) {
	source, err := migrations.Files.ReadFile(migrationfixture.CanonicalFile)
	if err != nil {
		t.Fatal(err)
	}
	previous := -1
	for _, phase := range []string{migrationfixture.RouteCounts, migrationfixture.AutoRetries,
		migrationfixture.RuntimeCapability, migrationfixture.DiagnosticLimits,
		migrationfixture.RetryPresentation, migrationfixture.CanonicalMetadata} {
		body, err := migrationfixture.PhaseSQL(migrations.Files, phase)
		if err != nil {
			t.Fatal(err)
		}
		index := stdstrings.Index(string(source), "-- coverage-contract:"+phase+":begin\n")
		if index <= previous || len(body) == 0 {
			t.Fatalf("canonical phase %s is empty or out of order", phase)
		}
		previous = index
		if phase != migrationfixture.CanonicalMetadata && sqlStrings.Contains(string(body), "UPDATE app.schema_metadata") {
			t.Fatalf("feature checkpoint %s changes schema metadata", phase)
		}
	}
	for _, forbidden := range []string{"initial_version", "WithAllowMissing", "coverage-baseline:begin", "Code generated"} {
		if stdstrings.Contains(string(source), forbidden) {
			t.Fatalf("canonical SQL retains dispatch machinery %q", forbidden)
		}
	}
	metadata, err := migrationfixture.PhaseSQL(migrations.Files, migrationfixture.CanonicalMetadata)
	if err != nil {
		t.Fatal(err)
	}
	if !sqlStrings.Contains(string(metadata), "schema_version = 27") || !sqlStrings.Contains(string(metadata), "migration_baseline = 27") {
		t.Fatal("canonical metadata must establish only version/marker27")
	}
}

func TestCoverageRecoveryBaselineRetainsFeatureContracts(t *testing.T) {
	source, err := migrations.Files.ReadFile("027_coverage_recovery_baseline.sql")
	if err != nil {
		t.Fatal(err)
	}
	for _, required := range []string{
		"workouts_created_with_route", "workouts_updated_with_route", "has_route",
		"record_ingest_progress", "refresh_ingest_route_counts",
		"coverage_retry_roots", "coverage_retry_attempts", "coverage_retry_failure_enrollment",
		"retry_next_coverage_update", "coverage_auto_retry_parent_eligible",
		"read_ingest_candidate_actions", "capability.runtime_version",
		"capability.backend_pid = pg_backend_pid()", "capability.transaction_id = txid_current()",
		"original_point_count BETWEEN 0 AND 50000", "sampled_point_count BETWEEN 0 AND 12000",
		"read_coverage_retry_eligibility", "read_job_history", "already-current", "superseded",
		"migration_baseline", "minimum_runtime_version = 26",
	} {
		if !sqlStrings.Contains(string(source), required) {
			t.Errorf("active coverage baseline lacks %q", required)
		}
	}
}

func TestICloudMigrationContract(t *testing.T) {
	source, err := migrations.Files.ReadFile("021_icloud_sources.sql")
	if err != nil {
		t.Fatal(err)
	}
	parts := stdstrings.Split(string(source), "-- +goose Down")
	for _, required := range []string{
		"health-auto-export-icloud", "ADD COLUMN observed_identity text", "^v2:rclone:[0-9a-f]{64}$",
		"schema_version = 21, minimum_runtime_version = 21", "GRANT UPDATE(generation) ON app.sources TO workouts_security_owner",
		"CREATE FUNCTION app.valid_source_config_envelope", "CREATE FUNCTION app.lock_source_job_for_credentials",
		"CREATE FUNCTION app.read_typed_job_source_snapshot", "CREATE FUNCTION app.refresh_source_credentials",
		"CREATE FUNCTION app.finish_connection_check_with_refresh", "CREATE FUNCTION app.fail_source_connection",
	} {
		if !sqlStrings.Contains(parts[0], required) {
			t.Errorf("iCloud migration is missing %q", required)
		}
	}
	typed := functionBody(t, parts[0], "CREATE FUNCTION app.read_typed_job_source_snapshot")
	if !sqlStrings.Contains(typed, "app.read_job_config_snapshot") || sqlStrings.Contains(typed, "job_source_contexts") {
		t.Fatal("typed snapshot must use the existing lease fence and immutable source type")
	}
	fence := functionBody(t, parts[0], "CREATE FUNCTION app.lock_source_job_for_credentials")
	previous := -1
	for _, lock := range []string{"FROM app.accounts account", "FROM app.sources source", "FROM app.jobs parent", "FROM app.jobs job\n      JOIN app.job_config_snapshots"} {
		index := stdstrings.Index(fence, lock)
		if index <= previous {
			t.Fatalf("credential fence lock order is missing or inverted at %q", lock)
		}
		previous = index
	}
	for _, forbidden := range []string{
		"UPDATE app.job_config_snapshots", "UPDATE app.job_source_contexts", "GRANT UPDATE ON app.sources TO workouts_worker",
		"DROP FUNCTION app.read_job_config_snapshot", "DROP FUNCTION app.complete_source_connection_check",
	} {
		if sqlStrings.Contains(parts[0], forbidden) {
			t.Errorf("iCloud migration contains forbidden behavior %q", forbidden)
		}
	}
	if !sqlStrings.Contains(parts[1], "forward-only") || !sqlStrings.Contains(parts[1], "ERRCODE = '55000'") {
		t.Fatal("iCloud migration must reject unsafe downgrade")
	}
	refresh := functionBody(t, parts[0], "CREATE FUNCTION app.refresh_source_credentials")
	if !sqlStrings.Contains(refresh, "fence.job_kind NOT IN ('manual-ingest-source','scheduled-ingest-source')") {
		t.Fatal("standalone refresh must reject connection-check jobs")
	}
	for _, declaration := range []string{
		"CREATE OR REPLACE FUNCTION app.claim_next_worker_job",
		"CREATE FUNCTION app.claim_due_sync_account",
	} {
		body := functionBody(t, parts[0], declaration)
		if !sqlStrings.Contains(body, "runtime_version >= 21 AND runtime_version >= metadata.minimum_runtime_version") {
			t.Errorf("%s does not fence obsolete runtime claims", declaration)
		}
	}
	for _, declaration := range []string{
		"CREATE OR REPLACE FUNCTION app.read_leased_sync_sources",
		"CREATE FUNCTION app.enqueue_leased_scheduled_ingest",
		"CREATE FUNCTION app.finish_sync_account",
	} {
		body := functionBody(t, parts[0], declaration)
		if !sqlStrings.Contains(body, "schedule.lease_runtime_version >= 21") ||
			!sqlStrings.Contains(body, "SELECT minimum_runtime_version FROM app.schema_metadata WHERE singleton") {
			t.Errorf("%s permits an obsolete scheduler lease", declaration)
		}
	}
}

func TestMigrationFailsClosedOnRolesAndPrivileges(t *testing.T) {
	source, err := migrations.Files.ReadFile("001_job_foundations.sql")
	if err != nil {
		t.Fatal(err)
	}
	text := string(source)
	for _, required := range []string{
		"required NOBYPASSRLS login role",
		"ALTER DEFAULT PRIVILEGES IN SCHEMA app REVOKE ALL ON TABLES FROM PUBLIC",
		"ALTER DEFAULT PRIVILEGES IN SCHEMA app REVOKE ALL ON SEQUENCES FROM PUBLIC",
		"ALTER DEFAULT PRIVILEGES IN SCHEMA app REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC",
		"REVOKE CREATE ON SCHEMA public FROM PUBLIC",
		"REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC",
	} {
		if !sqlStrings.Contains(text, required) {
			t.Fatalf("migration is missing security foundation %q", required)
		}
	}
}

func TestProceduralStatementsAreProtectedFromGooseSplitting(t *testing.T) {
	for _, name := range migrationFiles {
		source, err := migrations.Files.ReadFile(name)
		if err != nil {
			t.Fatal(err)
		}
		text := string(source)
		if name == "027_coverage_recovery_baseline.sql" {
			parts := stdstrings.Split(text, "-- +goose Down")
			if len(parts) != 2 {
				t.Fatal("canonical SQL must have one Up/Down boundary")
			}
			for _, part := range parts {
				if stdstrings.Count(part, "-- +goose StatementBegin") != 1 || stdstrings.Count(part, "-- +goose StatementEnd") != 1 {
					t.Fatal("canonical SQL must protect each direction as one Goose statement")
				}
			}
			continue
		}
		// Quoted definitions used by migration rewrites are not new statements.
		proceduralStatements := len(regexp.MustCompile(`(?m)^\s*(?:CREATE(?: OR REPLACE)? (?:FUNCTION|PROCEDURE) |DO \$)`).FindAllStringIndex(text, -1))
		starts := sqlStrings.Count(text, "-- +goose StatementBegin")
		ends := sqlStrings.Count(text, "-- +goose StatementEnd")
		if starts != proceduralStatements || ends != proceduralStatements {
			t.Fatalf("%s: procedural statements = %d, StatementBegin = %d, StatementEnd = %d", name, proceduralStatements, starts, ends)
		}
	}
}

func TestMartinTileContractMigration(t *testing.T) {
	source, err := migrations.Files.ReadFile("014_martin_tile_contract.sql")
	if err != nil {
		t.Fatal(err)
	}
	text := string(source)
	for _, required := range []string{
		"CREATE FUNCTION app.raw_route_mvt(z integer,x integer,y integer,query_params json)",
		"json_typeof(query_params) IS DISTINCT FROM 'object'", "json_object_keys(query_params)",
		"target_account_id:=(query_params->>'target_account_id')::uuid",
		"target_generation:=(query_params->>'target_generation')::bigint",
		"selection.session_id=target_session_id", "data_generation.generation=target_generation",
		"GRANT EXECUTE ON FUNCTION app.raw_route_mvt(integer,integer,integer,json) TO workouts_tiles",
		"GRANT CREATE ON SCHEMA app TO workouts_security_owner", "REVOKE CREATE ON SCHEMA app FROM workouts_security_owner",
		"schema_version=14,minimum_runtime_version=14", "schema_version=13,minimum_runtime_version=12",
	} {
		if !sqlStrings.Contains(text, required) {
			t.Fatalf("Martin tile migration is missing %q", required)
		}
	}
	up := sqlStrings.Split(text, "-- +goose Down")[0]
	for _, forbidden := range []string{
		"GRANT EXECUTE ON FUNCTION app.raw_route_mvt(integer,integer,integer,json) TO workouts_api",
		"GRANT SELECT ON app.workout_routes TO workouts_tiles",
	} {
		if sqlStrings.Contains(up, forbidden) {
			t.Fatalf("Martin tile migration contains unsafe contract %q", forbidden)
		}
	}
}

func TestMartinTilePrefilterAndPrivateScopeContract(t *testing.T) {
	source, err := migrations.Files.ReadFile("014_martin_tile_contract.sql")
	if err != nil {
		t.Fatal(err)
	}
	parts := stdstrings.Split(string(source), "-- +goose Down")
	body := functionBody(t, parts[0], "CREATE FUNCTION app.raw_route_mvt")
	branches := stdstrings.Split(body, "UNION ALL")
	if len(branches) != 2 {
		t.Fatal("route lines and point markers must share two UNION ALL branches")
	}
	for _, branch := range branches {
		for _, required := range []string{
			"selected.selection_id = target_selection_id AND selected.account_id = target_account_id",
			"workout.deletion_requested_at IS NULL AND route.route IS NOT NULL",
			"route.route && ST_Transform(bounds, 4326)",
		} {
			if !sqlStrings.Contains(branch, required) {
				t.Errorf("tile branch is missing %q", required)
			}
		}
	}
	for _, required := range []string{
		"SECURITY DEFINER", "STABLE", "SET search_path = pg_catalog, app, public",
		"json_typeof(query_params) IS DISTINCT FROM 'object'", "(SELECT count( * ) FROM json_object_keys(query_params)) <> 4",
		"selection.id = target_selection_id AND selection.account_id = target_account_id",
		"selection.session_id = target_session_id AND selection.generation = target_generation",
		"data_generation.generation = target_generation", "selection.expires_at > transaction_timestamp()",
		"session_row.revoked_at IS NULL AND session_row.expires_at > transaction_timestamp()",
		"principal.disabled_at IS NULL AND account.state = 'active'",
		"ST_StartPoint(component.geom)", "ST_Length(component.geom) = 0",
		"component.geom && ST_Transform(bounds, 4326)", "RETURN COALESCE(tile, ''::bytea)",
	} {
		if !sqlStrings.Contains(body, required) {
			t.Errorf("Martin tile function is missing %q", required)
		}
	}
	if stdstrings.Count(parts[1], "AND route.route && ST_Transform(bounds, 4326)") != 1 {
		t.Fatal("014 Down must retain the original schema-13 marker branch")
	}
	if sqlStrings.Contains(body, "MATERIALIZED") {
		t.Fatal("raw tile prefilter must not introduce a materialized CTE")
	}
}

func TestCoverageMatcherDiagnosticsMigrationContract(t *testing.T) {
	source, err := migrations.Files.ReadFile("013_coverage_matcher_diagnostics.sql")
	if err != nil {
		t.Fatal(err)
	}
	text := string(source)
	for _, required := range []string{
		"CREATE TABLE app.coverage_diagnostic_runs", "CREATE TABLE app.coverage_diagnostic_generations",
		"CREATE TABLE app.coverage_diagnostic_evidence", "CREATE TABLE app.coverage_diagnostic_overall_labels",
		"CREATE TABLE app.coverage_diagnostic_segment_labels", "ON DELETE CASCADE", "FORCE ROW LEVEL SECURITY",
		"CREATE FUNCTION app.persist_coverage_diagnostic", "CREATE FUNCTION app.set_coverage_diagnostic_labels",
		"state.route_input_revision=$4", "state.route_input_sha256=$5",
		"minimum_traversal_meters BETWEEN 0.1 AND 100", "evidence_class IN ('matched','ambiguous','rejected')",
		"IF item->>'evidenceClass' <> 'rejected' THEN evidence_count := evidence_count + 1; END IF;",
		"^coverage-path-policy-experimental-v[1-9][0-9]*$",
		"label IN ('correct','incorrect','uncertain')", "label IN ('expected','unexpected','uncertain')",
		"GRANT EXECUTE ON FUNCTION app.persist_coverage_diagnostic", "schema_version=13,minimum_runtime_version=12",
		"coverage_diagnostics_enabled boolean NOT NULL DEFAULT false",
	} {
		if !sqlStrings.Contains(text, required) {
			t.Errorf("diagnostic migration is missing %q", required)
		}
	}
	for _, forbidden := range []string{
		"GRANT INSERT ON app.coverage_diagnostic", "GRANT UPDATE ON app.coverage_diagnostic",
		"advance_account_data_generation", "state.route_input_revision=target_revision", "state.route_input_sha256=target_digest",
	} {
		if sqlStrings.Contains(text, forbidden) {
			t.Errorf("diagnostic migration contains forbidden behavior %q", forbidden)
		}
	}
}

func TestCoverageRouteJobsMigrationContract(t *testing.T) {
	source, err := migrations.Files.ReadFile("015_coverage_route_jobs.sql")
	if err != nil {
		t.Fatal(err)
	}
	text := string(source)
	for _, required := range []string{
		"'coverage-update','coverage-update-route'", "CREATE TABLE app.coverage_job_contexts",
		"CREATE TABLE app.coverage_route_job_contexts", "CREATE TABLE app.coverage_job_progress",
		"CREATE FUNCTION app.enqueue_coverage_update", "CREATE FUNCTION app.claim_next_coverage_route",
		"timeout_retry_count integer NOT NULL DEFAULT 0", "coverage-route-timeout",
		"CREATE FUNCTION app.coverage_route_timeout_retry_count",
		"CREATE OR REPLACE FUNCTION app.read_owned_job_logs", "'coverage-update','coverage-update-route'",
		"CREATE OR REPLACE FUNCTION app.count_owned_job_rows", "contextual.code='coverage-route-result-context'",
		"'coverage-route-started'", "'coverage-route-applied'", "'coverage-route-failed'",
		"%s (%s): Coverage matching started", "%s (%s): %s after %s ms",
		"CREATE FUNCTION app.finish_coverage_route", "CREATE TABLE app.matcher_slots",
		"CREATE FUNCTION app.retry_coverage_update",
		"CREATE FUNCTION app.request_coverage_job_cancellation", "CREATE OR REPLACE FUNCTION app.request_owned_job_cancellation",
		"CREATE FUNCTION app.sync_coverage_route_job_state", "CREATE FUNCTION app.sync_coverage_matcher_slot_lease",
		"CREATE FUNCTION app.acquire_coverage_matcher_slot", "CREATE FUNCTION app.acquire_diagnostic_matcher_slot",
		"last_child_claimed_at NULLS FIRST", "result_outcome IN ('applied','no-evidence','superseded')",
		"processing_state IN ('not-started','queued','running','current','failed','stale')",
		"CREATE TABLE app.workout_coverage_states", "CREATE TABLE app.workout_coverage_regions",
		"CREATE FUNCTION app.initialize_workout_coverage", "CREATE FUNCTION app.set_workout_coverage_readiness",
		"required role workouts_coverage_worker is missing", "TO workouts_coverage_worker",
		"GRANT SELECT ON public.goose_db_version,app.schema_metadata TO workouts_coverage_worker",
		"GRANT SELECT (id,account_id,kind,status,cancel_requested_at,worker_id,lease_token,lease_expires_at,created_at,attempt,retry_of_job_id) ON app.jobs TO workouts_coverage_worker",
		"GRANT EXECUTE ON FUNCTION app.current_account_id(),app.heartbeat_job",
		"schema_version=15,minimum_runtime_version=14", "cannot downgrade while coverage jobs exist",
	} {
		if !sqlStrings.Contains(text, required) {
			t.Errorf("coverage route jobs migration is missing %q", required)
		}
	}
	up := sqlStrings.Split(text, "-- +goose Down")[0]
	if sqlStrings.Contains(up, "GRANT SELECT ON app.jobs TO workouts_coverage_worker") {
		t.Fatal("coverage worker must not receive broad job reads")
	}
	down := sqlStrings.Split(text, "-- +goose Down")[1]
	if !sqlStrings.Contains(down, "REVOKE SELECT (id,account_id,kind,status,cancel_requested_at,worker_id,lease_token,lease_expires_at,created_at,attempt,retry_of_job_id) ON app.jobs FROM workouts_coverage_worker") {
		t.Fatal("coverage route jobs Down must revoke every column-level job read grant")
	}
}

func TestDurableRouteCoverageMigrationContract(t *testing.T) {
	source, err := migrations.Files.ReadFile("016_durable_route_coverage.sql")
	if err != nil {
		t.Fatal(err)
	}
	text := string(source)
	for _, required := range []string{
		"CREATE TABLE app.coverage_paths", "CREATE TABLE app.path_segments",
		"CREATE TABLE app.workout_segment_matches", "CREATE TABLE app.workout_path_attributions",
		"CREATE FUNCTION app.valid_coverage_generation_vector", "CREATE FUNCTION app.read_coverage_route",
		"CREATE FUNCTION app.persist_coverage_route", "CREATE FUNCTION app.fail_coverage_route",
		"ST_Length(covered_geometry::geography)", "app.finish_coverage_route(persist_coverage_route.target_job_id",
		"coverage match is outside the target generation vector", "first_route_order",
		"REVOKE ALL ON FUNCTION", "schema_version=16,minimum_runtime_version=15",
	} {
		if !sqlStrings.Contains(text, required) {
			t.Errorf("durable route coverage migration is missing %q", required)
		}
	}
}

func TestCoverageReconciliationMigrationContract(t *testing.T) {
	source, err := migrations.Files.ReadFile("017_coverage_reconciliation.sql")
	if err != nil {
		t.Fatal(err)
	}
	text := string(source)
	for _, required := range []string{
		"CREATE TABLE app.coverage_reconciliation_state", "CREATE TABLE app.coverage_reconciliation_accounts",
		"CREATE TABLE app.coverage_region_catalog", "CREATE FUNCTION app.sync_coverage_region_catalog",
		"jsonb_array_length(regions)>256", "GRANT EXECUTE ON FUNCTION app.sync_coverage_region_catalog(jsonb)",
		"CREATE FUNCTION app.observe_coverage_reconciliation", "CREATE FUNCTION app.claim_coverage_reconciliation",
		"CREATE FUNCTION app.read_coverage_reconciliation_routes", "CREATE FUNCTION app.apply_coverage_reconciliation",
		"CREATE FUNCTION app.advance_coverage_reconciliation", "FOR UPDATE OF reconciliation SKIP LOCKED",
		"ADD COLUMN selection_kind", "ADD COLUMN visit_date", "CREATE TABLE app.account_path_daily_rollups",
		"CREATE TABLE app.account_path_all_time", "CREATE FUNCTION app.increment_coverage_path_rollups",
		"CREATE FUNCTION app.decrement_coverage_path_rollups", "CREATE FUNCTION app.map_selection_path_counts",
		"selection.selection_kind='complete-range'", "selection.selection_kind='explicit-subset'",
		"workout_coverage_states_data_generation_after_current",
		"CREATE FUNCTION app.coverage_count_bucket", "WHEN workout_count BETWEEN 3 AND 5 THEN 3",
		"WHEN workout_count>=26 THEN 6", "CREATE FUNCTION app.coverage_mvt",
		"selected_workout_count", "count_bucket", "ST_AsMVT(tile_rows,'coverage'",
		"GRANT EXECUTE ON FUNCTION app.coverage_mvt",
		"schema_version=17,minimum_runtime_version=16",
	} {
		if !sqlStrings.Contains(text, required) {
			t.Errorf("coverage reconciliation migration is missing %q", required)
		}
	}
}

func TestParkAttributionMigrationContract(t *testing.T) {
	source, err := migrations.Files.ReadFile("018_park_attribution.sql")
	if err != nil {
		t.Fatal(err)
	}
	text := string(source)
	for _, required := range []string{
		"CREATE TABLE app.coverage_parks", "CREATE TABLE app.workout_park_attributions",
		"CREATE TABLE app.account_park_daily_rollups", "CREATE FUNCTION app.attribute_workout_segment_to_park",
		"workouts:park_id", "workouts:park_kind", "park_kind IN ('local-park','nature-reserve','protected-area','state-park','national-park')",
		"locality_relation_id IS NULL AND locality_relation_version IS NULL AND locality_name IS NULL",
		"park_kind IN ('state-park','national-park') OR locality_relation_id IS NOT NULL", "COALESCE(segment.tags->>'service','') IN ('driveway','parking_aisle')",
		"segment.tags->>'amenity' IS DISTINCT FROM 'parking'", "SELECT park.park_id,park.name,park.locality_name,'park'",
		"local-park-attributed unnamed segments exclusively", "regional park as display context in migration 019",
		"schema_version=18,minimum_runtime_version=17",
	} {
		if !sqlStrings.Contains(text, required) {
			t.Errorf("park attribution migration is missing %q", required)
		}
	}
	down := sqlStrings.Split(text, "-- +goose Down")[1]
	for _, explorerObject := range []string{
		"map_selection_coverage_entities", "map_selection_coverage_entity_detail", "focused_workout_id",
	} {
		if sqlStrings.Contains(down, explorerObject) {
			t.Errorf("park attribution Down references later explorer object %q", explorerObject)
		}
	}
}

func TestCoverageExplorerReadsMigrationContract(t *testing.T) {
	source, err := migrations.Files.ReadFile("019_coverage_explorer_reads.sql")
	if err != nil {
		t.Fatal(err)
	}
	text := string(source)
	for _, required := range []string{
		"ADD COLUMN focused_workout_id uuid", "DEFERRABLE INITIALLY DEFERRED",
		"CREATE FUNCTION app.validate_map_selection_focus", "workout.deletion_requested_at IS NULL", "route.route IS NOT NULL",
		"CREATE FUNCTION app.map_selection_coverage_entities", "CREATE FUNCTION app.map_selection_coverage_entity_detail",
		"CREATE FUNCTION app.map_selection_coverage_focus", "'FeatureCollection'", "ST_AsGeoJSON",
		"region_id text,region_name text", "LEFT JOIN app.coverage_region_catalog", "entity.region_name",
		"workout.local_start_date BETWEEN selected.start_date AND selected.end_date",
		"visit.started_at,visit.workout_id", "strpos(lower(concat_ws",
		"CREATE OR REPLACE FUNCTION app.coverage_mvt", "ST_AsMVT(rows,'coverage'",
		"ST_AsMVT(rows,'coverage_parks'", "ST_AsMVT(rows,'coverage_focus'",
		"ST_AsMVT(rows,'coverage_parks_focus'", "range_workout_count", "count_bucket",
		"\"countBucket\"",
		"COALESCE(segment.tags->>'service','') IN ('driveway','parking_aisle')",
		"segment.tags->>'amenity' IS DISTINCT FROM 'parking'",
		"path.name IS NOT NULL OR segment.tags->>'workouts:park_kind' IN ('state-park','national-park')",
		"metadata.name IS NOT NULL OR segment.tags->>'workouts:park_kind' IN ('state-park','national-park')",
		"path.name IS NOT NULL OR checked.tags->>'workouts:park_kind' IN ('state-park','national-park')",
		"regional_park_path_context", "COALESCE(regional_park.locality_name,identity.locality_name)",
		"workouts:education_id", "workouts:education_name", "THEN 'other'",
		"coverage.applied_route_input_revision IS NOT NULL",
		"schema_version=19,minimum_runtime_version=18", "schema_version=18,minimum_runtime_version=17",
	} {
		if !sqlStrings.Contains(text, required) {
			t.Errorf("coverage explorer migration is missing %q", required)
		}
	}
	up := sqlStrings.Split(text, "-- +goose Down")[0]
	if sqlStrings.Contains(up, "GRANT EXECUTE ON FUNCTION app.coverage_mvt(integer,integer,integer,json) TO workouts_api") {
		t.Fatal("coverage tile function is executable by the API role")
	}
	down := sqlStrings.Split(text, "-- +goose Down")[1]
	restore := sqlStrings.Index(down, "EXECUTE saved_definition")
	dropExplorer := sqlStrings.Index(down, "DROP FUNCTION app.map_selection_coverage_entity_detail")
	if restore < 0 || dropExplorer < 0 || restore > dropExplorer {
		t.Fatal("coverage explorer Down does not restore migration-017 coverage_mvt before removing explorer functions")
	}
	if sqlStrings.Contains(down, "DROP FUNCTION app.coverage_mvt") {
		t.Fatal("coverage explorer Down removes migration-017 coverage_mvt")
	}
}

func TestFacilityCoverageIdentityMigrationContract(t *testing.T) {
	source, err := migrations.Files.ReadFile("020_facility_coverage_identity.sql")
	if err != nil {
		t.Fatal(err)
	}
	up := sqlStrings.Split(string(source), "-- +goose Down")[0]
	for _, declaration := range []string{"CREATE OR REPLACE FUNCTION app.coverage_mvt", "CREATE OR REPLACE FUNCTION app.map_selection_coverage_focus"} {
		body := functionBody(t, up, declaration)
		for _, required := range []string{
			"SECURITY DEFINER", "SET search_path = pg_catalog, app, public",
			"selection.session_id = target_session_id", "generation.generation = target_generation",
			"session_row.revoked_at IS NULL", "principal.disabled_at IS NULL", "account.state = 'active'",
			"count(DISTINCT eligible.id)",
			"GROUP BY COALESCE(NULLIF(segment.tags->>'workouts:education_id', '')::uuid, match.logical_path_id)",
			"GROUP BY COALESCE(NULLIF(checked.tags->>'workouts:education_id', '')::uuid, checked.logical_path_id)",
			"NOT (segment.highway = 'service' AND COALESCE(segment.tags->>'service', '') IN ('driveway', 'parking_aisle'))",
			"segment.tags->>'amenity' IS DISTINCT FROM 'parking'",
			"path.name IS NOT NULL OR segment.tags->>'workouts:park_kind' IN ('state-park', 'national-park') OR NOT (segment.tags ? 'workouts:park_id')",
		} {
			if !sqlStrings.Contains(body, required) {
				t.Errorf("%s is missing %q", declaration, required)
			}
		}
		if sqlStrings.Contains(body, "GROUP BY match.logical_path_id") || sqlStrings.Contains(body, "GROUP BY checked.logical_path_id") {
			t.Errorf("%s still groups by raw path identity", declaration)
		}
	}
	for _, required := range []string{
		"COALESCE(min(checked.tags->>'workouts:education_name'), min(path.name))",
		"CASE WHEN bool_or(checked.tags ? 'workouts:education_id') THEN 'other' ELSE min(path.broad_class) END",
		"pg_get_functiondef('app.coverage_mvt(integer,integer,integer,json)'::regprocedure)",
		"pg_get_functiondef('app.map_selection_coverage_focus(uuid,uuid,uuid,bigint,uuid)'::regprocedure)",
		"pg_get_functiondef('app.map_selection_coverage_entity_detail(uuid,uuid,uuid,bigint,text,uuid)'::regprocedure)",
		"ALTER FUNCTION app.coverage_mvt(integer, integer, integer, json) OWNER TO workouts_security_owner",
		"ALTER FUNCTION app.map_selection_coverage_focus(uuid, uuid, uuid, bigint, uuid) OWNER TO workouts_security_owner",
		"GRANT EXECUTE ON FUNCTION app.coverage_mvt(integer, integer, integer, json) TO workouts_tiles",
		"GRANT EXECUTE ON FUNCTION app.map_selection_coverage_focus(uuid, uuid, uuid, bigint, uuid) TO workouts_api",
		"ALTER FUNCTION app.map_selection_coverage_entity_detail(uuid, uuid, uuid, bigint, text, uuid) OWNER TO workouts_security_owner",
		"GRANT EXECUTE ON FUNCTION app.map_selection_coverage_entity_detail(uuid, uuid, uuid, bigint, text, uuid) TO workouts_api",
		"schema_version = 20, minimum_runtime_version = 18",
	} {
		if !sqlStrings.Contains(up, required) {
			t.Errorf("education identity migration is missing %q", required)
		}
	}
	detail := functionBody(t, up, "CREATE OR REPLACE FUNCTION app.map_selection_coverage_entity_detail")
	for _, required := range []string{
		"COALESCE(NULLIF(segment.tags->>'workouts:education_id', '')::uuid, match.logical_path_id) = metadata.entity_id",
		"path.name IS NOT NULL OR segment.tags->>'workouts:park_kind' IN ('state-park', 'national-park') OR NOT (segment.tags ? 'workouts:park_id')",
	} {
		if !sqlStrings.Contains(detail, required) {
			t.Errorf("education detail is missing %q", required)
		}
	}
	if sqlStrings.Contains(detail, "match.logical_path_id = metadata.entity_id OR") || sqlStrings.Contains(detail, "metadata.name IS NOT NULL OR") {
		t.Fatal("detail geometry uses raw identity or aggregated name for segment eligibility")
	}
	down := sqlStrings.Split(string(source), "-- +goose Down")[1]
	if !sqlStrings.Contains(down, "EXECUTE saved_definition") || !sqlStrings.Contains(down, "schema_version = 19, minimum_runtime_version = 18") {
		t.Fatal("education identity Down does not restore 019 functions and metadata")
	}
}

func TestWorkoutCoverageReadinessMigrationContract(t *testing.T) {
	source, err := migrations.Files.ReadFile("015_coverage_route_jobs.sql")
	if err != nil {
		t.Fatal(err)
	}
	text := string(source)
	for _, required := range []string{
		"CREATE TABLE app.workout_coverage_states", "CREATE TABLE app.workout_coverage_regions",
		"route_input_revision", "octet_length(route_input_sha256)=32", "processing_state='not-started'",
		"'unresolved','pending','unavailable','map-data-ready'", "'region-not-active','region-reprocessing-required','no-provider-region'",
		"ON DELETE CASCADE", "FORCE ROW LEVEL SECURITY", "CREATE FUNCTION app.initialize_workout_coverage",
		"CREATE FUNCTION app.assert_workout_coverage_job_lease", "coverage readiness requires a live ingest lease",
		"prior_digest=new_route_input_sha256", "route_input_revision=prior_revision+1",
		"DELETE FROM app.workout_coverage_regions", "CREATE FUNCTION app.set_workout_coverage_readiness",
		"desired_osm_generation", "TO workouts_worker", "GRANT SELECT ON app.workout_coverage_states,app.workout_coverage_regions TO workouts_api",
		"schema_version=15,minimum_runtime_version=14", "schema_version=14,minimum_runtime_version=14",
	} {
		if !sqlStrings.Contains(text, required) {
			t.Fatalf("coverage readiness migration is missing %q", required)
		}
	}
	for _, forbidden := range []string{"GRANT INSERT ON app.workout_coverage", "GRANT UPDATE ON app.workout_coverage", "TO workouts_api,workouts_worker"} {
		if sqlStrings.Contains(text, forbidden) {
			t.Fatalf("coverage readiness migration contains unsafe grant %q", forbidden)
		}
	}
}

func TestWorkoutTimezoneMigrationContract(t *testing.T) {
	source, err := migrations.Files.ReadFile("012_workout_timezones.sql")
	if err != nil {
		t.Fatal(err)
	}
	text := string(source)
	for _, required := range []string{
		"timezone_reference_workout_id", "timezone_dataset_release", "route-boundary", "nearest-route-boundary",
		"CREATE TABLE app.timezone_migration_function_backup", "pg_get_functiondef('app.require_ingest_write_capability()'::regprocedure)",
		"CREATE TABLE app.workout_timezone_write_capabilities", "workout_timezone_capabilities_owner_policy",
		"CREATE CONSTRAINT TRIGGER workout_timezone_write_capability_cleanup", "capability.workout_id=NEW.id",
		"CREATE OR REPLACE FUNCTION app.require_ingest_write_capability", "OLD.timezone_reference_workout_id,OLD.timezone_dataset_release",
		"CREATE FUNCTION app.apply_workout_timezone", "INSERT INTO app.workout_timezone_write_capabilities",
		"CREATE FUNCTION app.set_workout_route_timezone", "CREATE FUNCTION app.reconcile_account_workout_timezones",
		"CREATE FUNCTION app.read_workout_timezone_backfill", "CREATE FUNCTION app.reconcile_all_workout_timezones",
		"timezone reconciliation requires a live job lease", "TO workouts_migration",
		"abs(extract(epoch FROM candidate.started_at-target.started_at))", "AT TIME ZONE candidate.timezone_name", "target.start_offset_minutes*60",
		"timezone trigger backup is unavailable", "DROP TRIGGER workout_timezone_write_capability_cleanup",
		"DROP POLICY workout_timezone_capabilities_owner_policy", "DROP TABLE app.timezone_migration_function_backup",
		"schema_version=12,minimum_runtime_version=11", "schema_version=11,minimum_runtime_version=8",
	} {
		if !sqlStrings.Contains(text, required) {
			t.Fatalf("workout timezone migration is missing %q", required)
		}
	}
	up := sqlStrings.Split(text, "-- +goose Down")[0]
	applyTimezone := functionBody(t, up, "CREATE FUNCTION app.apply_workout_timezone")
	if sqlStrings.Contains(applyTimezone, "app.ingest_write_capabilities") ||
		!sqlStrings.Contains(applyTimezone, "app.workout_timezone_write_capabilities") {
		t.Fatal("timezone writer does not use its dedicated transaction capability")
	}
	if sqlStrings.Contains(text, "schema_version=13") || sqlStrings.Contains(text, "minimum_runtime_version=12") {
		t.Fatal("folded timezone migration still advertises schema 13")
	}
}

func TestWorkoutSplitPaceMigrationContract(t *testing.T) {
	source, err := migrations.Files.ReadFile("011_workout_split_paces.sql")
	if err != nil {
		t.Fatal(err)
	}
	text := string(source)
	for _, required := range []string{
		"fastest_kilometer_split_seconds", "slowest_mile_split_seconds",
		"CREATE FUNCTION app.replace_workout_split_summary", "ST_Distance(", "generate_series(",
		"capability.transaction_id=txid_current()", "GRANT EXECUTE ON FUNCTION app.replace_workout_split_summary",
		"schema_version=11,minimum_runtime_version=8", "schema_version=10,minimum_runtime_version=8",
	} {
		if !sqlStrings.Contains(text, required) {
			t.Fatalf("workout split pace migration is missing %q", required)
		}
	}
}

func TestOwnerFileFailureLogMigrationContract(t *testing.T) {
	source, err := migrations.Files.ReadFile("005_worker_job_log_context.sql")
	if err != nil {
		t.Fatal(err)
	}
	text := string(source)
	for _, required := range []string{
		"CREATE FUNCTION app.record_source_file_failure_log", "file.state='failed'", "job.status='running'",
		"job.lease_token=current_lease_token", "'source-file-failed'", "GRANT EXECUTE ON FUNCTION app.record_source_file_failure_log",
		"ALTER FUNCTION app.record_source_file_failure_log", "DROP FUNCTION app.record_source_file_failure_log",
	} {
		if !sqlStrings.Contains(text, required) {
			t.Fatalf("owner file failure log migration is missing %q", required)
		}
	}
}

func TestSegmentRouteGeometryMigrationContract(t *testing.T) {
	source, err := migrations.Files.ReadFile("010_segment_route_geometry.sql")
	if err != nil {
		t.Fatal(err)
	}
	text := string(source)
	for _, required := range []string{
		"geometry(MultiLineString,4326)", "CREATE FUNCTION app.build_segmented_workout_route",
		"CREATE FUNCTION app.raw_route_display_points", "item.recorded_at-prior_time",
		"positive_count>0", "elapsed>=3*positive_total/positive_count",
		"positive_total:=0", "IF i-start_index>=2", "meters>12.5*elapsed",
		"rejected[n-1] := true", "rejected[n] := true",
		"ST_Multi(ST_Collect(segment_line ORDER BY component))",
		"ALTER TABLE app.workout_route_points NO FORCE ROW LEVEL SECURITY",
		"ALTER TABLE app.workout_route_points FORCE ROW LEVEL SECURITY",
		"SELECT app.build_segmented_workout_route(target_account_id,target_workout_id) INTO new_route",
		"CREATE OR REPLACE FUNCTION app.raw_route_mvt", "UNION ALL",
		"CROSS JOIN LATERAL ST_Dump(route.route) component", "ST_Length(component.geom)=0",
		"ST_StartPoint(component.geom)", "component.geom && ST_Transform(bounds,4326)",
		"OWNER TO workouts_security_owner", "schema_version=10,minimum_runtime_version=8",
		"schema_version=9,minimum_runtime_version=8", "geometry(LineString,4326)",
	} {
		if !sqlStrings.Contains(text, required) {
			t.Fatalf("segmented route migration is missing %q", required)
		}
	}
	if sqlStrings.Contains(text, "GRANT EXECUTE ON FUNCTION app.build_segmented_workout_route") {
		t.Fatal("segmented route helper must not be directly executable by application roles")
	}
	if stdstrings.Count(compactSQL(sqlStrings.Split(text, "-- +goose Down")[0]), compactSQL("ST_AsMVT(tile_rows,'routes',4096,'geometry')")) != 1 {
		t.Fatal("route lines and zero-length markers must share one authorized MVT layer")
	}
}

func TestRawRouteMapMigrationContainsSecurityBoundaries(t *testing.T) {
	source, err := migrations.Files.ReadFile("009_raw_route_map.sql")
	if err != nil {
		t.Fatal(err)
	}
	text := string(source)
	for _, required := range []string{
		"PostGIS must be installed before applying schema 9", "ADD COLUMN route geometry", "USING gist(route)",
		"ALTER TABLE app.workout_route_points NO FORCE ROW LEVEL SECURITY", "ALTER TABLE app.workout_routes NO FORCE ROW LEVEL SECURITY",
		"ST_MakeLine", "ORDER BY point.sequence", "CREATE TABLE app.account_data_generations",
		"CREATE TABLE app.map_selections", "CREATE TABLE app.map_selection_workouts",
		"map selections are immutable", "selected workouts are immutable", "CREATE FUNCTION app.cleanup_expired_map_selections",
		"CREATE FUNCTION app.lock_account_data_generation",
		"CREATE FUNCTION app.raw_route_mvt", "SECURITY DEFINER", "'routes',4096,'geometry'",
		"upper(replace(workout.id::text,'-','')) AS workout_id", "workout_type.type_key AS workout_type_key",
		"workout_type.provider_label AS workout_type", "selected.sort_order",
		"selection.session_id=target_session_id", "selection.generation=target_generation",
		"data_generation.generation=target_generation", "selection.expires_at>transaction_timestamp()",
		"GRANT SELECT,INSERT,DELETE ON app.map_selections,app.map_selection_workouts TO workouts_api",
		"GRANT EXECUTE ON FUNCTION app.raw_route_mvt(integer,integer,integer,uuid,uuid,uuid,bigint) TO workouts_tiles",
		"CREATE POLICY workout_types_map_owner_policy", "CREATE POLICY workout_routes_map_owner_policy",
		"CREATE POLICY workout_route_points_map_owner_policy",
		"schema_version=9,minimum_runtime_version=8", "schema_version=8,minimum_runtime_version=8",
		"PostGIS may be shared by later schemas and is intentionally not dropped",
	} {
		if !sqlStrings.Contains(text, required) {
			t.Fatalf("raw route map migration is missing %q", required)
		}
	}
	for _, forbidden := range []string{
		"DROP EXTENSION postgis", "GRANT SELECT ON app.workout_routes TO workouts_tiles",
		"GRANT SELECT ON app.map_selections TO workouts_tiles", "GRANT UPDATE ON app.map_selections TO workouts_api",
		"GRANT EXECUTE ON FUNCTION app.raw_route_mvt(integer,integer,integer,uuid,uuid,uuid,bigint) TO workouts_api",
	} {
		if sqlStrings.Contains(text, forbidden) {
			t.Fatalf("raw route map migration contains unsafe contract %q", forbidden)
		}
	}
	up := sqlStrings.Split(text, "-- +goose Down")[0]
	replace := functionBody(t, up, "CREATE OR REPLACE FUNCTION app.replace_workout_route_summary")
	if !sqlStrings.Contains(replace, "new_route geometry") || !sqlStrings.Contains(replace, "route=EXCLUDED.route") {
		t.Fatal("route summary replacement does not preserve its signature while rebuilding geometry")
	}
	tile := functionBody(t, up, "CREATE FUNCTION app.raw_route_mvt")
	if !sqlStrings.Contains(tile, "route.route && ST_Transform(bounds,4326)") || !sqlStrings.Contains(tile, "workout.deletion_requested_at IS NULL") {
		t.Fatal("raw route tile function lacks indexed spatial or logical-deletion filtering")
	}
}

func TestDurableWorkoutDeletionMigrationContainsSecurityBoundaries(t *testing.T) {
	source, err := migrations.Files.ReadFile("008_durable_workout_deletion.sql")
	if err != nil {
		t.Fatal(err)
	}
	text := string(source)
	for _, required := range []string{
		"CREATE TABLE app.workout_deletion_targets", "CREATE TABLE app.workout_deletion_capabilities",
		"ALTER TABLE app.workout_deletion_targets FORCE ROW LEVEL SECURITY",
		"PRIMARY KEY (backend_pid,transaction_id,target_id)",
		"CREATE POLICY workouts_api_not_deleted_policy ON app.workouts AS RESTRICTIVE",
		"CREATE FUNCTION app.enqueue_workout_deletion", "account.state='active'", "principal.disabled_at IS NULL", "FOR UPDATE",
		"RETURNS TABLE(job_id uuid,reused boolean,target_count integer)",
		"CREATE FUNCTION app.enqueue_workout_range_deletion", "valid inclusive workout deletion dates are required",
		"worker runtime version 8 or newer is required",
		"'workout-deletion-range/v1'", "local_start_date BETWEEN start_date AND end_date",
		"CREATE FUNCTION app.retry_workout_deletion", "retry_of_job_id", "workout deletion retry limit reached",
		"workout deletion markers require the enqueue function",
		"'workout-deletion',100", "'workout-deletion-individual/v1'", "CREATE FUNCTION app.claim_next_workout_deletion",
		"worker runtime version 8 or newer is required", "CREATE FUNCTION app.fence_workout_deletion",
		"RETURNS TABLE(target_id uuid,workout_id uuid,target_state text)",
		"capability.backend_pid=pg_backend_pid()", "capability.transaction_id=txid_current()",
		"CREATE FUNCTION app.purge_workout_deletion", "DELETE FROM app.workout_import_events",
		"RETURNS TABLE(targets_completed integer,total_completed integer)", "progress_current=total_completed",
		"DELETE FROM app.workouts", "CREATE FUNCTION app.workout_deletion_suppressed",
		"CREATE FUNCTION app.notify_failed_workout_deletion", "The workout could not be deleted, but you can retry the task.",
		"ON CONFLICT ON CONSTRAINT workout_deletion_capabilities_pkey DO NOTHING",
		"ALTER TABLE app.notifications NO FORCE ROW LEVEL SECURITY", "ALTER TABLE app.notifications FORCE ROW LEVEL SECURITY",
		"workout deletion tombstones are persistent", "cannot downgrade while workout deletion jobs or targets exist",
		"schema_version=8,minimum_runtime_version=8", "schema_version=7,minimum_runtime_version=6",
	} {
		if !sqlStrings.Contains(text, required) {
			t.Fatalf("durable workout deletion migration is missing %q", required)
		}
	}
	for _, forbidden := range []string{
		"GRANT DELETE ON app.workouts TO workouts_worker", "GRANT DELETE ON app.workouts TO workouts_api",
		"GRANT DELETE ON app.workout_import_events TO workouts_worker", "GRANT SELECT ON app.workout_deletion_capabilities TO workouts_worker",
		"GRANT SELECT ON app.workout_deletion_targets TO workouts_api",
	} {
		if sqlStrings.Contains(text, forbidden) {
			t.Fatalf("durable workout deletion migration contains unsafe privilege %q", forbidden)
		}
	}
	claim := functionBody(t, sqlStrings.Split(text, "-- +goose Down")[0], "CREATE FUNCTION app.claim_next_workout_deletion")
	if sourceLock, workoutLock := sqlStrings.Index(claim, "FROM app.sources source"), sqlStrings.Index(claim, "FROM app.workouts workout"); sourceLock < 0 || workoutLock < 0 || sourceLock >= workoutLock {
		t.Fatal("deletion claim does not lock source before workout")
	}
	purge := functionBody(t, sqlStrings.Split(text, "-- +goose Down")[0], "CREATE FUNCTION app.purge_workout_deletion")
	if events, workout := sqlStrings.Index(purge, "DELETE FROM app.workout_import_events"), sqlStrings.Index(purge, "DELETE FROM app.workouts"); events < 0 || workout < 0 || events >= workout {
		t.Fatal("purge does not remove import events before the workout")
	}
	if !sqlStrings.Contains(claim, "EXISTS (") || sqlStrings.Contains(claim, "target.state='pending'") {
		t.Fatal("deletion claim cannot recover a completed purge after a worker crash")
	}
	claimSource := sqlStrings.Index(claim, "SELECT source.id FROM app.sources source")
	claimWorkout := sqlStrings.Index(claim, "SELECT workout.id FROM app.workouts workout")
	claimTarget := sqlStrings.Index(claim, "SELECT target.id FROM app.workout_deletion_targets target")
	if claimSource < 0 || claimWorkout < 0 || claimTarget < 0 || claimSource >= claimWorkout || claimWorkout >= claimTarget ||
		!sqlStrings.Contains(claim, "ORDER BY source.id") || !sqlStrings.Contains(claim, "ORDER BY workout.id") ||
		!sqlStrings.Contains(claim, "ORDER BY target.id") {
		t.Fatal("deletion claim does not deterministically lock all sources, workouts, then targets")
	}
	rangeEnqueue := functionBody(t, sqlStrings.Split(text, "-- +goose Down")[0], "CREATE FUNCTION app.enqueue_workout_range_deletion")
	if sourceLock, workoutLock := sqlStrings.Index(rangeEnqueue, "FROM app.sources source"), sqlStrings.Index(rangeEnqueue, "FROM app.workouts workout"); sourceLock < 0 || workoutLock < 0 || sourceLock >= workoutLock {
		t.Fatal("range enqueue does not lock sources before workouts")
	}
	fence := functionBody(t, sqlStrings.Split(text, "-- +goose Down")[0], "CREATE FUNCTION app.fence_workout_deletion")
	fenceSource := sqlStrings.Index(fence, "FROM app.sources source")
	fenceWorkout := sqlStrings.Index(fence, "FROM app.workouts workout")
	fenceTarget := sqlStrings.Index(fence, "PERFORM 1 FROM app.workout_deletion_targets target")
	fenceJob := sqlStrings.Index(fence, "FROM app.jobs job")
	if fenceSource < 0 || fenceWorkout < 0 || fenceTarget < 0 || fenceJob < 0 ||
		fenceSource >= fenceWorkout || fenceWorkout >= fenceTarget || fenceTarget >= fenceJob {
		t.Fatal("deletion fence does not lock sources, workouts, targets, then job")
	}
	retry := functionBody(t, sqlStrings.Split(text, "-- +goose Down")[0], "CREATE FUNCTION app.retry_workout_deletion")
	if targetLock, jobLock := sqlStrings.Index(retry, "FROM app.workout_deletion_targets target"), sqlStrings.Index(retry, "FROM app.jobs job"); targetLock < 0 || jobLock < 0 || targetLock >= jobLock || !sqlStrings.Contains(retry, "target.state='pending'") {
		t.Fatal("deletion retry does not lock the exact pending targets before the prior job")
	}
	cleanup := functionBody(t, sqlStrings.Split(text, "-- +goose Down")[0], "CREATE FUNCTION app.clear_workout_deletion_capability")
	if !sqlStrings.Contains(cleanup, "capability.target_id=NEW.target_id") {
		t.Fatal("deletion capability cleanup removes more than its exact target")
	}
}

func TestDurableDataSyncMigrationContainsSecurityBoundaries(t *testing.T) {
	source, err := migrations.Files.ReadFile("006_durable_data_sync.sql")
	if err != nil {
		t.Fatal(err)
	}
	text := string(source)
	for _, required := range []string{
		"CREATE TABLE app.job_source_contexts", "CREATE TABLE app.job_progress", "CREATE TABLE app.source_objects",
		"CREATE TABLE app.job_events", "CREATE TABLE app.job_logs", "CREATE TABLE app.notifications",
		"CREATE TABLE app.source_sync_state", "CREATE FUNCTION app.notify_terminal_ingest_parent",
		"CREATE FUNCTION app.evaluate_source_staleness", "CREATE FUNCTION app.dismiss_owned_notification",
		"CREATE FUNCTION app.read_owned_job_files", "CREATE FUNCTION app.read_owned_job_logs",
		"jobs_terminal_notification_after_update", "state IN ('unresolved','remind')",
		"FORCE ROW LEVEL SECURITY", "job_source_contexts_immutable", "job_events_append_only", "job_logs_append_only",
		"CREATE FUNCTION app.record_ingest_progress", "lease_expires_at >= clock_timestamp()",
		"new_files_skipped+new_files_succeeded+new_files_failed", "progress_total=new_files_discovered", "child.parent_job_id=target_parent",
		"CREATE FUNCTION app.valid_job_safe_fields", "CREATE FUNCTION app.record_job_event", "CREATE FUNCTION app.record_job_log",
		"CREATE FUNCTION app.request_owned_job_cancellation", "jobs_ingest_child_coalescing_before_insert",
		"CREATE FUNCTION app.create_legacy_ingest_read_models", "job_config_snapshots_ingest_compatibility_after_insert",
		"'legacySchema6',true", "child_row.parameters->'legacySchema6' IS DISTINCT FROM 'true'::jsonb",
		"REVOKE EXECUTE ON FUNCTION app.request_job_cancellation(uuid,uuid) FROM workouts_worker",
		"GRANT EXECUTE ON FUNCTION app.request_owned_job_cancellation(uuid,uuid) TO workouts_api",
		">= 1000", ">= 2000", "octet_length(value::text) <= 2048",
		"ALTER FUNCTION app.record_ingest_progress", "OWNER TO workouts_security_owner", "TO workouts_worker",
		"CREATE TABLE app.ingest_file_slots", "CREATE TABLE app.ingest_file_slot_guard",
		"CREATE FUNCTION app.acquire_ingest_file_slot", "CREATE FUNCTION app.release_ingest_file_slot",
		"CREATE FUNCTION app.record_successful_source_object", "valid_ingest_child_parameters",
		"requested_account_limit NOT BETWEEN 1 AND 16", "cannot downgrade while ingest file slots are active",
		"minimum_runtime_version=1", "cannot downgrade while durable ingest jobs are active", "schema_version=6", "schema_version=5",
		"worker runtime version 6 or newer is required", "claim_next_worker_job(text,uuid,interval,integer)",
		"CREATE TABLE app.job_file_candidates", "CREATE FUNCTION app.record_ingest_file_manifest",
		"CREATE TABLE app.ingest_file_slot_limits", "CREATE FUNCTION app.configure_ingest_file_slot_limits",
		"GRANT SELECT(job_id,account_id,files_discovered,files_skipped,files_succeeded,files_failed",
		"REVOKE SELECT(job_id,account_id,files_discovered,files_skipped,files_succeeded,files_failed",
		"CREATE TABLE app.auto_sync_policy", "CREATE TABLE app.account_sync_schedules",
		"CREATE FUNCTION app.claim_due_sync_account", "FOR UPDATE OF schedule SKIP LOCKED",
		"CREATE FUNCTION app.read_leased_sync_sources", "CREATE FUNCTION app.enqueue_leased_scheduled_ingest",
		"CREATE FUNCTION app.finish_sync_account", "CREATE FUNCTION app.release_sync_account",
		"CREATE FUNCTION app.read_owned_sync_schedule", "scheduled-ingest/v1",
		"cannot downgrade while scheduler leases are active", "consecutive_failures",
		"power(2::numeric", "Source configuration could not be read.",
		"GRANT UPDATE(state) ON app.accounts TO workouts_security_owner",
	} {
		if !sqlStrings.Contains(text, required) {
			t.Fatalf("durable data sync migration is missing %q", required)
		}
	}
	configurePolicy := functionBody(t, sqlStrings.Split(text, "-- +goose Down")[0], "CREATE FUNCTION app.configure_auto_sync_policy")
	if sqlStrings.Contains(configurePolicy, "lease_expires_at") {
		t.Fatal("policy configuration still rejects updates while scheduler leases are active")
	}
	for _, declaration := range []string{"CREATE FUNCTION app.read_owned_job_files", "CREATE FUNCTION app.read_owned_job_logs"} {
		body := functionBody(t, sqlStrings.Split(text, "-- +goose Down")[0], declaration)
		if sqlStrings.Contains(body, "FROM app.jobs WHERE id=") || !sqlStrings.Contains(body, "FROM app.jobs owned_job WHERE owned_job.id=") {
			t.Fatalf("%s has an output-column/ownership-query ambiguity", declaration)
		}
	}
	for _, forbidden := range []string{
		"GRANT UPDATE ON app.jobs TO workouts_worker", "GRANT INSERT ON app.job_events TO workouts_worker",
		"GRANT INSERT ON app.job_logs TO workouts_worker", "GRANT UPDATE ON app.job_progress TO workouts_worker",
		"GRANT SELECT ON app.ingest_file_slots TO workouts_worker", "GRANT INSERT ON app.ingest_file_slots TO workouts_worker",
		"GRANT SELECT ON app.job_progress TO workouts_worker",
	} {
		if sqlStrings.Contains(text, forbidden) {
			t.Fatalf("durable data sync migration contains unsafe grant %q", forbidden)
		}
	}
	up := sqlStrings.Split(text, "-- +goose Down")[0]
	for _, declaration := range []string{"CREATE FUNCTION app.record_ingest_progress", "CREATE FUNCTION app.record_job_event", "CREATE FUNCTION app.record_job_log"} {
		body := compactSQL(functionBody(t, up, declaration))
		sourceLock := stdstrings.Index(body, compactSQL("FROM app.sources source"))
		parentLock := stdstrings.Index(body, compactSQL("FROM app.jobs parent"))
		childLock := stdstrings.Index(body, compactSQL("FROM app.jobs job WHERE job.id=target_job_id"))
		if sourceLock < 0 || parentLock < 0 || childLock < 0 || sourceLock >= parentLock || parentLock >= childLock {
			t.Fatalf("%s does not lock source, parent, then child", declaration)
		}
	}
	for _, declaration := range []string{"CREATE FUNCTION app.acquire_ingest_file_slot", "CREATE FUNCTION app.record_ingest_file_manifest"} {
		body := compactSQL(functionBody(t, up, declaration))
		sourceLock := stdstrings.Index(body, compactSQL("FROM app.sources source"))
		parentLock := stdstrings.Index(body, compactSQL("FROM app.jobs parent"))
		childLock := stdstrings.Index(body, compactSQL("FROM app.jobs job WHERE job.id=target_job_id"))
		if sourceLock < 0 || parentLock < 0 || childLock < 0 || sourceLock >= parentLock || parentLock >= childLock {
			t.Fatalf("%s does not lock source, parent, then child", declaration)
		}
	}
	compatibility := compactSQL(functionBody(t, up, "CREATE FUNCTION app.create_legacy_ingest_read_models"))
	sourceLock := stdstrings.Index(compatibility, compactSQL("FROM app.sources source"))
	parentLock := stdstrings.Index(compatibility, compactSQL("FROM app.jobs parent"))
	childLock := stdstrings.Index(compatibility, compactSQL("PERFORM 1 FROM app.jobs job WHERE job.id=NEW.job_id"))
	if sourceLock < 0 || parentLock < 0 || childLock < 0 || sourceLock >= parentLock || parentLock >= childLock {
		t.Fatal("legacy snapshot compatibility trigger does not lock source, parent, then child")
	}
	acquire := functionBody(t, up, "CREATE FUNCTION app.acquire_ingest_file_slot")
	cleanupStart := sqlStrings.Index(acquire, "DELETE FROM app.ingest_file_slots")
	if cleanupStart < 0 || sqlStrings.Contains(acquire[cleanupStart:], "lease_expires_at") ||
		sqlStrings.Contains(acquire[cleanupStart:], "cancel_requested_at") {
		t.Fatal("slot stale cleanup treats expiry or cancellation as abandoned ownership")
	}
	claimSchedule := functionBody(t, up, "CREATE FUNCTION app.claim_due_sync_account")
	if stdstrings.Count(compactSQL(claimSchedule), compactSQL("account.state='active'")) < 2 {
		t.Fatal("scheduler seeding and claiming do not both require an active account")
	}
	for _, required := range []string{
		"ON CONFLICT ON CONSTRAINT account_sync_schedules_pkey",
		"WHERE schedule.lease_expires_at<clock_timestamp()",
		"RETURNING schedule.account_id,schedule.lease_token,schedule.next_run_at",
	} {
		if !sqlStrings.Contains(claimSchedule, required) {
			t.Fatalf("scheduler claim does not qualify an output-column collision: missing %q", required)
		}
	}
	readSchedule := functionBody(t, up, "CREATE FUNCTION app.read_leased_sync_sources")
	if !sqlStrings.Contains(readSchedule, "account.state='active'") {
		t.Fatal("scheduler source reads do not require an active account")
	}
	enqueueSchedule := functionBody(t, up, "CREATE FUNCTION app.enqueue_leased_scheduled_ingest")
	if !sqlStrings.Contains(enqueueSchedule, "parent_id uuid,input_coalescing_key bytea,children jsonb") ||
		sqlStrings.Contains(enqueueSchedule, "parent_id uuid,coalescing_key bytea,children jsonb") ||
		sqlStrings.Contains(enqueueSchedule, "enqueue_leased_scheduled_ingest.coalescing_key") {
		t.Fatal("scheduled enqueue retains an ambiguous coalescing key parameter")
	}
	if !sqlStrings.Contains(enqueueSchedule, "FROM app.accounts account WHERE account.id=target_account_id AND account.state='active' FOR UPDATE") {
		t.Fatal("scheduled enqueue does not recheck active account state under lock")
	}
	if sqlStrings.Contains(up, "jobs_account_cleanup_fk") {
		t.Fatal("migration 6 still couples account deletion to job cleanup")
	}
	for _, compatibilityRevoke := range []string{
		"REVOKE SELECT ON app.source_files FROM workouts_api",
		"REVOKE EXECUTE ON FUNCTION app.request_job_cancellation(uuid,uuid) FROM workouts_api",
	} {
		if sqlStrings.Contains(up, compatibilityRevoke) {
			t.Fatalf("migration 6 breaks schema-5 API readiness with %q", compatibilityRevoke)
		}
	}
	down := sqlStrings.Split(text, "-- +goose Down")[1]
	for _, required := range []string{
		"REVOKE UPDATE(state) ON app.accounts FROM workouts_security_owner",
		"DROP FUNCTION app.claim_next_worker_job(text,uuid,interval,integer)",
		"CREATE OR REPLACE FUNCTION app.claim_next_worker_job(claiming_worker text, new_lease_token uuid, lease_duration interval)",
		"FROM app.claim_next_worker_job_internal(claiming_worker, new_lease_token, lease_duration, true)",
		"GRANT EXECUTE ON FUNCTION app.claim_next_worker_job(text,uuid,interval) TO workouts_worker",
		"DROP TRIGGER job_config_snapshots_ingest_compatibility_after_insert ON app.job_config_snapshots",
		"DROP FUNCTION app.create_legacy_ingest_read_models()",
		"parameters=parameters-'legacySchema6'-'mode'-'startDate'-'endDate'",
	} {
		if !sqlStrings.Contains(down, required) {
			t.Fatalf("migration 6 down does not restore schema-5 claim contract %q", required)
		}
	}
}

func TestWorkoutRouteSummaryMigrationContainsSecurityBoundaries(t *testing.T) {
	source, err := migrations.Files.ReadFile("007_workout_route_summaries.sql")
	if err != nil {
		t.Fatal(err)
	}
	text := string(source)
	for _, required := range []string{
		"CREATE TABLE app.workout_routes", "ALTER TABLE app.workout_routes FORCE ROW LEVEL SECURITY",
		"CREATE FUNCTION app.replace_workout_route_summary", "capability.backend_pid=pg_backend_pid()",
		"CREATE FUNCTION app.invalidate_workout_route_summary", "workout_route_points_summary_after_write",
		"capability.transaction_id=txid_current()", "route summary write requires a live transaction fence",
		"GRANT SELECT ON app.workout_routes TO workouts_api", "GRANT EXECUTE ON FUNCTION app.replace_workout_route_summary",
		"OWNER TO workouts_security_owner", "schema_version=7", "minimum_runtime_version=6",
		"SELECT app.assert_no_active_manual_ingest();", "SELECT app.assert_no_active_scheduled_ingest();",
	} {
		if !sqlStrings.Contains(text, required) {
			t.Fatalf("workout route summary migration is missing %q", required)
		}
	}
	for _, forbidden := range []string{
		"GRANT INSERT ON app.workout_routes TO workouts_worker", "GRANT UPDATE ON app.workout_routes TO workouts_worker",
		"GRANT DELETE ON app.workout_routes TO workouts_worker", "GRANT SELECT ON app.ingest_write_capabilities TO workouts_worker",
	} {
		if sqlStrings.Contains(text, forbidden) {
			t.Fatalf("workout route summary migration contains unsafe privilege %q", forbidden)
		}
	}
}

func TestWorkerJobLogContextMigrationContainsSecurityBoundaries(t *testing.T) {
	source, err := migrations.Files.ReadFile("005_worker_job_log_context.sql")
	if err != nil {
		t.Fatal(err)
	}
	text := string(source)
	for _, required := range []string{
		"CREATE FUNCTION app.repair_orphaned_source_jobs",
		"job.kind IN ('source-connection-check', 'manual-ingest-source', 'scheduled-ingest-source')",
		"NOT EXISTS (SELECT 1 FROM app.job_config_snapshots snapshot WHERE snapshot.job_id = job.id)",
		"failure_code = 'source-snapshot-missing'",
		"PERFORM app.derive_parent_status(orphan.parent_job_id)",
		"SELECT app.repair_orphaned_source_jobs()",
		"DROP FUNCTION app.repair_orphaned_source_jobs()",
		"CREATE FUNCTION app.read_worker_job_log_context",
		"RETURNS TABLE(owner_username text, source_name text, source_type text)",
		"SELECT principal.username, source.display_name, source.type",
		"SECURITY DEFINER",
		"SET search_path = pg_catalog, app",
		"job.status = 'running'",
		"job.worker_id = claiming_worker",
		"job.lease_token = current_lease_token",
		"job.lease_expires_at >= clock_timestamp()",
		"prior_account_id text := current_setting('app.account_id', true)",
		"set_config('app.account_id', COALESCE(prior_account_id, ''), true)",
		"JOIN app.authentication_principals principal",
		"LEFT JOIN app.job_config_snapshots snapshot",
		"LEFT JOIN app.sources source",
		"ALTER FUNCTION app.read_worker_job_log_context(uuid,text,uuid) OWNER TO workouts_security_owner",
		"GRANT EXECUTE ON FUNCTION app.read_worker_job_log_context(uuid,text,uuid) TO workouts_worker",
		"CREATE OR REPLACE FUNCTION app.clear_ingest_write_capability()",
		"CREATE OR REPLACE FUNCTION app.fence_ingest_job(job_id uuid, claiming_worker text, current_lease_token uuid)",
		"CREATE OR REPLACE FUNCTION app.claim_next_worker_job_internal",
		"CREATE FUNCTION app.assert_no_active_scheduled_ingest()",
		"cannot downgrade while scheduled ingest jobs or snapshots are active",
		"UPDATE app.schema_metadata SET schema_version = 5",
		"UPDATE app.schema_metadata SET schema_version = 4",
		"DROP FUNCTION app.read_worker_job_log_context(uuid,text,uuid)",
	} {
		if !sqlStrings.Contains(text, required) {
			t.Fatalf("worker log context migration is missing %q", required)
		}
	}
	down := sqlStrings.Split(text, "-- +goose Down")[1]
	for _, required := range []string{
		"include_manual_ingest AND job.kind = 'manual-ingest-source'",
		"AND job.kind = 'manual-ingest-source'",
		"AND parent.kind = 'manual-ingest'",
		"DROP FUNCTION app.assert_no_active_scheduled_ingest()",
		"DROP FUNCTION app.read_worker_job_log_context(uuid,text,uuid)",
	} {
		if !sqlStrings.Contains(down, required) {
			t.Fatalf("merged migration 00005 down does not restore schema 4 contract %q", required)
		}
	}
	for _, forbidden := range []string{
		"GRANT SELECT ON app.authentication_principals TO workouts_worker",
		"GRANT SELECT ON app.users TO workouts_worker",
		"GRANT SELECT ON app.administrators TO workouts_worker",
		"GRANT SELECT ON app.sources TO workouts_worker",
	} {
		if sqlStrings.Contains(text, forbidden) {
			t.Fatalf("worker log context migration contains unsafe grant %q", forbidden)
		}
	}
}

func TestPolymorphicTriggersBranchBeforeRecordFieldAccess(t *testing.T) {
	for _, name := range []string{"002_account_lifecycle.sql", "003_sources_and_job_snapshots.sql", "004_ingest_workouts.sql"} {
		source, err := migrations.Files.ReadFile(name)
		if err != nil {
			t.Fatal(err)
		}
		text := string(source)
		if sqlStrings.Contains(text, "CASE WHEN TG_TABLE_NAME") || sqlStrings.Contains(text, "CASE WHEN TG_OP") {
			t.Fatalf("%s contains polymorphic CASE record field access", name)
		}
	}
	source, err := migrations.Files.ReadFile("003_sources_and_job_snapshots.sql")
	if err != nil {
		t.Fatal(err)
	}
	body := functionBody(t, string(source), "CREATE FUNCTION app.enforce_job_snapshot_consistency")
	jobsBranch := sqlStrings.Index(body, "IF TG_TABLE_NAME = 'jobs' THEN")
	jobsAccess := sqlStrings.Index(body, "target_job_id := NEW.id")
	snapshotsBranch := sqlStrings.Index(body, "ELSIF TG_TABLE_NAME = 'job_config_snapshots' THEN")
	snapshotsAccess := sqlStrings.Index(body, "target_job_id := NEW.job_id")
	if jobsBranch < 0 || jobsAccess < 0 || snapshotsBranch < 0 || snapshotsAccess < 0 ||
		jobsBranch >= jobsAccess || jobsAccess >= snapshotsBranch || snapshotsBranch >= snapshotsAccess {
		t.Fatal("snapshot consistency trigger does not branch on table before NEW field access")
	}
}

func TestNormalizedWorkoutMigrationContainsPersistenceBoundaries(t *testing.T) {
	source, err := migrations.Files.ReadFile("004_ingest_workouts.sql")
	if err != nil {
		t.Fatal(err)
	}
	text := string(source)
	for _, required := range []string{
		"CREATE TABLE app.source_files",
		"CREATE TABLE app.workout_types",
		"CREATE TABLE app.workouts",
		"CREATE TABLE app.workout_aggregates",
		"CREATE TABLE app.workout_route_points",
		"CREATE TABLE app.workout_import_events",
		"CREATE TABLE app.ingest_write_capabilities",
		"UNIQUE (account_id, job_id, relative_name)",
		"workouts_source_provider_id_idx",
		"workouts_source_fallback_idx",
		"UNIQUE (account_id, type_key)",
		"octet_length(content_sha256) = 32",
		"octet_length(checksum_sha256) = 32",
		"provider_duration numeric NOT NULL",
		"warnings jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (app.valid_workout_warnings(warnings))",
		"jsonb_array_length(warnings) > 4096",
		"octet_length(warnings::text) > 262144",
		"invalid-optional-route-value",
		"route_point NOT BETWEEN 0 AND 249999",
		"GRANT EXECUTE ON FUNCTION app.valid_workout_warnings(jsonb)",
		"PRIMARY KEY (account_id, workout_id, sequence)",
		"workout import events are append-only",
		"immutable workout provider identity changed",
		"ALTER TABLE app.workout_import_events FORCE ROW LEVEL SECURITY",
		"CREATE FUNCTION app.require_ingest_write_capability",
		"capability.backend_pid = pg_backend_pid()",
		"capability.transaction_id = txid_current()",
		"ingest domain write requires a live transaction fence",
		"DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.clear_ingest_write_capability()",
		"CREATE FUNCTION app.fence_ingest_job",
		"job.cancel_requested_at IS NULL",
		"job.lease_expires_at >= clock_timestamp()",
		"CREATE FUNCTION app.claim_next_worker_job",
		"RETURNS TABLE(job_id uuid, account_id uuid, kind text)",
		"include_manual_ingest AND job.kind = 'manual-ingest-source'",
		"ORDER BY job.priority DESC, job.created_at, job.id",
		"FOR UPDATE SKIP LOCKED",
		"ALTER FUNCTION app.claim_next_worker_job(text,uuid,interval) OWNER TO workouts_security_owner",
		"ALTER FUNCTION app.claim_next_source_connection_check(text,uuid,interval) OWNER TO workouts_security_owner",
		"ALTER FUNCTION app.claim_next_worker_job_internal(text,uuid,interval,boolean) OWNER TO workouts_security_owner",
		"CREATE POLICY jobs_cross_account_claim_policy",
		"CREATE POLICY job_config_snapshots_cross_account_guard_policy",
		"terminal source files are immutable",
		"invalid source file state transition",
		"REFERENCES app.workouts(id, account_id, source_id) ON DELETE RESTRICT",
		"future deletion",
		"SELECT app.assert_no_active_manual_ingest();",
		"LOCK TABLE app.jobs, app.job_config_snapshots IN SHARE ROW EXCLUSIVE MODE",
		"UPDATE app.schema_metadata SET schema_version = 4",
	} {
		if !sqlStrings.Contains(text, required) {
			t.Fatalf("normalized workout migration is missing %q", required)
		}
	}
	for _, forbidden := range []string{
		"GRANT INSERT ON app.workouts TO workouts_api",
		"GRANT UPDATE ON app.workouts TO workouts_api",
		"GRANT DELETE ON app.workouts TO workouts_worker",
		"GRANT DELETE ON app.source_files TO workouts_worker",
		"GRANT UPDATE ON app.workout_import_events TO workouts_worker",
		"GRANT DELETE ON app.workout_import_events TO workouts_worker",
		"GRANT SELECT ON app.ingest_write_capabilities TO workouts_worker",
		"GRANT INSERT ON app.ingest_write_capabilities TO workouts_worker",
		"GRANT EXECUTE ON FUNCTION app.claim_next_worker_job_internal",
	} {
		if sqlStrings.Contains(text, forbidden) {
			t.Fatalf("normalized workout migration contains unsafe privilege %q", forbidden)
		}
	}
	if sqlStrings.Count(text, "CREATE FUNCTION app.claim_next_source_connection_check") != 2 {
		t.Fatal("migration 4 does not preserve and restore the migration-3 claim function")
	}
	typeKeyBound := fmt.Sprintf("octet_length(type_key) BETWEEN 1 AND %d", healthautoexport.MaxTypeKeyBytes)
	if !sqlStrings.Contains(text, typeKeyBound) {
		t.Fatalf("workout type key bound does not match parser MaxTypeKeyBytes: want %q", typeKeyBound)
	}
	for _, table := range []string{"source_files", "workout_types", "workouts", "workout_aggregates", "workout_route_points", "workout_import_events"} {
		if !sqlStrings.Contains(text, "CREATE TRIGGER "+table+"_capability_before_write") {
			t.Fatalf("ingest table %s is missing its capability trigger", table)
		}
	}
	fence := functionBody(t, sqlStrings.Split(text, "-- +goose Down")[0], "CREATE FUNCTION app.fence_ingest_job")
	sourceLock := sqlStrings.Index(fence, "FROM app.sources source")
	parentLock := sqlStrings.Index(fence, "PERFORM 1 FROM app.jobs parent")
	childLock := -1
	if parentLock >= 0 {
		if relative := sqlStrings.Index(fence[parentLock:], "PERFORM 1 FROM app.jobs job"); relative >= 0 {
			childLock = parentLock + relative
		}
	}
	if sourceLock < 0 || parentLock < 0 || childLock < 0 || sourceLock >= parentLock || parentLock >= childLock {
		t.Fatal("ingest fence does not acquire source, parent, then child locks")
	}
	claim := functionBody(t, sqlStrings.Split(text, "-- +goose Down")[0], "CREATE FUNCTION app.claim_next_worker_job_internal")
	claimSource := sqlStrings.Index(claim, "FROM app.sources source")
	claimParent := sqlStrings.Index(claim, "FROM app.jobs parent")
	claimChild := sqlStrings.Index(claim, "SELECT job.status INTO candidate_status")
	if claimSource < 0 || claimParent < 0 || claimChild < 0 || claimSource >= claimParent || claimParent >= claimChild {
		t.Fatal("worker claim does not acquire source, parent, then child locks")
	}
	down := sqlStrings.Split(text, "-- +goose Down")[1]
	if sqlStrings.Index(down, "SELECT app.assert_no_active_manual_ingest();") > sqlStrings.Index(down, "UPDATE app.schema_metadata") {
		t.Fatal("migration 4 down guard runs after downgrade starts")
	}
	cleanup := functionBody(t, sqlStrings.Split(text, "-- +goose Down")[0], "CREATE FUNCTION app.clear_ingest_write_capability")
	cleanupSource := sqlStrings.Index(cleanup, "FROM app.sources source")
	cleanupParent := sqlStrings.Index(cleanup, "FROM app.jobs parent")
	cleanupChild := sqlStrings.Index(cleanup, "PERFORM 1 FROM app.jobs job")
	cleanupDelete := sqlStrings.Index(cleanup, "DELETE FROM app.ingest_write_capabilities")
	for _, required := range []string{
		"snapshot.source_id = NEW.source_id",
		"source.deleted_at IS NULL",
		"parent.cancel_requested_at IS NULL",
		"job.cancel_requested_at IS NULL",
		"job.worker_id = NEW.worker_id",
		"job.lease_token = NEW.lease_token",
	} {
		if !sqlStrings.Contains(cleanup, required) {
			t.Fatalf("deferred capability cleanup is missing %q", required)
		}
	}
	if cleanupSource < 0 || cleanupParent < 0 || cleanupChild < 0 || cleanupDelete < 0 ||
		cleanupSource >= cleanupParent || cleanupParent >= cleanupChild || cleanupChild >= cleanupDelete {
		t.Fatal("deferred capability cleanup does not validate source, parent, child before deleting capability")
	}
	if sqlStrings.Contains(cleanup, "lease_expires_at >= clock_timestamp()") ||
		!sqlStrings.Contains(cleanup, "recovery and") || !sqlStrings.Contains(cleanup, "cannot change ownership before commit") {
		t.Fatal("deferred cleanup incorrectly expires a row-lock-fenced transaction or lacks its recovery rationale")
	}
	for _, transition := range []struct {
		declaration string
		childLock   string
	}{
		{"CREATE OR REPLACE FUNCTION app.finish_job", "PERFORM 1 FROM app.jobs job"},
		{"CREATE OR REPLACE FUNCTION app.recover_expired_job", "SELECT job.cancel_requested_at IS NOT NULL"},
	} {
		body := functionBody(t, sqlStrings.Split(text, "-- +goose Down")[0], transition.declaration)
		source := sqlStrings.Index(body, "PERFORM 1 FROM app.sources source")
		parent := sqlStrings.Index(body, "PERFORM 1 FROM app.jobs parent")
		child := sqlStrings.Index(body, transition.childLock)
		if source < 0 || parent < 0 || child < 0 || source >= parent || parent >= child {
			t.Fatalf("%s does not lock source, parent, then child", transition.declaration)
		}
	}
	cancellation := functionBody(t, sqlStrings.Split(text, "-- +goose Down")[0], "CREATE OR REPLACE FUNCTION app.request_job_cancellation")
	parentSources := sqlStrings.Index(cancellation, "FOR source_to_lock IN")
	cancelParentLock := sqlStrings.Index(cancellation, "SELECT job.kind, job.status INTO target_kind, target_status FROM app.jobs job")
	childrenLock := sqlStrings.Index(cancellation, "FOR child_to_lock IN")
	if parentSources < 0 || cancelParentLock < 0 || childrenLock < 0 || parentSources >= cancelParentLock || cancelParentLock >= childrenLock {
		t.Fatal("parent cancellation does not lock child sources, parent, then children")
	}
	if sqlStrings.Count(text, "CREATE OR REPLACE FUNCTION app.finish_job") != 2 ||
		sqlStrings.Count(text, "CREATE OR REPLACE FUNCTION app.recover_expired_job") != 2 ||
		sqlStrings.Count(text, "CREATE OR REPLACE FUNCTION app.request_job_cancellation") != 2 {
		t.Fatal("migration 4 does not replace and restore all ordered transition functions")
	}
}

func TestSourceSnapshotMigrationContainsSecurityBoundaries(t *testing.T) {
	source, err := migrations.Files.ReadFile("003_sources_and_job_snapshots.sql")
	if err != nil {
		t.Fatal(err)
	}
	text := string(source)
	for _, required := range []string{
		"ALTER TABLE app.sources FORCE ROW LEVEL SECURITY",
		"ALTER TABLE app.job_config_snapshots FORCE ROW LEVEL SECURITY",
		`canonical_display_name text COLLATE "C" NOT NULL CHECK (length(canonical_display_name) BETWEEN 1 AND 200)`,
		"ON app.sources (account_id, canonical_display_name) WHERE deleted_at IS NULL",
		"display name and canonical display name must change together",
		"Current source state is a creation-time fence",
		"IF TG_TABLE_NAME = 'job_config_snapshots' THEN",
		"CREATE FUNCTION app.read_job_config_snapshot",
		"CREATE FUNCTION app.claim_next_source_connection_check",
		"FOR UPDATE SKIP LOCKED",
		"CREATE FUNCTION app.complete_source_connection_check",
		"CREATE FUNCTION app.delete_source",
		"ALTER FUNCTION app.delete_source(uuid,uuid) OWNER TO workouts_security_owner",
		"GRANT EXECUTE ON FUNCTION app.delete_source(uuid,uuid) TO workouts_api",
		"DROP FUNCTION app.delete_source(uuid,uuid)",
		"CREATE OR REPLACE FUNCTION app.heartbeat_job",
		"source.generation = snapshot_generation",
		"finished := app.finish_job",
		"job.worker_id = claiming_worker",
		"job.lease_token = current_lease_token",
		"job.lease_expires_at >= transaction_timestamp()",
		"RAISE EXCEPTION 'job config snapshots are immutable'",
		"DELETE FROM app.job_config_snapshots",
		"OWNER TO workouts_security_owner",
		"GRANT INSERT (job_id,account_id,source_id,source_generation,config_envelope)",
		"GRANT SELECT (job_id,account_id,source_id,source_generation) ON app.job_config_snapshots TO workouts_api",
		"UPDATE app.schema_metadata SET schema_version = 3",
	} {
		if !sqlStrings.Contains(text, required) {
			t.Fatalf("source snapshot migration is missing %q", required)
		}
	}
	if sqlStrings.Contains(text, "GRANT SELECT ON app.job_config_snapshots TO workouts_worker") {
		t.Fatal("worker has an unfenced snapshot table read grant")
	}
	if sqlStrings.Contains(text, "GRANT EXECUTE ON FUNCTION app.delete_source(uuid,uuid) TO workouts_worker") ||
		sqlStrings.Contains(text, "GRANT EXECUTE ON FUNCTION app.delete_source(uuid,uuid) TO PUBLIC") {
		t.Fatal("source deletion is executable outside the API role")
	}
	for line := range sqlStrings.SplitSeq(text, "\n") {
		if sqlStrings.HasPrefix(sqlStrings.TrimSpace(line), "GRANT UPDATE (") && sqlStrings.Contains(line, "deleted_at") &&
			sqlStrings.Contains(line, "workouts_api") {
			t.Fatal("API retains direct source tombstone privilege")
		}
	}
	const safeSnapshotSelect = "GRANT SELECT (job_id,account_id,source_id,source_generation) ON app.job_config_snapshots TO workouts_api;"
	for line := range sqlStrings.SplitSeq(text, "\n") {
		if sqlStrings.Contains(line, "GRANT SELECT") && sqlStrings.Contains(line, "app.job_config_snapshots") &&
			sqlStrings.Contains(line, "TO workouts_api") && sqlStrings.TrimSpace(line) != safeSnapshotSelect {
			t.Fatalf("unsafe snapshot SELECT grant %q", line)
		}
	}
	if sqlStrings.Contains(text, "lower(display_name)") {
		t.Fatal("database still derives source display-name canonicalization")
	}
	for _, privilege := range []string{
		"GRANT INSERT (id,account_id,display_name,canonical_display_name,type",
		"GRANT UPDATE (display_name,canonical_display_name,auto_sync_enabled",
	} {
		if !sqlStrings.Contains(text, privilege) {
			t.Fatalf("source grant is missing canonical display-name privilege %q", privilege)
		}
	}
	compactText := compactSQL(text)
	apiUpdateStart := stdstrings.Index(compactText, compactSQL("GRANT UPDATE (display_name,canonical_display_name"))
	apiUpdateEnd := -1
	if apiUpdateStart >= 0 {
		if relative := stdstrings.Index(compactText[apiUpdateStart:], compactSQL("TO workouts_api;")); relative >= 0 {
			apiUpdateEnd = apiUpdateStart + relative
		}
	}
	if apiUpdateStart < 0 || apiUpdateEnd < 0 || stdstrings.Contains(compactText[apiUpdateStart:apiUpdateEnd], "deleted_at") {
		t.Fatal("API source update grant includes direct tombstone access")
	}
	readStart := sqlStrings.Index(text, "CREATE FUNCTION app.read_job_config_snapshot")
	if readStart < 0 {
		t.Fatal("could not locate fenced snapshot read function")
	}
	readEnd := sqlStrings.Index(text[readStart:], "-- +goose StatementEnd")
	if readEnd < 0 {
		t.Fatal("could not locate fenced snapshot read function")
	}
	if sqlStrings.Contains(text[readStart:readStart+readEnd], "app.sources") {
		t.Fatal("fenced read incorrectly depends on mutable source lifecycle state")
	}
	if !sqlStrings.Contains(text, "IF target_status = 'queued' THEN\n            DELETE FROM app.job_config_snapshots") {
		t.Fatal("queued cancellation does not delete its snapshot separately from running cancellation intent")
	}
	if sqlStrings.Count(text, "CREATE OR REPLACE FUNCTION app.heartbeat_job") != 2 {
		t.Fatal("migration does not replace heartbeat on upgrade and restore it on downgrade")
	}
	up := sqlStrings.Split(text, "-- +goose Down")[0]
	heartbeat := functionBody(t, up, "CREATE OR REPLACE FUNCTION app.heartbeat_job")
	if !sqlStrings.Contains(heartbeat, "lease_expires_at >= clock_timestamp()") {
		t.Fatal("migration 3 heartbeat does not reject an expired matching lease")
	}
	finish := functionBody(t, up, "CREATE OR REPLACE FUNCTION app.finish_job")
	if !sqlStrings.Contains(finish, "lease_expires_at >= clock_timestamp() FOR UPDATE") {
		t.Fatal("migration 3 direct finish does not lock an unexpired matching lease")
	}
	completion := functionBody(t, up, "CREATE FUNCTION app.complete_source_connection_check")
	sourceLock := sqlStrings.Index(completion, "FROM app.sources source")
	jobLock := sqlStrings.Index(completion, "FROM app.jobs job")
	if sourceLock < 0 || jobLock < 0 || sourceLock >= jobLock {
		t.Fatal("source completion does not acquire source then job locks")
	}
	for _, fence := range []string{"source.deleted_at", "source_generation_value = snapshot_generation", "job.cancel_requested_at", "job.lease_expires_at >= clock_timestamp()"} {
		if !sqlStrings.Contains(completion, fence) {
			t.Fatalf("source completion is missing fence %q", fence)
		}
	}
	deletion := functionBody(t, up, "CREATE FUNCTION app.delete_source")
	deletionSource := sqlStrings.Index(deletion, "FROM app.sources source")
	deletionParent := sqlStrings.Index(deletion, "PERFORM 1 FROM app.jobs parent")
	deletionChild := sqlStrings.Index(deletion, "PERFORM 1 FROM app.jobs job")
	deletionCancel := sqlStrings.Index(deletion, "PERFORM app.request_job_cancellation")
	deletionTombstone := sqlStrings.Index(deletion, "UPDATE app.sources source SET")
	if deletionSource < 0 || deletionParent < 0 || deletionChild < 0 || deletionCancel < 0 || deletionTombstone < 0 ||
		deletionSource >= deletionParent || deletionParent >= deletionChild || deletionChild >= deletionCancel || deletionCancel >= deletionTombstone {
		t.Fatal("source deletion does not lock source, parents, children before cancellation and tombstone")
	}
}

func functionBody(t *testing.T, migration, declaration string) string {
	t.Helper()
	start := sqlStrings.Index(migration, declaration)
	if start < 0 {
		t.Fatalf("could not locate %q", declaration)
	}
	end := sqlStrings.Index(migration[start:], "-- +goose StatementEnd")
	if end < 0 {
		// Semantic phases contain ordinary static function definitions, without
		// per-function Goose wrappers. Bound those by their own dollar quote.
		tail := migration[start:]
		quote := regexp.MustCompile(`(?i)\bAS\s+(\$[a-z0-9_]*\$)`).FindStringSubmatchIndex(tail)
		if quote != nil {
			tag := tail[quote[2]:quote[3]]
			if close := stdstrings.Index(tail[quote[1]:], tag); close >= 0 {
				end = quote[1] + close + len(tag) + 1
			}
		}
	}
	if end < 0 {
		t.Fatalf("could not locate end of %q", declaration)
	}
	return migration[start : start+end]
}

func TestAccountLifecycleMigrationContainsSecurityBoundaries(t *testing.T) {
	source, err := migrations.Files.ReadFile("002_account_lifecycle.sql")
	if err != nil {
		t.Fatal(err)
	}
	text := string(source)
	for _, required := range []string{
		`canonical_username text COLLATE "C" NOT NULL UNIQUE`,
		`canonical_email text COLLATE "C" NOT NULL UNIQUE`,
		"initialized_at timestamptz",
		"ALTER TABLE app.preferences FORCE ROW LEVEL SECURITY",
		"SET search_path = pg_catalog, app",
		"OWNER TO workouts_security_owner",
		"GRANT CREATE ON SCHEMA app TO workouts_security_owner",
		"REVOKE CREATE ON SCHEMA app FROM workouts_security_owner",
		"CREATE FUNCTION app.issue_password_reset",
		"CREATE FUNCTION app.complete_password_reset",
		"GRANT UPDATE (password_hash,full_name,updated_at)",
		"REVOKE ALL ON app.authentication_principals",
		"CONSTRAINT invitation_tokens_expiration_days_check",
		"expires_at-issued_at BETWEEN interval '24 hours' AND interval '720 hours'",
		"mod(extract(epoch FROM expires_at-issued_at),86400)=0",
		"CHECK (expires_at = issued_at + interval '30 minutes')",
	} {
		if !sqlStrings.Contains(text, required) {
			t.Fatalf("account lifecycle migration is missing %q", required)
		}
	}
	compactText := compactSQL(text)
	grant := stdstrings.Index(compactText, compactSQL("GRANT CREATE ON SCHEMA app TO workouts_security_owner"))
	owner := stdstrings.Index(compactText, compactSQL("ALTER FUNCTION app.consume_rate_limit(text,text,bytea) OWNER TO workouts_security_owner"))
	revoke := stdstrings.Index(compactText, compactSQL("REVOKE CREATE ON SCHEMA app FROM workouts_security_owner"))
	if grant < 0 || owner <= grant || revoke <= owner {
		t.Fatal("security-owner CREATE authority is not temporary around ownership transfer")
	}
	if sqlStrings.Contains(text, "GRANT SELECT, INSERT, UPDATE ON app.authentication_principals") {
		t.Fatal("API retains broad principal table privileges")
	}
}
