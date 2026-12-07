package coverage

import (
	"context"
	"encoding/json"
	"math"
	"testing"

	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/google/uuid"
)

func roadsideCandidates(offset float64) (osm.MatcherCandidate, osm.MatcherCandidate) {
	heading, reverse := 90.0, 270.0
	metersPerDegree := earthRadiusMeters * math.Pi / 180
	road := osm.MatcherCandidate{
		SegmentID: uuid.New(), RegionID: "fixture", GenerationID: 1, SourceWayID: 1,
		Highway: "residential", Tags: json.RawMessage(`{"name":"Example Drive","lanes":"2","sidewalk:both":"separate"}`),
		LengthMeters: 100, DistanceMeters: offset, ProjectedLongitude: .0005, TangentDegrees: &heading,
	}
	path := osm.MatcherCandidate{
		SegmentID: uuid.New(), RegionID: "fixture", GenerationID: 1, SourceWayID: 2,
		Highway: "footway", Tags: json.RawMessage(`{"highway":"footway"}`),
		LengthMeters: 100, DistanceMeters: .1, ProjectedLongitude: .0005,
		ProjectedLatitude: offset / metersPerDegree, TangentDegrees: &reverse,
	}
	return road, path
}

func TestRoadsideFootwaysBeyondFiveMetersPreferTheRoad(t *testing.T) {
	for _, mode := range []MovementMode{MovementFoot, MovementBicycle} {
		for _, distance := range []float64{5.8, 6.8, 7.0, 9.7, 7.1} {
			road, path := roadsideCandidates(distance)
			got, support, suppressed := attributionCandidates(mode, experimentalPathPolicy(mode), []osm.MatcherCandidate{path, road}, DefaultRoadGeometryRules())
			if len(got) != 1 || got[0].SegmentID != road.SegmentID || suppressed != 1 || support[roadSupportKey(road)] != path.DistanceMeters {
				t.Fatalf("mode=%s offset=%.1f candidates=%+v support=%v suppressed=%d", mode, distance, got, support, suppressed)
			}
			for _, version := range []PathPolicyVersion{ExperimentalPathPolicyV82, ExperimentalPathPolicyV83, ExperimentalPathPolicyV84} {
				legacy, _, count := attributionCandidates(mode, pathPolicyForVersion(mode, version), []osm.MatcherCandidate{path, road}, DefaultRoadGeometryRules())
				if len(legacy) != 2 || count != 0 {
					t.Fatalf("legacy policy %s changed", version)
				}
			}
		}
	}
}

func TestRoadsideInferenceProtectsIndependentPathsAndMissingEvidence(t *testing.T) {
	for _, test := range []struct {
		name string
		edit func(*osm.MatcherCandidate, *osm.MatcherCandidate)
	}{
		{"named trail", func(_, p *osm.MatcherCandidate) { p.Tags = json.RawMessage(`{"name":"Creek Trail"}`) }},
		{"metadata name", func(_, p *osm.MatcherCandidate) { name := "Creek Trail"; p.Name = &name }},
		{"park path", func(_, p *osm.MatcherCandidate) { p.Tags = json.RawMessage(`{"workouts:park_id":"fixture-park"}`) }},
		{"private path", func(_, p *osm.MatcherCandidate) { p.Tags = json.RawMessage(`{"access":"private"}`) }},
		{"trail designation", func(_, p *osm.MatcherCandidate) { p.Tags = json.RawMessage(`{"designation":"public_footpath"}`) }},
		{"hiking route", func(_, p *osm.MatcherCandidate) { p.Tags = json.RawMessage(`{"route":"hiking"}`) }},
		{"gravel trail", func(_, p *osm.MatcherCandidate) { p.Tags = json.RawMessage(`{"surface":"gravel"}`) }},
		{"cycle facility", func(_, p *osm.MatcherCandidate) { p.Tags = json.RawMessage(`{"bicycle":"designated"}`) }},
		{"cycleway", func(_, p *osm.MatcherCandidate) { p.Highway = "cycleway" }},
		{"generic path", func(_, p *osm.MatcherCandidate) { p.Highway = "path" }},
		{"bridge", func(_, p *osm.MatcherCandidate) { p.Tags = json.RawMessage(`{"bridge":"yes"}`) }},
		{"tunnel", func(_, p *osm.MatcherCandidate) { p.Tags = json.RawMessage(`{"tunnel":"yes"}`) }},
		{"different level", func(_, p *osm.MatcherCandidate) { p.Tags = json.RawMessage(`{"layer":"1"}`) }},
		{"road on bridge", func(r, _ *osm.MatcherCandidate) {
			r.Tags = json.RawMessage(`{"sidewalk:both":"separate","bridge":"yes"}`)
		}},
		{"perpendicular", func(_, p *osm.MatcherCandidate) { angle := 0.0; p.TangentDegrees = &angle }},
		{"unknown tangent", func(_, p *osm.MatcherCandidate) { p.TangentDegrees = nil }},
		{"beyond corridor", func(_, p *osm.MatcherCandidate) { p.ProjectedLatitude *= 2 }},
		{"beyond road end", func(_, p *osm.MatcherCandidate) { p.ProjectedLongitude += .0001 }},
		{"different observation", func(_, p *osm.MatcherCandidate) { p.ObservationIndex = 1 }},
		{"different region", func(_, p *osm.MatcherCandidate) { p.RegionID = "elsewhere" }},
		{"different generation", func(_, p *osm.MatcherCandidate) { p.GenerationID = 2 }},
		{"no road sidewalk context", func(r, _ *osm.MatcherCandidate) { r.Tags = json.RawMessage(`{"lanes":"2"}`) }},
		{"sidewalk on opposite side", func(r, _ *osm.MatcherCandidate) {
			r.Tags = json.RawMessage(`{"sidewalk:left":"no","sidewalk:right":"separate"}`)
		}},
	} {
		t.Run(test.name, func(t *testing.T) {
			road, path := roadsideCandidates(7)
			test.edit(&road, &path)
			got, _, suppressed := attributionCandidates(MovementFoot, experimentalPathPolicy(MovementFoot), []osm.MatcherCandidate{path, road}, DefaultRoadGeometryRules())
			if len(got) != 2 || suppressed != 0 {
				t.Fatalf("independent or uncertain path suppressed: candidates=%+v count=%d", got, suppressed)
			}
		})
	}
}

func TestRoadsideCorridorUsesWidthAndKnownParkingRatherThanGPSDrift(t *testing.T) {
	for _, test := range []struct {
		tags string
		want float64
	}{
		{`{"name":"Wide Road","lanes":"2"}`, 10.1},
		{`{"name":"Narrow Road","lanes":"2","parking:both":"no"}`, 8},
		{`{"name":"Tagged Road","width":"14"}`, 12},
		{`{"name":"Tagged Road","lanes":"2","parking:both":"parallel"}`, 10.1},
		{`{"name":"Tagged Road","width":"40"}`, 20},
	} {
		for _, drift := range []float64{0, 10} {
			geometry := DefaultRoadGeometryRules()
			geometry.DirectionalDriftMeters = drift
			got := roadsideCorridorMeters("residential", decodeTags([]byte(test.tags)), geometry)
			if math.Abs(got-test.want) > 1e-9 {
				t.Fatalf("tags=%s drift=%f corridor=%f want=%f", test.tags, drift, got, test.want)
			}
		}
	}
}

func TestRoadsideClassificationDoesNotBecomeOrdinaryGraphCoverage(t *testing.T) {
	road, path := roadsideCandidates(7)
	classified := make(map[uuid.UUID]bool)
	_, _, _, err := attributionCandidatesContext(context.Background(), MovementFoot, experimentalPathPolicy(MovementFoot), []osm.MatcherCandidate{path, road}, DefaultRoadGeometryRules(), classified)
	if err != nil || !classified[path.SegmentID] {
		t.Fatalf("missing classification: %v %v", classified, err)
	}
	physical := physicalFromCandidate(path)
	physical.policy = experimentalPathPolicy(MovementFoot)
	physical.transitionOnly, physical.accessoryConnector = true, true
	segment := physical.directed(GeographicObservation{}, true)
	if !segment.TransitionOnly || !segment.AccessoryConnector || segment.DisplayClass != "connector" {
		t.Fatalf("inferred sidewalk became ordinary: %+v", segment)
	}
	graph := compileGraph(Graph{Segments: []DirectedSegment{segment}, MaxAccessoryConnectorMeters: 25})
	parts := []TraversedPortion{{SegmentID: segment.ID, ToMeter: 10}}
	if got := graph.emittedPortions(parts, 1e-6, "road", "road"); len(got) != 0 {
		t.Fatalf("road-to-road shortcut exposed sidewalk coverage: %+v", got)
	}
	// A physical segment that also leaves the roadside corridor retains its
	// independent graph eligibility; local candidate suppression stays scoped.
	_, _, _, err = attributionCandidatesContext(context.Background(), MovementFoot, experimentalPathPolicy(MovementFoot), []osm.MatcherCandidate{path}, DefaultRoadGeometryRules(), classified)
	if err != nil || classified[path.SegmentID] {
		t.Fatalf("independent portion lost eligibility: %v %v", classified, err)
	}
}
