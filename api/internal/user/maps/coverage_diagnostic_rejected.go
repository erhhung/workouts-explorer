package maps

import (
	"context"
	"fmt"
	"math"
	"sort"

	"github.com/erhhung/workouts-explorer/internal/coverage/routepipeline"
	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/google/uuid"
)

type diagnosticCandidateKey struct {
	segment    uuid.UUID
	region     string
	generation int64
}

type diagnosticCandidates struct {
	seen     map[diagnosticCandidateKey]*diagnosticCandidate
	points   []osm.MatcherObservation
	pointIDs map[osm.MatcherObservation]int
	links    int
	sequence int
	overflow bool
}

type diagnosticCandidate struct {
	order  int
	points map[int]struct{}
}

func (c *diagnosticCandidates) observe(points []osm.MatcherObservation, rows []osm.MatcherCandidate) {
	if c.seen == nil {
		c.seen = make(map[diagnosticCandidateKey]*diagnosticCandidate)
		c.pointIDs = make(map[osm.MatcherObservation]int)
	}
	for _, row := range rows {
		if row.ObservationIndex < 0 || row.ObservationIndex >= len(points) {
			continue
		}
		point := points[row.ObservationIndex]
		if point.RadiusMeters <= 0 || math.IsNaN(point.RadiusMeters) || math.IsInf(point.RadiusMeters, 0) || math.IsNaN(point.Latitude) || math.IsNaN(point.Longitude) || math.Abs(point.Latitude) > 90 || math.Abs(point.Longitude) > 180 {
			continue
		}
		key := diagnosticCandidateKey{row.SegmentID, row.RegionID, row.GenerationID}
		candidate := c.seen[key]
		if candidate == nil && len(c.seen) >= 2*routepipeline.DefaultLimits().Segments {
			c.overflow = true
			continue
		}
		id, known := c.pointIDs[point]
		if !known {
			if len(c.points) >= routepipeline.DefaultLimits().SampledPoints {
				c.overflow = true
				continue
			}
			id = len(c.points)
			c.points = append(c.points, point)
			c.pointIDs[point] = id
		}
		if candidate == nil {
			candidate = &diagnosticCandidate{order: c.sequence, points: make(map[int]struct{})}
			c.seen[key] = candidate
			c.sequence++
		}
		if _, exists := candidate.points[id]; !exists {
			if c.links >= diagnosticSupportLinkLimit {
				c.overflow = true
				continue
			}
			candidate.points[id] = struct{}{}
			c.links++
		}
	}
}

func hasSelectedDiagnosticEvidence(evidence []DiagnosticEvidence) bool {
	for _, item := range evidence {
		if item.Class != "rejected" {
			return true
		}
	}
	return false
}

func (c *diagnosticCandidates) appendRejected(ctx context.Context, snapshot routepipeline.Snapshot, result *DiagnosticResult) error {
	limits := routepipeline.DefaultLimits()
	if c.overflow {
		return &routepipeline.LimitError{Field: "diagnostic candidates", Limit: 2 * limits.Segments}
	}
	chosen := make(map[diagnosticCandidateKey]bool)
	for _, item := range result.Evidence {
		chosen[diagnosticCandidateKey{item.Clipped.SegmentID, item.Clipped.RegionID, item.Clipped.GenerationID}] = true
	}
	var keys []diagnosticCandidateKey
	for key := range c.seen {
		if !chosen[key] && key.segment != uuid.Nil {
			keys = append(keys, key)
		}
	}
	sort.Slice(keys, func(i, j int) bool { return c.seen[keys[i]].order < c.seen[keys[j]].order })
	if len(keys) > limits.Segments {
		return &routepipeline.LimitError{Field: "diagnostic rejected segments", Limit: limits.Segments}
	}
	if len(keys)+len(result.Evidence) > limits.Portions {
		return &routepipeline.LimitError{Field: "diagnostic evidence", Limit: limits.Portions}
	}
	if len(keys) == 0 {
		return nil
	}
	refs := make([]osm.MatcherPortionRef, len(keys))
	for i, key := range keys {
		refs[i] = osm.MatcherPortionRef{SegmentID: key.segment, RegionID: key.region, GenerationID: key.generation, Direction: osm.MatcherForward, SourceFromFraction: 0, SourceToFraction: 1}
	}
	clips, err := snapshot.ClipPortions(ctx, refs)
	if err != nil {
		return err
	}
	var nearby []osm.MatcherPortionRef
	budget := diagnosticProximityWorkLimit
	seenFull := make(map[int]bool)
	sort.Slice(clips, func(i, j int) bool { return clips[i].Ordinal < clips[j].Ordinal })
	for _, clip := range clips {
		if clip.Ordinal < 0 || clip.Ordinal >= len(refs) || seenFull[clip.Ordinal] {
			return fmt.Errorf("invalid rejected diagnostic clip ordinal")
		}
		seenFull[clip.Ordinal] = true
		ref := refs[clip.Ordinal]
		if !diagnosticClipMatches(clip, ref) {
			return fmt.Errorf("rejected diagnostic clip identity changed")
		}
		if !routepipeline.ValidClip(clip) {
			continue
		}
		candidate := c.seen[keys[clip.Ordinal]]
		ids := make([]int, 0, len(candidate.points))
		for id := range candidate.points {
			ids = append(ids, id)
		}
		sort.Ints(ids)
		points := make([]osm.MatcherObservation, len(ids))
		for i, id := range ids {
			points[i] = c.points[id]
		}
		intervals, err := diagnosticNearbyIntervals(ctx, clip.GeoJSON, points, &budget)
		if err != nil {
			return err
		}
		for _, interval := range intervals {
			if len(nearby)+len(result.Evidence) >= limits.Portions {
				return &routepipeline.LimitError{Field: "diagnostic evidence", Limit: limits.Portions}
			}
			part := ref
			part.SourceFromFraction = interval.from
			part.SourceToFraction = interval.to
			nearby = append(nearby, part)
		}
	}
	clips = nil
	for start := 0; start < len(nearby); start += limits.Segments {
		end := min(start+limits.Segments, len(nearby))
		batch, err := snapshot.ClipPortions(ctx, nearby[start:end])
		if err != nil {
			return err
		}
		for _, clip := range batch {
			if clip.Ordinal < 0 || clip.Ordinal >= end-start {
				return fmt.Errorf("invalid rejected diagnostic clip ordinal")
			}
			clip.Ordinal += start
			clips = append(clips, clip)
		}
	}
	all, err := snapshot.Generations(ctx)
	if err != nil {
		return err
	}
	generationKey := func(region string, generation int64) string { return fmt.Sprintf("%s/%d", region, generation) }
	available := make(map[string]osm.MatcherGeneration)
	for _, value := range all {
		available[generationKey(value.RegionID, value.GenerationID)] = value
	}
	used := make(map[string]bool)
	for _, value := range result.Generations {
		used[generationKey(value.RegionID, value.GenerationID)] = true
	}
	seen := make(map[int]bool)
	sort.Slice(clips, func(i, j int) bool { return clips[i].Ordinal < clips[j].Ordinal })
	for _, clip := range clips {
		if clip.Ordinal < 0 || clip.Ordinal >= len(nearby) || seen[clip.Ordinal] {
			return fmt.Errorf("invalid rejected diagnostic clip ordinal")
		}
		seen[clip.Ordinal] = true
		if !diagnosticClipMatches(clip, nearby[clip.Ordinal]) {
			return fmt.Errorf("rejected diagnostic clip identity changed")
		}
		if !routepipeline.ValidClip(clip) {
			continue
		}
		id := generationKey(clip.RegionID, clip.GenerationID)
		generation, exists := available[id]
		if !exists {
			return fmt.Errorf("rejected diagnostic generation provenance unavailable")
		}
		if !used[id] {
			result.Generations = append(result.Generations, generation)
			used[id] = true
		}
		result.Evidence = append(result.Evidence, DiagnosticEvidence{ID: uuid.Must(uuid.NewV7()), Class: "rejected", Clipped: clip})
	}
	if len(result.Generations) > limits.Generations {
		return &routepipeline.LimitError{Field: "generations", Limit: limits.Generations}
	}
	return ctx.Err()
}

func diagnosticClipMatches(clip osm.MatcherClippedPortion, ref osm.MatcherPortionRef) bool {
	return clip.SegmentID == ref.SegmentID && clip.RegionID == ref.RegionID && clip.GenerationID == ref.GenerationID && clip.Direction == ref.Direction && clip.SourceFromFraction == ref.SourceFromFraction && clip.SourceToFraction == ref.SourceToFraction
}
