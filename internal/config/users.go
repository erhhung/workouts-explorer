package config

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"slices"
	"strings"
)

type Users struct {
	Invitations        UserInvitations        `json:"invitations"`
	DefaultPreferences UserDefaultPreferences `json:"defaultPreferences"`
}

type UserInvitations struct {
	ExpirationDays int `json:"expirationDays"`
}

type UserDefaultPreferences struct {
	PreferEnglishMapLabels bool     `json:"preferEnglishMapLabels"`
	MaxConcurrentUploads   int      `json:"maxConcurrentUploads"`
	Theme                  string   `json:"theme"`
	Units                  string   `json:"units"`
	ClockFormat            string   `json:"clockFormat"`
	DateFormat             string   `json:"dateFormat"`
	FirstWeekday           string   `json:"firstWeekday"`
	CustomDateRanges       int      `json:"customDateRanges"`
	TableRowsPerPage       int      `json:"tableRowsPerPage"`
	WorkoutColumns         []string `json:"workoutColumns"`
}

func DefaultUsers() Users {
	return Users{Invitations: UserInvitations{ExpirationDays: 7}, DefaultPreferences: UserDefaultPreferences{
		Theme: "dark", Units: "imperial", ClockFormat: "12h", DateFormat: "mm/dd/yyyy", FirstWeekday: "monday",
		CustomDateRanges: 5, TableRowsPerPage: 25, MaxConcurrentUploads: 2, WorkoutColumns: []string{"date", "type", "duration", "distance"},
	}}
}

func (c API) UserSettings() Users {
	if c.Users == nil {
		return DefaultUsers()
	}
	return *c.Users
}

func loadUsers(pageMaximum int) (*Users, error) {
	users := DefaultUsers()
	if raw := os.Getenv("USERS_JSON"); raw != "" {
		decoder := json.NewDecoder(strings.NewReader(raw))
		decoder.DisallowUnknownFields()
		if err := decoder.Decode(&users); err != nil {
			return nil, fmt.Errorf("invalid USERS_JSON: %w", err)
		}
		var extra any
		if err := decoder.Decode(&extra); err != io.EOF {
			return nil, fmt.Errorf("USERS_JSON must contain one object")
		}
		var object any
		_ = json.Unmarshal([]byte(raw), &object)
		if configurationHasNull(object) {
			return nil, fmt.Errorf("USERS_JSON must not contain null values")
		}
	}
	p := users.DefaultPreferences
	if p.MaxConcurrentUploads < 1 || p.MaxConcurrentUploads > 5 {
		return nil, fmt.Errorf("users.defaultPreferences.maxConcurrentUploads must be between 1 and 5")
	}
	if users.Invitations.ExpirationDays < 1 || users.Invitations.ExpirationDays > 30 {
		return nil, fmt.Errorf("users.invitations.expirationDays must be between 1 and 30")
	}
	for _, field := range []struct {
		name, value string
		allowed     []string
	}{
		{"theme", p.Theme, []string{"dark", "light"}},
		{"units", p.Units, []string{"imperial", "metric"}},
		{"clockFormat", p.ClockFormat, []string{"12h", "24h"}},
		{"dateFormat", p.DateFormat, []string{"mm/dd/yyyy", "dd/mm/yyyy", "yyyy/mm/dd"}},
		{"firstWeekday", p.FirstWeekday, []string{"monday", "sunday"}},
	} {
		if !slices.Contains(field.allowed, field.value) {
			return nil, fmt.Errorf("users.defaultPreferences.%s must be one of %s", field.name, strings.Join(field.allowed, ", "))
		}
	}
	if p.CustomDateRanges < 1 || p.CustomDateRanges > 5 {
		return nil, fmt.Errorf("users.defaultPreferences.customDateRanges must be between 1 and 5")
	}
	if !slices.Contains([]int{10, 25, 50, 75, 100}, p.TableRowsPerPage) || p.TableRowsPerPage > pageMaximum {
		return nil, fmt.Errorf("users.defaultPreferences.tableRowsPerPage must be 10, 25, 50, 75 or 100 and not exceed api.pageSizeMaximum")
	}
	seen := map[string]bool{}
	for _, column := range p.WorkoutColumns {
		if !slices.Contains([]string{"date", "type", "duration", "distance", "pace", "calories", "heart-rate", "elevation-gain"}, column) || seen[column] {
			return nil, fmt.Errorf("users.defaultPreferences.workoutColumns contains an unsupported or duplicate column")
		}
		seen[column] = true
	}
	return &users, nil
}

func configurationHasNull(value any) bool {
	switch value := value.(type) {
	case nil:
		return true
	case map[string]any:
		for _, field := range value {
			if configurationHasNull(field) {
				return true
			}
		}
	case []any:
		for _, item := range value {
			if configurationHasNull(item) {
				return true
			}
		}
	}
	return false
}
