package routepipeline

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net"
	"reflect"
	"testing"

	"github.com/erhhung/workouts-explorer/internal/coverage"
	"github.com/erhhung/workouts-explorer/internal/osm"
)

func candidateOverflow(index int) *osm.MatcherOverflowError {
	return &osm.MatcherOverflowError{Operation: "candidates", Limit: osm.MaxMatcherCandidatesPerObservation, ObservationIndex: &index}
}

func TestCandidateRecoveryOnlyAcceptsKnownLocalOverflow(t *testing.T) {
	known := candidateOverflow(0)
	for _, fixture := range []struct {
		name string
		err  error
		want bool
	}{
		{"native", known, true},
		{"wrapped", fmt.Errorf("query: %w", known), true},
		{"known joined limits", errors.Join(known, parkingLimit()), true},
		{"mixed database failure", errors.Join(known, errors.New("database unavailable")), false},
		{"mixed cancellation", errors.Join(known, context.Canceled), false},
		{"mixed timeout", errors.Join(known, context.DeadlineExceeded), false},
		{"transport", &net.OpError{Op: "read", Net: "tcp", Err: known}, false},
		{"missing point", &osm.MatcherOverflowError{Operation: "candidates", Limit: osm.MaxMatcherCandidatesPerObservation}, false},
		{"negative point", candidateOverflow(-1), false},
		{"out of reader bounds", candidateOverflow(osm.MaxMatcherObservations), false},
		{"unexpected cap", &osm.MatcherOverflowError{Operation: "candidates", Limit: 32, ObservationIndex: known.ObservationIndex}, false},
		{"incident rows", &osm.MatcherOverflowError{Operation: "incident edges", Limit: osm.MaxMatcherIncidentEdges}, false},
		{"nil", (*osm.MatcherOverflowError)(nil), false},
	} {
		t.Run(fixture.name, func(t *testing.T) {
			if got := recoverableProcessingLimit(fixture.err); got != fixture.want {
				t.Fatalf("recoverable=%t want=%t", got, fixture.want)
			}
		})
	}
}

func TestCandidateOverflowIsolatesDensePointsWithoutBridgingCoverage(t *testing.T) {
	for _, poison := range []int{0, 1, 95, 127, 128, 320} {
		t.Run(fmt.Sprintf("point_%d", poison), func(t *testing.T) {
			snapshot := &windowSnapshot{roads: fixtureRoads(fixturePoint{0, 0}, fixturePoint{1000, 0})}
			snapshot.fail = func(points []osm.MatcherObservation) error {
				for index, point := range points {
					if observationIndex(point) == poison {
						return candidateOverflow(index)
					}
				}
				return nil
			}
			points := fixtureObservations(321)
			result, err := Evaluate(context.Background(), snapshot, points, recoveryConfig())
			if err != nil || result.Counts.SampledPoints != 321 || result.Counts.MatchedPoints+result.Counts.AmbiguousPoints+result.Counts.RejectedPoints != 320 || result.Counts.UnmatchedPoints != 1 || result.Stats.LimitSkippedPoints != 1 || result.Stats.Splits[coverage.SplitProcessingLimit] != 1 || result.Stats.WindowLimitRetries == 0 {
				t.Fatalf("dense point aborted route or changed point accounting: counts=%+v stats=%+v err=%v", result.Counts, result.Stats, err)
			}
			gap := 10 + 2*float64(poison)
			for _, evidence := range result.Evidence {
				var line struct{ Coordinates [][]float64 }
				if err := json.Unmarshal(evidence.Clipped.GeoJSON, &line); err != nil {
					t.Fatal(err)
				}
				low, high := math.Inf(1), math.Inf(-1)
				for _, point := range line.Coordinates {
					low, high = math.Min(low, point[0]*fixtureMetersPerDegree), math.Max(high, point[0]*fixtureMetersPerDegree)
				}
				if low < gap-1e-6 && high > gap+1e-6 {
					t.Fatalf("evidence bridged dense point: [%f,%f] gap=%f", low, high, gap)
				}
			}
			prepared, err := Prepare(context.Background(), snapshot, result, points[0].Time)
			if err != nil || len(prepared) == 0 || len(snapshot.calls) > 8*len(points) {
				t.Fatalf("bounded recovered result could not be prepared: prepared=%d calls=%d err=%v", len(prepared), len(snapshot.calls), err)
			}
		})
	}
}

func TestEntirelyCandidateLimitedRouteRemainsFailure(t *testing.T) {
	snapshot := &windowSnapshot{fail: func([]osm.MatcherObservation) error { return candidateOverflow(0) }}
	result, err := Evaluate(context.Background(), snapshot, fixtureObservations(20), recoveryConfig())
	var overflow *osm.MatcherOverflowError
	if !errors.As(err, &overflow) || overflow.Operation != "candidates" || !reflect.DeepEqual(result, Result{}) || snapshot.clipCalls != 0 || len(snapshot.calls) > 8*20 {
		t.Fatalf("entirely dense route became no-evidence success or lost bounds: result=%+v err=%v", result, err)
	}
}

func TestCandidateRecoveryPreservesLegacyAndPermanentFailureContracts(t *testing.T) {
	for _, legacy := range []bool{false, true} {
		failure := error(candidateOverflow(0))
		if !legacy {
			failure = errors.Join(failure, errors.New("database permission denied"))
		}
		snapshot := &windowSnapshot{roads: fixtureRoads(fixturePoint{0, 0}, fixturePoint{1000, 0})}
		snapshot.fail = func(points []osm.MatcherObservation) error {
			if legacy || observationIndex(points[0]) > 0 {
				return failure
			}
			return nil
		}
		config := recoveryConfig()
		config.RecoverProcessingLimits = !legacy
		result, err := Evaluate(context.Background(), snapshot, fixtureObservations(321), config)
		if err != failure || !reflect.DeepEqual(result, Result{}) || snapshot.clipCalls != 0 || (legacy && len(snapshot.calls) != 1) {
			t.Fatalf("legacy=%t failure became partial success: result=%+v err=%v", legacy, result, err)
		}
	}
}
