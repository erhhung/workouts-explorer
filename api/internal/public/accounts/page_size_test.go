package accounts

import (
	"encoding/json"
	"testing"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/erhhung/workouts-explorer/internal/config"
)

func pageSizeTestPreferences() generated.Preferences {
	return generated.Preferences{Theme: "dark", Units: "metric", Timezone: "UTC", FirstWeekday: "monday", ClockFormat: "24h", DateFormat: "mm/dd/yyyy", CustomDateRangeLimit: 3, MaxConcurrentUploads: 2}
}

func TestOwnerPreferencePatchDoesNotDependOnPageSizeCeiling(t *testing.T) {
	s := &Handlers{Server: &apicore.Server{Config: config.API{PageSizeMaximum: 25}}}
	for _, body := range []string{`{}`, `{"theme":"light"}`, `{"timezone":"America/Denver"}`, `{"maxConcurrentUploads":3}`, `{"dateRange":"last-7-days"}`} {
		t.Run(body, func(t *testing.T) {
			value := pageSizeTestPreferences()
			var patch generated.PreferencesPatch
			if err := json.Unmarshal([]byte(body), &patch); err != nil {
				t.Fatal(err)
			}
			ApplyPreferencesPatch(&value, patch)
			if field, message := s.ValidatePreferences(value); field != "" {
				t.Fatalf("unrelated patch rejected: %s: %s", field, message)
			}
		})
	}
}

func TestOwnerPreferencePatchRetainsFieldValidation(t *testing.T) {
	s := &Handlers{Server: &apicore.Server{Config: config.API{PageSizeMaximum: 25}}}
	for _, test := range []struct{ body, field string }{
		{`{"theme":"unknown"}`, "theme"}, {`{"units":"unknown"}`, "units"},
		{`{"firstWeekday":"unknown"}`, "firstWeekday"}, {`{"clockFormat":"unknown"}`, "clockFormat"},
		{`{"dateFormat":"unknown"}`, "dateFormat"}, {`{"timezone":"../UTC"}`, "timezone"},
		{`{"customDateRangeLimit":0}`, "customDateRangeLimit"}, {`{"maxConcurrentUploads":6}`, "maxConcurrentUploads"},
		{`{"dateRange":"invalid"}`, "dateRange"}, {`{"workoutColumns":["unknown"]}`, "workoutColumns"},
	} {
		t.Run(test.field, func(t *testing.T) {
			value := pageSizeTestPreferences()
			var patch generated.PreferencesPatch
			if err := json.Unmarshal([]byte(test.body), &patch); err != nil {
				t.Fatal(err)
			}
			ApplyPreferencesPatch(&value, patch)
			if field, _ := s.ValidatePreferences(value); field != test.field {
				t.Fatalf("field=%q, want %q", field, test.field)
			}
		})
	}
}
