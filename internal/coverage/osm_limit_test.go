package coverage

import (
	"context"
	"errors"
	"github.com/erhhung/workouts-explorer/internal/osm"
	"testing"

	"github.com/google/uuid"
)

func TestOSMExpansionLimitsAreTyped(t *testing.T) {
	for _, test := range []struct {
		name      string
		configure func(*OSMEvaluationOptions)
		field     string
		limit     int
	}{
		{"nodes", func(options *OSMEvaluationOptions) { options.MaxGraphNodes = 1 }, "graph node", 1},
		{"edges", func(options *OSMEvaluationOptions) { options.MaxGraphEdges = 1 }, "graph edge", 1},
	} {
		t.Run(test.name, func(t *testing.T) {
			options := DefaultOSMEvaluationOptions()
			test.configure(&options)
			segments := map[uuid.UUID]physicalSegment{
				testPhysicalSegment: {startNode: testStartNode, endNode: testEndNode},
			}
			topology := &expansionTopology{edges: []osm.MatcherIncidentEdge{expansionRoad(100, testStartNode, expansionID(1, 99), 1)}}
			err := expandOSMGraph(context.Background(), topology, segments,
				experimentalPathPolicy(MovementSharedPublic), options, 500, &OSMEvaluationStats{})
			var limit *OSMEvaluationLimitError
			if !errors.As(err, &limit) || limit.Field != test.field || limit.Limit != test.limit {
				t.Fatalf("wrong graph limit: %T", err)
			}
		})
	}
}
