package processing

import (
	"context"
	"encoding/json"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

func TestPrevalidatedPromotionFencesDataDDLAndReportMutation(t *testing.T) {
	ctx, pool := performancePool(t)
	for _, kind := range []string{"clean", "data", "ddl", "report", "fence"} {
		t.Run(kind, func(t *testing.T) {
			g := seedPerformanceCandidate(t, ctx, pool, 20, "fixture:promotion-"+uuid.NewString()[:8])
			for _, stage := range []string{"identity-propagate", "identity-rewrite"} {
				data, err := os.ReadFile("../../../../osm/batches/" + stage + "-batched.sql")
				if err != nil {
					t.Fatal(err)
				}
				runPerformanceStage(t, ctx, pool, g, stage, string(data), 7)
			}
			_, err := pool.Exec(ctx, "SET search_path="+pgx.Identifier{g.SchemaName}.Sanitize()+`,public;
 CREATE TABLE ways(way_id bigint PRIMARY KEY,version integer NOT NULL,osm_timestamp text,tags jsonb NOT NULL,node_ids jsonb NOT NULL,geom geometry(LineString,4326) NOT NULL);
 INSERT INTO ways SELECT source_way_id,1,NULL,'{}',jsonb_build_array(source_way_id,source_way_id+1),geom FROM path_segments;
 CREATE TABLE localities(relation_id bigint PRIMARY KEY,relation_version integer NOT NULL,admin_level smallint,name text,normalized_name text,tags jsonb NOT NULL,geom geometry(MultiPolygon,4326) NOT NULL);
 INSERT INTO localities VALUES(1,1,8,'Fixture City','fixture city','{"workouts:locality_kind":"city"}',ST_Multi(ST_MakeEnvelope(-1,-1,1,1,4326)));
 CREATE TABLE park_areas(source_type text,source_id bigint,name text,park_kind text,area_m2 float8,geom geometry(MultiPolygon,4326));
 CREATE TABLE education_areas(source_type text,source_id bigint,name text,geom geometry(MultiPolygon,4326));
 CREATE TABLE attribution_scope_sliver_stats(absorbed_segments bigint,absorbed_length_m float8);
 INSERT INTO attribution_scope_sliver_stats VALUES(0,0);RESET search_path;`)
			if err != nil {
				t.Fatal(err)
			}
			prepare, err := os.ReadFile("../../../../osm/batches/prepare-partitions.sql")
			if err != nil {
				t.Fatal(err)
			}
			source := string(prepare)
			for from, to := range map[string]string{`:"OSM_BUILD_SCHEMA"`: pgx.Identifier{g.SchemaName}.Sanitize(), `:'OSM_BUILD_SCHEMA'`: "'" + g.SchemaName + "'", `:'OSM_REGION_ID'`: "'" + g.RegionID + "'", `:'OSM_GENERATION_ID'`: "'" + strings.TrimPrefix(g.SchemaName, "osm_build_") + "'"} {
				source = strings.ReplaceAll(source, from, to)
			}
			lines := strings.Split(source, "\n")
			for i, line := range lines {
				if strings.HasPrefix(strings.TrimSpace(line), `\`) {
					lines[i] = ""
				}
			}
			if _, err = pool.Exec(ctx, strings.Join(lines, "\n")); err != nil {
				t.Fatal(err)
			}
			validation, err := os.ReadFile("../../../../osm/batches/validate.sql")
			if err != nil {
				t.Fatal(err)
			}
			runPerformanceStage(t, ctx, pool, g, "validate", string(validation), 7)
			var report json.RawMessage
			if err = pool.QueryRow(ctx, "SELECT value FROM "+pgx.Identifier{g.SchemaName, "validation_metrics"}.Sanitize()+" WHERE metric='report'").Scan(&report); err != nil {
				t.Fatal(err)
			}
			if _, err = validateReport(report, g); err != nil {
				t.Fatal(err)
			}
			if _, err = pool.Exec(ctx, `UPDATE osm_catalog.generations SET state='validating',validation=$2 WHERE id=$1`, g.ID, report); err != nil {
				t.Fatal(err)
			}
			switch kind {
			case "data":
				_, err = pool.Exec(ctx, "UPDATE "+pgx.Identifier{g.SchemaName, "path_segments_g" + strings.TrimPrefix(g.SchemaName, "osm_build_")}.Sanitize()+" SET name='changed after validation'")
			case "ddl":
				_, err = pool.Exec(ctx, "ALTER TABLE "+pgx.Identifier{g.SchemaName, "logical_paths"}.Sanitize()+" ADD COLUMN changed_after_validation integer")
			case "report":
				report = []byte(strings.Replace(string(report), `"promotionProofVersion": 1`, `"promotionProofVersion": 2`, 1))
			case "fence":
				_, err = pool.Exec(ctx, `UPDATE osm_catalog.generation_stages SET fence=repeat('b',64) WHERE generation_id=$1 AND stage='validate'`, g.ID)
			}
			if err != nil {
				t.Fatal(err)
			}
			tx, err := pool.Begin(ctx)
			if err != nil {
				t.Fatal(err)
			}
			defer tx.Rollback(context.Background())
			started := time.Now()
			_, err = tx.Exec(ctx, `SELECT osm_catalog.promote_prevalidated_generation($1,$2,$3::name,$4::jsonb)`, g.RegionID, g.ID, g.SchemaName, report)
			if kind == "clean" {
				if err != nil {
					t.Fatal(err)
				}
				var active bool
				if err = tx.QueryRow(ctx, `SELECT state='active' AND promotion_number=1 FROM osm_catalog.generations WHERE id=$1`, g.ID).Scan(&active); err != nil || !active {
					t.Fatalf("promotion metadata: %v", err)
				}
				t.Logf("atomic sealed promotion took %s", time.Since(started))
			} else if err == nil {
				t.Fatalf("%s mutation bypassed sealed promotion", kind)
			}
		})
	}
}
