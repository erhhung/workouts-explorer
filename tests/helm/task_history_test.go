package helm_test

import (
	"bytes"
	"io"
	"os/exec"
	"strconv"
	"testing"

	"github.com/oasdiff/yaml3"
)

func TestTaskHistoryVisibilitySettings(t *testing.T) {
	if _, err := exec.LookPath("helm"); err != nil {
		t.Skip("helm is required")
	}
	for _, test := range []struct{ rows, days int }{{1000, 180}, {0, 0}, {77, 90}} {
		args := []string{"template", "history-example", chartDir, "--set", "ui.dataSync.taskHistory.maxVisible=" + strconv.Itoa(test.rows) + ",ui.dataSync.taskHistory.maxAgeDays=" + strconv.Itoa(test.days)}
		raw, err := helmOutput(exec.Command("helm", args...))
		if err != nil {
			t.Fatalf("render: %v\n%s", err, raw)
		}
		found := false
		decoder := yaml.NewDecoder(bytes.NewReader(raw))
		for {
			var item workload
			if err := decoder.Decode(&item); err == io.EOF {
				break
			} else if err != nil {
				t.Fatal(err)
			}
			if item.Kind == "ConfigMap" && item.Metadata.Name == "workouts-explorer-api" {
				found = item.Data["TASK_HISTORY_MAX_VISIBLE"] == strconv.Itoa(test.rows) && item.Data["TASK_HISTORY_MAX_AGE_DAYS"] == strconv.Itoa(test.days)
			}
		}
		if !found {
			t.Fatal("history visibility limits were not passed to the API")
		}
	}
	for _, invalid := range []string{"maxVisible=-1", "maxVisible=1000001", "maxVisible=1.5", "maxAgeDays=-1", "maxAgeDays=36501", "unknown=5"} {
		if raw, err := exec.Command("helm", "template", "invalid-history", chartDir, "--set", "ui.dataSync.taskHistory."+invalid).CombinedOutput(); err == nil {
			t.Fatalf("invalid history configuration rendered: %s\n%s", invalid, raw)
		}
	}
}
