package helm_test

import (
	"bytes"
	"io"
	"os/exec"
	"testing"

	"github.com/oasdiff/yaml3"
)

func TestFileUploadRetrySetting(t *testing.T) {
	for _, setting := range []struct{ value, want string }{{"", "1"}, {"0", "0"}, {"2", "2"}, {"10", "10"}} {
		args := []string{"template", "retry-test", chartDir}
		if setting.value != "" {
			args = append(args, "--set", "ui.dataSync.fileUpload.maxRetriesPerFile="+setting.value)
		}
		raw, err := helmOutput(exec.Command("helm", args...))
		if err != nil {
			t.Fatal(err, string(raw))
		}
		decoder := yaml.NewDecoder(bytes.NewReader(raw))
		found := false
		for {
			var object scratchObject
			if err := decoder.Decode(&object); err == io.EOF {
				break
			} else if err != nil {
				t.Fatal(err)
			}
			if object.Kind == "ConfigMap" && object.Metadata.Name == "workouts-explorer-api" {
				found = true
				if object.Data["FILE_UPLOAD_MAX_RETRIES_PER_FILE"] != setting.want {
					t.Fatal("retry setting not wired", object.Data)
				}
			}
		}
		if !found {
			t.Fatal("API configuration missing")
		}
	}
	for _, value := range []string{"-1", "11", "1.5", "many"} {
		if raw, err := exec.Command("helm", "template", "retry-test", chartDir, "--set", "ui.dataSync.fileUpload.maxRetriesPerFile="+value).CombinedOutput(); err == nil {
			t.Fatal("invalid retries accepted", value, string(raw))
		}
	}
}
