package helm_test

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/oasdiff/yaml3"
)

func TestHelmConfigurationIsolation(t *testing.T) {
	for _, enabled := range []bool{true, false} {
		args := []string{"template", "inspection-test", chartDir, "-n", "inspection", "--set", "helmConfiguration.enabled=" + map[bool]string{true: "true", false: "false"}[enabled]}
		output, err := helmOutput(exec.Command("helm", args...))
		if err != nil {
			t.Fatal(err, string(output))
		}
		decoder := yaml.NewDecoder(bytes.NewReader(output))
		found := 0
		for {
			var object map[string]any
			if err := decoder.Decode(&object); err == io.EOF {
				break
			} else if err != nil {
				t.Fatal(err)
			}
			if object == nil {
				continue
			}
			meta := object["metadata"].(map[string]any)
			name := meta["name"].(string)
			kind := object["kind"].(string)
			if strings.Contains(name, "-helm-config") {
				found++
				if kind == "Role" {
					rules := object["rules"].([]any)
					if len(rules) != 2 {
						t.Fatal("collector has excess authority")
					}
					secret := rules[0].(map[string]any)
					names := secret["resourceNames"].([]any)
					verbs := secret["verbs"].([]any)
					if len(names) != 1 || names[0] != "sh.helm.release.v1.inspection-test.v1" || len(verbs) != 1 || verbs[0] != "get" {
						t.Fatal("release Secret access is not exact-name/get-only")
					}
				}
				if kind == "ConfigMap" && strings.HasSuffix(name, "-reference") {
					var ref map[string]any
					if err := json.Unmarshal([]byte(object["data"].(map[string]any)["reference.json"].(string)), &ref); err != nil {
						t.Fatal(err)
					}
					if ref["revision"] != float64(1) || !strings.Contains(ref["defaultsYaml"].(string), "# --") || ref["policy"] == nil {
						t.Fatal("reference lost chart comments/identity/policy")
					}
					policy := ref["policy"].(map[string]any)
					if len(policy) != 1 || len(policy["redactedKeyPaths"].([]any)) != 0 {
						t.Fatal("chart must ship an empty explicit-redaction policy")
					}
					canonical, err := os.ReadFile(chartPath("values.yaml"))
					if err != nil {
						t.Fatal(err)
					}
					if ref["defaultsYaml"] != string(canonical) || ref["defaultsSha256"] != fmt.Sprintf("%x", sha256.Sum256(canonical)) {
						t.Fatal(".Files.Get did not resolve canonical defaults")
					}
				}
				if kind == "Deployment" {
					pod := object["spec"].(map[string]any)["template"].(map[string]any)["spec"].(map[string]any)
					containers := pod["containers"].([]any)
					container := containers[0].(map[string]any)
					if container["envFrom"] != nil || container["env"] != nil || len(pod["volumes"].([]any)) != 1 {
						t.Fatal("collector must not inherit application credentials")
					}
				}
			}
			if name == "workouts-explorer-api" && kind == "Deployment" {
				pod := object["spec"].(map[string]any)["template"].(map[string]any)["spec"].(map[string]any)
				if pod["automountServiceAccountToken"] != false {
					t.Fatal("API receives a Kubernetes credential")
				}
				for _, c := range pod["containers"].([]any) {
					container := c.(map[string]any)
					for _, mount := range container["volumeMounts"].([]any) {
						m := mount.(map[string]any)
						if m["name"] == "helm-configuration" && m["subPath"] != nil {
							t.Fatal("snapshot mount must update without an API restart")
						}
					}
				}
			}
		}
		if enabled && found != 6 || !enabled && found != 0 {
			t.Fatalf("unexpected inspector resources: enabled=%t count=%d", enabled, found)
		}
	}
}

func TestHelmDefaultsSymlinkPackagesAsPortableFile(t *testing.T) {
	link := chartPath("files/default-values.yaml")
	target, err := os.Readlink(link)
	if err != nil || target != "../values.yaml" {
		t.Fatal("defaults must be a repository symlink", err)
	}
	destination := t.TempDir()
	if output, err := helmOutput(exec.Command("helm", "package", chartDir, "--destination", destination)); err != nil {
		t.Fatal(err, string(output))
	}
	packages, err := filepath.Glob(filepath.Join(destination, "*.tgz"))
	if err != nil || len(packages) != 1 {
		t.Fatal("missing packaged chart")
	}
	file, err := os.Open(packages[0])
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	zip, err := gzip.NewReader(file)
	if err != nil {
		t.Fatal(err)
	}
	defer zip.Close()
	archive := tar.NewReader(zip)
	var defaults, reference []byte
	policy := false
	for {
		header, err := archive.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatal(err)
		}
		if strings.HasSuffix(header.Name, ".local.yaml") {
			t.Fatal("private override files must not be packaged")
		}
		if strings.HasSuffix(header.Name, "/files/default-values.yaml") {
			if header.Typeflag != tar.TypeReg && header.Typeflag != tar.TypeRegA {
				t.Fatal("packaged reference must be regular file contents, not a symlink")
			}
			reference, err = io.ReadAll(archive)
			if err != nil {
				t.Fatal(err)
			}
		} else if strings.HasSuffix(header.Name, "/values.yaml") {
			defaults, err = io.ReadAll(archive)
			if err != nil {
				t.Fatal(err)
			}
		}
		if strings.HasSuffix(header.Name, "/files/redaction-policy.yaml") {
			policy = true
		}
	}
	if len(defaults) == 0 || !bytes.Equal(defaults, reference) || !policy {
		t.Fatal("packaged defaults/reference/policy mismatch")
	}
}

func TestExplicitRedactionsKeepDefaultsOutOfReferenceConfigMap(t *testing.T) {
	chart := filepath.Join(t.TempDir(), "chart")
	if err := os.CopyFS(chart, os.DirFS(chartDir)); err != nil {
		t.Fatal(err)
	}
	policy := filepath.Join(chart, "files", "redaction-policy.yaml")
	for _, invalid := range []string{"{}", "redactedPaths: []", "redactedKeyPaths: null", "redactedKeyPaths: [123]", "redactedKeyPaths: [\"\"]", "redactedKeyPaths: []\npublicPaths: []"} {
		if err := os.WriteFile(policy, []byte(invalid), 0600); err != nil {
			t.Fatal(err)
		}
		if output, err := helmOutput(exec.Command("helm", "template", "invalid-redaction", chart, "--show-only", "templates/helm-configuration.yaml")); err == nil {
			t.Fatalf("invalid policy rendered: %s\n%s", invalid, output)
		}
	}
	if err := os.WriteFile(policy, []byte("redactedKeyPaths:\n  - api.smtp.username\n"), 0600); err != nil {
		t.Fatal(err)
	}
	output, err := helmOutput(exec.Command("helm", "template", "redacted-reference", chart, "--show-only", "templates/helm-configuration.yaml"))
	if err != nil {
		t.Fatal(err, string(output))
	}
	decoder := yaml.NewDecoder(bytes.NewReader(output))
	found := false
	for {
		var object map[string]any
		err := decoder.Decode(&object)
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatal(err)
		}
		if object == nil || object["kind"] != "ConfigMap" {
			continue
		}
		meta := object["metadata"].(map[string]any)
		if !strings.HasSuffix(meta["name"].(string), "-reference") {
			continue
		}
		found = true
		var ref map[string]any
		if err = json.Unmarshal([]byte(object["data"].(map[string]any)["reference.json"].(string)), &ref); err != nil {
			t.Fatal(err)
		}
		if ref["defaultsYaml"] != "" || len(ref["defaultsSha256"].(string)) != 64 {
			t.Fatal("explicitly protected defaults must stay in the release record, not the reference ConfigMap")
		}
	}
	if !found {
		t.Fatal("missing reference ConfigMap")
	}
}
