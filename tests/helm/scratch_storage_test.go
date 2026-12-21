package helm_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/oasdiff/yaml3"
)

type scratchObject struct {
	Kind     string
	Metadata struct{ Name string }
	Data     map[string]string
	Spec     struct {
		AccessModes      []string `yaml:"accessModes"`
		VolumeMode       string   `yaml:"volumeMode"`
		StorageClassName *string  `yaml:"storageClassName"`
		Resources        struct{ Requests map[string]string }
		Template         struct {
			Spec struct {
				SecurityContext map[string]any `yaml:"securityContext"`
				Containers      []container
				Volumes         []struct {
					Name                  string
					PersistentVolumeClaim struct {
						ClaimName string `yaml:"claimName"`
						ReadOnly  bool   `yaml:"readOnly"`
					} `yaml:"persistentVolumeClaim"`
				}
			}
		}
	}
}

func TestScratchStorageCreationAndMounts(t *testing.T) {
	for _, fixture := range []struct {
		name, claim, size, class string
		disabled                 bool
		args                     []string
	}{
		{name: "default", claim: "workouts-explorer-scratch-storage", size: "1Gi"},
		{name: "selected storage", claim: "workouts-explorer-scratch-storage", size: "300Mi", class: "shared-filesystem", args: []string{"--set", "persistence.scratchStorage.storageClass=shared-filesystem,persistence.scratchStorage.size=300Mi"}},
		{name: "existing claim ignores provision settings", claim: "external-scratch", args: []string{"--set", "persistence.scratchStorage.existingClaim=external-scratch", "--set-string", "persistence.scratchStorage.size=ignored", "--set-string", "persistence.scratchStorage.storageClass=IGNORED invalid class"}},
		{name: "disabled", disabled: true, args: []string{"--set", "persistence.scratchStorage.enabled=false,persistence.scratchStorage.existingClaim=external-scratch", "--set-string", "persistence.scratchStorage.size=ignored"}},
	} {
		t.Run(fixture.name, func(t *testing.T) {
			args := append([]string{"template", "scratch-test", chartDir}, fixture.args...)
			raw, err := helmOutput(exec.Command("helm", args...))
			if err != nil {
				t.Fatal(err, string(raw))
			}
			decoder := yaml.NewDecoder(bytes.NewReader(raw))
			claims, mounts, volumes, flags := 0, 0, 0, 0
			for {
				var item scratchObject
				if err := decoder.Decode(&item); err == io.EOF {
					break
				} else if err != nil {
					t.Fatal(err)
				}
				if item.Kind == "PersistentVolumeClaim" {
					claims++
					if item.Metadata.Name != fixture.claim || !reflect.DeepEqual(item.Spec.AccessModes, []string{"ReadWriteMany"}) || item.Spec.VolumeMode != "Filesystem" || item.Spec.Resources.Requests["storage"] != fixture.size {
						t.Fatalf("unexpected scratch claim: %+v", item)
					}
					if fixture.class == "" && item.Spec.StorageClassName != nil || fixture.class != "" && (item.Spec.StorageClassName == nil || *item.Spec.StorageClassName != fixture.class) {
						t.Fatalf("unexpected storage class: %v", item.Spec.StorageClassName)
					}
				}
				wantFlag, wantRoot := "true", "/scratch"
				if fixture.disabled {
					wantFlag, wantRoot = "false", ""
				}
				if item.Kind == "ConfigMap" && item.Metadata.Name == "workouts-explorer-api" {
					if item.Data["SCRATCH_STORAGE_ENABLED"] != wantFlag || item.Data["SCRATCH_STORAGE_ROOT"] != wantRoot {
						t.Fatal("API scratch configuration missing", item.Data)
					}
					flags++
				}
				pod := item.Spec.Template.Spec
				for _, c := range pod.Containers {
					if c.Name == "worker" {
						env := map[string]string{}
						for _, value := range c.Env {
							env[value.Name] = value.Value
						}
						if env["SCRATCH_STORAGE_ENABLED"] != wantFlag || env["SCRATCH_STORAGE_ROOT"] != wantRoot {
							t.Fatal("worker scratch configuration missing", env)
						}
						flags++
					}
					for _, mount := range c.VolumeMounts {
						if mount.Name != "scratch-disk" {
							continue
						}
						mounts++
						if fixture.disabled || (c.Name != "api" && c.Name != "worker") || mount.MountPath != "/scratch" || mount.ReadOnly || c.SecurityContext["readOnlyRootFilesystem"] != true {
							t.Fatalf("unexpected scratch mount on %s: %+v", c.Name, mount)
						}
						for _, field := range []string{"runAsUser", "runAsGroup", "fsGroup"} {
							if fmt.Sprint(pod.SecurityContext[field]) != "65532" {
								t.Fatalf("%s: %s is not 65532", c.Name, field)
							}
						}
					}
				}
				for _, volume := range pod.Volumes {
					if volume.Name != "scratch-disk" {
						continue
					}
					volumes++
					if fixture.disabled || volume.PersistentVolumeClaim.ClaimName != fixture.claim || volume.PersistentVolumeClaim.ReadOnly {
						t.Fatalf("unexpected scratch volume %+v", volume)
					}
				}
			}
			wantClaims, wantMounts := 0, 2
			if fixture.size != "" {
				wantClaims = 1
			}
			if fixture.disabled {
				wantMounts = 0
			}
			if claims != wantClaims || mounts != wantMounts || volumes != wantMounts || flags != 2 {
				t.Fatalf("claims=%d mounts=%d volumes=%d configs=%d", claims, mounts, volumes, flags)
			}
		})
	}
}

func TestScratchStorageSchema(t *testing.T) {
	for _, value := range []string{"enabled=perhaps", "size=0Gi", "size=-1Gi", "size=not-a-size", "existingClaim=INVALID", "storageClass=INVALID", "accessModes[0]=ReadWriteOnce", "mountPath=/tmp"} {
		t.Run(value, func(t *testing.T) {
			raw, err := exec.Command("helm", "template", "invalid-scratch", chartDir, "--set", "persistence.scratchStorage."+value).CombinedOutput()
			if err == nil {
				t.Fatal("invalid scratch settings accepted", string(raw))
			}
		})
	}
}

func TestExistingScratchClaimAccessValidation(t *testing.T) {
	for _, fixture := range []struct {
		mode, volume string
		valid        bool
	}{
		{"ReadWriteMany", "Filesystem", true},
		{"ReadWriteOnce", "Filesystem", false},
		{"ReadWriteMany", "Block", false},
	} {
		t.Run(fixture.mode+"/"+fixture.volume, func(t *testing.T) {
			var lookups atomic.Int32
			groups := map[string]map[string]string{
				"":     {"persistentvolumeclaims": "PersistentVolumeClaim", "configmaps": "ConfigMap", "services": "Service", "serviceaccounts": "ServiceAccount", "secrets": "Secret"},
				"apps": {"deployments": "Deployment"}, "batch": {"jobs": "Job"},
				"rbac.authorization.k8s.io": {"roles": "Role", "rolebindings": "RoleBinding"},
				"networking.k8s.io":         {"networkpolicies": "NetworkPolicy"},
			}
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Content-Type", "application/json")
				var response any
				switch r.URL.Path {
				case "/version":
					response = map[string]string{"major": "1", "minor": "33", "gitVersion": "v1.33.0"}
				case "/api":
					response = map[string]any{"kind": "APIVersions", "apiVersion": "v1", "versions": []string{"v1"}}
				case "/apis":
					list := []any{}
					for group := range groups {
						if group != "" {
							version := map[string]string{"groupVersion": group + "/v1", "version": "v1"}
							list = append(list, map[string]any{"name": group, "versions": []any{version}, "preferredVersion": version})
						}
					}
					response = map[string]any{"kind": "APIGroupList", "apiVersion": "v1", "groups": list}
				case "/api/v1/namespaces/fixture/persistentvolumeclaims/external-scratch":
					lookups.Add(1)
					response = map[string]any{"kind": "PersistentVolumeClaim", "apiVersion": "v1", "metadata": map[string]string{"name": "external-scratch", "namespace": "fixture"}, "spec": map[string]any{"accessModes": []string{fixture.mode}, "volumeMode": fixture.volume}}
				default:
					for group, resources := range groups {
						url, version := "/apis/"+group+"/v1", group+"/v1"
						if group == "" {
							url, version = "/api/v1", "v1"
						}
						if r.URL.Path != url {
							continue
						}
						list := []any{}
						for name, kind := range resources {
							list = append(list, map[string]any{"name": name, "kind": kind, "namespaced": true, "verbs": []string{"get", "list"}})
						}
						response = map[string]any{"kind": "APIResourceList", "apiVersion": "v1", "groupVersion": version, "resources": list}
					}
					if response == nil {
						w.WriteHeader(http.StatusNotFound)
						response = map[string]any{"kind": "Status", "apiVersion": "v1", "status": "Failure", "reason": "NotFound", "code": 404}
					}
				}
				_ = json.NewEncoder(w).Encode(response)
			}))
			defer server.Close()
			config := filepath.Join(t.TempDir(), "kubeconfig")
			body := fmt.Sprintf("apiVersion: v1\nkind: Config\nclusters:\n- name: fixture\n  cluster:\n    server: %s\ncontexts:\n- name: fixture\n  context:\n    cluster: fixture\n    user: fixture\ncurrent-context: fixture\nusers:\n- name: fixture\n  user: {}\n", server.URL)
			if err := os.WriteFile(config, []byte(body), 0600); err != nil {
				t.Fatal(err)
			}
			raw, err := helmOutput(exec.Command("helm", "template", "existing-scratch", chartDir, "--namespace", "fixture", "--kubeconfig", config, "--dry-run=server", "--disable-openapi-validation", "--set", "persistence.scratchStorage.existingClaim=external-scratch"))
			if lookups.Load() == 0 {
				t.Fatal("existing claim was not inspected", err, string(raw))
			}
			if fixture.valid && err != nil {
				t.Fatal(err, string(raw))
			}
			if !fixture.valid && (err == nil || !strings.Contains(string(raw), "persistence.scratchStorage.existingClaim must")) {
				t.Fatal("incompatible external claim was accepted", err, string(raw))
			}
		})
	}
}
