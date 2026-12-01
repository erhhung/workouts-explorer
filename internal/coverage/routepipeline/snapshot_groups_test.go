package routepipeline

import (
	"context"
	"errors"
	"math"
	"reflect"
	"testing"

	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/google/uuid"
)

type groupedWindowSnapshot struct {
	*windowSnapshot
	dense   map[int]bool
	queried int
}

func (s *groupedWindowSnapshot) CandidateGroups(ctx context.Context, points []osm.MatcherObservation, limit int) ([]osm.MatcherCandidateGroup, error) {
	s.queried += len(points)
	rows, err := s.windowSnapshot.Candidates(ctx, points, limit)
	if err != nil {
		return nil, err
	}
	groups := make([]osm.MatcherCandidateGroup, len(points))
	for _, row := range rows {
		groups[row.ObservationIndex].Candidates = append(groups[row.ObservationIndex].Candidates, row)
	}
	for i, point := range points {
		if s.dense[observationIndex(point)] {
			groups[i] = osm.MatcherCandidateGroup{Overflow: true}
		}
	}
	return groups, nil
}

func TestGroupedCandidateRecoveryMatchesLegacyWithNoRepeatedPointReads(t *testing.T) {
	legacy := &windowSnapshot{roads: fixtureRoads(fixturePoint{0, 0}, fixturePoint{1000, 0})}
	dense := map[int]bool{95: true, 96: true, 97: true, 127: true, 128: true, 129: true}
	legacy.fail = func(points []osm.MatcherObservation) error {
		for i, point := range points {
			if dense[observationIndex(point)] {
				return candidateOverflow(i)
			}
		}
		return nil
	}
	points := fixtureObservations(321)
	want, err := Evaluate(context.Background(), legacy, points, recoveryConfig())
	if err != nil {
		t.Fatal(err)
	}
	grouped := &groupedWindowSnapshot{windowSnapshot: &windowSnapshot{roads: legacy.roads}, dense: dense}
	cfg := recoveryConfig()
	cfg.MemoizeSnapshot = true
	got, err := Evaluate(context.Background(), grouped, points, cfg)
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("grouped lookup changed evidence/counts/gaps: got=%+v want=%+v err=%v", got, want, err)
	}
	if grouped.queried > len(points) || len(grouped.calls) >= len(legacy.calls) {
		t.Fatalf("recovery repeated point reads: points=%d calls=%d legacy=%d", grouped.queried, len(grouped.calls), len(legacy.calls))
	}
}

func TestGroupedCandidateMemoKeepsCompleteNeighborsAndValidatesBeforeOverflowHit(t *testing.T) {
	fixture := &groupedWindowSnapshot{windowSnapshot: &windowSnapshot{roads: fixtureRoads(fixturePoint{0, 0}, fixturePoint{1000, 0})}, dense: map[int]bool{1: true}}
	cache := newCachedSnapshot(fixture)
	points := []osm.MatcherObservation{{Longitude: 10 / fixtureMetersPerDegree, RadiusMeters: 40}, {Longitude: 12 / fixtureMetersPerDegree, RadiusMeters: 40}, {Longitude: 14 / fixtureMetersPerDegree, RadiusMeters: 40}}
	_, err := cache.Candidates(context.Background(), points, 256)
	var overflow *osm.MatcherOverflowError
	if !errors.As(err, &overflow) || *overflow.ObservationIndex != 1 {
		t.Fatal("missing native overflow", err)
	}
	rows, err := cache.Candidates(context.Background(), []osm.MatcherObservation{points[2], points[0]}, 256)
	if err != nil || len(rows) != 2 || fixture.queried != 3 || rows[0].ObservationIndex != 0 || rows[1].ObservationIndex != 1 {
		t.Fatal("complete neighbors were lost or re-read", err, fixture.queried)
	}
	rows[0].SegmentID = uuid.Nil
	_, err = cache.Candidates(context.Background(), []osm.MatcherObservation{points[1], {Longitude: math.NaN(), RadiusMeters: 40}}, 256)
	var bounds *osm.MatcherBoundsError
	if !errors.As(err, &bounds) || bounds.Field != "coordinates" {
		t.Fatal("known density overflow masked malformed input", err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err = cache.Candidates(ctx, points, 256); err != context.Canceled {
		t.Fatal("overflow cache masked cancellation", err)
	}
	fresh, err := cache.Candidates(context.Background(), points[2:], 256)
	if err != nil || fresh[0].SegmentID == uuid.Nil {
		t.Fatal("caller mutated cached complete rows", err)
	}
}

func TestIncidentMemoReadsOnlyMissingAdjacencyAndPreservesCombinedBound(t *testing.T) {
	fixture := &memoFixture{}
	cache := newCachedSnapshot(fixture)
	ctx := context.Background()
	a, b, c := uuid.New(), uuid.New(), uuid.New()
	if _, err := cache.IncidentEdges(ctx, []uuid.UUID{a, b}, 2); err != nil {
		t.Fatal(err)
	}
	rows, err := cache.IncidentEdges(ctx, []uuid.UUID{b, c}, 2)
	if err != nil || len(rows) != 2 || rows[0].RequestedNodeID != b || rows[1].RequestedNodeID != c {
		t.Fatal("partial adjacency merge lost order", err)
	}
	_, err = cache.IncidentEdges(ctx, []uuid.UUID{a, b, c}, 2)
	var overflow *osm.MatcherOverflowError
	if !errors.As(err, &overflow) || overflow.Limit != 2 || fixture.incident != 2 {
		t.Fatal("cached merge bypassed row bound or re-read adjacency", err)
	}
}

type groupedResponseFixture struct {
	Snapshot
	groups []osm.MatcherCandidateGroup
	err    error
	calls  int
}

func (f *groupedResponseFixture) CandidateGroups(context.Context, []osm.MatcherObservation, int) ([]osm.MatcherCandidateGroup, error) {
	f.calls++
	return f.groups, f.err
}

func TestGroupedCandidateMemoRejectsIncompleteReadsBeforeCachingAnyOutcome(t *testing.T) {
	points := []osm.MatcherObservation{{RadiusMeters: 40}, {Longitude: 1, RadiusMeters: 40}}
	for _, fixture := range []struct {
		name   string
		groups []osm.MatcherCandidateGroup
		err    error
	}{
		{"wrong group count", []osm.MatcherCandidateGroup{{Overflow: true}}, nil},
		{"later bad index", []osm.MatcherCandidateGroup{{Overflow: true}, {Candidates: []osm.MatcherCandidate{{ObservationIndex: 99}}}}, nil},
		{"incomplete prefix", []osm.MatcherCandidateGroup{{Overflow: true, Candidates: []osm.MatcherCandidate{{ObservationIndex: 0}}}, {}}, nil},
		{"later read failure", []osm.MatcherCandidateGroup{{Overflow: true}, {}}, errors.New("database read failed")},
		{"canceled read", []osm.MatcherCandidateGroup{{Overflow: true}, {}}, context.Canceled},
	} {
		t.Run(fixture.name, func(t *testing.T) {
			source := &groupedResponseFixture{groups: fixture.groups, err: fixture.err}
			cache := newCachedSnapshot(source)
			for range 2 {
				if _, err := cache.Candidates(context.Background(), points, 256); err == nil {
					t.Fatal("malformed or incomplete response became a successful lookup")
				}
			}
			if source.calls != 2 || len(cache.observations.entries) != 0 {
				t.Fatal("failed batch retained a partial outcome")
			}
		})
	}
}
