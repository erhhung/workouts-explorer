package processing

import (
	"context"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func TestResidentialImporterKeepsLegacyStageInventoryAndFences(t *testing.T) {
	legacy := Generation{ImporterVersion: LegacyImporterVersion}
	current := Generation{ImporterVersion: ImporterVersion}
	if got := generationPipelineStages(legacy); !reflect.DeepEqual(got, pipelineStages) {
		t.Fatalf("legacy stage order changed: %v", got)
	}
	stages := generationPipelineStages(current)
	if len(stages) != len(pipelineStages)+1 || stages[4] != "residential-context" || stages[3] != "postprocess" || stages[5] != "derive" {
		t.Fatalf("residential stage is not between postprocess and derivation: %v", stages)
	}
	pipeline := CommandPipeline{Root: filepath.Join("../../../../osm")}
	for _, stage := range pipelineStages {
		before, err := pipeline.StageFence(stage)
		if err != nil {
			t.Fatal(err)
		}
		after, err := pipeline.StageFenceForGeneration(stage, legacy)
		if err != nil || after != before {
			t.Fatalf("legacy fence changed for %s: %v", stage, err)
		}
	}
	for _, stage := range []string{"tags-filter", "osm2pgsql"} {
		before, _ := pipeline.StageFenceForGeneration(stage, legacy)
		after, err := pipeline.StageFenceForGeneration(stage, current)
		if err != nil || after == before {
			t.Fatalf("importer-v4 source contract not fenced for %s: %v", stage, err)
		}
		want := map[string]string{"tags-filter": "97459fc35b1f19e3453e60233b886050e60a0fc00ecf86da2e8162d953a8d040", "osm2pgsql": "c80c0f508290ec393a83770411073b5765d1399070c5d7c2e6aff112eb04f2b1"}[stage]
		if after != want {
			t.Errorf("physical import tuning changed the retained v4 extraction fence for %s", stage)
		}
	}
	legacyFence, _ := pipeline.StageFenceForGeneration("identity-label-overrides", legacy)
	currentFence, err := pipeline.StageFenceForGeneration("identity-label-overrides", current)
	if err != nil || legacyFence == currentFence || pipelineSQLFile("identity-label-overrides", legacy) != "identity-label-overrides-batched.sql" || pipelineSQLFile("identity-label-overrides", current) != "identity-label-overrides-sequential-batched.sql" {
		t.Fatalf("generation-specific label access plans are not fenced: %v", err)
	}
	if task := logicalTask("residential-context", "frontage"); task.Order != 6 || !task.Repeated || len(UpdateTasks) != 58 {
		t.Fatalf("context processing changed the historical public task identities: %+v", task)
	}
}

func TestResidentialImporterUsesGenerationSpecificFilterAndStyle(t *testing.T) {
	for _, version := range []int{LegacyImporterVersion, ImporterVersion} {
		var commands []string
		pipeline := CommandPipeline{Root: "/app/osm", DatabaseURL: "postgresql://writer@fixture/osm",
			outputCommand: func(_ context.Context, environment []string, name string, args ...string) (string, error) {
				commands = append(commands, name+" "+strings.Join(args, " ")+" "+strings.Join(environment, " "))
				return "", nil
			},
		}
		generation := Generation{ID: 1, SchemaName: "osm_build_1", ImporterVersion: version}
		for _, stage := range []string{"tags-filter", "osm2pgsql", "identity-label-overrides"} {
			if _, err := pipeline.Run(context.Background(), stage, generation, "source.pbf", "filtered.pbf"); err != nil {
				t.Fatal(err)
			}
		}
		joined := strings.Join(commands, "\n")
		if strings.Contains(joined, "--remove-tags") != (version >= 4) {
			t.Errorf("importer %d selected the wrong referenced-tag policy", version)
		}
		for _, fragment := range []string{"w/building", "r/building", "n/addr:housenumber", "w/landuse=residential", "import-residential-storage.lua"} {
			if strings.Contains(joined, fragment) != (version >= 4) {
				t.Errorf("importer %d has incorrect source selection for %s", version, fragment)
			}
		}
		if strings.Contains(joined, "identity-label-overrides-sequential-batched.sql") != (version >= 4) {
			t.Errorf("importer %d selected the wrong identity-label SQL", version)
		}
	}
}

func TestResidentialImportMemoryDefaultsRetainOperatorOptions(t *testing.T) {
	t.Setenv("PGOPTIONS", "")
	for _, options := range []string{"", "-c work_mem=16MB -c statement_timeout=0 -c maintenance_work_mem=128MB"} {
		var environment []string
		pipeline := CommandPipeline{Root: "/app/osm", DatabaseURL: "postgresql://writer@fixture/osm", outputCommand: func(_ context.Context, env []string, _ string, _ ...string) (string, error) {
			environment = env
			return "", nil
		}}
		if options != "" {
			pipeline.DatabaseURL += "?options=-c%20work_mem%3D16MB%20-c%20statement_timeout%3D0%20-c%20maintenance_work_mem%3D128MB"
		}
		if _, err := pipeline.Run(context.Background(), "osm2pgsql", Generation{ID: 1, SchemaName: "osm_build_1", ImporterVersion: 4}, "source.pbf", "filtered.pbf"); err != nil {
			t.Fatal(err)
		}
		found := false
		for _, entry := range environment {
			if strings.HasPrefix(entry, "PGOPTIONS=") {
				found = true
				if !strings.HasPrefix(entry, "PGOPTIONS=-c work_mem=64MB -c maintenance_work_mem=256MB") || options != "" && !strings.HasSuffix(entry, options) {
					t.Fatalf("operator precedence lost: %s", entry)
				}
			}
		}
		if !found {
			t.Fatal("missing bounded import defaults")
		}
	}
}

func TestResidentialImportMemoryDefaultsRetainInheritedOptions(t *testing.T) {
	t.Setenv("PGOPTIONS", "-c work_mem=8MB -c lock_timeout=3000")
	environment := residentialImportEnvironment([]string{"PGDATABASE=fixture"})
	if got := environment[len(environment)-1]; got != "PGOPTIONS=-c work_mem=64MB -c maintenance_work_mem=256MB -c work_mem=8MB -c lock_timeout=3000" {
		t.Fatalf("inherited options lost: %s", got)
	}
}
