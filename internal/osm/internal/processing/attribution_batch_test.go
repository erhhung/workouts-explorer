package processing

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

func TestAttributionBatchLimitsPreserveSemanticSQLAndFences(t *testing.T) {
	for stage, fence := range map[string]string{
		"attribute-parks-tags": "03578a045be46b3ab4f6abab5f4aa3f6ea3851e662e8357349cf9e1e9ecad0e0",
		"attribute-education":  "e7ecb23c6174de19a0f70df72ef5f695636f5cb2bee91765f78cf8f42c5d4f1d",
		"attribute-slivers":    "cd7289bfc958412fa69e4036175b7a9c50e9529cfae3c3e86622759fd9481068",
		"identity-proximity":   "82878ca17d6ab7c0deb8feb0f5d3c2eb8db7cb622275ca8fa0f39c88751981d2",
	} {
		t.Run(stage, func(t *testing.T) {
			pipeline := CommandPipeline{Root: "../../../../osm"}
			before, err := pipeline.StageFence(stage)
			if err != nil || before != fence {
				t.Fatalf("retained fence changed: %s %v", before, err)
			}
			source, err := os.ReadFile(filepath.Join(pipeline.Root, "batches", pipelineSQLFiles[stage]))
			if err != nil {
				t.Fatal(err)
			}
			const size = 123456
			rendered, err := attributionBatchSQL(stage, string(source), size)
			if err != nil {
				t.Fatal(err)
			}
			old := "750000"
			if stage == "attribute-slivers" || stage == "identity-proximity" {
				old = "500000"
			}
			if strings.ReplaceAll(rendered, strconv.Itoa(size), old) != string(source) {
				t.Fatal("rendering altered more than the operational batch literals")
			}
			if after, _ := pipeline.StageFence(stage); after != before {
				t.Fatal("runtime policy rewrote canonical SQL")
			}
			if _, err := attributionBatchSQL(stage, strings.ReplaceAll(string(source), old, "different"), size); err == nil {
				t.Fatal("unexpected batch template accepted")
			}
		})
	}
}

func TestAttributionPolicyOverridesRetainedSizesByPhase(t *testing.T) {
	for _, test := range []struct {
		stage, phase string
		old, want    int
	}{
		{"attribute-parks-tags", "", 750000, 250000},
		{"attribute-education", "", 750000, 200000},
		{"attribute-slivers", "", 500000, 250000},
		{"attribute-slivers", "discover", 500000, 250000},
		{"attribute-slivers", "apply", 250000, 500000},
		{"identity-proximity", "roads", 25000, 500000},
		{"identity-proximity", "candidates", 500000, 25000},
		{"identity-proximity", "edges", 25000, 500000},
	} {
		cursor, _ := json.Marshal(map[string]any{"phase": test.phase, "batch_size": test.old})
		if got := repeatedBatchSize(test.stage, cursor); got != test.want {
			t.Fatalf("%s/%s: %d, want %d", test.stage, test.phase, got, test.want)
		}
	}
}

func TestProximityRuntimeLimitOnlyChangesExecutionSize(t *testing.T) {
	pipeline := CommandPipeline{Root: "../../../../osm"}
	before, err := pipeline.StageFence("identity-proximity")
	if err != nil {
		t.Fatal(err)
	}
	source, err := os.ReadFile(filepath.Join(pipeline.Root, "batches", pipelineSQLFiles["identity-proximity"]))
	if err != nil {
		t.Fatal(err)
	}
	const declaration = "batch_size constant integer := 500000;"
	for _, size := range []int{1, 25000, 500000} {
		rendered, err := attributionBatchSQL("identity-proximity", string(source), size)
		if err != nil {
			t.Fatal(err)
		}
		if strings.Replace(rendered, "batch_size constant integer := "+strconv.Itoa(size)+";", declaration, 1) != string(source) {
			t.Fatal("proximity policy changed semantic SQL")
		}
	}
	for _, size := range []int{0, -1, 500001} {
		if _, err := attributionBatchSQL("identity-proximity", string(source), size); err == nil {
			t.Fatalf("invalid size accepted: %d", size)
		}
	}
	if _, err := attributionBatchSQL("identity-proximity", strings.Replace(string(source), declaration, "", 1), 25000); err == nil {
		t.Fatal("missing limit declaration accepted")
	}
	if _, err := attributionBatchSQL("identity-proximity", string(source)+declaration, 25000); err == nil {
		t.Fatal("duplicate limit declaration accepted")
	}
	if after, _ := pipeline.StageFence("identity-proximity"); after != before {
		t.Fatal("runtime limit changed the canonical fence")
	}
}

func TestAttributionBatchFileUsesScratchAndIsRemovedOnFailure(t *testing.T) {
	scratch := t.TempDir()
	var executed string
	pipeline := CommandPipeline{DatabaseURL: "postgresql://database/osm", Root: "../../../../osm", outputCommand: func(_ context.Context, _ []string, _ string, args ...string) (string, error) {
		for i, arg := range args {
			if arg == "--file" {
				executed = args[i+1]
			}
		}
		if filepath.Dir(executed) != scratch {
			t.Fatal("batch file not written in updater scratch")
		}
		contents, err := os.ReadFile(executed)
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(string(contents), "LIMIT 250000;") {
			t.Fatal("psql received the old batch size")
		}
		return "", errors.New("fixture failure")
	}}
	_, err := pipeline.Run(context.Background(), "attribute-parks-tags", Generation{ID: 42, SchemaName: "osm_build_42", BatchSize: 250000}, "", filepath.Join(scratch, "filtered.pbf"))
	if err == nil {
		t.Fatal("expected command failure")
	}
	if _, err := os.Stat(executed); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("private batch file retained after execution", err)
	}
}
