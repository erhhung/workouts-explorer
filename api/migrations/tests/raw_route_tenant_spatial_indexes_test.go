package migrations_test

import (
	"os"
	"regexp"
	"strings"
	"testing"
)

func TestRawRouteTenantSpatialIndexContract(t *testing.T) {
	source := tileLocalSQL(t)
	canonicalRequire(t, source,
		"CREATE INDEX raw_route_tile_chunks_account_geom_idx ON app.raw_route_tile_chunks USING gist(account_id public.gist_uuid_ops, geom)",
		"CREATE INDEX raw_route_lod_chunks_account_zoom_geom_idx ON app.raw_route_lod_chunks USING gist(account_id public.gist_uuid_ops, zoom_band public.gist_int4_ops, geom)",
		"CREATE INDEX raw_route_tile_chunks_geom_idx ON app.raw_route_tile_chunks USING gist(geom)",
		"CREATE INDEX raw_route_lod_chunks_geom_idx ON app.raw_route_lod_chunks USING gist(geom)")
	canonicalForbid(t, source, "DROP INDEX")
	if regexp.MustCompile(`(?m)^\s*(?:CREATE|DROP) EXTENSION\b`).MatchString(source) {
		t.Fatal("extension provisioning belongs to bootstrap, not migration 031")
	}
	// These indexes serve the existing exact and LOD branches without changing their SQL.
	body := coverageDisplayFunction(t, source, "raw_route_mvt")
	canonicalRequire(t, body,
		"WHERE z < 15 AND chunk.account_id = scope.account_id AND chunk.zoom_band = band AND chunk.geom && clip_bounds",
		"WHERE z >= 15 AND chunk.account_id = scope.account_id AND chunk.geom && clip_bounds")
}

func TestRawRouteTenantSpatialExtensionPrerequisite(t *testing.T) {
	source := tileLocalSQL(t)
	canonicalRequire(t, source, "FROM pg_extension",
		"extname = 'btree_gist' AND extnamespace = 'public'::regnamespace",
		"btree_gist must be installed in schema public before applying schema 31",
		"ERRCODE = '55000'", "HINT =", "database CREATE privilege, not superuser")
	if strings.Index(source, "FROM pg_extension") > strings.Index(source, "LOCK TABLE") {
		t.Fatal("missing extension must fail before locking producers or changing schema")
	}
}

func TestRawRouteTenantSpatialBootstrapPrerequisites(t *testing.T) {
	postgis := regexp.MustCompile(`(?m)^[\t ]*CREATE EXTENSION IF NOT EXISTS postgis;$`)
	btreeGist := regexp.MustCompile(`(?m)^[\t ]*CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;$`)
	for _, path := range []string{
		"scripts/postgresql-init.sql",
		"deploy/dev/postgres.yaml",
		"scripts/test-vcluster.sh",
	} {
		t.Run(path, func(t *testing.T) {
			source, err := os.ReadFile("../../../" + path)
			if err != nil {
				t.Fatal(err)
			}
			if !postgis.Match(source) || !btreeGist.Match(source) {
				t.Fatal("fresh application bootstrap must explicitly enable PostGIS and btree_gist in public")
			}
		})
	}
}

func TestRawRouteTenantSpatialMigrationFixturePrerequisites(t *testing.T) {
	for _, path := range []string{
		"canonical_history_integration_test.go",
		"coverage_origin_cleanup_integration_test.go",
		"deferred_account_generation_integration_test.go",
		"eligible_cohort_integration_test.go",
		"icloud_integration_test.go",
		"ingest_coverage_pipeline_integration_test.go",
		"ingest_coverage_pipeline_upgrade_integration_test.go",
		"legacy_coverage_bootstrap_integration_test.go",
		"tile_local_geometry_integration_test.go",
	} {
		t.Run(path, func(t *testing.T) {
			source, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			canonicalRequire(t, string(source), "CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public")
		})
	}
}
