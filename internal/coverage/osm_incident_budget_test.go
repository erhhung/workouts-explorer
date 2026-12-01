package coverage

import (
	"context"
	"errors"
	"fmt"
	"reflect"
	"strings"
	"testing"

	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/google/uuid"
)

func TestOSMExpansionKnownIncidentRowsDoNotConsumeUniqueCapacity(t *testing.T) {
	for _, budget := range []int{3, 4} {
		a, b, c := expansionID(1, 1), expansionID(1, 2), expansionID(1, 3)
		edges := []osm.MatcherIncidentEdge{expansionRoad(1, a, b, 1), expansionRoad(2, b, c, 1), expansionRoad(3, c, a, 1)}
		topology := &expansionTopology{edges: edges}
		segments := map[uuid.UUID]physicalSegment{}
		for _, edge := range edges {
			segments[edge.SegmentID] = physicalFromEdge(edge)
		}
		options := DefaultOSMEvaluationOptions()
		options.MaxGraphEdges = budget
		stats := OSMEvaluationStats{}
		if err := expandOSMGraph(context.Background(), topology, segments, experimentalPathPolicy(MovementSharedPublic), options, 100, &stats); err != nil || len(segments) != 3 || stats.GraphEdgeCount != 3 {
			t.Fatalf("known rows exhausted budget %d: %v", budget, err)
		}
	}
}

type splittingExpansionTopology struct {
	expansionTopology
	successfulRequests map[uuid.UUID]int
}

func (s *splittingExpansionTopology) IncidentEdges(ctx context.Context, nodes []uuid.UUID, limit int) ([]osm.MatcherIncidentEdge, error) {
	if limit != osm.MaxMatcherIncidentEdges {
		return nil, fmt.Errorf("query row allowance tied to unique capacity: %d", limit)
	}
	rows, err := s.expansionTopology.IncidentEdges(ctx, nodes, limit)
	if err == nil {
		if s.successfulRequests == nil {
			s.successfulRequests = map[uuid.UUID]int{}
		}
		for _, node := range nodes {
			s.successfulRequests[node]++
		}
	}
	return rows, err
}

func TestOSMExpansionSplitsOversizedIncidentRepliesWithoutGrowingUniqueGraph(t *testing.T) {
	segments := map[uuid.UUID]physicalSegment{}
	topology := &splittingExpansionTopology{}
	a, b := expansionID(1, 0), expansionID(1, 1)
	for i := 0; i < 2200; i++ {
		edge := expansionRoad(i, a, b, 1)
		topology.edges = append(topology.edges, edge)
		segments[edge.SegmentID] = physicalFromEdge(edge)
	}
	options := DefaultOSMEvaluationOptions()
	options.MaxGraphEdges = 2200
	stats := OSMEvaluationStats{}
	if err := expandOSMGraph(context.Background(), topology, segments, experimentalPathPolicy(MovementSharedPublic), options, 100, &stats); err != nil {
		t.Fatal(err)
	}
	if stats.GraphEdgeCount != 2200 || topology.calls != 3 || topology.successfulRequests[a] != 1 || topology.successfulRequests[b] != 1 {
		t.Fatalf("splitting lost rows or repeated nodes: %+v calls=%d", stats, topology.calls)
	}
}

type incidentFailureTopology struct {
	fakeOSMTopology
	failure error
	calls   int
}

func (s *incidentFailureTopology) IncidentEdges(context.Context, []uuid.UUID, int) ([]osm.MatcherIncidentEdge, error) {
	s.calls++
	return nil, s.failure
}
func TestIncidentSplittingDoesNotMaskOtherFailures(t *testing.T) {
	overflow := &osm.MatcherOverflowError{Operation: "incident edges", Limit: osm.MaxMatcherIncidentEdges}
	for _, failure := range []error{errors.Join(overflow, context.DeadlineExceeded), fmt.Errorf("database unavailable"), &osm.MatcherOverflowError{Operation: "candidates", Limit: osm.MaxMatcherIncidentEdges}, &osm.MatcherBoundsError{Field: "incident node count", Limit: 256}} {
		topology := &incidentFailureTopology{failure: failure}
		err := visitOSMIncidentEdges(context.Background(), topology, []uuid.UUID{expansionID(1, 1), expansionID(1, 2)}, func(osm.MatcherIncidentEdge) error { t.Fatal("unexpected partial visitor"); return nil })
		if err != failure || topology.calls != 1 {
			t.Fatalf("non-row-overflow failure masked: %v", err)
		}
	}
}

func TestOSMExpansionFiltersIncidentRowsBeforeUniqueAdmission(t *testing.T) {
	a, b := expansionID(1, 0), expansionID(1, 1)
	seed := expansionRoad(0, a, b, 1)
	topology := &expansionTopology{edges: []osm.MatcherIncidentEdge{seed}}
	for i := 1; i <= 20; i++ {
		edge := expansionRoad(i, a, expansionID(1, i+1), 1)
		edge.Highway = "motorway"
		topology.edges = append(topology.edges, edge)
	}
	segments := map[uuid.UUID]physicalSegment{seed.SegmentID: physicalFromEdge(seed)}
	options := DefaultOSMEvaluationOptions()
	options.MaxGraphEdges = 1
	if err := expandOSMGraph(context.Background(), topology, segments, experimentalPathPolicy(MovementFoot), options, 100, &OSMEvaluationStats{}); err != nil || len(segments) != 1 {
		t.Fatalf("ineligible rows consumed unique capacity: %v", err)
	}
}

type cancelIncidentTopology struct {
	fakeOSMTopology
	calls  int
	cancel context.CancelFunc
}

func (s *cancelIncidentTopology) IncidentEdges(_ context.Context, nodes []uuid.UUID, _ int) ([]osm.MatcherIncidentEdge, error) {
	s.calls++
	if len(nodes) == 1 {
		s.cancel()
		return nil, nil
	}
	return nil, fmt.Errorf("wrapped: %w", &osm.MatcherOverflowError{Operation: "incident edges", Limit: osm.MaxMatcherIncidentEdges})
}
func TestIncidentSplitStopsImmediatelyOnCancellation(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	topology := &cancelIncidentTopology{cancel: cancel}
	err := visitOSMIncidentEdges(ctx, topology, []uuid.UUID{expansionID(1, 0), expansionID(1, 1)}, func(osm.MatcherIncidentEdge) error { t.Fatal("canceled response visited"); return nil })
	if !errors.Is(err, context.Canceled) || topology.calls != 2 {
		t.Fatalf("split continued after cancellation: %v calls=%d", err, topology.calls)
	}
}

type incidentResponseTopology struct {
	fakeOSMTopology
	respond func([]uuid.UUID, int) ([]osm.MatcherIncidentEdge, error)
}

func (s incidentResponseTopology) IncidentEdges(_ context.Context, nodes []uuid.UUID, limit int) ([]osm.MatcherIncidentEdge, error) {
	return s.respond(nodes, limit)
}

type incidentTransportError struct{ error }

func (e incidentTransportError) Timeout() bool   { return false }
func (e incidentTransportError) Temporary() bool { return false }
func (e incidentTransportError) Unwrap() error   { return e.error }

func TestIncidentOverflowClassificationAndSingleNodeBound(t *testing.T) {
	overflow := &osm.MatcherOverflowError{Operation: "incident edges", Limit: osm.MaxMatcherIncidentEdges}
	for _, failure := range []error{
		overflow, fmt.Errorf("wrapped: %w", overflow),
		incidentTransportError{overflow}, context.Canceled, context.DeadlineExceeded,
		&osm.MatcherOverflowError{Operation: "incident edges", Limit: 60},
	} {
		topology := &incidentFailureTopology{failure: failure}
		err := visitOSMIncidentEdges(context.Background(), topology, []uuid.UUID{expansionID(1, 1)}, func(osm.MatcherIncidentEdge) error {
			t.Fatal("single-node overflow must not yield partial rows")
			return nil
		})
		if err != failure || topology.calls != 1 {
			t.Fatalf("single-node failure did not terminate: %v calls=%d", err, topology.calls)
		}
	}
	if splittableIncidentOverflow(incidentTransportError{overflow}) || splittableIncidentOverflow(&osm.MatcherOverflowError{Operation: "incident edges", Limit: 60}) {
		t.Fatal("transport failure or unexpected reply bound was splittable")
	}
}

func TestIncidentSplitDiscardsPartialRowsAndPreservesEndpointAssociations(t *testing.T) {
	nodes := []uuid.UUID{expansionID(1, 1), expansionID(1, 2), expansionID(1, 3), expansionID(1, 4)}
	var requests [][]uuid.UUID
	topology := incidentResponseTopology{respond: func(batch []uuid.UUID, limit int) ([]osm.MatcherIncidentEdge, error) {
		requests = append(requests, append([]uuid.UUID(nil), batch...))
		if limit != osm.MaxMatcherIncidentEdges {
			t.Fatalf("wrong reply bound: %d", limit)
		}
		if len(batch) > 1 {
			return []osm.MatcherIncidentEdge{{RequestedNodeID: uuid.Nil}}, fmt.Errorf("wrapped: %w", &osm.MatcherOverflowError{Operation: "incident edges", Limit: limit})
		}
		edge := expansionRoad(1, nodes[0], nodes[1], 1)
		edge.RequestedNodeID = batch[0]
		return []osm.MatcherIncidentEdge{edge}, nil
	}}
	var visited []uuid.UUID
	err := visitOSMIncidentEdges(context.Background(), &topology, nodes, func(edge osm.MatcherIncidentEdge) error {
		visited = append(visited, edge.RequestedNodeID)
		return nil
	})
	wantRequests := [][]uuid.UUID{nodes, nodes[:2], nodes[:1], nodes[1:2], nodes[2:], nodes[2:3], nodes[3:]}
	if err != nil || !reflect.DeepEqual(visited, nodes) || !reflect.DeepEqual(requests, wantRequests) {
		t.Fatalf("split lost endpoint associations, visited partial rows, or changed order: %v visited=%v requests=%v", err, visited, requests)
	}
}

func TestIncidentReplyValidationAndVisitorFailure(t *testing.T) {
	node := expansionID(1, 1)
	visitorFailure := errors.New("stop admission")
	for _, fixture := range []struct {
		name string
		rows []osm.MatcherIncidentEdge
		want string
	}{
		{"oversized successful reply", make([]osm.MatcherIncidentEdge, osm.MaxMatcherIncidentEdges+1), "row bound"},
		{"foreign endpoint", []osm.MatcherIncidentEdge{{RequestedNodeID: expansionID(1, 2)}}, "unrequested"},
		{"visitor failure", []osm.MatcherIncidentEdge{{RequestedNodeID: node}, {RequestedNodeID: node}}, visitorFailure.Error()},
	} {
		t.Run(fixture.name, func(t *testing.T) {
			calls := 0
			topology := incidentResponseTopology{respond: func([]uuid.UUID, int) ([]osm.MatcherIncidentEdge, error) { return fixture.rows, nil }}
			err := visitOSMIncidentEdges(context.Background(), &topology, []uuid.UUID{node}, func(osm.MatcherIncidentEdge) error {
				calls++
				return visitorFailure
			})
			if err == nil || !strings.Contains(err.Error(), fixture.want) || calls > 1 || (fixture.name != "visitor failure" && calls != 0) {
				t.Fatalf("invalid reply admitted or visitor failure ignored: %v visits=%d", err, calls)
			}
		})
	}
}
