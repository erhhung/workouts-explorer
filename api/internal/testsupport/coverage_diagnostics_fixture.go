package testsupport

import (
	"context"

	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/google/uuid"
)

type DiagnosticSnapshotFixture struct {
	GenerationErr  error                          `json:"-"`
	CandidateErr   error                          `json:"-"`
	UnavailableErr error                          `json:"-"`
	Unavailable    []osm.MatcherUnavailableRegion `json:"-"`
	CloseFunc      func(context.Context)          `json:"-"`
	CloseErr       error                          `json:"-"`
}

func (f *DiagnosticSnapshotFixture) Generations(context.Context) ([]osm.MatcherGeneration, error) {
	return nil, f.GenerationErr
}

func (f *DiagnosticSnapshotFixture) Candidates(context.Context, []osm.MatcherObservation, int) ([]osm.MatcherCandidate, error) {
	return nil, f.CandidateErr
}

func (f *DiagnosticSnapshotFixture) IncidentEdges(context.Context, []uuid.UUID, int) ([]osm.MatcherIncidentEdge, error) {
	return nil, nil
}

func (f *DiagnosticSnapshotFixture) ClipPortions(context.Context, []osm.MatcherPortionRef) ([]osm.MatcherClippedPortion, error) {
	return nil, nil
}

func (f *DiagnosticSnapshotFixture) UnavailableRegions(context.Context, []osm.MatcherObservation) ([]osm.MatcherUnavailableRegion, error) {
	return f.Unavailable, f.UnavailableErr
}

func (f *DiagnosticSnapshotFixture) Close(ctx context.Context) error {
	if f.CloseFunc != nil {
		f.CloseFunc(ctx)
	}
	return f.CloseErr
}

type DiagnosticPhysicalSnapshotFixture struct {
	*DiagnosticSnapshotFixture
	PhysicalClosed bool `json:"-"`
}

func (f *DiagnosticPhysicalSnapshotFixture) PhysicalConnectionClosed() bool {
	return f.PhysicalClosed
}

type DiagnosticParitySnapshot struct{ DiagnosticSnapshotFixture }

var diagnosticParitySegment = uuid.MustParse("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa")

func (*DiagnosticParitySnapshot) Candidates(_ context.Context, observations []osm.MatcherObservation, _ int) ([]osm.MatcherCandidate, error) {
	result := make([]osm.MatcherCandidate, len(observations))
	for i, observation := range observations {
		result[i] = osm.MatcherCandidate{
			ObservationIndex: i, SegmentID: diagnosticParitySegment, RegionID: "fixture:region", GenerationID: 1,
			SourceWayID: 10, SourceWayVersion: 1, DerivationVersion: 1, LogicalPathID: diagnosticParitySegment,
			StartGraphNodeID: uuid.MustParse("10000000-0000-0000-0000-000000000001"), EndGraphNodeID: uuid.MustParse("10000000-0000-0000-0000-000000000002"),
			Highway: "residential", BroadClass: "road", MotorForwardAllowed: true, MotorReverseAllowed: true,
			LengthMeters: 111.2, Fraction: observation.Longitude / 0.001, ProjectedLongitude: observation.Longitude,
			StartLongitude: 0, EndLongitude: 0.001,
		}
	}
	return result, nil
}

func (*DiagnosticParitySnapshot) Generations(context.Context) ([]osm.MatcherGeneration, error) {
	return []osm.MatcherGeneration{{RegionID: "fixture:region", GenerationID: 1}}, nil
}

func (*DiagnosticParitySnapshot) ClipPortions(_ context.Context, refs []osm.MatcherPortionRef) ([]osm.MatcherClippedPortion, error) {
	result := make([]osm.MatcherClippedPortion, len(refs))
	for i, ref := range refs {
		result[i] = osm.MatcherClippedPortion{Ordinal: i, SegmentID: ref.SegmentID, RegionID: ref.RegionID, GenerationID: ref.GenerationID,
			Direction: ref.Direction, LengthMeters: 111.2 * (ref.SourceToFraction - ref.SourceFromFraction),
			SourceFromFraction: ref.SourceFromFraction, SourceToFraction: ref.SourceToFraction,
			GeoJSON: []byte(`{"type":"LineString","coordinates":[[0.0002,0],[0.0008,0]]}`)}
	}
	return result, nil
}
