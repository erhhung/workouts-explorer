package processing

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func performancePool(t *testing.T) (context.Context, *pgxpool.Pool) {
	t.Helper()
	raw := os.Getenv("OSM_PERFORMANCE_TEST_URL")
	if raw == "" {
		t.Skip("disposable performance database required")
	}
	config, err := pgxpool.ParseConfig(raw)
	if err != nil || config.ConnConfig.Host != "127.0.0.1" || config.ConnConfig.Port != 15432 || !strings.HasPrefix(config.ConnConfig.Database, "osm_catalog_test_") {
		t.Fatal("refusing non-fixture database")
	}
	config.MaxConns = 1
	config.ConnConfig.RuntimeParams["work_mem"] = "4MB"
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Minute)
	t.Cleanup(cancel)
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return ctx, pool
}

func seedPerformanceCandidate(t *testing.T, ctx context.Context, pool *pgxpool.Pool, count int, region string) Generation {
	t.Helper()
	var id int64
	err := pool.QueryRow(ctx, `INSERT INTO osm_catalog.regions(id,provider,provider_region_id,display_name,catalog_url,source_url,boundary)
 VALUES($1,'fixture',split_part($1,':',2),'Performance','https://fixture.invalid/catalog','https://fixture.invalid/source',ST_Multi(ST_MakeEnvelope(-1,-1,1,1,4326))) ON CONFLICT(id) DO UPDATE SET display_name=excluded.display_name RETURNING 1`, region).Scan(new(int))
	if err != nil {
		t.Fatal(err)
	}
	if err = pool.QueryRow(ctx, `SELECT nextval(pg_get_serial_sequence('osm_catalog.generations','id'))`).Scan(&id); err != nil {
		t.Fatal(err)
	}
	schema := fmt.Sprintf("osm_build_%d", id)
	_, err = pool.Exec(ctx, `INSERT INTO osm_catalog.generations(id,region_id,state,schema_name,source_url,importer_version,derivation_version)
 OVERRIDING SYSTEM VALUE VALUES($1,$2,'evaluating',$3::name,'https://fixture.invalid/source',4,22)`, id, region, schema)
	if err != nil {
		t.Fatal(err)
	}
	_, err = pool.Exec(ctx, `CREATE SCHEMA `+pgx.Identifier{schema}.Sanitize()+`;SET search_path=`+pgx.Identifier{schema}.Sanitize()+`,public;
 CREATE TABLE path_segments(segment_id uuid PRIMARY KEY,source_way_id bigint NOT NULL,source_way_version integer NOT NULL,derivation_version integer NOT NULL,
 start_node_index integer NOT NULL,end_node_index integer NOT NULL,boundary_piece integer NOT NULL,start_graph_node_id uuid NOT NULL,end_graph_node_id uuid NOT NULL,
 name text,normalized_name text,highway text NOT NULL,broad_class text NOT NULL,tags jsonb NOT NULL,motor_forward_allowed boolean NOT NULL,motor_reverse_allowed boolean NOT NULL,
 geom geometry(LineString,4326) NOT NULL,locality_relation_id bigint,logical_path_id uuid NOT NULL,length_m float8 NOT NULL);
 INSERT INTO path_segments SELECT md5('segment-'||i)::uuid,i,1,22,0,1,1,md5('node-'||i)::uuid,md5('node-'||(i+1))::uuid,
 CASE WHEN (i/100)%2=0 THEN 'Street '||(i/100) END,CASE WHEN (i/100)%2=0 THEN 'street '||(i/100) END,'residential','road',jsonb_build_object('fixture',i),true,true,
 ST_MakeLine(ST_Point(i*.000001,0),ST_Point((i+1)*.000001,0)),1,md5('legacy-'||i)::uuid,1 FROM generate_series(1,`+fmt.Sprint(count)+`)i;
 CREATE TABLE attribution_identity_segments AS SELECT segment_id,source_way_id,start_graph_node_id,end_graph_node_id,name IS NULL AS unnamed,broad_class,false AS oneway,md5('group-'||(source_way_id/100))::uuid AS group_id FROM path_segments;
 ALTER TABLE attribution_identity_segments ADD PRIMARY KEY(segment_id);
 CREATE TABLE attribution_identity_edges AS SELECT a.group_id,a.end_graph_node_id AS connecting_node_id,a.segment_id AS left_segment_id,b.segment_id AS right_segment_id
 FROM attribution_identity_segments a JOIN attribution_identity_segments b ON b.source_way_id=a.source_way_id+1 AND b.group_id=a.group_id;
 ALTER TABLE attribution_identity_edges ADD PRIMARY KEY(group_id,connecting_node_id,left_segment_id,right_segment_id);
 CREATE TABLE attribution_identity_components AS SELECT group_id,segment_id,segment_id AS parent_segment_id,NULL::uuid AS merged_logical_path_id FROM attribution_identity_segments;
 ALTER TABLE attribution_identity_components ADD PRIMARY KEY(group_id,segment_id);
 CREATE INDEX attribution_identity_components_parent_idx ON attribution_identity_components(group_id,parent_segment_id);
 CREATE TABLE attribution_identity_component_overrides(group_id uuid,parent_segment_id uuid,scope_id text,replacement_name text,replacement_group_id uuid,replacement_parent_segment_id uuid,PRIMARY KEY(group_id,parent_segment_id,scope_id));
 ANALYZE path_segments;ANALYZE attribution_identity_segments;ANALYZE attribution_identity_edges;ANALYZE attribution_identity_components;RESET search_path;`)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		cleanup, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_, _ = pool.Exec(cleanup, "DROP SCHEMA IF EXISTS "+pgx.Identifier{schema}.Sanitize()+" CASCADE")
		_, _ = pool.Exec(cleanup, `DELETE FROM osm_catalog.generations WHERE id=$1`, id)
		_, _ = pool.Exec(cleanup, `DELETE FROM osm_catalog.regions WHERE id=$1`, region)
	})
	return Generation{ID: id, RegionID: region, SchemaName: schema, ImporterVersion: 4}
}

func runPerformanceStage(t *testing.T, ctx context.Context, pool *pgxpool.Pool, g Generation, stage, source string, size int) (time.Duration, int) {
	t.Helper()
	pattern := regexp.MustCompile(`(?i)((?:compress|discover|hook|assign)_batch_size|batch_size) constant integer := [0-9]+`)
	source = pattern.ReplaceAllString(source, `${1} constant integer := `+fmt.Sprint(size))
	source = strings.ReplaceAll(source, `:"OSM_BUILD_SCHEMA"`, pgx.Identifier{g.SchemaName}.Sanitize())
	source = strings.ReplaceAll(source, `:'OSM_BUILD_SCHEMA'`, "'"+g.SchemaName+"'")
	source = strings.ReplaceAll(source, `:'OSM_GENERATION_ID'`, fmt.Sprintf("'%d'", g.ID))
	source = strings.ReplaceAll(source, `:'OSM_REGION_ID'`, "'"+g.RegionID+"'")
	source = strings.ReplaceAll(source, `:'OSM_IMPORTER_VERSION'`, "'4'")
	source = strings.ReplaceAll(source, `:'OSM_DERIVATION_VERSION'`, "'22'")
	lines := strings.Split(source, "\n")
	for index, line := range lines {
		if strings.HasPrefix(strings.TrimSpace(line), `\`) {
			lines[index] = ""
		}
	}
	source = strings.Join(lines, "\n")
	store := PostgreSQLUpdateStore{Pool: pool}
	if err := store.StartStage(ctx, g.ID, stage, 1, strings.Repeat("a", 64)); err != nil {
		t.Fatal(err)
	}
	started := time.Now()
	for batch := 0; batch < 1000; batch++ {
		if _, err := pool.Exec(ctx, source); err != nil {
			t.Fatalf("%s batch%d: %v", stage, batch, err)
		}
		done, err := store.StageCompleted(ctx, g.ID, stage)
		if err != nil {
			t.Fatal(err)
		}
		if done {
			return time.Since(started), batch + 1
		}
		// A new connection must be able to continue the committed cursor.
		if batch == 1 {
			pool.Reset()
		}
	}
	t.Fatal("stage did not converge")
	return 0, 0
}

func TestFocusedIdentityPipelineMatchesPreviousAndResumes(t *testing.T) {
	ctx, pool := performancePool(t)
	count := 5000
	unitSize := 1000
	if os.Getenv("OSM_PERFORMANCE_BENCHMARK") == "1" {
		count = 50000
		unitSize = 5000
	}
	if requested := os.Getenv("OSM_PERFORMANCE_ROWS"); requested != "" {
		value, err := strconv.Atoi(requested)
		if err != nil || value < 1000 || value > 500000 {
			t.Fatal("invalid benchmark rows")
		}
		count = value
		unitSize = max(1000, count/10)
	}
	var expected, expectedSnapshot string
	region := "fixture:performance-" + uuid.NewString()[:8]
	for _, reference := range []bool{true, false} {
		if os.Getenv("OSM_PERFORMANCE_CURRENT_ONLY") == "1" && reference {
			continue
		}
		g := seedPerformanceCandidate(t, ctx, pool, count, region)
		var propagationTime, rewriteTime time.Duration
		var batches int
		for _, stage := range []string{"identity-propagate", "identity-rewrite"} {
			base := "../../../../osm/batches/"
			if reference {
				base = "../../testdata/performance_baseline"
			}
			data, err := os.ReadFile(filepath.Join(base, stage+"-batched.sql"))
			if err != nil {
				t.Fatal(err)
			}
			if !reference {
				data = append([]byte("SET work_mem='64MB'; SET maintenance_work_mem='256MB';\n"), data...)
			}
			duration, units := runPerformanceStage(t, ctx, pool, g, stage, string(data), unitSize)
			if stage == "identity-propagate" {
				propagationTime = duration
			} else {
				rewriteTime = duration
			}
			batches += units
		}
		var snapshot string
		err := pool.QueryRow(ctx, `SELECT md5(string_agg(md5(jsonb_build_array(segment_id,source_way_id,source_way_version,derivation_version,
	start_graph_node_id,end_graph_node_id,name,normalized_name,highway,broad_class,tags,logical_path_id,length_m,encode(ST_AsEWKB(geom),'hex'))::text),'' ORDER BY segment_id)) FROM `+pgx.Identifier{g.SchemaName, "path_segments"}.Sanitize()).Scan(&snapshot)
		if err != nil {
			t.Fatal(err)
		}
		// The region is part of named identity construction, so compare normalized
		// group membership below rather than the region-specific digest above.
		var membership string
		err = pool.QueryRow(ctx, `SELECT md5(jsonb_agg(value ORDER BY value::text)::text) FROM(SELECT jsonb_build_array(array_agg(source_way_id ORDER BY source_way_id),min(name),min(highway),sum(length_m),count(*)) value FROM `+pgx.Identifier{g.SchemaName, "path_segments"}.Sanitize()+` GROUP BY logical_path_id)q`).Scan(&membership)
		if err != nil {
			t.Fatal(err)
		}
		if reference {
			expected, expectedSnapshot = membership, snapshot
		} else if expected != "" && (membership != expected || snapshot != expectedSnapshot) {
			t.Fatalf("component/geometry/rewrite output changed: %s/%s != %s/%s", membership, snapshot, expected, expectedSnapshot)
		}
		var stats json.RawMessage
		if err = pool.QueryRow(ctx, "SELECT to_jsonb(s) FROM "+pgx.Identifier{g.SchemaName, "attribution_identity_stats"}.Sanitize()+" s").Scan(&stats); err != nil {
			t.Fatal(err)
		}
		t.Logf("reference=%t rows=%d propagation=%s rewrite=%s units=%d membership=%s geometrySnapshot=%s stats=%s", reference, count, propagationTime, rewriteTime, batches, membership, snapshot, stats)
	}
}
