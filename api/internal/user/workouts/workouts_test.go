package workouts_test

import (
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"
	"time"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	workoutsapi "github.com/erhhung/workouts-explorer/api/internal/user/workouts"
	openapi_types "github.com/oapi-codegen/runtime/types"
)

func TestResolveRangeCalendarRules(t *testing.T) {
	date := func(value string) *openapi_types.Date {
		parsed, err := time.Parse("2006-01-02", value)
		if err != nil {
			t.Fatal(err)
		}
		return &openapi_types.Date{Time: parsed}
	}
	shortcut := func(value generated.DateRangeEnum) *generated.DateRangeEnum { return &value }
	tests := []struct {
		name      string
		input     apicore.RangeInput
		prefs     apicore.ReadPreferences
		now       time.Time
		wantStart string
		wantEnd   string
		wantZone  string
	}{
		{"monday week across DST", apicore.RangeInput{Shortcut: shortcut(generated.ThisWeek)}, apicore.ReadPreferences{"America/Denver", "monday", 25}, time.Date(2026, 3, 11, 12, 0, 0, 0, time.UTC), "2026-03-09", "2026-03-15", "America/Denver"},
		{"spring transition before local midnight", apicore.RangeInput{Shortcut: shortcut(generated.Last7Days)}, apicore.ReadPreferences{"America/New_York", "monday", 25}, time.Date(2026, 3, 8, 4, 59, 0, 0, time.UTC), "2026-03-01", "2026-03-07", "America/New_York"},
		{"spring transition after local midnight", apicore.RangeInput{Shortcut: shortcut(generated.Last7Days)}, apicore.ReadPreferences{"America/New_York", "monday", 25}, time.Date(2026, 3, 8, 5, 1, 0, 0, time.UTC), "2026-03-02", "2026-03-08", "America/New_York"},
		{"fall transition before local midnight", apicore.RangeInput{Shortcut: shortcut(generated.Last7Days)}, apicore.ReadPreferences{"America/New_York", "monday", 25}, time.Date(2026, 11, 1, 3, 59, 0, 0, time.UTC), "2026-10-25", "2026-10-31", "America/New_York"},
		{"fall transition after local midnight", apicore.RangeInput{Shortcut: shortcut(generated.Last7Days)}, apicore.ReadPreferences{"America/New_York", "monday", 25}, time.Date(2026, 11, 1, 4, 1, 0, 0, time.UTC), "2026-10-26", "2026-11-01", "America/New_York"},
		{"unusual offset local midnight", apicore.RangeInput{Shortcut: shortcut(generated.Last7Days)}, apicore.ReadPreferences{"Pacific/Chatham", "monday", 25}, time.Date(2026, 8, 5, 11, 16, 0, 0, time.UTC), "2026-07-31", "2026-08-06", "Pacific/Chatham"},
		{"sunday last week across year", apicore.RangeInput{Shortcut: shortcut(generated.LastWeek)}, apicore.ReadPreferences{"Pacific/Auckland", "sunday", 25}, time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC), "2025-12-21", "2025-12-27", "Pacific/Auckland"},
		{"last seven is inclusive", apicore.RangeInput{Shortcut: shortcut(generated.Last7Days)}, apicore.ReadPreferences{"UTC", "monday", 25}, time.Date(2026, 8, 5, 23, 0, 0, 0, time.UTC), "2026-07-30", "2026-08-05", "UTC"},
		{"last month leap boundary", apicore.RangeInput{Shortcut: shortcut(generated.LastMonth)}, apicore.ReadPreferences{"UTC", "monday", 25}, time.Date(2024, 3, 15, 0, 0, 0, 0, time.UTC), "2024-02-01", "2024-02-29", "UTC"},
		{"explicit ignores override", apicore.RangeInput{Start: date("2026-03-08"), End: date("2026-03-09"), Timezone: apicore.StringPointer("Not/AZone")}, apicore.ReadPreferences{"America/New_York", "monday", 25}, time.Time{}, "2026-03-08", "2026-03-09", "America/New_York"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			got, field, err := apicore.ResolveRange(test.input, test.prefs, test.now)
			if err != nil || field != "" || got.Start.Format("2006-01-02") != test.wantStart || got.End.Format("2006-01-02") != test.wantEnd || got.Timezone != test.wantZone {
				t.Fatalf("range=%#v field=%q err=%v", got, field, err)
			}
		})
	}
}

func TestResolveRangeValidation(t *testing.T) {
	parsed := openapi_types.Date{Time: time.Date(2026, 1, 2, 0, 0, 0, 0, time.UTC)}
	earlier := openapi_types.Date{Time: parsed.AddDate(0, 0, -1)}
	shortcut := generated.ThisMonth
	tests := []struct {
		name, field string
		input       apicore.RangeInput
	}{
		{"missing selector", "dateRangeEnum", apicore.RangeInput{}},
		{"one explicit date", "startDate", apicore.RangeInput{Start: &parsed}},
		{"reversed explicit dates", "endDate", apicore.RangeInput{Start: &parsed, End: &earlier}},
		{"mixed selectors", "dateRangeEnum", apicore.RangeInput{Start: &parsed, End: &parsed, Shortcut: &shortcut}},
		{"invalid timezone", "tz", apicore.RangeInput{Shortcut: &shortcut, Timezone: apicore.StringPointer("Mars/Olympus")}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			_, field, err := apicore.ResolveRange(test.input, apicore.ReadPreferences{"UTC", "monday", 25}, time.Now())
			if err == nil || field != test.field {
				t.Fatalf("field=%q err=%v", field, err)
			}
		})
	}
}

func TestResolveRangeTimeZoneValidationMessages(t *testing.T) {
	date := openapi_types.Date{Time: time.Date(2026, 1, 2, 0, 0, 0, 0, time.UTC)}
	shortcut := generated.ThisMonth
	for _, test := range []struct {
		name, field, message string
		input                apicore.RangeInput
		zone                 string
	}{
		{"invalid stored zone", "timezone", "stored time zone is invalid", apicore.RangeInput{Start: &date, End: &date}, "Mars/Olympus"},
		{"invalid override", "tz", "must be a valid IANA time zone", apicore.RangeInput{Shortcut: &shortcut, Timezone: apicore.StringPointer("Mars/Olympus")}, "UTC"},
	} {
		t.Run(test.name, func(t *testing.T) {
			_, field, err := apicore.ResolveRange(test.input, apicore.ReadPreferences{test.zone, "monday", 25}, time.Now())
			if field != test.field || err == nil || err.Error() != test.message {
				t.Fatalf("field=%q err=%v", field, err)
			}
		})
	}
}

func TestWorkoutSortValidation(t *testing.T) {
	valid := []string{"date:desc", "distance:asc", "heart-rate:desc"}
	got, err := workoutsapi.ParseWorkoutSort(&valid)
	if err != nil || len(got) != 3 {
		t.Fatalf("valid sort: %#v %v", got, err)
	}
	for _, value := range [][]string{{"unknown:asc"}, {"date:up"}, {"date:asc", "date:desc"}, {"date"}, {"date:asc", "type:asc", "duration:asc", "distance:asc", "pace:asc", "calories:asc", "heart-rate:asc", "elevation-gain:asc", "date:desc"}} {
		if _, err := workoutsapi.ParseWorkoutSort(&value); err == nil {
			t.Fatalf("accepted invalid sort %v", value)
		}
	}
}

func TestWorkoutSortUsesDateDescendingAsSecondaryOrder(t *testing.T) {
	tests := []struct {
		name  string
		sorts []workoutsapi.WorkoutSort
		want  []string
	}{
		{"default date", []workoutsapi.WorkoutSort{{"date", "desc"}}, []string{"w.started_at desc NULLS LAST", "w.id ASC"}},
		{"non-date primary", []workoutsapi.WorkoutSort{{"duration", "asc"}}, []string{"w.provider_duration asc NULLS LAST", "w.started_at desc NULLS LAST", "w.id ASC"}},
		{"date remains secondary", []workoutsapi.WorkoutSort{{"type", "asc"}, {"distance", "desc"}, {"date", "asc"}}, []string{"wt.provider_label COLLATE \"C\" asc NULLS LAST", "w.started_at desc NULLS LAST", "metrics.distance_value desc NULLS LAST", "w.id ASC"}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			got := workoutsapi.WorkoutOrderExpressions(test.sorts)
			if !slices.Equal(got, test.want) {
				t.Fatalf("order=%q, want %q", got, test.want)
			}
		})
	}
}

func TestWorkoutDisplayTimezoneFallback(t *testing.T) {
	zone, west, east := "America/Denver", -390, 345
	if got := workoutsapi.DisplayTimezone(&zone, &west); got == nil || *got != zone {
		t.Fatalf("named timezone=%#v", got)
	}
	if got := workoutsapi.DisplayTimezone(nil, &west); got == nil || *got != "UTC-06:30" {
		t.Fatalf("west offset=%#v", got)
	}
	if got := workoutsapi.DisplayTimezone(nil, &east); got == nil || *got != "UTC+05:45" {
		t.Fatalf("east offset=%#v", got)
	}
	if got := workoutsapi.DisplayTimezone(nil, nil); got != nil {
		t.Fatalf("missing offset=%#v", got)
	}
}

func TestWorkoutExportFilename(t *testing.T) {
	tests := map[string]string{
		"Outdoor Run":                           "2026-08-05-outdoor-run.json",
		"  Hike / Walk  ":                       "2026-08-05-hike-walk.json",
		"CAFÉ":                                  "2026-08-05-caf.json",
		"雪山":                                    "2026-08-05-workout.json",
		"A deliberately very long workout type": "2026-08-05-a-deliberately-very-long-workout-type.json",
	}
	for workoutType, want := range tests {
		if got := workoutsapi.WorkoutExportFilename("2026-08-05", workoutType, "json"); got != want {
			t.Errorf("type %q filename=%q want=%q", workoutType, got, want)
		}
	}
}

func TestWorkoutReadRoutesRequireAuthentication(t *testing.T) {
	handler := apitestutil.TestHandler(t)
	for _, path := range []string{"/api/workouts?dateRangeEnum=this-month", "/api/workouts/018F8E7D7A4C7C03A1C23D4E5F607182/provenance", "/api/workouts/018F8E7D7A4C7C03A1C23D4E5F607182/route/points", "/api/workout-types", "/api/summary?dateRangeEnum=this-month"} {
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, path, nil))
		if response.Code != http.StatusUnauthorized {
			t.Fatalf("%s status=%d body=%s", path, response.Code, response.Body.String())
		}
	}
}

func TestWorkoutDeletionRequiresAuthentication(t *testing.T) {
	handler := apitestutil.TestHandler(t)
	for _, path := range []string{"/api/workouts/018F8E7D7A4C7C03A1C23D4E5F607182", "/api/workouts?startDate=2026-08-01&endDate=2026-08-31"} {
		response := httptest.NewRecorder()
		request := httptest.NewRequest(http.MethodDelete, path, nil)
		handler.ServeHTTP(response, request)
		if response.Code != http.StatusUnauthorized {
			t.Fatalf("%s status=%d body=%s", path, response.Code, response.Body.String())
		}
	}
}

func TestWorkoutReadRouterRejectsContractViolations(t *testing.T) {
	handler := apitestutil.TestHandler(t)
	for _, path := range []string{
		"/api/workouts?dateRangeEnum=unknown",
		"/api/workouts?startDate=not-a-date&endDate=2026-01-01",
		"/api/workouts?dateRangeEnum=this-month&page=0",
		"/api/workouts?dateRangeEnum=this-month&sort=date:sideways",
	} {
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, path, nil))
		if response.Code != http.StatusBadRequest || response.Header().Get("Content-Type") != "application/problem+json" {
			t.Fatalf("%s status=%d body=%s", path, response.Code, response.Body.String())
		}
	}
}
