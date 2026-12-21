package helmconfig

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/oasdiff/yaml3"
)

func TestSnapshotStatesAndExplicitRedaction(t *testing.T) {
	defaults := map[string]any{"api": map[string]any{"limit": 100, "poll": 30, "enabled": false, "labels": []any{"a", "b"}, "private": "default-private"}, "untouched": true}
	supplied := map[string]any{"api": map[string]any{"limit": 50, "poll": 30, "labels": []any{"a"}, "private": "changed-private", "extra": "new-public-value", "url": "https://u:p@example.test/path?token=private-query"}}
	policy := Policy{RedactedKeyPaths: []string{"api.private", "api.url"}}
	docs, _ := ParseDocumentation([]byte("# -- API settings\napi:\n  # -- Page ceiling\n  limit: 100\n  poll: 30\nuntouched: true\n"))
	snapshot := Build(Reference{ReleaseName: "fixture", Namespace: "test", Revision: 2}, defaults, supplied, docs, policy)
	api := snapshot.Merged[0]
	if api.Key != "api" || api.Help != "API settings" {
		t.Fatal("documentation/order lost")
	}
	byKey := map[string]Node{}
	for _, n := range api.Children {
		byKey[n.Key] = n
	}
	if byKey["limit"].State != "changed" || byKey["poll"].State != "explicit" || byKey["enabled"].State != "default" {
		t.Fatal("comparison/provenance lost")
	}
	if byKey["limit"].Help != "Page ceiling" || *byKey["limit"].DefaultValue != "100" || byKey["labels"].Children[0].State != "explicit" {
		t.Fatal("help/default/array provenance lost")
	}
	encoded, _ := json.Marshal(snapshot)
	for _, secret := range []string{"default-private", "changed-private", "private-query", "u:p@"} {
		if bytes.Contains(encoded, []byte(secret)) {
			t.Fatal("explicit redaction leaked")
		}
	}
	if !byKey["private"].Redacted || !byKey["url"].Redacted || byKey["extra"].Redacted || !bytes.Contains(encoded, []byte("new-public-value")) {
		t.Fatal("default-visible policy not respected")
	}
	for _, n := range snapshot.Overridden[0].Children {
		if n.Key == "enabled" {
			t.Fatal("overridden tree contains unsupplied value")
		}
	}
	if len(snapshot.Overridden) != 1 || !reflect.DeepEqual(defaults["api"].(map[string]any)["limit"], 100) {
		t.Fatal("merge shape or input changed")
	}
}

func TestSparseChartOverridesPreserveNestedDefaults(t *testing.T) {
	data, err := os.ReadFile(filepath.Join("..", "..", "helm", "values.yaml"))
	if err != nil {
		t.Fatal(err)
	}
	var defaults map[string]any
	if err := yaml.Unmarshal(data, &defaults); err != nil {
		t.Fatal(err)
	}
	supplied := map[string]any{
		"persistence": map[string]any{"scratchStorage": map[string]any{"storageClass": "test-storage"}},
		"image":       map[string]any{"pullPolicy": defaults["image"].(map[string]any)["pullPolicy"]},
	}
	snapshot := Build(Reference{Revision: 1}, defaults, supplied, Documentation{}, Policy{})
	index := func(nodes []Node) map[string]Node {
		result := map[string]Node{}
		var visit func([]Node)
		visit = func(nodes []Node) {
			for _, node := range nodes {
				result[node.Path] = node
				visit(node.Children)
			}
		}
		visit(nodes)
		return result
	}
	merged := index(snapshot.Merged)
	if node := merged["persistence.scratchStorage.enabled"]; node.State != "default" || node.Value != "true" {
		t.Fatalf("inherited scratch storage enablement lost chart-default provenance: %+v", node)
	}
	if node := merged["image.pullPolicy"]; node.State != "explicit" {
		t.Fatalf("intentional equal-default override lost explicit provenance: %+v", node)
	}
	overridden := index(snapshot.Overridden)
	if _, exists := overridden["persistence.scratchStorage.enabled"]; exists {
		t.Fatal("inherited scratch storage enablement appeared in overridden values")
	}
	if overridden["image.pullPolicy"].State != "explicit" {
		t.Fatal("equal-default override missing from overridden values")
	}
	// Feeding computed values back into Helm erases this distinction even if settings stay equal.
	flattened := Build(Reference{Revision: 2}, defaults, Merge(defaults, supplied), Documentation{}, Policy{})
	if index(flattened.Merged)["persistence.scratchStorage.enabled"].State != "explicit" {
		t.Fatal("fixture did not reproduce computed-values provenance loss")
	}
}

func TestEmptyPolicyHasNoNameTypeOrContentHeuristics(t *testing.T) {
	for _, value := range []any{"3600", 60, true, nil, "password", "-----BEGIN PRIVATE KEY-----\nsynthetic\n-----END PRIVATE KEY-----", "https://user:password@example.test/?key=public-key&token=value"} {
		actual, redacted := display(value, `ingress.annotations."example.com/new-key"`, Policy{RedactedKeyPaths: []string{}})
		expected, _ := json.Marshal(value)
		if redacted || actual != string(expected) {
			t.Fatal("unlisted value was modified or redacted")
		}
	}
}

func TestRedactedKeyPathMatching(t *testing.T) {
	for _, fixture := range []struct {
		pattern, path string
		want          bool
	}{
		{"foo.bar[].baz", "foo.bar[0].baz", true}, {"foo.bar[].baz", "foo.bar[12].baz.child", true},
		{"foo.bar[].baz", "foo.bar[12].other", false}, {"foo.bar[0].baz", "foo.bar[1].baz", false},
		{"foo.bar[0].baz[]", "foo.bar[0].baz[3]", true}, {"foo.bar[0].baz[]", "foo.bar[1].baz[3]", false},
		{"foo", "foobar", false}, {"foo", "foo.bar", true}, {"foo", "foo[0]", true},
		{"foo.*", "foo", false}, {"foo.*", "foo.bar", true}, {"foo.*", "foo[1].bar", true},
		{`ingress.annotations."example.com/token"`, `ingress.annotations."example.com/token"`, true},
		{`ingress.annotations."example.com/token"`, `ingress.annotations."example.com/token-other"`, false},
		{`foo."literal[]"`, `foo."literal[]"`, true},
		{`foo."literal[]"`, `foo."literal[0]"`, false},
		{"*", "any.path", true},
	} {
		if got := (Policy{RedactedKeyPaths: []string{fixture.pattern}}).Redacts(fixture.path); got != fixture.want {
			t.Fatalf("%s matches %s = %t", fixture.pattern, fixture.path, got)
		}
	}
	if join("ingress.annotations", "example.com/token") != `ingress.annotations."example.com/token"` {
		t.Fatal("quoted key identity lost")
	}
}

func TestPolicyYAMLAndContainerRedaction(t *testing.T) {
	policy, err := LoadPolicy([]byte("redactedKeyPaths:\n  - api.private\n  - integrations[].token\n"))
	if err != nil {
		t.Fatal(err)
	}
	value := map[string]any{"api": map[string]any{"private": map[string]any{"token": "must-not-escape"}}, "integrations": []any{map[string]any{"token": "also-private", "name": "visible"}}}
	snapshot := Build(Reference{Revision: 1}, value, value, Documentation{}, policy)
	encoded, _ := json.Marshal(snapshot)
	if bytes.Contains(encoded, []byte("must-not-escape")) || bytes.Contains(encoded, []byte("also-private")) || !bytes.Contains(encoded, []byte("visible")) {
		t.Fatal("container/array redaction failed")
	}
	if len(snapshot.Merged[0].Children[0].Children) != 0 {
		t.Fatal("redacted container should be opaque")
	}
	for _, input := range []string{"{}", "redactedKeyPaths: null", "redactedPaths: []", "publicPaths: []", "publicValuePatterns: {}", "redactedKeyPaths: [\"\"]", "redactedKeyPaths: []\n---\nredactedKeyPaths: []"} {
		if _, err := LoadPolicy([]byte(input)); err == nil {
			t.Fatalf("invalid policy accepted: %s", input)
		}
	}
	policy, err = LoadPolicy([]byte("# Empty is explicitly valid.\nredactedKeyPaths: []\n"))
	if err != nil || policy.Validate() != nil || len(policy.RedactedKeyPaths) != 0 {
		t.Fatal("empty list rejected")
	}
}

func TestDefaultsReferenceIsSymlinkAndChartPolicyIsEmpty(t *testing.T) {
	path := "../../helm/" + ReferenceFilename
	target, err := os.Readlink(path)
	if err != nil || target != "../values.yaml" {
		t.Fatal("default reference must be the source symlink", err)
	}
	actual, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	expected, err := os.ReadFile("../../helm/values.yaml")
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(actual, expected) {
		t.Fatal("symlink contents differ from canonical defaults")
	}
	data, err := os.ReadFile("../../helm/" + PolicyFilename)
	if err != nil {
		t.Fatal(err)
	}
	policy, err := LoadPolicy(data)
	if err != nil || len(policy.RedactedKeyPaths) != 0 {
		t.Fatal("shipped redaction list must be empty", err)
	}
}

func TestPrototypeWithCompleteChart(t *testing.T) {
	source, err := os.ReadFile("../../helm/" + ReferenceFilename)
	if err != nil {
		t.Fatal(err)
	}
	var defaults map[string]any
	if err = yaml.Unmarshal(source, &defaults); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile("../../helm/" + PolicyFilename)
	if err != nil {
		t.Fatal(err)
	}
	policy, err := LoadPolicy(data)
	if err != nil {
		t.Fatal(err)
	}
	docs, err := ParseDocumentation(source)
	if err != nil {
		t.Fatal(err)
	}
	supplied := map[string]any{"api": map[string]any{"passwordMinimumLength": 20, "sessionLifetime": "6h"}, "image": map[string]any{"registry": "registry.example.com"}, "ingress": map[string]any{"annotations": map[string]any{"example.com/custom": "visible-without-review"}}}
	snapshot := Build(Reference{ReleaseName: "workouts", Namespace: "workouts", Revision: 42, ChartVersion: "0.1.0"}, defaults, supplied, docs, policy)
	if len(docs.Help) < 200 || len(snapshot.Merged) < 10 {
		t.Fatal("complete chart reference missing")
	}
	encoded, _ := json.Marshal(snapshot)
	if !bytes.Contains(encoded, []byte("visible-without-review")) {
		t.Fatal("custom annotations should be visible")
	}
	if file := os.Getenv("HELM_INSPECTOR_REVIEW_OUTPUT"); file != "" {
		if err = os.WriteFile(file, encoded, 0600); err != nil {
			t.Fatal(err)
		}
	}
}

func TestNullAndEmptyOverridesRemainVisible(t *testing.T) {
	s := Build(Reference{Revision: 1}, map[string]any{"removed": "default", "list": []any{"x"}, "object": map[string]any{}}, map[string]any{"removed": nil, "list": []any{}, "object": map[string]any{}}, Documentation{}, Policy{})
	if len(s.Merged) != 2 || len(s.Overridden) != 3 {
		t.Fatal("null/empty override shape lost")
	}
	for _, n := range s.Overridden {
		if n.Key == "removed" && (n.Value != "null" || n.State != "changed") {
			t.Fatal("explicit null lost")
		}
		if n.Key == "object" && n.State != "explicit" {
			t.Fatal("empty object provenance lost")
		}
	}
}

func encodedRelease(t *testing.T, release any) []byte {
	t.Helper()
	raw, _ := json.Marshal(release)
	var compressed bytes.Buffer
	zip := gzip.NewWriter(&compressed)
	_, _ = zip.Write(raw)
	_ = zip.Close()
	data, _ := json.Marshal(map[string]any{"data": map[string][]byte{"release": []byte(base64.StdEncoding.EncodeToString(compressed.Bytes()))}})
	return data
}

func TestCollectorOnlyReadsItsReleaseAndPublishesRedactedSnapshot(t *testing.T) {
	source := "# -- Public limit\nlimit: 100\n"
	ref := CollectionReference{Reference: Reference{ReleaseName: "fixture", Namespace: "ns", Revision: 7, ChartVersion: "0.1.0"}, DefaultsSHA256: fmt.Sprintf("%x", sha256.Sum256([]byte(source))), SnapshotName: "snapshot", Policy: Policy{RedactedKeyPaths: []string{"password"}}}
	version := 7
	status := "deployed"
	paths := []string{}
	patches := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		paths = append(paths, r.Method+" "+r.URL.Path)
		if r.Header.Get("Authorization") != "Bearer synthetic-token" {
			t.Error("missing collector identity")
		}
		switch r.Method {
		case http.MethodGet:
			if r.URL.Path != "/api/v1/namespaces/ns/secrets/sh.helm.release.v1.fixture.v7" {
				t.Error("read exceeded exact release scope")
			}
			raw := map[string]any{"name": "fixture", "namespace": "ns", "version": version, "info": map[string]any{"status": status}, "config": map[string]any{"limit": 100, "password": "never-publish", "extra": "public-extra"}, "chart": map[string]any{"metadata": map[string]any{"version": "0.1.0"}, "values": map[string]any{"limit": 100}, "files": []any{map[string]any{"name": ReferenceFilename, "data": []byte(source)}}}}
			_, _ = w.Write(encodedRelease(t, raw))
		case http.MethodPatch:
			patches++
			var patch []struct {
				Op, Path string
				Value    any
			}
			_ = json.NewDecoder(r.Body).Decode(&patch)
			if r.URL.Path != "/api/v1/namespaces/ns/configmaps/snapshot" || r.Header.Get("Content-Type") != "application/json-patch+json" || patch[0].Op != "test" || patch[0].Value != "7" {
				t.Error("missing revision fencing")
			}
			text := patch[1].Value.(string)
			if strings.Contains(text, "never-publish") || !strings.Contains(text, "public-extra") {
				t.Error("explicit/default-visible policy failed")
			}
			if _, err := DecodeSnapshot([]byte(text)); err != nil {
				t.Error(err)
			}
			_, _ = w.Write([]byte(`{}`))
		default:
			t.Error("unexpected Kubernetes operation")
		}
	}))
	defer server.Close()
	token := filepath.Join(t.TempDir(), "token")
	_ = os.WriteFile(token, []byte("synthetic-token"), 0600)
	collector := Collector{Client: server.Client(), BaseURL: server.URL, TokenFile: token}
	reference, _ := json.Marshal(ref)
	if err := collector.Collect(context.Background(), reference); err != nil {
		t.Fatal(err)
	}
	version = 8
	if err := collector.Collect(context.Background(), reference); err == nil {
		t.Fatal("wrong revision accepted")
	}
	version = 7
	status = "pending-upgrade"
	if err := collector.Collect(context.Background(), reference); err == nil {
		t.Fatal("pending release accepted")
	}
	status = "deployed"
	ref.DefaultsSHA256 = "wrong"
	reference, _ = json.Marshal(ref)
	if err := collector.Collect(context.Background(), reference); err == nil {
		t.Fatal("mismatched defaults accepted")
	}
	if patches != 1 || len(paths) != 5 {
		t.Fatal("unexpected collection operations", paths)
	}
}
