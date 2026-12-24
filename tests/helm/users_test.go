package helm_test

import (
	"bytes"
	"encoding/json"
	"io"
	"os"
	"os/exec"
	"reflect"
	"strconv"
	"strings"
	"testing"

	"github.com/erhhung/workouts-explorer/internal/config"
	"github.com/oasdiff/yaml3"
)

func TestHelmUserSettings(t *testing.T) {
	if _, err := exec.LookPath("helm"); err != nil {
		t.Skip("helm is required")
	}
	for _, pageSize := range []int{25, 75, 10} {
		args := []string{"template", "user-settings-test", chartDir}
		want := config.DefaultUsers()
		if pageSize != 25 {
			args = append(args, "--set", "users.invitations.expirationDays=30,users.defaultPreferences.theme=light,users.defaultPreferences.units=metric,users.defaultPreferences.clockFormat=24h,users.defaultPreferences.dateFormat=dd/mm/yyyy,users.defaultPreferences.firstWeekday=sunday,users.defaultPreferences.customDateRanges=2,users.defaultPreferences.tableRowsPerPage=75", "--set-json", `users.defaultPreferences.workoutColumns=["date","pace","heart-rate","elevation-gain"]`)
			want.Invitations.ExpirationDays = 30
			want.DefaultPreferences = config.UserDefaultPreferences{Theme: "light", Units: "metric", ClockFormat: "24h", DateFormat: "dd/mm/yyyy", FirstWeekday: "sunday", CustomDateRanges: 2, TableRowsPerPage: 75, MaxConcurrentUploads: 2, WorkoutColumns: []string{"date", "pace", "heart-rate", "elevation-gain"}}
			args = append(args, "--set", "users.defaultPreferences.tableRowsPerPage="+strconv.Itoa(pageSize))
			want.DefaultPreferences.TableRowsPerPage = pageSize
		}
		raw, err := helmOutput(exec.Command("helm", args...))
		if err != nil {
			t.Fatalf("render: %v\n%s", err, raw)
		}
		decoder := yaml.NewDecoder(bytes.NewReader(raw))
		seen := 0
		for {
			var item workload
			if err := decoder.Decode(&item); err == io.EOF {
				break
			} else if err != nil {
				t.Fatal(err)
			}
			if value, ok := item.Data["USERS_JSON"]; ok {
				seen++
				if item.Kind != "ConfigMap" || item.Metadata.Name != "workouts-explorer-api" {
					t.Fatal("user settings were duplicated outside the API config")
				}
				var got config.Users
				if err := json.Unmarshal([]byte(value), &got); err != nil || !reflect.DeepEqual(got, want) {
					t.Fatalf("rendered users=%+v want=%+v err=%v", got, want, err)
				}
				for key, value := range item.Data {
					t.Setenv(key, value)
				}
			}
		}
		if seen != 1 {
			t.Fatal("user settings must have exactly one configuration source")
		}
		t.Setenv("API_DATABASE_URL", "postgresql://api.invalid/workouts")
		t.Setenv("RATE_LIMIT_KEY", strings.Repeat("A", 43))
		cfg, err := config.LoadAPI()
		if err != nil || !reflect.DeepEqual(cfg.UserSettings(), want) {
			t.Fatalf("rendered runtime user settings=%+v err=%v", cfg.UserSettings(), err)
		}
	}
	for _, set := range []string{
		"users.invitations.expirationDays=0", "users.invitations.expirationDays=31", "users.invitations.expiresAfterDays=7",
		"users.defaultPreferences.timezone=UTC", "users.defaultPreferences.theme=system", "users.defaultPreferences.dateFormat=mdy",
		"users.defaultPreferences.firstWeekday=mon", "users.defaultPreferences.customDateRanges=6", "users.defaultPreferences.tableRowsPerPage=15",
		"users.defaultPreferences.tableRowsPerPage=75,api.pageSizeMaximum=50",
	} {
		if raw, err := exec.Command("helm", "template", "invalid-users", chartDir, "--set", set).CombinedOutput(); err == nil {
			t.Fatalf("invalid configuration rendered: %s\n%s", set, raw)
		}
	}
	raw, err := os.ReadFile(chartPath("values.yaml"))
	if err != nil {
		t.Fatal(err)
	}
	logging, users, ui := bytes.Index(raw, []byte("\nlogging:")), bytes.Index(raw, []byte("\nusers:")), bytes.Index(raw, []byte("\nui:"))
	if !(logging < users && users < ui) {
		t.Fatal("users must be between logging and ui")
	}
}
