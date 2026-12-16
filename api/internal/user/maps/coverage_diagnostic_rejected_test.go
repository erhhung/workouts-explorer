package maps

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"github.com/erhhung/workouts-explorer/api/generated"
	"github.com/erhhung/workouts-explorer/internal/coverage/routepipeline"
	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/google/uuid"
)

type rejectedSnapshot struct {
	routepipeline.Snapshot
	refs              []osm.MatcherPortionRef
	invalid           bool
	wrongIdentity     bool
	missingGeneration bool
	endLongitude      float64
}

func (s *rejectedSnapshot) ClipPortions(_ context.Context, refs []osm.MatcherPortionRef) ([]osm.MatcherClippedPortion, error) {
	s.refs = refs
	var result []osm.MatcherClippedPortion
	for i, ref := range refs {
		end := s.endLongitude
		if end == 0 {
			end = 0.001
		}
		geometry, _ := json.Marshal(map[string]any{"type": "LineString", "coordinates": [][]float64{{end * ref.SourceFromFraction, 0}, {end * ref.SourceToFraction, 0}}})
		clip := osm.MatcherClippedPortion{Ordinal: i, SegmentID: ref.SegmentID, RegionID: ref.RegionID, GenerationID: ref.GenerationID,
			Direction: ref.Direction, SourceFromFraction: ref.SourceFromFraction, SourceToFraction: ref.SourceToFraction,
			LengthMeters: 20 * (ref.SourceToFraction - ref.SourceFromFraction), GeoJSON: geometry}
		if s.invalid {
			clip.LengthMeters = 0
		}
		if s.wrongIdentity {
			clip.SegmentID = uuid.New()
		}
		result = append(result, clip)
	}
	return result, nil
}

func (s *rejectedSnapshot) Generations(context.Context) ([]osm.MatcherGeneration, error) {
	if s.missingGeneration {
		return nil, nil
	}
	return []osm.MatcherGeneration{{RegionID: "fixture:region", GenerationID: 2}}, nil
}

func TestRejectedDiagnosticEvidenceIsDistinctBoundedAndProvenanced(t *testing.T) {
	selected, rejected := uuid.New(), uuid.New()
	c := diagnosticCandidates{}
	points := []osm.MatcherObservation{{Longitude: 0.0005, Latitude: 0, RadiusMeters: 10}}
	c.observe(points, []osm.MatcherCandidate{{SegmentID: selected, RegionID: "fixture:region", GenerationID: 2},
		{SegmentID: rejected, RegionID: "fixture:region", GenerationID: 2},
		{SegmentID: rejected, RegionID: "fixture:region", GenerationID: 2}})
	counts := generated.CoverageDiagnosticCounts{Portions: 1, UniqueSegments: 1, Traversals: 1}
	result := DiagnosticResult{Counts: counts, Evidence: []DiagnosticEvidence{{Class: "matched", Clipped: osm.MatcherClippedPortion{SegmentID: selected, RegionID: "fixture:region", GenerationID: 2}}}}
	s := &rejectedSnapshot{}
	if err := c.appendRejected(context.Background(), s, &result); err != nil {
		t.Fatal(err)
	}
	if len(s.refs) != 1 || s.refs[0].SegmentID != rejected || len(result.Evidence) != 2 || result.Evidence[1].Class != "rejected" || result.Counts != counts || len(result.Generations) != 1 {
		t.Fatalf("candidate selection/counts/provenance changed: %+v", result)
	}
	if s.refs[0].SourceFromFraction <= 0 || s.refs[0].SourceToFraction >= 1 {
		t.Fatal("distant candidate tails were not clipped")
	}
	if response := DiagnosticResponse(result); response.Overlay.Features[1].Properties.PortionOrdinal != 1 {
		t.Fatal("rejected ordinal is not unique and stable")
	}
	for _, test := range []struct {
		name         string
		snapshot     rejectedSnapshot
		wantError    bool
		wantEvidence int
	}{
		{"invalid geometry", rejectedSnapshot{invalid: true}, false, 0},
		{"wrong identity", rejectedSnapshot{wrongIdentity: true}, true, 0},
		{"missing provenance", rejectedSnapshot{missingGeneration: true}, true, 0},
	} {
		t.Run(test.name, func(t *testing.T) {
			result := DiagnosticResult{}
			err := c.appendRejected(context.Background(), &test.snapshot, &result)
			if (err != nil) != test.wantError || len(result.Evidence) != test.wantEvidence {
				t.Fatalf("evidence=%d err=%v", len(result.Evidence), err)
			}
		})
	}
	for i := 0; i < 2*routepipeline.DefaultLimits().Segments+1; i++ {
		c.observe(points, []osm.MatcherCandidate{{SegmentID: uuid.New()}})
	}
	var limit *routepipeline.LimitError
	if err := c.appendRejected(context.Background(), &rejectedSnapshot{}, &DiagnosticResult{}); !errors.As(err, &limit) || len(c.seen) > 2*routepipeline.DefaultLimits().Segments {
		t.Fatalf("unbounded or partial candidate set: %v", err)
	}
}

func TestRejectedDiagnosticSeparatesDistantNearbyPortions(t *testing.T) {
	id := uuid.New()
	c := diagnosticCandidates{}
	points := []osm.MatcherObservation{{Longitude: 0.001, RadiusMeters: 40}, {Longitude: 0.019, RadiusMeters: 40}}
	rows := []osm.MatcherCandidate{{SegmentID: id, RegionID: "fixture:region", GenerationID: 2}, {SegmentID: id, RegionID: "fixture:region", GenerationID: 2, ObservationIndex: 1}}
	c.observe(points, rows)
	c.observe(points, rows)
	if c.links != 2 {
		t.Fatal("cached observations duplicated proximity support")
	}
	s := &rejectedSnapshot{endLongitude: 0.02}
	result := DiagnosticResult{}
	if err := c.appendRejected(context.Background(), s, &result); err != nil {
		t.Fatal(err)
	}
	if len(result.Evidence) != 2 || len(s.refs) != 2 || s.refs[0].SourceToFraction >= s.refs[1].SourceFromFraction {
		t.Fatalf("disconnected candidate touches bridged: %+v", s.refs)
	}
	for i, evidence := range result.Evidence {
		if evidence.Class != "rejected" || evidence.Clipped.SegmentID != id || DiagnosticResponse(result).Overlay.Features[i].Properties.PortionOrdinal != i {
			t.Fatal("clipped review identity changed")
		}
	}
}
