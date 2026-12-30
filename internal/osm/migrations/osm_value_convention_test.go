package migrations_test

import (
	"os"
	"strings"
	"testing"
)

func TestOSMParkKindsUseSnakeCaseAcrossBoundaries(t *testing.T) {
	for _, name := range []string{
		"../../../osm/batches/postprocess.sql",
		"../../../osm/batches/attribute-parks-batched.sql",
		"../../../osm/batches/validate.sql",
		"../../../api/migrations/sql/018_park_attribution.sql",
	} {
		data, err := os.ReadFile(name)
		if err != nil {
			t.Fatal(err)
		}
		for _, value := range []string{"local-park", "nature-reserve", "protected-area", "state-park", "national-park"} {
			if strings.Contains(string(data), "'"+value+"'") {
				t.Errorf("%s uses non-OSM park classification %q", name, value)
			}
		}
	}
	data, err := os.ReadFile("../../../osm/batches/attribute-parks-batched.sql")
	if err != nil {
		t.Fatal(err)
	}
	for _, seed := range []string{"workouts-explorer/osm-state-park/v1:", "workouts-explorer/osm-national-park/v1:"} {
		if !strings.Contains(string(data), seed) {
			t.Errorf("stable identity seed changed: %s", seed)
		}
	}
}
