package maps

import (
	"context"
	"encoding/json"
	"math"
	"os"
	"testing"

	"github.com/erhhung/workouts-explorer/internal/osm"
)

func TestDiagnosticProximityClipsLongAndZigzagLines(t *testing.T) {
	for _, test := range []struct {
		name        string
		coordinates [][]float64
		points      []osm.MatcherObservation
		parts       int
	}{
		{"two brief touches", [][]float64{{0, 0}, {0.02, 0}}, []osm.MatcherObservation{{Longitude: 0.001, RadiusMeters: 40}, {Longitude: 0.019, RadiusMeters: 40}}, 2},
		{"zigzag return", [][]float64{{-0.01, 0}, {0.01, 0}, {0.01, 0.01}, {0, 0.01}, {0, 0}, {-0.01, -0.01}}, []osm.MatcherObservation{{RadiusMeters: 40}}, 2},
		{"overlapping support", [][]float64{{0, 0}, {0.02, 0}}, []osm.MatcherObservation{{Longitude: 0.01, RadiusMeters: 40}, {Longitude: 0.0101, RadiusMeters: 40}}, 1},
		{"distant", [][]float64{{0, 0}, {0.02, 0}}, []osm.MatcherObservation{{Longitude: 0.01, Latitude: 0.01, RadiusMeters: 40}}, 0},
	} {
		t.Run(test.name, func(t *testing.T) {
			geometry, _ := json.Marshal(map[string]any{"type": "LineString", "coordinates": test.coordinates})
			budget := 16000000
			parts, err := diagnosticNearbyIntervals(context.Background(), geometry, test.points, &budget)
			if err != nil || len(parts) != test.parts {
				t.Fatalf("parts=%+v err=%v", parts, err)
			}
			var total float64
			for i := 1; i < len(test.coordinates); i++ {
				total += math.Hypot(test.coordinates[i][0]-test.coordinates[i-1][0], test.coordinates[i][1]-test.coordinates[i-1][1])
			}
			for _, part := range parts {
				if part.from < 0 || part.to > 1 || part.to <= part.from {
					t.Fatalf("invalid source interval %+v", part)
				}
				for sample := 0; sample <= 20; sample++ {
					remaining := (part.from + (part.to-part.from)*float64(sample)/20) * total
					var longitude, latitude float64
					for i := 1; i < len(test.coordinates); i++ {
						a, b := test.coordinates[i-1], test.coordinates[i]
						length := math.Hypot(b[0]-a[0], b[1]-a[1])
						if remaining <= length || i == len(test.coordinates)-1 {
							fraction := remaining / length
							longitude = a[0] + fraction*(b[0]-a[0])
							latitude = a[1] + fraction*(b[1]-a[1])
							break
						}
						remaining -= length
					}
					near := false
					for _, point := range test.points {
						dx := (longitude - point.Longitude) * 111195.0802335 * math.Cos(point.Latitude*math.Pi/180)
						dy := (latitude - point.Latitude) * 111195.0802335
						if math.Hypot(dx, dy) <= point.RadiusMeters+0.001 {
							near = true
						}
					}
					if !near {
						t.Fatalf("remote geometry survived clipping: interval %+v", part)
					}
				}
			}
		})
	}
}

func TestDiagnosticProximityPublicSegmentFixture(t *testing.T) {
	file := os.Getenv("DIAGNOSTIC_PUBLIC_SEGMENT_FIXTURE")
	if file == "" {
		t.Skip("explicit public OSM geometry fixture is required")
	}
	var fixtures []struct {
		SegmentID string                   `json:"segmentId"`
		Geometry  json.RawMessage          `json:"geometry"`
		Points    []osm.MatcherObservation `json:"points"`
	}
	data, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(data, &fixtures); err != nil {
		t.Fatal(err)
	}
	var report []map[string]any
	for _, fixture := range fixtures {
		budget := 16000000
		parts, err := diagnosticNearbyIntervals(context.Background(), fixture.Geometry, fixture.Points, &budget)
		if err != nil || len(parts) < 2 {
			t.Fatalf("public segment %s parts=%+v err=%v", fixture.SegmentID, parts, err)
		}
		var fraction float64
		var intervals []map[string]float64
		for _, part := range parts {
			fraction += part.to - part.from
			intervals = append(intervals, map[string]float64{"from": part.from, "to": part.to})
		}
		if fraction >= 0.5 {
			t.Fatalf("remote public geometry retained: %s fraction=%g", fixture.SegmentID, fraction)
		}
		report = append(report, map[string]any{"segmentId": fixture.SegmentID, "points": fixture.Points, "intervals": intervals})
	}
	if destination := os.Getenv("DIAGNOSTIC_PUBLIC_SEGMENT_RESULT"); destination != "" {
		data, _ := json.Marshal(report)
		if err := os.WriteFile(destination, data, 0600); err != nil {
			t.Fatal(err)
		}
	}
}
