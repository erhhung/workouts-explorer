package routepipeline

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/erhhung/workouts-explorer/internal/coverage"
	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/google/uuid"
)

type roadsideSnapshot struct {
	*windowSnapshot
	pathID   uuid.UUID
	pathTags json.RawMessage
}

var roadsideRoadTags = json.RawMessage(`{"name":"Synthetic Wide Street","lanes":"2","sidewalk:both":"separate"}`)

func (s *roadsideSnapshot) Candidates(ctx context.Context, points []osm.MatcherObservation, limit int) ([]osm.MatcherCandidate, error) {
	result, err := s.windowSnapshot.Candidates(ctx, points, limit)
	for i := range result {
		result[i].Tags = roadsideRoadTags
		if result[i].SegmentID == s.pathID {
			result[i].Highway, result[i].BroadClass, result[i].Tags, result[i].SourceWayID = "footway", "path", s.pathTags, 2
		}
	}
	return result, err
}

func (s *roadsideSnapshot) IncidentEdges(ctx context.Context, nodes []uuid.UUID, limit int) ([]osm.MatcherIncidentEdge, error) {
	result, err := s.windowSnapshot.IncidentEdges(ctx, nodes, limit)
	for i := range result {
		result[i].Tags = roadsideRoadTags
		if result[i].SegmentID == s.pathID {
			result[i].Highway, result[i].BroadClass, result[i].Tags, result[i].SourceWayID = "footway", "path", s.pathTags, 2
		}
	}
	return result, err
}

func (s *roadsideSnapshot) CopySegments(ctx context.Context, refs []osm.MatcherSegmentRef) ([]osm.MatcherSegmentCopy, error) {
	result, err := s.windowSnapshot.CopySegments(ctx, refs)
	for i := range result {
		result[i].Tags = roadsideRoadTags
		if result[i].SegmentID == s.pathID {
			result[i].Highway, result[i].BroadClass, result[i].Tags, result[i].SourceWayID = "footway", "path", s.pathTags, 2
		}
	}
	return result, err
}

func TestRoadsideFootwayFullPipelineAttributesRoadAndPreservesParkPath(t *testing.T) {
	for _, offset := range []float64{5.8, 6.8, 7.0, 9.7, 7.1} {
		for _, mode := range []coverage.MovementMode{coverage.MovementFoot, coverage.MovementBicycle} {
			roads := fixtureRoads(fixturePoint{0, 0}, fixturePoint{200, 0})
			path := fixtureRoad{a: fixturePoint{0, offset}, b: fixturePoint{200, offset}, id: fixtureID("roadside-footway"), path: fixtureID("roadside-path"), from: fixtureID("roadside-from"), to: fixtureID("roadside-to")}
			points := fixtureObservations(91)
			for i := range points {
				points[i].Latitude = offset / fixtureMetersPerDegree
			}
			cfg := fixtureConfig()
			cfg.MovementMode, cfg.PathPolicyVersion = mode, coverage.ExperimentalPathPolicyV85
			snapshot := &roadsideSnapshot{windowSnapshot: &windowSnapshot{roads: append(roads, path)}, pathID: path.id, pathTags: json.RawMessage(`{"highway":"footway"}`)}
			result, err := Evaluate(context.Background(), snapshot, points, cfg)
			if err != nil {
				t.Fatal(err)
			}
			prepared, err := Prepare(context.Background(), snapshot, result, time.Unix(1, 0))
			if err != nil || len(prepared) != 1 || prepared[0].Segment.SegmentID != roads[0].id || prepared[0].CoveredMeters < 170 || prepared[0].DisplayClass != "ordinary" {
				t.Fatalf("offset=%f mode=%s invalid road-only attribution: %+v error=%v", offset, mode, prepared, err)
			}
			// Public park context must prevent the inference even when a path is
			// unnamed, paved and parallel at the same lateral offset.
			snapshot.pathTags = json.RawMessage(`{"highway":"footway","workouts:park_id":"synthetic-park"}`)
			parkResult, err := Evaluate(context.Background(), snapshot, points, cfg)
			if err != nil {
				t.Fatal(err)
			}
			parkPrepared, err := Prepare(context.Background(), snapshot, parkResult, time.Unix(1, 0))
			if err != nil {
				t.Fatal(err)
			}
			found := false
			for _, match := range parkPrepared {
				found = found || match.Segment.SegmentID == path.id && match.CoveredMeters > 170
			}
			if !found {
				t.Fatalf("offset=%f mode=%s independent park path lost: %+v", offset, mode, parkPrepared)
			}
		}
	}
}
