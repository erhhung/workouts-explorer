package maps

import (
	"encoding/json"
	"reflect"
	"testing"

	"github.com/erhhung/workouts-explorer/internal/osm"
)

func TestDiagnosticResponseIncludesSnapshotTagsForChosenAndRejectedPortions(t *testing.T) {
	want := map[string]string{"footway": "sidewalk", "highway": "footway", "surface": "concrete:plates"}
	for _, class := range []string{"matched", "ambiguous", "rejected"} {
		result := DiagnosticResult{Evidence: []DiagnosticEvidence{{Class: class, Clipped: osm.MatcherClippedPortion{Tags: json.RawMessage(`{"surface":"concrete:plates","highway":"footway","footway":"sidewalk"}`)}}}}
		properties := DiagnosticResponse(result).Overlay.Features[0].Properties
		if properties.Tags == nil || !reflect.DeepEqual(*properties.Tags, want) {
			t.Fatalf("%s snapshot tags=%+v", class, properties.Tags)
		}
		result.Evidence[0].Clipped.Tags = nil
		if DiagnosticResponse(result).Overlay.Features[0].Properties.Tags != nil {
			t.Fatal("absent tags were invented")
		}
	}
}
