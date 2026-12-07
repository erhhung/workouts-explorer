package processing

import (
	"encoding/json"
	"fmt"
	"path/filepath"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
)

func TestProximityCandidateResizePreservesWinnersAndResume(t *testing.T) {
	ctx, pool := performancePool(t)
	pipeline := CommandPipeline{DatabaseURL: pool.Config().ConnString(), Root: "../../../../osm"}
	store := PostgreSQLUpdateStore{Pool: pool}
	var expectedWinners, expectedEdges string
	for _, resized := range []bool{false, true} {
		g := seedPerformanceCandidate(t, ctx, pool, 11, "fixture:proximity-resize")
		schema := pgx.Identifier{g.SchemaName}.Sanitize()
		_, err := pool.Exec(ctx, `SET search_path=`+schema+`,public;
		TRUNCATE attribution_identity_segments,path_segments;
		DROP TABLE attribution_identity_edges;
		CREATE TABLE attribution_identity_edges(group_id uuid,connecting_node_id uuid,left_segment_id uuid,right_segment_id uuid,
		left_way_id bigint,right_way_id bigint,unnamed boolean,left_broad_class text,right_broad_class text,
		PRIMARY KEY(group_id,connecting_node_id,left_segment_id,right_segment_id));
		WITH input(id,way,y,oneway)AS(VALUES(1,100,37.00000,false),(2,200,37.00008,false),(3,300,37.00030,true),
		(4,100,37.00040,false),(5,400,37.00055,true),(6,200,37.00041,false),(7,100,37.00040,false),
		(8,600,37.00008,false),(9,700,37.00008,false),(10,800,37.00008,false),(11,500,37.00055,false))
		INSERT INTO path_segments SELECT lpad(id::text,32,'0')::uuid,way,1,22,0,1,1,md5('start-'||id)::uuid,md5('end-'||id)::uuid,
		CASE WHEN id<>10 THEN 'Fixture Road'END,CASE WHEN id<>10 THEN 'fixture road'END,
		CASE WHEN id=9 THEN 'footway'ELSE'residential'END,CASE WHEN id=9 THEN'footway'ELSE'road'END,'{}',true,NOT oneway,
		ST_MakeLine(ST_Point(-122,y),ST_Point(-121.9999,y)),1,md5('path-'||id)::uuid,1 FROM input;
		INSERT INTO attribution_identity_segments SELECT segment_id,source_way_id,start_graph_node_id,end_graph_node_id,name IS NULL,
		broad_class,NOT motor_reverse_allowed,md5(CASE WHEN source_way_id=600 THEN'other-group'ELSE'fixture-group'END)::uuid FROM path_segments;
		RESET search_path;`)
		if err != nil {
			t.Fatal(err)
		}
		fence, err := pipeline.StageFence("identity-proximity")
		if err != nil {
			t.Fatal(err)
		}
		if err := store.StartStage(ctx, g.ID, "identity-proximity", 1, fence); err != nil {
			t.Fatal(err)
		}
		resumed, captured := false, false
		for unit := 0; unit < 64; unit++ {
			before, err := store.StageCursor(ctx, g.ID, "identity-proximity")
			if err != nil {
				t.Fatal(err)
			}
			var cursor struct {
				Phase string `json:"phase"`
				Last  string `json:"last_id"`
				Index int    `json:"batch_index"`
			}
			if err := json.Unmarshal(before, &cursor); err != nil {
				t.Fatal(err)
			}
			size := 500000
			if resized && cursor.Phase == "candidates" {
				size = 3
				if cursor.Last != "" {
					size = 2
				}
			}
			var committed, processed int64
			if err := pool.QueryRow(ctx, `SELECT batch_count,rows_processed FROM osm_catalog.generation_stages WHERE generation_id=$1 AND stage='identity-proximity'`, g.ID).Scan(&committed, &processed); err != nil {
				t.Fatal(err)
			}
			if resized && cursor.Phase == "candidates" && cursor.Last != "" && !resumed {
				pool.Reset()
				foreign := store
				foreign.ControlJobID = "11111111-1111-4111-8111-111111111111"
				if _, err := foreign.PlanAttributionBatch(ctx, g, "identity-proximity", size); err == nil {
					t.Fatal("foreign execution replanned proximity")
				}
				resumed = true
			}
			planned, err := store.PlanAttributionBatch(ctx, g, "identity-proximity", size)
			if err != nil {
				t.Fatal(err)
			}
			var next struct {
				Last  string `json:"last_id"`
				Index int    `json:"batch_index"`
				Total int    `json:"batch_total"`
			}
			if err := json.Unmarshal(planned, &next); err != nil {
				t.Fatal(err)
			}
			if next.Last != cursor.Last || cursor.Index > 0 && next.Index != cursor.Index {
				t.Fatalf("replan moved the committed cursor: %s -> %s", before, planned)
			}
			if resized && cursor.Phase == "candidates" && cursor.Last == "00000000-0000-0000-0000-000000000003" && (next.Index != 2 || next.Total != 5) {
				t.Fatalf("unaligned 3-to-2 resume has wrong remaining count: %s", planned)
			}
			if cursor.Phase == "edges" && !captured {
				var snapshot, pair string
				if err := pool.QueryRow(ctx, `SELECT md5(string_agg(to_jsonb(w)::text,'|'ORDER BY winner_id)) FROM `+schema+`.attribution_identity_proximity_winners w`).Scan(&snapshot); err != nil {
					t.Fatal(err)
				}
				if err := pool.QueryRow(ctx, `SELECT left_segment_id::text||'/'||right_segment_id::text FROM `+schema+`.attribution_identity_proximity_winners WHERE left_source_way_id=100 AND right_source_way_id=200`).Scan(&pair); err != nil || pair != "00000000-0000-0000-0000-000000000004/00000000-0000-0000-0000-000000000006" {
					t.Fatalf("cross-batch closest/tie winner changed: %s %v", pair, err)
				}
				if !resized {
					expectedWinners = snapshot
				} else if snapshot != expectedWinners {
					t.Fatal("resized winner rows differ")
				}
				captured = true
			}
			g.BatchSize = size
			if _, err := pipeline.Run(ctx, "identity-proximity", g, "", filepath.Join(t.TempDir(), "filtered.pbf")); err != nil {
				t.Fatal(err)
			}
			var afterBatches, afterRows int64
			if err := pool.QueryRow(ctx, `SELECT batch_count,rows_processed FROM osm_catalog.generation_stages WHERE generation_id=$1 AND stage='identity-proximity'`, g.ID).Scan(&afterBatches, &afterRows); err != nil || afterBatches != committed+1 || afterRows < processed || afterRows-processed > int64(size) {
				t.Fatalf("batch exceeded limit or corrupted committed progress: %d/%d -> %d/%d size=%d error=%v", committed, processed, afterBatches, afterRows, size, err)
			}
			done, err := store.StageCompleted(ctx, g.ID, "identity-proximity")
			if err != nil {
				t.Fatal(err)
			}
			if done {
				break
			}
			if unit == 63 {
				t.Fatal("proximity stage did not finish")
			}
		}
		if !captured || resized && !resumed {
			t.Fatal("missing candidates/unaligned resume coverage")
		}
		var snapshot string
		if err := pool.QueryRow(ctx, `SELECT md5(string_agg(to_jsonb(e)::text,'|'ORDER BY connecting_node_id)) FROM `+schema+`.attribution_identity_edges e`).Scan(&snapshot); err != nil {
			t.Fatal(err)
		}
		if !resized {
			expectedEdges = snapshot
		} else if snapshot != expectedEdges {
			t.Fatal("resized edge rows differ")
		}
		if matches, err := store.StageFenceMatches(ctx, g.ID, "identity-proximity", fence); err != nil || !matches {
			t.Fatal("semantic fence changed", err)
		}
		if _, err := store.PlanAttributionBatch(ctx, g, "identity-proximity", 1); err == nil {
			t.Fatal("completed proximity was replanned")
		}
	}
	t.Log("canonical 500000 and unaligned 3-to-2 candidates: identical winners/edges, stable checkpoints, preserved fences")
}

func TestProximityConfiguredCandidatesBoundAt25000(t *testing.T) {
	ctx, pool := performancePool(t)
	g := seedPerformanceCandidate(t, ctx, pool, 25001, "fixture:proximity-bound")
	schema := pgx.Identifier{g.SchemaName}.Sanitize()
	if _, err := pool.Exec(ctx, fmt.Sprintf(`SET search_path=%s,public;
	UPDATE attribution_identity_segments SET unnamed=false,broad_class='road',group_id=segment_id;
	DROP TABLE attribution_identity_edges;
	CREATE TABLE attribution_identity_edges(group_id uuid,connecting_node_id uuid,left_segment_id uuid,right_segment_id uuid,
	left_way_id bigint,right_way_id bigint,unnamed boolean,left_broad_class text,right_broad_class text,
	PRIMARY KEY(group_id,connecting_node_id,left_segment_id,right_segment_id));RESET search_path;`, schema)); err != nil {
		t.Fatal(err)
	}
	store := PostgreSQLUpdateStore{Pool: pool}
	pipeline := CommandPipeline{DatabaseURL: pool.Config().ConnString(), Root: "../../../../osm"}
	fence, err := pipeline.StageFence("identity-proximity")
	if err != nil {
		t.Fatal(err)
	}
	if err := store.StartStage(ctx, g.ID, "identity-proximity", 1, fence); err != nil {
		t.Fatal(err)
	}
	var candidates []int64
	for unit := 0; unit < 16; unit++ {
		cursor, err := store.StageCursor(ctx, g.ID, "identity-proximity")
		if err != nil {
			t.Fatal(err)
		}
		var phase struct {
			Phase string `json:"phase"`
		}
		if err := json.Unmarshal(cursor, &phase); err != nil {
			t.Fatal(err)
		}
		size := repeatedBatchSize("identity-proximity", cursor)
		if _, err := store.PlanAttributionBatch(ctx, g, "identity-proximity", size); err != nil {
			t.Fatal(err)
		}
		var before, after int64
		if err := pool.QueryRow(ctx, `SELECT rows_processed FROM osm_catalog.generation_stages WHERE generation_id=$1 AND stage='identity-proximity'`, g.ID).Scan(&before); err != nil {
			t.Fatal(err)
		}
		g.BatchSize = size
		if _, err := pipeline.Run(ctx, "identity-proximity", g, "", filepath.Join(t.TempDir(), "filtered.pbf")); err != nil {
			t.Fatal(err)
		}
		if err := pool.QueryRow(ctx, `SELECT rows_processed FROM osm_catalog.generation_stages WHERE generation_id=$1 AND stage='identity-proximity'`, g.ID).Scan(&after); err != nil {
			t.Fatal(err)
		}
		if phase.Phase == "candidates" {
			if size != 25000 {
				t.Fatal("wrong candidates policy", size)
			}
			candidates = append(candidates, after-before)
		}
		done, err := store.StageCompleted(ctx, g.ID, "identity-proximity")
		if err != nil {
			t.Fatal(err)
		}
		if done {
			break
		}
		if unit == 15 {
			t.Fatal("configured stage did not finish")
		}
	}
	if fmt.Sprint(candidates) != "[25000 1 0]" {
		t.Fatal("candidate batches not bounded including terminal pass", candidates)
	}
	if !strings.Contains(fence, "82878ca17d6ab7c0") {
		t.Fatal("retained proximity fence changed", fence)
	}
}
