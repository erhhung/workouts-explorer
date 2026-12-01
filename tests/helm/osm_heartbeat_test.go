package helm_test

import (
	"bytes"
	"encoding/json"
	"io"
	"os/exec"
	"strconv"
	"testing"

	"github.com/oasdiff/yaml3"
)

func TestOSMHeartbeatFailureThreshold(t *testing.T) {
	if _, err := exec.LookPath("helm"); err != nil {
		t.Skip("helm is required")
	}
	for _, threshold := range []int{3, 1, 7} {
		args := []string{"template", "heartbeat-test", chartDir}
		if threshold != 3 {
			args = append(args, "--set", "osm.regionUpdates.heartbeat.failureThreshold="+strconv.Itoa(threshold))
		}
		raw, err := helmOutput(exec.Command("helm", args...))
		if err != nil {
			t.Fatalf("render: %v\n%s", err, raw)
		}
		decoder := yaml.NewDecoder(bytes.NewReader(raw))
		found := false
		for {
			var item struct {
				Kind string
				Data map[string]string
			}
			if err := decoder.Decode(&item); err == io.EOF {
				break
			} else if err != nil {
				t.Fatal(err)
			}
			if item.Kind != "ConfigMap" || item.Data["job-template.json"] == "" {
				continue
			}
			var job struct {
				Spec struct {
					Template struct {
						Spec struct {
							Containers []struct {
								Env []struct{ Name, Value string }
							}
						}
					}
				}
			}
			if err := json.Unmarshal([]byte(item.Data["job-template.json"]), &job); err != nil {
				t.Fatal(err)
			}
			for _, env := range job.Spec.Template.Spec.Containers[0].Env {
				if env.Name == "OSM_HEARTBEAT_FAILURE_THRESHOLD" {
					found = env.Value == strconv.Itoa(threshold)
				}
			}
		}
		if !found {
			t.Fatalf("updater heartbeat threshold %d missing", threshold)
		}
	}
	for _, value := range []string{"0", "-1", "101", "1.5", "three"} {
		if raw, err := exec.Command("helm", "template", "invalid-heartbeat", chartDir, "--set", "osm.regionUpdates.heartbeat.failureThreshold="+value).CombinedOutput(); err == nil {
			t.Fatalf("invalid threshold rendered: %s\n%s", value, raw)
		}
	}
}
