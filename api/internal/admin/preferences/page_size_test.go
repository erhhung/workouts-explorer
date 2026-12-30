package preferences

import (
	"testing"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/erhhung/workouts-explorer/internal/config"
)

func pageSizeTestPreferences() generated.AdminPreferences {
	return generated.AdminPreferences{Theme: "light", Units: "metric", Timezone: "UTC", ClockFormat: "24h", DateFormat: "mm/dd/yyyy"}
}

func TestAdminPreferencesDoNotDependOnPageSizeCeiling(t *testing.T) {
	s := &Handlers{Server: &apicore.Server{Config: config.API{PageSizeMaximum: 25}}}
	value := pageSizeTestPreferences()
	if field, message := s.validatePreferences(value); field != "" {
		t.Fatalf("valid preferences rejected: %s: %s", field, message)
	}
}

func TestAdminPreferencesRetainFieldValidation(t *testing.T) {
	s := &Handlers{Server: &apicore.Server{Config: config.API{PageSizeMaximum: 25}}}
	for _, test := range []struct {
		field  string
		mutate func(*generated.AdminPreferences)
	}{
		{"theme", func(v *generated.AdminPreferences) { v.Theme = "unknown" }},
		{"units", func(v *generated.AdminPreferences) { v.Units = "unknown" }},
		{"clockFormat", func(v *generated.AdminPreferences) { v.ClockFormat = "unknown" }},
		{"dateFormat", func(v *generated.AdminPreferences) { v.DateFormat = "unknown" }},
		{"timezone", func(v *generated.AdminPreferences) { v.Timezone = "../UTC" }},
	} {
		t.Run(test.field, func(t *testing.T) {
			value := pageSizeTestPreferences()
			test.mutate(&value)
			if field, _ := s.validatePreferences(value); field != test.field {
				t.Fatalf("field=%q, want %q", field, test.field)
			}
		})
	}
}
