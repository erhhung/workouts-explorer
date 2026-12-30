package accounts_test

import (
	"encoding/json"
	"reflect"
	"testing"

	apiapp "github.com/erhhung/workouts-explorer/api"
	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	publicaccounts "github.com/erhhung/workouts-explorer/api/internal/public/accounts"
)

func TestPreferencePatchWithCanonicalWorkoutColumns(t *testing.T) {
	server := apiapp.NewServer(&apicore.Server{})
	columns := []generated.PreferencesWorkoutColumns{
		generated.PreferencesWorkoutColumnsDate,
		generated.PreferencesWorkoutColumnsType,
		generated.PreferencesWorkoutColumnsDuration,
		generated.PreferencesWorkoutColumnsDistance,
		generated.PreferencesWorkoutColumnsPace,
		generated.PreferencesWorkoutColumnsCalories,
		generated.PreferencesWorkoutColumnsHeartRate,
		generated.PreferencesWorkoutColumnsElevationGain,
	}
	for _, body := range []string{`{"dateRange":"last-7-days"}`, `{"dateRange":"2026-01-01/2026-12-31"}`, `{"theme":"light"}`} {
		t.Run(body, func(t *testing.T) {
			preferences := generated.Preferences{Theme: "dark", Units: "metric", Timezone: "UTC", FirstWeekday: "monday", ClockFormat: "24h", DateFormat: "mm/dd/yyyy", CustomDateRangeLimit: 3, MaxConcurrentUploads: 2, WorkoutColumns: columns}
			var patch generated.PreferencesPatch
			if err := json.Unmarshal([]byte(body), &patch); err != nil {
				t.Fatal(err)
			}
			publicaccounts.ApplyPreferencesPatch(&preferences, patch)
			if field, message := server.ValidatePreferences(preferences); field != "" {
				t.Fatalf("canonical saved columns prevented an unrelated preference patch: field=%s message=%s", field, message)
			}
			if !reflect.DeepEqual(preferences.WorkoutColumns, columns) {
				t.Fatal("unrelated preference patch changed workout columns")
			}
		})
	}
}

func TestWorkoutColumnsRejectUnsupportedAndDuplicateValues(t *testing.T) {
	server := apiapp.NewServer(&apicore.Server{})
	for _, columns := range [][]generated.PreferencesWorkoutColumns{{"heartRate"}, {"elevationGain"}, {"heart_rate"}, {"unknown"}, {"heart-rate", "heart-rate"}} {
		preferences := generated.Preferences{Theme: "dark", Units: "metric", Timezone: "UTC", FirstWeekday: "monday", ClockFormat: "24h", DateFormat: "mm/dd/yyyy", CustomDateRangeLimit: 3, MaxConcurrentUploads: 2, WorkoutColumns: columns}
		if field, _ := server.ValidatePreferences(preferences); field != "workoutColumns" {
			t.Fatalf("unsupported/duplicate columns accepted: %v", columns)
		}
	}
}
