package maps

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"sort"

	"github.com/erhhung/workouts-explorer/internal/coverage/routepipeline"
	"github.com/erhhung/workouts-explorer/internal/osm"
)

type diagnosticInterval struct{ from, to float64 }

const diagnosticProximityWorkLimit = 16_000_000
const diagnosticSupportLinkLimit = 262_144

// Fractions use planar LineString length, matching PostGIS ST_LineSubstring.
// Only the proximity test uses a local meter projection around each observation.
func diagnosticNearbyIntervals(ctx context.Context, geometry json.RawMessage, points []osm.MatcherObservation, budget *int) ([]diagnosticInterval, error) {
	var line struct {
		Type        string      `json:"type"`
		Coordinates [][]float64 `json:"coordinates"`
	}
	if err := json.Unmarshal(geometry, &line); err != nil || line.Type != "LineString" || len(line.Coordinates) < 2 {
		return nil, fmt.Errorf("invalid diagnostic candidate geometry")
	}
	var total float64
	lengths := make([]float64, len(line.Coordinates)-1)
	for i, p := range line.Coordinates {
		if len(p) < 2 || math.IsNaN(p[0]) || math.IsNaN(p[1]) || math.IsInf(p[0], 0) || math.IsInf(p[1], 0) || math.Abs(p[0]) > 180 || math.Abs(p[1]) > 90 {
			return nil, fmt.Errorf("invalid diagnostic candidate coordinate")
		}
		if i > 0 {
			previous := line.Coordinates[i-1]
			lengths[i-1] = math.Hypot(p[0]-previous[0], p[1]-previous[1])
			total += lengths[i-1]
		}
	}
	if total <= 0 {
		return nil, nil
	}
	const metersPerDegree = 6371008.8 * math.Pi / 180
	var result []diagnosticInterval
	var traversed float64
	for edge, length := range lengths {
		if length == 0 {
			continue
		}
		a, b := line.Coordinates[edge], line.Coordinates[edge+1]
		var intervals []diagnosticInterval
		for _, point := range points {
			*budget -= 1
			if *budget < 0 {
				return nil, &routepipeline.LimitError{Field: "diagnostic proximity work", Limit: diagnosticProximityWorkLimit}
			}
			if *budget&255 == 0 {
				if err := ctx.Err(); err != nil {
					return nil, err
				}
			}
			sx := metersPerDegree * math.Cos(point.Latitude*math.Pi/180)
			x, y := (a[0]-point.Longitude)*sx, (a[1]-point.Latitude)*metersPerDegree
			dx, dy := (b[0]-a[0])*sx, (b[1]-a[1])*metersPerDegree
			r := point.RadiusMeters
			if math.Min(x, x+dx) > r || math.Max(x, x+dx) < -r || math.Min(y, y+dy) > r || math.Max(y, y+dy) < -r {
				continue
			}
			qa := dx*dx + dy*dy
			if qa == 0 {
				continue
			}
			qb := 2 * (x*dx + y*dy)
			qc := x*x + y*y - r*r
			discriminant := qb*qb - 4*qa*qc
			if discriminant <= 0 {
				continue
			}
			root := math.Sqrt(discriminant)
			low, high := math.Max(0, (-qb-root)/(2*qa)), math.Min(1, (-qb+root)/(2*qa))
			if high > low {
				intervals = append(intervals, diagnosticInterval{(traversed + low*length) / total, (traversed + high*length) / total})
			}
		}
		sort.Slice(intervals, func(i, j int) bool { return intervals[i].from < intervals[j].from })
		for _, interval := range intervals {
			if len(result) > 0 && interval.from <= result[len(result)-1].to+1e-12 {
				result[len(result)-1].to = math.Max(result[len(result)-1].to, interval.to)
			} else {
				if len(result) >= routepipeline.DefaultLimits().Portions {
					return nil, &routepipeline.LimitError{Field: "diagnostic evidence", Limit: routepipeline.DefaultLimits().Portions}
				}
				result = append(result, interval)
			}
		}
		traversed += length
	}
	return result, ctx.Err()
}
