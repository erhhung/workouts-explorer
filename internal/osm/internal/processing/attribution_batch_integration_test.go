package processing

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestAttributionBatchResizePreservesOutputsAndUnalignedResume(t *testing.T) {
	raw := os.Getenv("OSM_ATTRIBUTION_TEST_URL")
	if raw == "" {
		t.Skip("isolated attribution database required")
	}
	if !strings.Contains(raw, "osm_catalog_test_attribution") {
		t.Fatal("refusing non-test database")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, raw)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	region := "geofabrik:attribution-" + uuid.NewString()[:8]
	exec(`INSERT INTO osm_catalog.regions(id,provider,provider_region_id,display_name,catalog_url,source_url,boundary)
        VALUES($1,'geofabrik',split_part($1,':',2),'Attribution sizing','https://fixture.invalid/catalog','https://fixture.invalid/source',ST_Multi(ST_MakeEnvelope(0,0,3,3,4326)))`, region)
	var snapshots []string
	for _, resized := range []bool{false, true} {
		var id int64
		if err := pool.QueryRow(ctx, `SELECT nextval(pg_get_serial_sequence('osm_catalog.generations','id'))`).Scan(&id); err != nil {
			t.Fatal(err)
		}
		schema := fmt.Sprintf("osm_build_%d", id)
		exec(`INSERT INTO osm_catalog.generations(id,region_id,state,schema_name,source_url,importer_version,derivation_version)
            OVERRIDING SYSTEM VALUE VALUES($1,$2,'evaluating',$3::name,'https://fixture.invalid/source',4,22)`, id, region, schema)
		exec("CREATE SCHEMA " + pgx.Identifier{schema}.Sanitize())
		exec("SET search_path=" + pgx.Identifier{schema}.Sanitize() + `,public;
            CREATE TABLE path_segments(segment_id uuid PRIMARY KEY,source_way_id bigint,source_way_version integer,
                start_node_index integer,end_node_index integer,boundary_piece integer,name text,normalized_name text,
                broad_class text,tags jsonb,geom geometry(LineString,4326),locality_relation_id bigint,length_m double precision);
            CREATE TABLE localities(relation_id bigint PRIMARY KEY,admin_level integer,name text,tags jsonb,geom geometry(MultiPolygon,4326));
            INSERT INTO localities VALUES(1,6,'County','{"workouts:locality_kind":"county"}',ST_Multi(ST_MakeEnvelope(0,0,3,3,4326))),
                (2,8,'City','{"workouts:locality_kind":"city"}',ST_Multi(ST_MakeEnvelope(0,0,3,3,4326)));
            CREATE TABLE park_areas(source_type text,source_id bigint,version integer,name text,normalized_name text,
                park_kind text,tags jsonb,type_priority integer,area_m2 double precision,geom geometry(MultiPolygon,4326));
            INSERT INTO park_areas VALUES('relation',10,1,'Native Park','native park','national_park','{"name:en":"English Park"}',1,100,ST_Multi(ST_MakeEnvelope(1,1,2,2,4326)));
            CREATE TABLE education_areas(source_type text,source_id bigint,version integer,name text,normalized_name text,
                education_kind text,tags jsonb,type_priority integer,area_m2 double precision,geom geometry(MultiPolygon,4326));
            INSERT INTO education_areas VALUES('way',20,1,'Native School','native school','school','{"name:en":"English School"}',1,100,ST_Multi(ST_MakeEnvelope(1,1,2,2,4326)));
            INSERT INTO path_segments SELECT lpad(i::text,32,'0')::uuid,CASE WHEN i<=3 THEN 7 ELSE i END,1,0,1,
                CASE WHEN i<=3 THEN i-1 ELSE 0 END,CASE WHEN i<=3 THEN 'Boundary path' END,
                CASE WHEN i<=3 THEN 'boundary path' END,'footway','{}',
                CASE WHEN i<=3 THEN ST_MakeLine(ST_Point(i*0.00001,0.1),ST_Point((i+1)*0.00001,0.1))::geometry(LineString,4326)
                     ELSE ST_MakeLine(ST_Point(1.1+i*0.00001,1.1),ST_Point(1.1+(i+1)*0.00001,1.1))::geometry(LineString,4326) END,
                CASE WHEN i=2 OR i>=4 THEN 2 ELSE 1 END,1 FROM generate_series(1,6) AS i;
            RESET search_path;`)
		generation := Generation{ID: id, RegionID: region, SchemaName: schema, ImporterVersion: 4}
		store := PostgreSQLUpdateStore{Pool: pool}
		pipeline := CommandPipeline{DatabaseURL: raw, Root: "../../../../osm"}
		scratch := t.TempDir()
		for order, stage := range []string{"attribute-parks-tags", "attribute-education", "attribute-slivers"} {
			fence, err := pipeline.StageFence(stage)
			if err != nil {
				t.Fatal(err)
			}
			if err := store.StartStage(ctx, id, stage, order+1, fence); err != nil {
				t.Fatal(err)
			}
			for iteration := 0; iteration < 32; iteration++ {
				size := 750000
				if stage == "attribute-slivers" {
					size = 500000
				}
				if resized {
					size = 2
					if iteration == 0 {
						size = 3
					}
				}
				before, err := store.StageCursor(ctx, id, stage)
				if err != nil {
					t.Fatal(err)
				}
				if stage == "attribute-slivers" && strings.Contains(string(before), `"apply"`) {
					size = 500000
				}
				if resized && iteration == 1 {
					foreign := store
					foreign.ControlJobID = uuid.NewString()
					if _, err := foreign.PlanAttributionBatch(ctx, generation, stage, size); err == nil {
						t.Fatal("foreign execution changed attribution policy")
					}
				}
				cursor, err := store.PlanAttributionBatch(ctx, generation, stage, size)
				if err != nil {
					t.Fatal(err)
				}
				if resized && iteration == 1 {
					var old, next struct {
						Last         string `json:"last_segment_id"`
						Index, Total int64
					}
					var fields map[string]json.RawMessage
					if err := json.Unmarshal(before, &old); err != nil {
						t.Fatal(err)
					}
					if err := json.Unmarshal(cursor, &next); err != nil {
						t.Fatal(err)
					}
					if err := json.Unmarshal(cursor, &fields); err != nil {
						t.Fatal(err)
					}
					var index, total int
					_ = json.Unmarshal(fields["batch_index"], &index)
					_ = json.Unmarshal(fields["batch_total"], &total)
					wantTotal := 4
					if stage == "attribute-slivers" {
						wantTotal = 2
					}
					if old.Last != next.Last || index != 2 || total != wantTotal {
						t.Fatalf("unaligned resume moved cursor or miscounted remaining work: %s -> %s", before, cursor)
					}
					var batches, rows int64
					if err := pool.QueryRow(ctx, `SELECT batch_count,rows_processed FROM osm_catalog.generation_stages WHERE generation_id=$1 AND stage=$2`, id, stage).Scan(&batches, &rows); err != nil || batches != 1 || rows != 3 {
						t.Fatal("retuning changed committed work", batches, rows, err)
					}
				}
				generation.BatchSize = size
				if _, err := pipeline.Run(ctx, stage, generation, "", filepath.Join(scratch, "filtered.pbf")); err != nil {
					t.Fatal(stage, err)
				}
				cursor, err = store.StageCursor(ctx, id, stage)
				if err != nil {
					t.Fatal(err)
				}
				index, total := repeatedBatchProgress(cursor)
				if index == 0 || total < index {
					t.Fatalf("progress exceeded its total: %s", cursor)
				}
				done, err := store.StageCompleted(ctx, id, stage)
				if err != nil {
					t.Fatal(err)
				}
				if done {
					break
				}
				if iteration == 31 {
					t.Fatal("attribution did not terminate")
				}
			}
			if matches, err := store.StageFenceMatches(ctx, id, stage, fence); err != nil || !matches {
				t.Fatal("semantic checkpoint fence changed", err)
			}
			if _, err := store.PlanAttributionBatch(ctx, generation, stage, 1); err == nil {
				t.Fatal("completed attribution phase was replanned")
			}
		}
		var snapshot string
		if err := pool.QueryRow(ctx, `SELECT md5(string_agg(to_jsonb(s)::text,'|' ORDER BY segment_id)) FROM `+pgx.Identifier{schema, "path_segments"}.Sanitize()+` s`).Scan(&snapshot); err != nil {
			t.Fatal(err)
		}
		snapshots = append(snapshots, snapshot)
		var corrected bool
		if err := pool.QueryRow(ctx, `SELECT locality_relation_id=1 FROM `+pgx.Identifier{schema, "path_segments"}.Sanitize()+` WHERE segment_id=lpad('2',32,'0')::uuid`).Scan(&corrected); err != nil || !corrected {
			t.Fatal("sliver was not absorbed", err)
		}
		var bilingual int
		if err := pool.QueryRow(ctx, `SELECT count(*) FROM `+pgx.Identifier{schema, "path_segments"}.Sanitize()+` WHERE tags->>'workouts:park_name_en'='English Park' AND tags->>'workouts:education_name_en'='English School'`).Scan(&bilingual); err != nil || bilingual != 3 {
			t.Fatal("bilingual attribution changed", bilingual, err)
		}
	}
	if snapshots[0] != snapshots[1] {
		t.Fatal("retuned/resumed output differs from canonical batches", snapshots)
	}
	t.Log("canonical versus 3-to-2 unaligned resume: identical geometry/tags/identities, correct totals, preserved committed cursors and fences")
}
