// Package routepipeline evaluates one complete route against an OSM snapshot.
package routepipeline

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/erhhung/workouts-explorer/internal/coverage"
	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/google/uuid"
)

const WindowSize = 128
const OriginalPointLimit = 50000

type Snapshot interface {
	Candidates(context.Context, []osm.MatcherObservation, int) ([]osm.MatcherCandidate, error)
	IncidentEdges(context.Context, []uuid.UUID, int) ([]osm.MatcherIncidentEdge, error)
	ClipPortions(context.Context, []osm.MatcherPortionRef) ([]osm.MatcherClippedPortion, error)
	Generations(context.Context) ([]osm.MatcherGeneration, error)
	UnavailableRegions(context.Context, []osm.MatcherObservation) ([]osm.MatcherUnavailableRegion, error)
}

type Limits struct {
	SampledPoints      int
	Portions           int
	Segments           int
	Generations        int
	UnavailableRegions int
}

func DefaultLimits() Limits {
	return Limits{SampledPoints: 12000, Portions: 10000, Segments: 4096, Generations: 256, UnavailableRegions: 64}
}

type Config struct {
	PathPolicyVersion       coverage.PathPolicyVersion
	Rules                   coverage.Rules
	Sampling                coverage.SamplingRules
	RoadGeometry            coverage.RoadGeometryRules
	MovementMode            coverage.MovementMode
	Limits                  Limits
	RecoverProcessingLimits bool
	MemoizeSnapshot         bool
	ObserveCandidates       func([]osm.MatcherObservation, []osm.MatcherCandidate) `json:"-"`
	Diagnostics             *coverage.EvaluationDiagnostics                        `json:"-"`
}

type Counts struct {
	OriginalPoints, SampledPoints                        int
	MatchedPoints, AmbiguousPoints, UnmatchedPoints      int
	RejectedPoints, Traversals, Portions, UniqueSegments int
}

type Evidence struct {
	Portion          coverage.TraversedPortion
	Class            string
	Clipped          osm.MatcherClippedPortion
	RouteOrder       int
	FirstTraversedAt time.Time
	DisplayClass     string `json:",omitempty"`
}

type Stats struct {
	UnsupportedServicePortions                                            int `json:",omitempty"`
	Windows, Candidates, Suppressed, GraphNodes, GraphEdges, InvalidClips int
	Splits                                                                map[coverage.SplitReason]int
	WindowLimitRetries                                                    int `json:",omitempty"`
	LimitSkippedPoints                                                    int `json:",omitempty"`
	LimitSkippedEnhancements                                              int `json:",omitempty"`
}

type Result struct {
	Counts             Counts
	Evidence           []Evidence
	Generations        []osm.MatcherGeneration
	UnavailableRegions []osm.MatcherUnavailableRegion
	Stats              Stats
}

type LimitError struct {
	Field string
	Limit int
}

func (e *LimitError) Error() string {
	return fmt.Sprintf("coverage route %s exceeds its bound of %d", e.Field, e.Limit)
}

func MovementMode(typeKey, providerLabel string) coverage.MovementMode {
	value := strings.ToLower(typeKey + " " + providerLabel)
	for _, token := range []string{"cycl", "bicycl", "bike", "biking"} {
		if strings.Contains(value, token) {
			return coverage.MovementBicycle
		}
	}
	for _, token := range []string{"walk", "run", "hik", "foot", "climb", "trek"} {
		if strings.Contains(value, token) {
			return coverage.MovementFoot
		}
	}
	return coverage.MovementSharedPublic
}

type matchedPortion struct {
	portion          coverage.TraversedPortion
	class            string
	window           int
	routeOrder       int
	firstTraversedAt time.Time
}

func Evaluate(ctx context.Context, snapshot Snapshot, observations []coverage.GeographicObservation, cfg Config) (Result, error) {
	diagnostics := cfg.Diagnostics
	diagnostics.Begin(ctx, len(observations))
	defer diagnostics.Finish()
	if err := ctx.Err(); err != nil {
		return Result{}, err
	}
	if cfg.MemoizeSnapshot {
		if tuned, ok := snapshot.(interface{ OptimizeRouteQueries(context.Context) error }); ok {
			if err := tuned.OptimizeRouteQueries(ctx); err != nil {
				return Result{}, err
			}
		}
		snapshot = newCachedSnapshot(snapshot)
	}
	if cfg.ObserveCandidates != nil {
		// Observe complete reads after memoization, preserving grouped overflow recovery.
		snapshot = candidateObserver{Snapshot: snapshot, observe: cfg.ObserveCandidates}
	}
	diagnostics.Enter(coverage.EvaluationSampling)
	points := coverage.SampleGeographicObservations(observations, cfg.Sampling, cfg.Rules)
	diagnostics.Sampled(len(points), 0)
	if err := ctx.Err(); err != nil {
		return Result{}, err
	}
	if len(points) > cfg.Limits.SampledPoints {
		return Result{}, &LimitError{Field: "sampled points", Limit: cfg.Limits.SampledPoints}
	}
	if diagnostics != nil {
		planned := 0
		for start := 0; start < len(points); {
			end := start + 1
			for end < len(points) && coverage.GeographicGapReason(points[end-1], points[end], cfg.Rules) == "" {
				end++
			}
			planned += max(1, (end-start-1+WindowSize-2)/(WindowSize-1))
			start = end
		}
		diagnostics.Sampled(len(points), planned)
	}
	diagnostics.Enter(coverage.EvaluationSetup)
	allGenerations, err := snapshot.Generations(ctx)
	if err != nil {
		return Result{}, err
	}
	result := Result{Counts: Counts{OriginalPoints: len(observations), SampledPoints: len(points)}, Stats: Stats{Splits: make(map[coverage.SplitReason]int)}}
	options := coverage.DefaultOSMEvaluationOptions()
	options.Diagnostics = diagnostics
	options.PathPolicyVersion = cfg.PathPolicyVersion
	options.ResidentialContextGenerations = make(map[int64]bool, len(allGenerations))
	for _, generation := range allGenerations {
		if generation.ImporterVersion >= 4 {
			options.ResidentialContextGenerations[generation.GenerationID] = true
		}
	}
	options.RoadGeometry = cfg.RoadGeometry
	options.MaxCandidatesPerObservation = 16
	options.MovementMode = cfg.MovementMode
	options.Sampling.MinimumDistanceMeters = 0
	var portions []matchedPortion
	var windows []matchingWindow
	windowOrdinal := 0
	previousStatus := coverage.ObservationUnmatched
	var lastProcessingLimit error
	for legStart := 0; legStart < len(points); {
		if err := ctx.Err(); err != nil {
			return Result{}, err
		}
		legEnd := legStart + 1
		for legEnd < len(points) && coverage.GeographicGapReason(points[legEnd-1], points[legEnd], cfg.Rules) == "" {
			legEnd++
		}
		processingStart, groupStart := legStart, len(windows)
		appendWindow := func(start int, matched coverage.Result, stats coverage.OSMEvaluationStats, overlap bool) {
			windows = append(windows, matchingWindow{start: start, legStart: processingStart, legEnd: legEnd})
			result.addStats(stats, matched.Splits)
			// The decoder no longer sees the boundary pair. Preserve its candidate
			// precedence: rejected endpoints had candidates; unmatched endpoints did not.
			if start == legStart && legStart > 0 && previousStatus != coverage.ObservationUnmatched &&
				matched.Observations[0].Status != coverage.ObservationUnmatched {
				result.Stats.Splits[coverage.GeographicGapReason(points[legStart-1], points[legStart], cfg.Rules)]++
			}
			previousStatus = matched.Observations[len(matched.Observations)-1].Status
			skip := 0
			if overlap {
				skip = 1
			}
			for i := skip; i < len(matched.Observations); i++ {
				result.addObservation(matched.Observations[i].Status)
			}
			result.Counts.Traversals += len(matched.Traversals)
			for _, traversal := range matched.Traversals {
				class := traversalClass(traversal)
				for portionIndex, portion := range traversal.Portions {
					relativeOrder := traversal.FirstObservation
					if len(traversal.Portions) > 1 {
						relativeOrder += portionIndex * max(0, traversal.LastObservation-traversal.FirstObservation) / (len(traversal.Portions) - 1)
					}
					routeOrder := start + relativeOrder
					var firstTraversedAt time.Time
					if routeOrder >= 0 && routeOrder < len(points) {
						firstTraversedAt = points[routeOrder].Time
					}
					portions = append(portions, matchedPortion{portion: portion, class: class, window: windowOrdinal,
						routeOrder: routeOrder, firstTraversedAt: firstTraversedAt})
				}
			}
			windowOrdinal++
			diagnostics.CompletedWindow()
		}
		overlap := false
		for start := legStart; start < legEnd; {
			diagnostics.Window(coverage.EvaluationPrimary, windowOrdinal+1)
			matched, stats, end, err := matchPipelineWindow(ctx, snapshot, points, cfg.Rules, options, WindowSize, func(size int) (int, int) {
				return start, min(start+size, legEnd)
			}, cfg.RecoverProcessingLimits)
			if err != nil {
				failure, ok := err.(*exhaustedWindow)
				if !ok || failure.start != start || failure.end <= start || failure.end-start > 2 || (failure.end-start == 1 && overlap) {
					return Result{}, err
				}
				lastProcessingLimit = failure.cause
				result.Stats.WindowLimitRetries += failure.attempts
				skip := start
				if failure.end-start == 2 {
					if overlap {
						skip++ // The already accepted anchor is not the point to discard.
					} else {
						diagnostics.Attempt(start, start+1)
						single, singleStats, singleErr := coverage.MatchOSM(ctx, snapshot, points[start:start+1], cfg.Rules, options)
						if stopped := ctx.Err(); stopped != nil {
							return Result{}, stopped
						}
						if singleErr == nil {
							// One point can retain its status, but proves no traveled interval.
							single.Traversals = nil
							appendWindow(start, single, singleStats, false)
							skip++
						} else if recoverableProcessingLimit(singleErr) {
							lastProcessingLimit = singleErr
							result.Stats.WindowLimitRetries++
						} else {
							return Result{}, singleErr
						}
					}
				}
				result.Counts.UnmatchedPoints++
				result.Stats.LimitSkippedPoints++
				result.Stats.Splits[coverage.SplitProcessingLimit]++
				// Bound all supplemental rematches to the accepted side of the gap.
				for i := groupStart; i < len(windows); i++ {
					windows[i].legEnd = skip
				}
				start, processingStart, groupStart = skip+1, skip+1, len(windows)
				overlap, previousStatus = false, coverage.ObservationUnmatched
				continue
			}
			appendWindow(start, matched, stats, overlap)
			if end == legEnd {
				break
			}
			start = end - 1
			overlap = true
		}
		legStart = legEnd
	}
	diagnostics.Window(coverage.EvaluationNoWindow, 0)
	diagnostics.Enter(coverage.EvaluationSupplementalTurns)
	portions, stats, err := completeCrossWindowConnectedRoadTurns(ctx, snapshot, points, windows, portions, cfg.Rules, options, cfg.RecoverProcessingLimits)
	if err != nil {
		return Result{}, err
	}
	result.addSupplementalStats(stats)
	diagnostics.Window(coverage.EvaluationNoWindow, 0)
	diagnostics.Enter(coverage.EvaluationSupplementalTangents)
	portions, stats, err = replaceCrossWindowRoadTangents(ctx, snapshot, points, windows, portions, cfg.Rules, options, cfg.RecoverProcessingLimits)
	if err != nil {
		return Result{}, err
	}
	result.addSupplementalStats(stats)
	if len(portions) > cfg.Limits.Portions {
		return Result{}, &LimitError{Field: "portions", Limit: cfg.Limits.Portions}
	}

	diagnostics.Window(coverage.EvaluationNoWindow, 0)
	diagnostics.Enter(coverage.EvaluationClipping)
	segments := make(map[uuid.UUID]struct{})
	uniqueRefs := make([]osm.MatcherPortionRef, 0, len(portions))
	refIndexes := make(map[osm.MatcherPortionRef]int, len(portions))
	portionRefs := make([]int, len(portions))
	for i, item := range portions {
		if i&127 == 0 {
			if err := ctx.Err(); err != nil {
				return Result{}, err
			}
		}
		segments[item.portion.PhysicalSegmentID] = struct{}{}
		ref := osm.MatcherPortionRef{SegmentID: item.portion.PhysicalSegmentID, RegionID: item.portion.RegionID,
			GenerationID: item.portion.GenerationID, Direction: osm.MatcherDirection(item.portion.Direction),
			SourceFromFraction: item.portion.SourceFromFraction, SourceToFraction: item.portion.SourceToFraction}
		index, exists := refIndexes[ref]
		if !exists {
			index = len(uniqueRefs)
			refIndexes[ref] = index
			uniqueRefs = append(uniqueRefs, ref)
		}
		portionRefs[i] = index
	}
	if len(segments) > cfg.Limits.Segments {
		return Result{}, &LimitError{Field: "segments", Limit: cfg.Limits.Segments}
	}
	clipped := make([]osm.MatcherClippedPortion, len(uniqueRefs))
	for start := 0; start < len(uniqueRefs); start += cfg.Limits.Segments {
		if err := ctx.Err(); err != nil {
			return Result{}, err
		}
		end := min(start+cfg.Limits.Segments, len(uniqueRefs))
		diagnostics.Read(coverage.EvaluationClipping)
		batch, err := snapshot.ClipPortions(ctx, uniqueRefs[start:end])
		if err != nil {
			return Result{}, err
		}
		for _, item := range batch {
			item.Ordinal += start
			if item.Ordinal < start || item.Ordinal >= end {
				return Result{}, errors.New("OSM clipped portion response is invalid")
			}
			clipped[item.Ordinal] = item
		}
	}
	diagnostics.Enter(coverage.EvaluationClipValidation)
	usedGenerations := make(map[string]struct{})
	clear(segments)
	for i, item := range portions {
		if i&127 == 0 {
			if err := ctx.Err(); err != nil {
				return Result{}, err
			}
		}
		clip := clipped[portionRefs[i]]
		if !ValidClip(clip) {
			result.Stats.InvalidClips++
			continue
		}
		displayClass := item.portion.DisplayClass
		if displayClass == "parking-aisle" {
			if item.window < 0 || item.window >= len(windows) {
				return Result{}, errors.New("service evidence has no matching window")
			}
			window := windows[item.window]
			start, end := max(window.legStart, window.start-16), min(window.legEnd, window.start+WindowSize+16)
			supported, supportErr := coverage.ServiceTraversalSupported(ctx, clip.GeoJSON, points[start:end], cfg.Rules, 8)
			if supportErr != nil {
				return Result{}, supportErr
			}
			if !supported {
				result.Stats.UnsupportedServicePortions++
				continue
			}
		}
		result.Evidence = append(result.Evidence, Evidence{Portion: item.portion, Class: item.class, Clipped: clip,
			RouteOrder: item.routeOrder, FirstTraversedAt: item.firstTraversedAt, DisplayClass: displayClass})
		segments[clip.SegmentID] = struct{}{}
		usedGenerations[generationKey(clip.RegionID, clip.GenerationID)] = struct{}{}
	}
	for _, generation := range allGenerations {
		if _, used := usedGenerations[generationKey(generation.RegionID, generation.GenerationID)]; used {
			result.Generations = append(result.Generations, generation)
		}
	}
	if len(result.Generations) != len(usedGenerations) {
		return Result{}, errors.New("OSM generation provenance unavailable")
	}
	if len(result.Generations) > cfg.Limits.Generations {
		return Result{}, &LimitError{Field: "generations", Limit: cfg.Limits.Generations}
	}
	if len(result.Evidence) == 0 {
		if lastProcessingLimit != nil {
			return Result{}, lastProcessingLimit
		}
		regionPoints := points
		if len(regionPoints) > 256 {
			sampled := make([]coverage.GeographicObservation, 256)
			for i := range sampled {
				sampled[i] = regionPoints[i*(len(regionPoints)-1)/(len(sampled)-1)]
			}
			regionPoints = sampled
		}
		matcherPoints := make([]osm.MatcherObservation, len(regionPoints))
		for i, point := range regionPoints {
			matcherPoints[i] = osm.MatcherObservation{Longitude: point.Longitude, Latitude: point.Latitude}
		}
		diagnostics.Enter(coverage.EvaluationUnavailableRegions)
		result.UnavailableRegions, err = snapshot.UnavailableRegions(ctx, matcherPoints)
		if err != nil {
			return Result{}, err
		}
		if len(result.UnavailableRegions) > cfg.Limits.UnavailableRegions {
			return Result{}, &LimitError{Field: "unavailable regions", Limit: cfg.Limits.UnavailableRegions}
		}
	}
	result.Counts.Portions, result.Counts.UniqueSegments = len(result.Evidence), len(segments)
	if err := ctx.Err(); err != nil {
		return Result{}, err
	}
	diagnostics.Enter(coverage.EvaluationComplete)
	return result, nil
}

func generationKey(region string, generation int64) string {
	return fmt.Sprintf("%s\x00%d", region, generation)
}

func (r *Result) addObservation(status coverage.ObservationStatus) {
	switch status {
	case coverage.ObservationMatched:
		r.Counts.MatchedPoints++
	case coverage.ObservationAmbiguous:
		r.Counts.AmbiguousPoints++
	case coverage.ObservationRejected:
		r.Counts.RejectedPoints++
	default:
		r.Counts.UnmatchedPoints++
	}
}

func (r *Result) addStats(stats coverage.OSMEvaluationStats, splits []coverage.Split) {
	r.Stats.WindowLimitRetries += stats.WindowLimitRetries
	r.Stats.Windows++
	r.Stats.Candidates += stats.CandidateCount
	r.Stats.Suppressed += stats.SuppressedPedestrianCandidates
	r.Stats.GraphNodes += stats.GraphNodeCount
	r.Stats.GraphEdges += stats.GraphEdgeCount
	for _, split := range splits {
		r.Stats.Splits[split.Reason]++
	}
}

type supplementalStats struct{ windows, candidates, suppressed, graphNodes, graphEdges, retries, limited int }

func (r *Result) addSupplementalStats(stats supplementalStats) {
	r.Stats.Windows += stats.windows
	r.Stats.Candidates += stats.candidates
	r.Stats.Suppressed += stats.suppressed
	r.Stats.GraphNodes += stats.graphNodes
	r.Stats.GraphEdges += stats.graphEdges
	r.Stats.WindowLimitRetries += stats.retries
	r.Stats.LimitSkippedEnhancements += stats.limited
}

func ValidClip(clip osm.MatcherClippedPortion) bool {
	if clip.LengthMeters <= 0 || math.IsNaN(clip.LengthMeters) || math.IsInf(clip.LengthMeters, 0) {
		return false
	}
	var geometry struct {
		Type        string      `json:"type"`
		Coordinates [][]float64 `json:"coordinates"`
	}
	if json.Unmarshal(clip.GeoJSON, &geometry) != nil || geometry.Type != "LineString" || len(geometry.Coordinates) < 2 {
		return false
	}
	first := geometry.Coordinates[0]
	if len(first) < 2 || !finite(first[0]) || !finite(first[1]) {
		return false
	}
	for _, coordinate := range geometry.Coordinates[1:] {
		if len(coordinate) >= 2 && finite(coordinate[0]) && finite(coordinate[1]) && (coordinate[0] != first[0] || coordinate[1] != first[1]) {
			return true
		}
	}
	return false
}

func finite(value float64) bool { return !math.IsNaN(value) && !math.IsInf(value, 0) }

func completeCrossWindowConnectedRoadTurns(ctx context.Context, snapshot Snapshot, points []coverage.GeographicObservation, windows []matchingWindow, portions []matchedPortion, rules coverage.Rules, options coverage.OSMEvaluationOptions, recovery ...bool) ([]matchedPortion, supplementalStats, error) {
	stats := supplementalStats{}
	for i := 0; i+1 < len(portions); i++ {
		if i&127 == 0 {
			if err := ctx.Err(); err != nil {
				return nil, stats, err
			}
		}
		before, after := portions[i], portions[i+1]
		if before.window == after.window || before.window < 0 || before.window >= len(windows) || after.window < 0 || after.window >= len(windows) ||
			windows[before.window].legStart != windows[after.window].legStart ||
			before.portion.ContinuityClass != "road" || after.portion.ContinuityClass != "road" ||
			before.portion.LogicalPathID == "" || before.portion.LogicalPathID == after.portion.LogicalPathID ||
			before.portion.ToMeter-before.portion.FromMeter < 20 || after.portion.ToMeter-after.portion.FromMeter < 20 ||
			!directedPortionEndIsClipped(before.portion) || !directedPortionStartIsClipped(after.portion) {
			continue
		}
		window := windows[after.window]
		options.Diagnostics.Window(coverage.EvaluationSupplemental, after.window+1)
		rematched, matchStats, _, err := matchPipelineWindow(ctx, snapshot, points, rules, options, WindowSize,
			seamWindowBounds(window.legStart, window.legEnd, window.start, 1, 2), len(recovery) > 0 && recovery[0])
		if err != nil {
			if failure, ok := err.(*exhaustedWindow); ok {
				stats.retries += failure.attempts
				stats.limited++
				options.Diagnostics.Enter(coverage.EvaluationSupplementalTurns)
				continue
			}
			return nil, stats, err
		}
		stats.add(matchStats)
		options.Diagnostics.Enter(coverage.EvaluationSupplementalTurns)
	turnRematch:
		for _, traversal := range rematched.Traversals {
			flat := traversal.Portions
			for j := 0; j+1 < len(flat); j++ {
				newBefore, newAfter := flat[j], flat[j+1]
				if newBefore.PhysicalSegmentID != before.portion.PhysicalSegmentID || newBefore.Direction != before.portion.Direction ||
					newAfter.PhysicalSegmentID != after.portion.PhysicalSegmentID || newAfter.Direction != after.portion.Direction ||
					newBefore.SourceFromFraction > before.portion.SourceFromFraction+1e-6 || newBefore.SourceToFraction < before.portion.SourceToFraction-1e-6 ||
					newAfter.SourceFromFraction > after.portion.SourceFromFraction+1e-6 || newAfter.SourceToFraction < after.portion.SourceToFraction-1e-6 {
					continue
				}
				added := (newBefore.ToMeter - newBefore.FromMeter) + (newAfter.ToMeter - newAfter.FromMeter) -
					(before.portion.ToMeter - before.portion.FromMeter) - (after.portion.ToMeter - after.portion.FromMeter)
				if added > 1e-6 && added <= 35 {
					portions[i].portion, portions[i+1].portion = newBefore, newAfter
					break turnRematch
				}
			}
		}
	}
	return portions, stats, nil
}

func replaceCrossWindowRoadTangents(ctx context.Context, snapshot Snapshot, points []coverage.GeographicObservation, windows []matchingWindow, portions []matchedPortion, rules coverage.Rules, options coverage.OSMEvaluationOptions, recovery ...bool) ([]matchedPortion, supplementalStats, error) {
	stats := supplementalStats{}
	present := make(map[int]map[uuid.UUID]bool)
	for i, item := range portions {
		if i&127 == 0 {
			if err := ctx.Err(); err != nil {
				return nil, stats, err
			}
		}
		leg := windows[item.window].legStart
		if present[leg] == nil {
			present[leg] = make(map[uuid.UUID]bool)
		}
		present[leg][item.portion.PhysicalSegmentID] = true
	}
	for i := 1; i+1 < len(portions); i++ {
		if (i-1)&127 == 0 {
			if err := ctx.Err(); err != nil {
				return nil, stats, err
			}
		}
		before, selected, after := portions[i-1], portions[i], portions[i+1]
		if before.window != selected.window || selected.window == after.window || selected.window < 0 || selected.window >= len(windows) || after.window < 0 || after.window >= len(windows) ||
			windows[selected.window].legStart != windows[after.window].legStart ||
			before.portion.ContinuityClass != "road" || selected.portion.ContinuityClass != "road" || after.portion.ContinuityClass != "road" ||
			before.portion.LogicalPathID == "" || selected.portion.LogicalPathID == "" || after.portion.LogicalPathID == "" ||
			before.portion.LogicalPathID == after.portion.LogicalPathID || selected.portion.LogicalPathID == after.portion.LogicalPathID ||
			selected.portion.SourceFromFraction > 1e-6 || selected.portion.SourceToFraction < 1-1e-6 ||
			selected.portion.ToMeter-selected.portion.FromMeter < 20 || selected.portion.ToMeter-selected.portion.FromMeter > 60 {
			continue
		}
		const supplementalWindowSize = 192
		window := windows[after.window]
		options.Diagnostics.Window(coverage.EvaluationSupplemental, after.window+1)
		rematched, matchStats, _, err := matchPipelineWindow(ctx, snapshot, points, rules, options, supplementalWindowSize,
			seamWindowBounds(window.legStart, window.legEnd, window.start, 2, 3), len(recovery) > 0 && recovery[0])
		if err != nil {
			if failure, ok := err.(*exhaustedWindow); ok {
				stats.retries += failure.attempts
				stats.limited++
				options.Diagnostics.Enter(coverage.EvaluationSupplementalTangents)
				continue
			}
			return nil, stats, err
		}
		stats.add(matchStats)
		options.Diagnostics.Enter(coverage.EvaluationSupplementalTangents)
		replaced := false
		for _, traversal := range rematched.Traversals {
			flat := traversal.Portions
			for left := 0; left < len(flat) && !replaced; left++ {
				if flat[left].PhysicalSegmentID != before.portion.PhysicalSegmentID || flat[left].Direction != before.portion.Direction {
					continue
				}
				for right := left + 3; right < len(flat) && right <= left+6; right++ {
					if flat[right].PhysicalSegmentID != after.portion.PhysicalSegmentID || flat[right].Direction != after.portion.Direction {
						continue
					}
					var replacement []matchedPortion
					portions, replacement = replaceCrossWindowTangent(portions, i, flat[left+1:right], flat[right], before, selected, after, present[window.legStart])
					if len(replacement) > 0 {
						i += len(replacement) - 1
						replaced = true
						break
					}
				}
			}
		}
	}
	return portions, stats, nil
}

func (s *supplementalStats) add(stats coverage.OSMEvaluationStats) {
	s.retries += stats.WindowLimitRetries
	s.windows++
	s.candidates += stats.CandidateCount
	s.suppressed += stats.SuppressedPedestrianCandidates
	s.graphNodes += stats.GraphNodeCount
	s.graphEdges += stats.GraphEdgeCount
}

func replaceCrossWindowTangent(portions []matchedPortion, index int, middle []coverage.TraversedPortion, supplementalAfter coverage.TraversedPortion, before, selected, after matchedPortion, present map[uuid.UUID]bool) ([]matchedPortion, []matchedPortion) {
	distance := 0.0
	for i, portion := range middle {
		distance += portion.ToMeter - portion.FromMeter
		selectedTurnaround := len(middle) >= 2 && i < 2 && portion.PhysicalSegmentID == selected.portion.PhysicalSegmentID &&
			middle[0].Direction == selected.portion.Direction && middle[1].Direction != selected.portion.Direction
		if portion.ContinuityClass != "road" || !selectedTurnaround && (portion.PhysicalSegmentID == selected.portion.PhysicalSegmentID || present[portion.PhysicalSegmentID]) {
			return portions, nil
		}
	}
	if len(middle) < 2 || len(middle) > 5 || distance > 500 {
		return portions, nil
	}
	if selected.portion.LogicalPathID == before.portion.LogicalPathID && selected.portion.SourceFromFraction <= 1e-6 && selected.portion.SourceToFraction >= 1-1e-6 {
		returned := selected.portion
		if returned.Direction == coverage.SegmentForward {
			returned.Direction = coverage.SegmentReverse
		} else {
			returned.Direction = coverage.SegmentForward
		}
		middle = append([]coverage.TraversedPortion{selected.portion, returned}, middle...)
		distance += 2 * (selected.portion.ToMeter - selected.portion.FromMeter)
	}
	if len(middle) > 5 || distance > 500 {
		return portions, nil
	}
	replacement := make([]matchedPortion, len(middle))
	for i, portion := range middle {
		replacement[i] = matchedPortion{portion: portion, class: selected.class, window: after.window,
			routeOrder: selected.routeOrder, firstTraversedAt: selected.firstTraversedAt}
		present[portion.PhysicalSegmentID] = true
	}
	portions = append(portions, make([]matchedPortion, len(replacement)-1)...)
	copy(portions[index+len(replacement):], portions[index+1:len(portions)-len(replacement)+1])
	copy(portions[index:], replacement)
	afterIndex := index + len(replacement)
	if supplementalAfter.PhysicalSegmentID == portions[afterIndex].portion.PhysicalSegmentID && supplementalAfter.Direction == portions[afterIndex].portion.Direction {
		merged := portions[afterIndex].portion
		merged.FromMeter = math.Min(merged.FromMeter, supplementalAfter.FromMeter)
		merged.ToMeter = math.Max(merged.ToMeter, supplementalAfter.ToMeter)
		merged.SourceFromFraction = math.Min(merged.SourceFromFraction, supplementalAfter.SourceFromFraction)
		merged.SourceToFraction = math.Max(merged.SourceToFraction, supplementalAfter.SourceToFraction)
		portions[afterIndex].portion = merged
	}
	return portions, replacement
}

func directedPortionEndIsClipped(portion coverage.TraversedPortion) bool {
	if portion.Direction == coverage.SegmentReverse {
		return portion.SourceFromFraction > 1e-6
	}
	return portion.SourceToFraction < 1-1e-6
}

func directedPortionStartIsClipped(portion coverage.TraversedPortion) bool {
	if portion.Direction == coverage.SegmentReverse {
		return portion.SourceToFraction < 1-1e-6
	}
	return portion.SourceFromFraction > 1e-6
}

func traversalClass(traversal coverage.DecodedTraversal) string {
	for _, observation := range traversal.Observations {
		if observation.Status == coverage.ObservationAmbiguous {
			return "ambiguous"
		}
	}
	return "matched"
}
