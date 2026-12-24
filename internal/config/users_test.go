package config

import (
	"reflect"
	"testing"
)

func TestEnglishMapLabelDefaultIsConfigurableAndTyped(t *testing.T) {
	for _, choice := range []string{"true", "false"} {
		t.Setenv("USERS_JSON", `{"defaultPreferences":{"preferEnglishMapLabels":`+choice+`}}`)
		users, err := loadUsers(100)
		if err != nil || users.DefaultPreferences.PreferEnglishMapLabels != (choice == "true") {
			t.Fatalf("English label default=%v err=%v", users, err)
		}
	}
	for _, invalid := range []string{`null`, `"true"`, `1`} {
		t.Setenv("USERS_JSON", `{"defaultPreferences":{"preferEnglishMapLabels":`+invalid+`}}`)
		if _, err := loadUsers(100); err == nil {
			t.Fatal("untyped English label default accepted", invalid)
		}
	}
}

func TestUserSettingsDefaultsAndOverrides(t *testing.T) {
	t.Setenv("API_DATABASE_URL", "postgresql://database.invalid/workouts")
	setAccountLifecycleConfig(t)
	t.Setenv("USERS_JSON", "")
	cfg, err := LoadAPI()
	if err != nil || !reflect.DeepEqual(cfg.UserSettings(), DefaultUsers()) {
		t.Fatalf("user defaults=%+v err=%v", cfg.UserSettings(), err)
	}
	if !reflect.DeepEqual((API{}).UserSettings(), DefaultUsers()) {
		t.Fatal("programmatic configurations lost default user settings")
	}
	t.Setenv("USERS_JSON", `{"invitations":{"expirationDays":30},"defaultPreferences":{"theme":"light","units":"metric","clockFormat":"24h","dateFormat":"yyyy/mm/dd","firstWeekday":"sunday","customDateRanges":1,"tableRowsPerPage":100,"workoutColumns":["pace","heart-rate","elevation-gain"]}}`)
	cfg, err = LoadAPI()
	if err != nil {
		t.Fatal(err)
	}
	want := Users{Invitations: UserInvitations{ExpirationDays: 30}, DefaultPreferences: UserDefaultPreferences{
		Theme: "light", Units: "metric", ClockFormat: "24h", DateFormat: "yyyy/mm/dd", FirstWeekday: "sunday",
		CustomDateRanges: 1, TableRowsPerPage: 100, MaxConcurrentUploads: 2, WorkoutColumns: []string{"pace", "heart-rate", "elevation-gain"},
	}}
	if !reflect.DeepEqual(cfg.UserSettings(), want) {
		t.Fatalf("user overrides=%+v want=%+v", cfg.UserSettings(), want)
	}
	t.Setenv("USERS_JSON", `{"invitations":{"expirationDays":1},"defaultPreferences":{"workoutColumns":[]}}`)
	cfg, err = LoadAPI()
	if err != nil || cfg.UserSettings().Invitations.ExpirationDays != 1 || len(cfg.UserSettings().DefaultPreferences.WorkoutColumns) != 0 {
		t.Fatal("minimum expiration or empty column selection rejected", err)
	}
}

func TestMaxConcurrentUploadsDefaultsAndValidation(t *testing.T) {
	for _, fixture := range []struct {
		raw   string
		want  int
		valid bool
	}{
		{"", 2, true}, {`{"defaultPreferences":{"maxConcurrentUploads":1}}`, 1, true},
		{`{"defaultPreferences":{"maxConcurrentUploads":5}}`, 5, true},
		{`{"defaultPreferences":{"maxConcurrentUploads":0}}`, 0, false},
		{`{"defaultPreferences":{"maxConcurrentUploads":6}}`, 0, false},
		{`{"defaultPreferences":{"maxConcurrentUploads":2.5}}`, 0, false},
		{`{"defaultPreferences":{"maxConcurrentUploads":"2"}}`, 0, false},
	} {
		t.Setenv("USERS_JSON", fixture.raw)
		value, err := loadUsers(100)
		if fixture.valid && (err != nil || value.DefaultPreferences.MaxConcurrentUploads != fixture.want) {
			t.Fatalf("%s: %+v %v", fixture.raw, value, err)
		}
		if !fixture.valid && err == nil {
			t.Fatalf("invalid upload default accepted: %s", fixture.raw)
		}
	}
}

func TestInvalidUserSettingsFailClosed(t *testing.T) {
	for _, raw := range []string{
		`null`, `{} {}`, `{"invitations":null}`, `{"defaultPreferences":{"theme":null}}`,
		`{"invitations":{"expirationDays":0}}`, `{"invitations":{"expirationDays":31}}`,
		`{"invitations":{"expirationDays":1.5}}`, `{"invitations":{"expiresAfterDays":7}}`,
		`{"defaultPreferences":{"timezone":"UTC"}}`, `{"defaultPreferences":{"theme":"system"}}`,
		`{"defaultPreferences":{"units":"us"}}`, `{"defaultPreferences":{"clockFormat":"12"}}`,
		`{"defaultPreferences":{"dateFormat":"mdy"}}`, `{"defaultPreferences":{"firstWeekday":"mon"}}`,
		`{"defaultPreferences":{"customDateRanges":0}}`, `{"defaultPreferences":{"customDateRanges":6}}`,
		`{"defaultPreferences":{"tableRowsPerPage":15}}`, `{"defaultPreferences":{"tableRowsPerPage":125}}`,
		`{"defaultPreferences":{"workoutColumns":["date","date"]}}`,
		`{"defaultPreferences":{"workoutColumns":["heart_rate"]}}`,
		`{"defaultPreferences":{"workoutColumns":["heartRate"]}}`,
		`{"defaultPreferences":{"workoutColumns":null}}`,
	} {
		t.Run(raw, func(t *testing.T) {
			t.Setenv("USERS_JSON", raw)
			if _, err := loadUsers(100); err == nil {
				t.Fatal("invalid user settings accepted")
			}
		})
	}
	t.Setenv("USERS_JSON", `{"defaultPreferences":{"tableRowsPerPage":75}}`)
	if _, err := loadUsers(50); err == nil {
		t.Fatal("initial page size exceeded the API ceiling")
	}
}

func TestTenRowUserDefault(t *testing.T) {
	t.Setenv("USERS_JSON", `{"defaultPreferences":{"tableRowsPerPage":10}}`)
	settings, err := loadUsers(25)
	if err != nil || settings.DefaultPreferences.TableRowsPerPage != 10 {
		t.Fatal("10-row preference was rejected", err)
	}
	if DefaultUsers().DefaultPreferences.TableRowsPerPage != 25 {
		t.Fatal("default table page size changed")
	}
}
