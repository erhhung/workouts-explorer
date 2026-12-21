package helm_test

import (
	"bytes"
	"io"
	"os/exec"
	"testing"

	"github.com/oasdiff/yaml3"
)

func TestUploadInactivitySettingSharedByAPIAndWorker(t *testing.T) {
	for _, value := range []string{"30m", "15m", "90s"} {
		args := []string{"template", "upload-inactivity", chartDir}
		if value != "30m" {
			args = append(args, "--set", "api.fileUpload.abandonedTTL="+value)
		}
		raw, err := helmOutput(exec.Command("helm", args...))
		if err != nil {
			t.Fatal(err, string(raw))
		}
		decoder := yaml.NewDecoder(bytes.NewReader(raw))
		api, worker := false, false
		for {
			var item scratchObject
			if err := decoder.Decode(&item); err == io.EOF {
				break
			} else if err != nil {
				t.Fatal(err)
			}
			if item.Kind == "ConfigMap" && item.Metadata.Name == "workouts-explorer-api" {
				api = true
				if item.Data["FILE_UPLOAD_ABANDONED_TTL"] != value {
					t.Fatal("API inactivity setting", item.Data)
				}
			}
			for _, container := range item.Spec.Template.Spec.Containers {
				if container.Name == "worker" {
					for _, env := range container.Env {
						if env.Name == "FILE_UPLOAD_ABANDONED_TTL" {
							worker = true
							if env.Value != value {
								t.Fatal("worker inactivity setting", env.Value)
							}
						}
					}
				}
			}
		}
		if !api || !worker {
			t.Fatal("inactivity setting was not shared", api, worker)
		}
	}
	for _, value := range []string{"0m", "-1m", "30", "later"} {
		if raw, err := exec.Command("helm", "template", "upload-inactivity", chartDir, "--set-string", "api.fileUpload.abandonedTTL="+value).CombinedOutput(); err == nil {
			t.Fatal("invalid inactivity setting accepted", value, string(raw))
		}
	}
	if raw, err := exec.Command("helm", "template", "upload-inactivity", chartDir, "--set-string", "worker.fileUpload.abandonedBatchTTL=30m").CombinedOutput(); err == nil {
		t.Fatal("removed worker override accepted", string(raw))
	}
}
