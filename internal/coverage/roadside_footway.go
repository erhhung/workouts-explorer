package coverage

import (
	"context"
	"math"
	"strings"

	"github.com/erhhung/workouts-explorer/internal/osm"
)

const roadsideGeometryToleranceMeters = 2.0
const roadsideParallelToleranceDegrees = 25.0

// Inference uses public projected geometry, not the GPS search/drift allowance.
// The road must independently advertise a sidewalk on this side of the street.
func inferredRoadsideFootways(ctx context.Context, policy pathPolicy, candidates []osm.MatcherCandidate, byObservation map[int][]int, geometry RoadGeometryRules) (map[int]int, error) {
	result := make(map[int]int)
	if policy.version != ExperimentalPathPolicyV85 || (policy.mode != MovementFoot && policy.mode != MovementBicycle) {
		return result, ctx.Err()
	}
	g, checks := compiledGraph{ctx: ctx}, uint(0)
	for index, path := range candidates {
		if g.canceled(&checks) {
			return nil, ctx.Err()
		}
		if !untypedRoadsideFootway(path, policy) {
			continue
		}
		bestSeparation := math.Inf(1)
		for _, roadIndex := range byObservation[path.ObservationIndex] {
			if g.canceled(&checks) {
				return nil, ctx.Err()
			}
			road := candidates[roadIndex]
			roadTags := policy.decodedTags(road.Tags)
			if road.RegionID != path.RegionID || road.GenerationID != path.GenerationID ||
				road.SourceWayID <= 0 || road.Highway == "service" || !policy.drivableRoad(road.Highway, roadTags) ||
				!policy.eligible(road.Highway, road.Tags) || road.DistanceMeters > footRoadDriftSearchRadiusMeters ||
				!parallelTangents(road.TangentDegrees, path.TangentDegrees, roadsideParallelToleranceDegrees) {
				continue
			}
			pathTags := policy.decodedTags(path.Tags)
			if normalizedLayer(pathTags) != normalizedLayer(roadTags) || elevatedOrUnderground(roadTags) ||
				!finite(path.ProjectedLongitude) || !finite(path.ProjectedLatitude) ||
				!finite(road.ProjectedLongitude) || !finite(road.ProjectedLatitude) {
				continue
			}
			offset := localPoint(GeographicObservation{Longitude: road.ProjectedLongitude, Latitude: road.ProjectedLatitude}, path.ProjectedLongitude, path.ProjectedLatitude)
			bearing := *road.TangentDegrees * math.Pi / 180
			along := math.Abs(offset.X*math.Sin(bearing) + offset.Y*math.Cos(bearing))
			if along > roadsideGeometryToleranceMeters {
				continue
			}
			left := math.Sin(bearing)*offset.Y-math.Cos(bearing)*offset.X >= 0
			if !roadHasSidewalk(roadTags, left) {
				continue
			}
			separation := math.Hypot(offset.X, offset.Y)
			if separation > roadsideCorridorMeters(road.Highway, roadTags, geometry) || separation >= bestSeparation {
				continue
			}
			result[index], bestSeparation = roadIndex, separation
		}
	}
	return result, ctx.Err()
}

func untypedRoadsideFootway(candidate osm.MatcherCandidate, policy pathPolicy) bool {
	if candidate.Highway != "footway" || candidate.SourceWayID <= 0 || candidate.LengthMeters <= 0 ||
		candidate.TangentDegrees == nil || candidate.DistanceMeters > footRoadCandidateSearchRadiusMeters ||
		candidate.Name != nil && strings.TrimSpace(*candidate.Name) != "" {
		return false
	}
	tags := policy.decodedTags(candidate.Tags)
	if !policy.eligible(candidate.Highway, candidate.Tags) || independentPedestrianPath(candidate) ||
		policy.privatePedestrianAccess(candidate.Highway, tags) || elevatedOrUnderground(tags) || tags["bicycle"] == "designated" {
		return false
	}
	for _, key := range []string{"footway", "route", "designation", "sac_scale", "trail_visibility", "workouts:park_id", "leisure", "landuse", "indoor", "segregated"} {
		if tags[key] != "" && tags[key] != "no" {
			return false
		}
	}
	switch tags["surface"] {
	case "", "paved", "asphalt", "concrete", "concrete:plates", "paving_stones", "sett":
		return true
	default:
		return false
	}
}

func elevatedOrUnderground(tags map[string]string) bool {
	return tags["bridge"] != "" && tags["bridge"] != "no" || tags["tunnel"] != "" && tags["tunnel"] != "no"
}

func normalizedLayer(tags map[string]string) string {
	if tags["layer"] == "" {
		return "0"
	}
	return tags["layer"]
}

func roadHasSidewalk(tags map[string]string, left bool) bool {
	side := "right"
	if left {
		side = "left"
	}
	if value := tags["sidewalk:"+side]; value != "" {
		return value == "yes" || value == "separate"
	}
	if value := tags["sidewalk:both"]; value != "" {
		return value == "yes" || value == "separate"
	}
	value := tags["sidewalk"]
	return value == "yes" || value == "both" || value == "separate" || value == side
}

func roadsideCorridorMeters(highway string, tags map[string]string, rules RoadGeometryRules) float64 {
	width, explicit := estimatedRoadWidth(highway, tags, rules)
	parkingKnown := false
	for _, key := range []string{"parking:both", "parking:left", "parking:right", "parking:lane:both", "parking:lane:left", "parking:lane:right"} {
		parkingKnown = parkingKnown || tags[key] != ""
	}
	// A two-lane count describes moving traffic, not the whole curb-to-curb
	// residential street. Allow unknown curbside space only with sidewalk context.
	if !explicit && !parkingKnown && tags["name"] != "" {
		switch highway {
		case "residential", "unclassified", "living_street", "road":
			lanes, valid := positiveTagNumber(tags["lanes"], 12)
			if !valid {
				lanes = defaultLaneCount(highway)
			}
			width += math.Min(lanes, 2) * rules.ParkingLaneWidthMeters
		}
	}
	return math.Min(footRoadCandidateSearchRadiusMeters, width/2+rules.SidewalkSetbackMeters+roadsideGeometryToleranceMeters)
}
