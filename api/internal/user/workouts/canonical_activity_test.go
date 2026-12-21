package workouts_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	mapsapi "github.com/erhhung/workouts-explorer/api/internal/user/maps"
	workoutsapi "github.com/erhhung/workouts-explorer/api/internal/user/workouts"
	"github.com/erhhung/workouts-explorer/internal/healthautoexport"
	"github.com/google/uuid"
	"github.com/oapi-codegen/nullable"
)

func TestScanWorkoutCanonicalActivityDisplayKeepsRawKey(t *testing.T) {
	for _, label := range []string{"Outdoor Running", "Outdoor Walking", "Outdoor Cycling", "IndoorRunning", "IndoorWalking", "IndoorBike", "Running", "Unknown private activity"} {
		t.Run(label, func(t *testing.T) {
			id, sourceID, typeID := uuid.New(), uuid.New(), uuid.New()
			key := healthautoexport.NormalizedTypeKey(label)
			row := make(apitestutil.ActivityDisplayRow, 37)
			row[0], row[1], row[2], row[3], row[4] = id, sourceID, typeID, key, label
			indoor := true
			row[12] = &indoor
			workout, err := workoutsapi.ScanWorkout(row)
			if err != nil || workout.Id != apicore.CompactUUID(id) || workout.SourceId != apicore.CompactUUID(sourceID) || workout.Type.Id != apicore.CompactUUID(typeID) ||
				workout.Type.Key != key || workout.Type.DisplayName != healthautoexport.CanonicalActivityLabel(label) {
				t.Fatalf("workout=%+v err=%v", workout, err)
			}
		})
	}
}

func TestSummaryCanonicalActivityDisplayDoesNotMergeAliasIdentities(t *testing.T) {
	first, second := uuid.New(), uuid.New()
	firstKey, secondKey := healthautoexport.NormalizedTypeKey("Outdoor Bike"), healthautoexport.NormalizedTypeKey("Outdoor Cycling")
	zero := "0"
	tx := apitestutil.ActivityDisplayTx{
		Rows: []apitestutil.ActivityDisplayRow{
			{first, firstKey, "Outdoor Bike", int64(1), "60", nil, nil, int64(0), nil, int64(0), int64(0)},
			{second, secondKey, "Outdoor Cycling", int64(2), "120", nil, nil, int64(0), nil, int64(0), int64(0)},
		},
		Total: apitestutil.ActivityDisplayRow{apicore.StringPointer("180"), nil, nil, int64(0), &zero, int64(0), int64(0)},
	}
	items, totals, err := workoutsapi.QuerySummary(context.Background(), tx, apicore.ResolvedRange{})
	if err != nil || len(items) != 2 || totals.Count != 3 {
		t.Fatalf("summary=%+v totals=%+v err=%v", items, totals, err)
	}
	for index, id := range []uuid.UUID{first, second} {
		if items[index].Type.Id != apicore.CompactUUID(id) || items[index].Type.Key != []string{firstKey, secondKey}[index] || items[index].Type.DisplayName != "Outdoor Cycle" {
			t.Fatalf("alias identity was changed: %+v", items[index])
		}
	}
}

func TestSummaryMeasuredDistanceCountQueryAndScan(t *testing.T) {
	for _, test := range []struct {
		name                             string
		count, distanceCount, routeCount int64
		distance                         *string
	}{
		{"route-less measured subset", 3, 2, 0, apicore.StringPointer("12.00000000000000000001")},
		{"measured zero", 1, 1, 0, apicore.StringPointer("0")},
		{"routed without distance", 1, 0, 1, nil},
		{"empty", 0, 0, 0, nil},
	} {
		t.Run(test.name, func(t *testing.T) {
			var queries []string
			tx := apitestutil.ActivityDisplayTx{
				Total:   apitestutil.ActivityDisplayRow{apicore.StringPointer("0"), test.distance, nil, test.routeCount, nil, test.distanceCount, int64(0)},
				Queries: &queries,
			}
			if test.count > 0 {
				tx.Rows = []apitestutil.ActivityDisplayRow{{uuid.New(), "novel_activity", "Novel Activity", test.count, "0", test.distance, nil, test.routeCount, nil, test.distanceCount, int64(0)}}
			}
			items, totals, err := workoutsapi.QuerySummary(context.Background(), tx, apicore.ResolvedRange{})
			if err != nil || totals.Count != test.count || totals.DistanceCount != test.distanceCount || totals.RouteCount != test.routeCount || totals.Duration != "0" {
				t.Fatalf("items=%+v totals=%+v err=%v", items, totals, err)
			}
			if len(queries) != 2 {
				t.Fatalf("expected two summary queries, got %d", len(queries))
			}
			for _, query := range queries {
				for _, fragment := range []string{"count(metrics.distance)::bigint", "max(value) FILTER (WHERE metric='distance' AND unit='km') AS distance", "trim_scale(sum(metrics.distance))::text", "metric='total_energy' AND unit='kcal'", "count(route.workout_id)::bigint", "sum(metrics.distance) FILTER (WHERE route.workout_id IS NOT NULL)"} {
					if !strings.Contains(query, fragment) {
						t.Errorf("summary query missing %q", fragment)
					}
				}
			}
			if test.count > 0 {
				if len(items) != 1 || items[0].Totals.DistanceCount != test.distanceCount || items[0].Totals.RouteCount != test.routeCount {
					t.Fatalf("per-type scan=%+v", items)
				}
				if test.distance == nil {
					if !totals.Distance.IsNull() || !items[0].Totals.Distance.IsNull() {
						t.Fatal("unmeasured distance must remain null")
					}
				} else {
					for _, value := range []generated.SummaryTotals{totals, items[0].Totals} {
						metric, err := value.Distance.Get()
						if err != nil || metric.Value != *test.distance || metric.Unit != "km" {
							t.Fatalf("distance=%+v err=%v", metric, err)
						}
					}
				}
			} else {
				for _, metric := range []nullable.Nullable[generated.ExactMetric]{totals.Distance, totals.Energy, totals.RoutedDistance} {
					value, err := metric.Get()
					if err != nil || value.Value != "0" {
						t.Fatalf("empty metric=%+v err=%v", value, err)
					}
				}
			}
		})
	}
}

func TestSummaryMeasuredEnergyCountQueryAndScan(t *testing.T) {
	for _, test := range []struct {
		name            string
		count, measured int64
		energy          *string
	}{
		{"missing energy excluded", 3, 2, apicore.StringPointer("600")},
		{"measured zero included", 4, 3, apicore.StringPointer("600")},
		{"only measured zero", 2, 1, apicore.StringPointer("0")},
		{"all missing", 2, 0, nil},
		{"empty", 0, 0, nil},
	} {
		t.Run(test.name, func(t *testing.T) {
			var queries []string
			tx := apitestutil.ActivityDisplayTx{
				Total:   apitestutil.ActivityDisplayRow{apicore.StringPointer("0"), nil, test.energy, int64(0), nil, int64(0), test.measured},
				Queries: &queries,
			}
			if test.count > 0 {
				tx.Rows = []apitestutil.ActivityDisplayRow{{uuid.New(), "running", "Running", test.count, "0", nil, test.energy, int64(0), nil, int64(0), test.measured}}
			}
			items, totals, err := workoutsapi.QuerySummary(context.Background(), tx, apicore.ResolvedRange{})
			if err != nil || totals.Count != test.count || totals.EnergyCount != test.measured {
				t.Fatalf("items=%+v totals=%+v err=%v", items, totals, err)
			}
			if test.count > 0 && (len(items) != 1 || items[0].Totals.EnergyCount != test.measured) {
				t.Fatalf("per-type energy count=%+v", items)
			}
			if test.count > 0 && test.energy == nil && !totals.Energy.IsNull() {
				t.Fatal("missing energy became a measurement")
			}
			if test.energy != nil {
				value, err := totals.Energy.Get()
				if err != nil || value.Value != *test.energy {
					t.Fatalf("energy=%+v err=%v", value, err)
				}
			}
			for _, query := range queries {
				if !strings.Contains(query, "count(metrics.energy)::bigint") || !strings.Contains(query, "metric='total_energy' AND unit='kcal'") {
					t.Fatal("energy sum/count do not share measurement eligibility")
				}
			}
		})
	}
}

func TestMapSelectionCanonicalActivityDisplayKeepsRawKey(t *testing.T) {
	for _, label := range []string{"Outdoor Running", "Outdoor Walking", "Outdoor Cycling", "IndoorRunning", "IndoorWalking", "IndoorBike", "Cycling", "Unknown private activity"} {
		t.Run(label, func(t *testing.T) {
			workoutID, typeID := uuid.New(), uuid.New()
			key := healthautoexport.NormalizedTypeKey(label)
			tx := apitestutil.ActivityDisplayTx{Rows: []apitestutil.ActivityDisplayRow{{
				workoutID, typeID, key, label, time.Time{}, time.Time{}, "60", nil,
				float64(-122), float64(37), float64(-121), float64(38),
				nil, nil, nil, nil,
				nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, false, false,
			}}}
			selection, err := mapsapi.ReadMapSelection(context.Background(), tx, uuid.New(), uuid.New(), 1, time.Time{}, apicore.ResolvedRange{}, nil)
			if err != nil || len(selection.Workouts) != 1 {
				t.Fatalf("selection=%+v err=%v", selection, err)
			}
			got := selection.Workouts[0]
			if got.Id != apicore.CompactUUID(workoutID) || got.Type.Id != apicore.CompactUUID(typeID) || got.Type.Key != key || got.Type.Name != healthautoexport.CanonicalActivityLabel(label) {
				t.Fatalf("map display/identity=%+v", got)
			}
		})
	}
}
