package helm_test

import (
	"bytes"
	"github.com/oasdiff/yaml3"
	"io"
	"os/exec"
	"strings"
	"testing"
)

func TestAdministratorBootstrapRunsOnlyForInstallOrExplicitRotation(t *testing.T) {
	if _, err := exec.LookPath("helm"); err != nil {
		t.Skip("helm required")
	}
	for _, test := range []struct {
		name                  string
		upgrade, rotate, want bool
		hook                  string
	}{{"install", false, false, true, "post-install"}, {"upgrade", true, false, false, ""}, {"explicit rotation", true, true, true, "post-install,post-upgrade"}} {
		t.Run(test.name, func(t *testing.T) {
			args := []string{"template", "bootstrap-example", chartDir}
			if test.upgrade {
				args = append(args, "--is-upgrade")
			}
			if test.rotate {
				args = append(args, "--set", "api.bootstrap.rotateExistingPassword=true")
			}
			raw, err := helmOutput(exec.Command("helm", args...))
			if err != nil {
				t.Fatal(err, string(raw))
			}
			decoder := yaml.NewDecoder(bytes.NewReader(raw))
			found := false
			for {
				var item workload
				if err := decoder.Decode(&item); err == io.EOF {
					break
				} else if err != nil {
					t.Fatal(err)
				}
				if item.Kind == "Job" && item.Spec.Template.Metadata.Labels["app.kubernetes.io/component"] == "bootstrap-admin" {
					found = true
					if !strings.Contains(string(raw), "helm.sh/hook: "+test.hook+"\n") {
						t.Fatal("incorrect bootstrap phase")
					}
				}
			}
			if found != test.want {
				t.Fatalf("bootstrap job=%t want%t", found, test.want)
			}
		})
	}
}
