package coverage

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/google/uuid"
)

const earthRadiusMeters = 6371008.8
const deadEndEndpointProjectionToleranceMeters = 1.0

type GeographicObservation struct {
	Sequence        int
	Longitude       float64
	Latitude        float64
	Time            time.Time
	AccuracyMeters  float64
	HeadingDegrees  *float64
	HeadingAccuracy *float64
}

type OSMEvaluationOptions struct {
	PathPolicyVersion             PathPolicyVersion
	ResidentialContextGenerations map[int64]bool
	MaxCandidatesPerObservation   int
	MaxGraphNodes                 int
	MaxGraphEdges                 int
	MovementMode                  MovementMode
	Sampling                      SamplingRules
	RoadGeometry                  RoadGeometryRules
	Diagnostics                   *EvaluationDiagnostics `json:"-"`
}

// OSMEvaluationLimitError identifies deterministic graph-expansion limits.
type OSMEvaluationLimitError struct {
	Field string
	Limit int
}

func (e *OSMEvaluationLimitError) Error() string {
	return fmt.Sprintf("OSM evaluation %s bound exceeded", e.Field)
}

func DefaultOSMEvaluationOptions() OSMEvaluationOptions {
	return OSMEvaluationOptions{
		MaxCandidatesPerObservation: 32,
		MaxGraphNodes:               2048,
		MaxGraphEdges:               4096,
		MovementMode:                MovementSharedPublic,
		Sampling:                    ExperimentalSamplingRules(),
		RoadGeometry:                DefaultRoadGeometryRules(),
	}
}

type OSMEvaluationStats struct {
	WindowLimitRetries             int `json:",omitempty"` // Discarded bounded attempts before a successful window rematch.
	CandidateCount                 int
	GraphNodeCount                 int
	GraphEdgeCount                 int
	ExpansionLayers                int // Loads of unseen adjacency, excluding cached distance corrections.
	InputObservationCount          int
	SampledObservationCount        int
	SuppressedPedestrianCandidates int
}

type osmTopology interface {
	Candidates(context.Context, []osm.MatcherObservation, int) ([]osm.MatcherCandidate, error)
	IncidentEdges(context.Context, []uuid.UUID, int) ([]osm.MatcherIncidentEdge, error)
}

// MatchOSM bridges private observations to the read-only public OSM snapshot.
// It is an experimental evaluator: every physical edge is considered in both
// directions until ADR 0009 accepts mode/access policy.
func MatchOSM(ctx context.Context, topology osmTopology, input []GeographicObservation, rules Rules, options OSMEvaluationOptions) (Result, OSMEvaluationStats, error) {
	if err := ctx.Err(); err != nil {
		return Result{}, OSMEvaluationStats{}, err
	}
	if topology == nil || len(input) == 0 {
		return Result{RulesVersion: rules.Version, MinimumTraversalMeters: rules.MinTraversalLengthMeters}, OSMEvaluationStats{}, nil
	}
	inputCount := len(input)
	options.Diagnostics.Enter(EvaluationSampling)
	input = SampleGeographicObservations(input, options.Sampling, rules)
	if err := ctx.Err(); err != nil {
		return Result{}, OSMEvaluationStats{}, err
	}
	if options.MaxCandidatesPerObservation < 1 ||
		options.MaxGraphNodes < 1 || options.MaxGraphEdges < 1 || !options.RoadGeometry.valid() {
		return Result{}, OSMEvaluationStats{}, fmt.Errorf("invalid OSM evaluation bounds")
	}
	options.Diagnostics.Enter(EvaluationCandidatesProcess)
	origin := input[0]
	observations := make([]Observation, len(input))
	supplied := make([][]Candidate, len(input))
	physical := make(map[uuid.UUID]physicalSegment)
	roadsideSegments := make(map[uuid.UUID]bool)
	policy := pathPolicyForVersion(options.MovementMode, options.PathPolicyVersion).withDecodedTags()
	if policy.version != ExperimentalPathPolicyV82 && policy.version != ExperimentalPathPolicyV83 && policy.version != ExperimentalPathPolicyV84 && policy.version != ExperimentalPathPolicyV85 {
		return Result{}, OSMEvaluationStats{}, fmt.Errorf("unsupported path policy")
	}
	stats := OSMEvaluationStats{InputObservationCount: inputCount, SampledObservationCount: len(input)}
	for i := range input {
		if i&127 == 0 {
			if err := ctx.Err(); err != nil {
				return Result{}, stats, err
			}
		}
		observations[i] = Observation{input[i].Sequence, localPoint(origin, input[i].Longitude, input[i].Latitude), input[i].Time,
			input[i].AccuracyMeters, input[i].HeadingDegrees, input[i].HeadingAccuracy}
	}

	for batchStart := 0; batchStart < len(input); batchStart += 256 {
		if err := ctx.Err(); err != nil {
			return Result{}, stats, err
		}
		batchEnd := min(len(input), batchStart+256)
		query := make([]osm.MatcherObservation, batchEnd-batchStart)
		for i := batchStart; i < batchEnd; i++ {
			accuracy := effectiveAccuracy(input[i].AccuracyMeters, rules)
			radius := math.Min(rules.MaxCandidateDistanceMeters, rules.AccuracyRadiusMultiplier*accuracy)
			if (options.MovementMode == MovementFoot || options.MovementMode == MovementBicycle) && radius < footRoadDriftSearchRadiusMeters {
				radius = footRoadDriftSearchRadiusMeters
			}
			query[i-batchStart] = osm.MatcherObservation{
				Longitude: input[i].Longitude, Latitude: input[i].Latitude,
				RadiusMeters: radius,
			}
		}
		queryLimit := max(256, options.MaxCandidatesPerObservation*8)
		if queryLimit > 256 {
			queryLimit = 256
		}
		options.Diagnostics.Read(EvaluationCandidatesRead)
		candidates, err := topology.Candidates(ctx, query, queryLimit)
		options.Diagnostics.Candidates(len(candidates))
		if err != nil {
			return Result{}, stats, err
		}
		options.Diagnostics.Enter(EvaluationCandidatesProcess)
		stats.CandidateCount += len(candidates)
		if policy.sharedAccessPolicy() && options.ResidentialContextGenerations != nil {
			copied := append([]osm.MatcherCandidate(nil), candidates...)
			for i := range copied {
				copied[i].Tags, err = options.residentialTags(copied[i].Tags, copied[i].GenerationID)
				if err != nil {
					return Result{}, stats, err
				}
			}
			candidates = copied
		}
		if policy.sharedAccessPolicy() {
			filtered := make([]osm.MatcherCandidate, 0, len(candidates))
			for i, candidate := range candidates {
				if i&127 == 0 {
					if err := ctx.Err(); err != nil {
						return Result{}, stats, err
					}
				}
				index := batchStart + candidate.ObservationIndex
				if index < batchStart || index >= batchEnd {
					return Result{}, stats, fmt.Errorf("OSM candidate returned an invalid observation index")
				}
				if policy.parkingCandidate(candidate.Highway, decodeTags(candidate.Tags)) &&
					(candidate.DistanceMeters > 8 || !observationWindowAligned(index, observations, candidate.TangentDegrees, rules)) {
					continue
				}
				filtered = append(filtered, candidate)
			}
			candidates = filtered
		}
		preferred, sidewalkSupport, suppressed, err := attributionCandidatesContext(ctx, options.MovementMode, policy, candidates, options.RoadGeometry, roadsideSegments)
		if err != nil {
			return Result{}, stats, err
		}
		preferred, err = limitAttributionCandidatesContext(ctx, preferred, sidewalkSupport, options.MaxCandidatesPerObservation)
		if err != nil {
			return Result{}, stats, err
		}
		stats.SuppressedPedestrianCandidates += suppressed
		for i, candidate := range preferred {
			if i&127 == 0 {
				if err := ctx.Err(); err != nil {
					return Result{}, stats, err
				}
			}
			observationIndex := batchStart + candidate.ObservationIndex
			if observationIndex < batchStart || observationIndex >= batchEnd {
				return Result{}, stats, fmt.Errorf("OSM candidate returned an invalid observation index")
			}
			segment := physicalFromCandidate(candidate)
			segment.policy = policy
			if !policy.eligible(segment.highway, segment.tags) {
				continue
			}
			parking := policy.parkingCandidate(candidate.Highway, decodeTags(candidate.Tags))
			physical[segment.id] = segment
			projected := localPoint(origin, candidate.ProjectedLongitude, candidate.ProjectedLatitude)
			forwardTangent := candidate.TangentDegrees
			reverseTangent := reverseHeading(candidate.TangentDegrees)
			forward, reverse := policy.directions(segment.tags, segment.motorForward, segment.motorReverse)
			attributionOffset := roadAttributionOffset(options.MovementMode, candidate.Highway, candidate.Tags, options.RoadGeometry, policy)
			if parking {
				attributionOffset = 0
			}
			if supportDistance, supported := sidewalkSupport[roadSupportKey(candidate)]; supported {
				attributionOffset = math.Max(attributionOffset, candidate.DistanceMeters-supportDistance+options.RoadGeometry.DirectionalDriftMeters)
			} else if !parking && candidate.DistanceMeters <= footRoadCandidateSearchRadiusMeters &&
				observationWindowAligned(observationIndex, observations, candidate.TangentDegrees, rules) {
				attributionOffset += options.RoadGeometry.DirectionalDriftMeters
			}
			pathSwitchCost := candidatePathSwitchCost(options.MovementMode, candidate)
			continuityClass, continuityClassCost := candidateContinuityClass(options.MovementMode, candidate, policy)
			rawDistanceCostWeight := 0.0
			if options.MovementMode == MovementFoot || options.MovementMode == MovementBicycle {
				if policy.drivableRoad(candidate.Highway, decodeTags(candidate.Tags)) && !parking {
					rawDistanceCostWeight = 0.01
				}
			}
			if forward {
				supplied[observationIndex] = append(supplied[observationIndex], Candidate{
					SegmentID: directedID(segment.id, true), Projected: projected,
					AlongMeters: candidate.Fraction * candidate.LengthMeters, DistanceMeters: candidate.DistanceMeters,
					AttributionOffsetMeters: attributionOffset, TangentDegrees: forwardTangent,
					PathGroupID: candidate.LogicalPathID.String(), PathSwitchCost: pathSwitchCost,
					PhysicalGroupID: candidate.SegmentID.String(), UTurnCost: 4,
					RawDistanceCostWeight: rawDistanceCostWeight,
					ContinuityClass:       continuityClass, ContinuityClassCost: continuityClassCost,
				})
			}
			if reverse {
				supplied[observationIndex] = append(supplied[observationIndex], Candidate{
					SegmentID: directedID(segment.id, false), Projected: projected,
					AlongMeters: (1 - candidate.Fraction) * candidate.LengthMeters, DistanceMeters: candidate.DistanceMeters,
					AttributionOffsetMeters: attributionOffset, TangentDegrees: reverseTangent,
					PathGroupID: candidate.LogicalPathID.String(), PathSwitchCost: pathSwitchCost,
					PhysicalGroupID: candidate.SegmentID.String(), UTurnCost: 4,
					RawDistanceCostWeight: rawDistanceCostWeight,
					ContinuityClass:       continuityClass, ContinuityClassCost: continuityClassCost,
				})
			}
		}
	}

	options.Diagnostics.Enter(EvaluationGraphExpand)
	if err := expandOSMGraph(ctx, topology, physical, policy, options, rules.MaxNetworkDistanceMeters, &stats); err != nil {
		return Result{}, stats, err
	}
	options.Diagnostics.Enter(EvaluationGraphBuild)
	for id, inferred := range roadsideSegments {
		if segment, exists := physical[id]; inferred && exists {
			segment.transitionOnly, segment.accessoryConnector = true, true
			physical[id] = segment
		}
	}
	if err := applyDeadEndEndpointAllowanceContext(ctx, options.MovementMode, supplied, physical, options.RoadGeometry, policy); err != nil {
		return Result{}, stats, err
	}
	graph := Graph{Segments: make([]DirectedSegment, 0, len(physical)*2)}
	if options.MovementMode == MovementFoot || options.MovementMode == MovementBicycle {
		graph.MaxContinuityConnectorMeters = maxContinuityConnectorMeters
		graph.MaxDrivewayConnectorMeters = maxDrivewayConnectorMeters
		graph.MaxAccessoryConnectorMeters = maxAccessoryConnectorMeters
		graph.MaxParkingAisleConnectorMeters = maxParkingAisleConnectorMeters
	}
	ids := make([]uuid.UUID, 0, len(physical))
	for id := range physical {
		if len(ids)&127 == 0 {
			if err := ctx.Err(); err != nil {
				return Result{}, stats, err
			}
		}
		ids = append(ids, id)
	}
	sort.Slice(ids, func(i, j int) bool { return ids[i].String() < ids[j].String() })
	for i, id := range ids {
		if i&127 == 0 {
			if err := ctx.Err(); err != nil {
				return Result{}, stats, err
			}
		}
		segment := physical[id]
		forward, reverse := policy.directions(segment.tags, segment.motorForward, segment.motorReverse)
		if forward {
			graph.Segments = append(graph.Segments, segment.directed(origin, true))
		}
		if reverse {
			graph.Segments = append(graph.Segments, segment.directed(origin, false))
		}
	}
	result, err := matchContextWithDiagnostics(ctx, observations, supplied, graph, rules, maxParkingRepairStates, maxParkingRepairStateBytes, options.Diagnostics)
	return result, stats, err
}

func applyDeadEndEndpointAllowance(mode MovementMode, candidates [][]Candidate, physical map[uuid.UUID]physicalSegment, rules RoadGeometryRules) {
	_ = applyDeadEndEndpointAllowanceContext(context.Background(), mode, candidates, physical, rules)
}

func applyDeadEndEndpointAllowanceContext(ctx context.Context, mode MovementMode, candidates [][]Candidate, physical map[uuid.UUID]physicalSegment, rules RoadGeometryRules, policies ...pathPolicy) error {
	policy := pathPolicyForVersion(mode, ExperimentalPathPolicyV83)
	if len(policies) > 0 {
		policy = policies[0]
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if (mode != MovementFoot && mode != MovementBicycle) || rules.DeadEndEndpointAllowanceMeters <= 0 {
		return nil
	}
	roadDegrees := make(map[uuid.UUID]int)
	var checks uint
	g := compiledGraph{ctx: ctx}
	for _, segment := range physical {
		if g.canceled(&checks) {
			return ctx.Err()
		}
		if !policy.drivableRoad(segment.highway, decodeTags(segment.tags)) || policy.parkingCandidate(segment.highway, decodeTags(segment.tags)) {
			continue
		}
		roadDegrees[segment.startNode]++
		roadDegrees[segment.endNode]++
	}
	for observationIndex := range candidates {
		if g.canceled(&checks) {
			return ctx.Err()
		}
		for candidateIndex := range candidates[observationIndex] {
			if g.canceled(&checks) {
				return ctx.Err()
			}
			candidate := &candidates[observationIndex][candidateIndex]
			physicalID, err := uuid.Parse(candidate.PhysicalGroupID)
			if err != nil {
				continue
			}
			segment, ok := physical[physicalID]
			if !ok || !policy.drivableRoad(segment.highway, decodeTags(segment.tags)) || policy.parkingCandidate(segment.highway, decodeTags(segment.tags)) || segment.length <= 0 {
				continue
			}
			fraction := candidate.AlongMeters / segment.length
			if candidate.SegmentID == directedID(physicalID, false) {
				fraction = 1 - fraction
			}
			nearStart := fraction*segment.length <= deadEndEndpointProjectionToleranceMeters
			nearEnd := (1-fraction)*segment.length <= deadEndEndpointProjectionToleranceMeters
			if (nearStart && roadDegrees[segment.startNode] == 1) || (nearEnd && roadDegrees[segment.endNode] == 1) {
				candidate.AttributionOffsetMeters += rules.DeadEndEndpointAllowanceMeters
			}
		}
	}
	return ctx.Err()
}

func candidateContinuityClass(mode MovementMode, candidate osm.MatcherCandidate, policies ...pathPolicy) (string, float64) {
	if mode != MovementFoot && mode != MovementBicycle {
		return "", 0
	}
	if class := continuityClassForWay(candidate.Highway, candidate.Tags, policies...); class != "" {
		return class, 8
	}
	return "", 0
}

func continuityClassForWay(highway string, rawTags json.RawMessage, policies ...pathPolicy) string {
	if pedestrianOnlyPath(highway, rawTags) {
		return "path"
	}
	policy := pathPolicyForVersion(MovementFoot, ExperimentalPathPolicyV83)
	if len(policies) > 0 && policies[0].version != "" {
		policy = policies[0]
	}
	if policy.drivableRoad(highway, decodeTags(rawTags)) {
		return "road"
	}
	return ""
}

func candidatePathSwitchCost(mode MovementMode, candidate osm.MatcherCandidate) float64 {
	if mode != MovementFoot && mode != MovementBicycle {
		return 0
	}
	if independentPedestrianPath(candidate) {
		return 2
	}
	return 0.75
}

func limitAttributionCandidates(candidates []osm.MatcherCandidate, sidewalkSupport map[string]float64, limit int) []osm.MatcherCandidate {
	result, _ := limitAttributionCandidatesContext(context.Background(), candidates, sidewalkSupport, limit)
	return result
}

func limitAttributionCandidatesContext(ctx context.Context, candidates []osm.MatcherCandidate, sidewalkSupport map[string]float64, limit int) ([]osm.MatcherCandidate, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	candidates = append([]osm.MatcherCandidate(nil), candidates...)
	sort.SliceStable(candidates, func(i, j int) bool {
		first, firstSupported := sidewalkSupport[roadSupportKey(candidates[i])]
		second, secondSupported := sidewalkSupport[roadSupportKey(candidates[j])]
		if firstSupported != secondSupported {
			return firstSupported
		}
		if firstSupported && first != second {
			return first < second
		}
		return candidates[i].DistanceMeters < candidates[j].DistanceMeters
	})
	counts := make(map[int]int)
	result := make([]osm.MatcherCandidate, 0, min(len(candidates), limit))
	for i, candidate := range candidates {
		if i&127 == 0 {
			if err := ctx.Err(); err != nil {
				return nil, err
			}
		}
		if counts[candidate.ObservationIndex] >= limit {
			continue
		}
		counts[candidate.ObservationIndex]++
		result = append(result, candidate)
	}
	return result, ctx.Err()
}

func attributionCandidates(mode MovementMode, policy pathPolicy, candidates []osm.MatcherCandidate, geometry RoadGeometryRules) ([]osm.MatcherCandidate, map[string]float64, int) {
	result, support, suppressed, _ := attributionCandidatesContext(context.Background(), mode, policy, candidates, geometry)
	return result, support, suppressed
}

func attributionCandidatesContext(ctx context.Context, mode MovementMode, policy pathPolicy, candidates []osm.MatcherCandidate, geometry RoadGeometryRules, roadsideSegments ...map[uuid.UUID]bool) ([]osm.MatcherCandidate, map[string]float64, int, error) {
	policy = policy.withDecodedTags()
	if err := ctx.Err(); err != nil {
		return nil, nil, 0, err
	}
	var checks uint
	g := compiledGraph{ctx: ctx}
	roadNearby := make(map[int]bool)
	sidewalkSupport := make(map[string]float64)
	nearestCrossing := make(map[int]osm.MatcherCandidate)
	byObservation := make(map[int][]int)
	if mode == MovementFoot || mode == MovementBicycle {
		for index, candidate := range candidates {
			if g.canceled(&checks) {
				return nil, nil, 0, ctx.Err()
			}
			byObservation[candidate.ObservationIndex] = append(byObservation[candidate.ObservationIndex], index)
			if candidate.DistanceMeters <= footRoadAttributionDistanceMeters && policy.drivableRoad(candidate.Highway, policy.decodedTags(candidate.Tags)) && !policy.parkingCandidate(candidate.Highway, policy.decodedTags(candidate.Tags)) && policy.eligible(candidate.Highway, candidate.Tags) {
				roadNearby[candidate.ObservationIndex] = true
			}
			if candidate.DistanceMeters <= 10 && pedestrianCrossing(candidate) {
				prior, exists := nearestCrossing[candidate.ObservationIndex]
				if !exists || candidate.DistanceMeters < prior.DistanceMeters {
					nearestCrossing[candidate.ObservationIndex] = candidate
				}
			}
		}
		for _, road := range candidates {
			if g.canceled(&checks) {
				return nil, nil, 0, ctx.Err()
			}
			if !policy.drivableRoad(road.Highway, policy.decodedTags(road.Tags)) || policy.parkingCandidate(road.Highway, policy.decodedTags(road.Tags)) || !policy.eligible(road.Highway, road.Tags) || road.DistanceMeters > footRoadDriftSearchRadiusMeters {
				continue
			}
			// Support is observation-local; preserve source order without scanning
			// every other observation's candidates for each road candidate.
			for _, index := range byObservation[road.ObservationIndex] {
				sidewalk := candidates[index]
				if g.canceled(&checks) {
					return nil, nil, 0, ctx.Err()
				}
				if sidewalk.ObservationIndex != road.ObservationIndex || sidewalk.DistanceMeters > footRoadCandidateSearchRadiusMeters ||
					!sidewalkRoadSupport(sidewalk) || !parallelTangents(road.TangentDegrees, sidewalk.TangentDegrees, 25) ||
					road.DistanceMeters > sidewalk.DistanceMeters+roadAttributionOffset(mode, road.Highway, road.Tags, geometry)+5 {
					continue
				}
				key := roadSupportKey(road)
				if prior, exists := sidewalkSupport[key]; !exists || sidewalk.DistanceMeters < prior {
					sidewalkSupport[key] = sidewalk.DistanceMeters
				}
			}
			if crossing, exists := nearestCrossing[road.ObservationIndex]; exists && parallelTangents(road.TangentDegrees, crossing.TangentDegrees, 30) {
				key := roadSupportKey(road)
				if prior, supported := sidewalkSupport[key]; !supported || crossing.DistanceMeters < prior {
					sidewalkSupport[key] = crossing.DistanceMeters
				}
			}
		}
	}
	inferred, err := inferredRoadsideFootways(ctx, policy, candidates, byObservation, geometry)
	if err != nil {
		return nil, nil, 0, err
	}
	for pathIndex, roadIndex := range inferred {
		key, distance := roadSupportKey(candidates[roadIndex]), candidates[pathIndex].DistanceMeters
		if previous, exists := sidewalkSupport[key]; !exists || distance < previous {
			sidewalkSupport[key] = distance
		}
	}
	result := make([]osm.MatcherCandidate, 0, len(candidates))
	suppressed := 0
	for index, candidate := range candidates {
		if g.canceled(&checks) {
			return nil, nil, 0, ctx.Err()
		}
		_, roadside := inferred[index]
		if policy.version == ExperimentalPathPolicyV85 && candidate.Highway == "footway" {
			for _, classification := range roadsideSegments {
				previous, seen := classification[candidate.SegmentID]
				classification[candidate.SegmentID] = roadside && (!seen || previous)
			}
		}
		if !policy.eligible(candidate.Highway, candidate.Tags) {
			if (mode == MovementFoot || mode == MovementBicycle) && pedestrianRoadAccessory(candidate.Highway, decodeTags(candidate.Tags)) {
				suppressed++
			}
			continue
		}
		if roadside {
			suppressed++
			continue
		}
		if roadNearby[candidate.ObservationIndex] && pedestrianOnlyPath(candidate.Highway, candidate.Tags) && !independentPedestrianPath(candidate) {
			suppressed++
			continue
		}
		if crossing, exists := nearestCrossing[candidate.ObservationIndex]; exists &&
			dividedMajorCarriageway(candidate) && transverseTangents(candidate.TangentDegrees, crossing.TangentDegrees, 35) {
			suppressed++
			continue
		}
		result = append(result, candidate)
	}
	return result, sidewalkSupport, suppressed, ctx.Err()
}

func independentPedestrianPath(candidate osm.MatcherCandidate) bool {
	return independentPedestrianWay(candidate.Highway, candidate.Tags)
}

func independentPedestrianWay(highway string, rawTags json.RawMessage) bool {
	tags := decodeTags(rawTags)
	return pedestrianOnlyPath(highway, rawTags) && (tags["name"] != "" || tags["bridge"] == "yes")
}

func dividedMajorCarriageway(candidate osm.MatcherCandidate) bool {
	if candidate.Highway != "primary" && candidate.Highway != "secondary" {
		return false
	}
	tags := decodeTags(candidate.Tags)
	return tags["oneway"] == "yes" || tags["oneway"] == "1" || tags["oneway"] == "true"
}

func pedestrianCrossing(candidate osm.MatcherCandidate) bool {
	tags := decodeTags(candidate.Tags)
	return candidate.Highway == "footway" && (tags["footway"] == "crossing" || tags["footway"] == "traffic_island")
}

func transverseTangents(first, second *float64, parallelTolerance float64) bool {
	return first != nil && second != nil && finite(*first) && finite(*second) && !parallelTangents(first, second, parallelTolerance)
}

func observationWindowAligned(index int, observations []Observation, tangent *float64, rules Rules) bool {
	for i := max(0, index-2); i <= min(len(observations)-1, index+2); i++ {
		if heading, ok := observationHeading(i, observations, rules); ok && parallelTangents(tangent, &heading, 25) {
			return true
		}
	}
	return false
}

func sidewalkRoadSupport(candidate osm.MatcherCandidate) bool {
	tags := decodeTags(candidate.Tags)
	return candidate.Highway == "footway" && tags["footway"] == "sidewalk"
}

func parallelTangents(first, second *float64, maximumDifference float64) bool {
	if first == nil || second == nil || !finite(*first) || !finite(*second) {
		return false
	}
	difference := math.Mod(math.Abs(*first-*second), 180)
	return math.Min(difference, 180-difference) <= maximumDifference
}

func roadSupportKey(candidate osm.MatcherCandidate) string {
	return fmt.Sprintf("%d/%s/%s/%d", candidate.ObservationIndex, candidate.SegmentID, candidate.RegionID, candidate.GenerationID)
}

type physicalSegment struct {
	id                    uuid.UUID
	region                string
	generation            int64
	derivationVersion     int
	sourceWay             int64
	sourceWayVersion      int
	startNode, endNode    uuid.UUID
	logicalPath           uuid.UUID
	locality              *int64
	length                float64
	highway               string
	tags                  json.RawMessage
	motorForward          bool
	motorReverse          bool
	startLongitude        float64
	startLatitude         float64
	endLongitude          float64
	endLatitude           float64
	transitionOnly        bool
	continuityConnector   bool
	drivewayConnector     bool
	accessoryConnector    bool
	parkingAisleConnector bool
	policy                pathPolicy
}

func physicalFromCandidate(candidate osm.MatcherCandidate) physicalSegment {
	return physicalSegment{candidate.SegmentID, candidate.RegionID, candidate.GenerationID,
		candidate.DerivationVersion, candidate.SourceWayID, candidate.SourceWayVersion,
		candidate.StartGraphNodeID, candidate.EndGraphNodeID,
		candidate.LogicalPathID, candidate.LocalityRelationID, candidate.LengthMeters,
		candidate.Highway, candidate.Tags, candidate.MotorForwardAllowed, candidate.MotorReverseAllowed,
		candidate.StartLongitude, candidate.StartLatitude, candidate.EndLongitude, candidate.EndLatitude, false, false, false, false, false, pathPolicy{}}
}

func physicalFromEdge(edge osm.MatcherIncidentEdge) physicalSegment {
	return physicalSegment{edge.SegmentID, edge.RegionID, edge.GenerationID,
		edge.DerivationVersion, edge.SourceWayID, edge.SourceWayVersion,
		edge.StartGraphNodeID, edge.EndGraphNodeID,
		edge.LogicalPathID, edge.LocalityRelationID, edge.LengthMeters,
		edge.Highway, edge.Tags, edge.MotorForwardAllowed, edge.MotorReverseAllowed,
		edge.StartLongitude, edge.StartLatitude, edge.EndLongitude, edge.EndLatitude, false, false, false, false, false, pathPolicy{}}
}

func (segment physicalSegment) directed(origin GeographicObservation, forward bool) DirectedSegment {
	displayClass := ""
	if segment.policy.version != "" {
		displayClass = DisplayClass(segment.policy.version, segment.policy.mode, segment.highway, segment.tags)
		if segment.policy.version == ExperimentalPathPolicyV85 && segment.transitionOnly {
			displayClass = "connector"
		}
	}
	fromNode, toNode := segment.startNode, segment.endNode
	from := localPoint(origin, segment.startLongitude, segment.startLatitude)
	to := localPoint(origin, segment.endLongitude, segment.endLatitude)
	if !forward {
		fromNode, toNode, from, to = toNode, fromNode, to, from
	}
	locality := ""
	if segment.locality != nil {
		locality = fmt.Sprintf("%d", *segment.locality)
	}
	direction := SegmentForward
	if !forward {
		direction = SegmentReverse
	}
	return DirectedSegment{
		ID: directedID(segment.id, forward), PhysicalID: segment.id.String(), PhysicalSegmentID: segment.id,
		FromNode: fromNode.String(), ToNode: toNode.String(), From: from, To: to,
		LengthMeters: segment.length, LogicalPathID: segment.logicalPath.String(), LocalityID: locality,
		RegionID: segment.region, GenerationID: segment.generation,
		DerivationVersion: segment.derivationVersion, SourceWayID: segment.sourceWay,
		SourceWayVersion: segment.sourceWayVersion, Direction: direction, TransitionOnly: segment.transitionOnly,
		ContinuityConnector:   segment.continuityConnector,
		DrivewayConnector:     segment.drivewayConnector,
		AccessoryConnector:    segment.accessoryConnector,
		ParkingAisleConnector: segment.parkingAisleConnector,
		RoadConnector: segment.highway == "service" && !segment.policy.sharedNeighborhoodRoad(decodeTags(segment.tags)) &&
			!pedestrianParkingAisle(segment.highway, decodeTags(segment.tags)) || strings.HasSuffix(segment.highway, "_link"),
		IndependentPath: independentPedestrianWay(segment.highway, segment.tags),
		ContinuityClass: continuityClassForWay(segment.highway, segment.tags, segment.policy),
		DisplayClass:    displayClass,
	}
}

func directedID(id uuid.UUID, forward bool) string {
	if forward {
		return id.String() + "/f"
	}
	return id.String() + "/r"
}

func reverseHeading(heading *float64) *float64 {
	if heading == nil {
		return nil
	}
	value := math.Mod(*heading+180, 360)
	return &value
}

func localPoint(origin GeographicObservation, longitude, latitude float64) Point {
	lat0 := origin.Latitude * math.Pi / 180
	dLon := (longitude - origin.Longitude) * math.Pi / 180
	if dLon > math.Pi {
		dLon -= 2 * math.Pi
	} else if dLon < -math.Pi {
		dLon += 2 * math.Pi
	}
	return Point{earthRadiusMeters * math.Cos(lat0) * dLon, earthRadiusMeters * (latitude - origin.Latitude) * math.Pi / 180}
}
