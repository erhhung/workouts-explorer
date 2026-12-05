package helm_test

import (
	"bytes"
	"io"
	"os"
	"os/exec"
	"regexp"
	"strings"
	"testing"

	"github.com/oasdiff/yaml3"
)

func TestHelmAndImageStaticAssetRouting(t *testing.T) {
	if _, err := exec.LookPath("helm"); err != nil {
		t.Skip("helm required")
	}
	output, err := helmOutput(exec.Command("helm", "template", "static-assets", chartDir, "--show-only", "templates/configmap.yaml"))
	if err != nil {
		t.Fatalf("render: %v\n%s", err, output)
	}
	var rendered string
	decoder := yaml.NewDecoder(bytes.NewReader(output))
	for {
		var object workload
		if err := decoder.Decode(&object); err == io.EOF {
			break
		} else if err != nil {
			t.Fatal(err)
		}
		if strings.HasSuffix(object.Metadata.Name, "-ui-nginx") {
			rendered = object.Data["default.conf"]
		}
	}
	image, err := os.ReadFile(repoPath("ui/nginx.conf"))
	if err != nil {
		t.Fatal(err)
	}
	for name, config := range map[string]string{"chart": rendered, "image": string(image)} {
		t.Run(name, func(t *testing.T) {
			assets := regexp.MustCompile(`(?s)location\s+\^~\s+/assets/\s*\{([^}]*)\}`).FindStringSubmatch(config)
			if len(assets) != 2 || !strings.Contains(assets[1], "try_files $uri =404;") || strings.Contains(assets[1], "index.html") {
				t.Fatal("missing assets must not fall back to SPA HTML")
			}
			build := regexp.MustCompile(`(?s)location\s+=\s+/build-info\.json\s*\{([^}]*)\}`).FindStringSubmatch(config)
			if len(build) != 2 {
				t.Fatal("missing build metadata location")
			}
			for _, required := range []string{"expires -1;", "etag off;", "if_modified_since off;", "try_files $uri =404;"} {
				if !strings.Contains(build[1], required) {
					t.Errorf("build metadata lacks %s", required)
				}
			}
			if strings.Contains(assets[1], "add_header") || strings.Contains(build[1], "add_header") {
				t.Fatal("static routes must inherit server CSP headers")
			}
			for _, required := range []string{
				`map "$uri:$status" $workouts_asset_cache_control`,
				`default "";`,
				`~^/assets/.*:(200|206|304)$ "public, max-age=31536000, immutable";`,
				`add_header Cache-Control $workouts_asset_cache_control;`,
			} {
				if !strings.Contains(config, required) {
					t.Errorf("successful fingerprinted assets lack cache policy %s", required)
				}
			}
		})
	}
}
