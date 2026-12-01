package config

import "testing"

func TestTaskHistoryVisibilityConfiguration(t *testing.T) {
	t.Setenv("API_DATABASE_URL", "postgresql://api.invalid/workouts")
	setAccountLifecycleConfig(t)
	t.Setenv("TASK_HISTORY_MAX_VISIBLE", "")
	t.Setenv("TASK_HISTORY_MAX_AGE_DAYS", "")
	cfg, err := LoadAPI()
	if err != nil || cfg.TaskHistorySettings() != (TaskHistory{MaxVisible: 1000, MaxAgeDays: 180}) {
		t.Fatalf("defaults=%+v err=%v", cfg.TaskHistorySettings(), err)
	}
	if (API{}).TaskHistorySettings() != cfg.TaskHistorySettings() {
		t.Fatal("programmatic API defaults differ")
	}
	t.Setenv("TASK_HISTORY_MAX_VISIBLE", "0")
	t.Setenv("TASK_HISTORY_MAX_AGE_DAYS", "0")
	cfg, err = LoadAPI()
	if err != nil || cfg.TaskHistorySettings() != (TaskHistory{}) {
		t.Fatal("explicitly disabling visibility limits was not preserved", err)
	}
	for _, invalid := range []struct{ key, value string }{
		{"TASK_HISTORY_MAX_VISIBLE", "-1"}, {"TASK_HISTORY_MAX_VISIBLE", "1000001"},
		{"TASK_HISTORY_MAX_VISIBLE", "1.5"}, {"TASK_HISTORY_MAX_AGE_DAYS", "-1"},
		{"TASK_HISTORY_MAX_AGE_DAYS", "36501"}, {"TASK_HISTORY_MAX_AGE_DAYS", "many"},
	} {
		t.Run(invalid.key+invalid.value, func(t *testing.T) {
			t.Setenv(invalid.key, invalid.value)
			if _, err := LoadAPI(); err == nil {
				t.Fatal("invalid history visibility setting accepted")
			}
		})
	}
}
