// Package helmconfig builds a read-only, sanitized view of a Helm release.
package helmconfig

import (
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/oasdiff/yaml3"
)

const MaxSnapshotBytes = 768 << 10

type Node struct {
	Key          string  `json:"key"`
	Path         string  `json:"path"`
	Kind         string  `json:"kind"`
	Value        string  `json:"value"`
	DefaultValue *string `json:"defaultValue,omitempty"`
	State        string  `json:"state"`
	Help         string  `json:"help,omitempty"`
	Redacted     bool    `json:"redacted"`
	Children     []Node  `json:"children"`
}

type Snapshot struct {
	FormatVersion int       `json:"formatVersion"`
	ReleaseName   string    `json:"releaseName"`
	Namespace     string    `json:"namespace"`
	Revision      int       `json:"revision"`
	ChartVersion  string    `json:"chartVersion"`
	CollectedAt   time.Time `json:"collectedAt"`
	Merged        []Node    `json:"merged"`
	Overridden    []Node    `json:"overridden"`
}

type Reference struct {
	ReleaseName  string `json:"releaseName"`
	Namespace    string `json:"namespace"`
	Revision     int    `json:"revision"`
	ChartVersion string `json:"chartVersion"`
}

// Policy hides only explicitly listed values; all other chart values remain visible.
type Policy struct {
	RedactedKeyPaths []string `json:"redactedKeyPaths" yaml:"redactedKeyPaths"`
}

var arrayIndex = regexp.MustCompile(`\[[0-9]+\]`)

func (p Policy) Redacts(path string) bool {
	for _, pattern := range p.RedactedKeyPaths {
		if pattern == "*" {
			return true
		}
		descendantsOnly := strings.HasSuffix(pattern, ".*")
		base := strings.TrimSuffix(pattern, ".*")
		if strings.Contains(base, "[]") {
			var rule strings.Builder
			start, quoted, escaped := 0, false, false
			for i := 0; i < len(base); i++ {
				if quoted {
					if escaped {
						escaped = false
					} else if base[i] == '\\' {
						escaped = true
					} else if base[i] == '"' {
						quoted = false
					}
					continue
				}
				if base[i] == '"' {
					quoted = true
					continue
				}
				if base[i] == '[' && i+1 < len(base) && base[i+1] == ']' {
					rule.WriteString(regexp.QuoteMeta(base[start:i]))
					rule.WriteString(`\[[0-9]+\]`)
					i++
					start = i + 1
				}
			}
			rule.WriteString(regexp.QuoteMeta(base[start:]))
			boundary := `(?:$|\.|\[)`
			if descendantsOnly {
				boundary = `(?:\.|\[)`
			}
			if regexp.MustCompile("^" + rule.String() + boundary).MatchString(path) {
				return true
			}
		} else if (!descendantsOnly && path == base) || strings.HasPrefix(path, base+".") || strings.HasPrefix(path, base+"[") {
			return true
		}
	}
	return false
}

func display(value any, path string, policy Policy) (string, bool) {
	if policy.Redacts(path) {
		return "[redacted]", true
	}
	encoded, err := json.Marshal(value)
	if err != nil {
		return "[unavailable]", false
	}
	return string(encoded), false
}

func safeDefault(value any, path string, policy Policy) any {
	if policy.Redacts(path) {
		return "[redacted]"
	}
	switch value := value.(type) {
	case map[string]any:
		result := map[string]any{}
		for key, child := range value {
			result[key] = safeDefault(child, join(path, key), policy)
		}
		return result
	case []any:
		result := []any{}
		for i, child := range value {
			result = append(result, safeDefault(child, fmt.Sprintf("%s[%d]", path, i), policy))
		}
		return result
	default:
		text, _ := display(value, path, policy)
		var result any
		if json.Unmarshal([]byte(text), &result) != nil {
			return text
		}
		return result
	}
}

type Documentation struct {
	Help  map[string]string
	Order map[string][]string
}

func ParseDocumentation(source []byte) (Documentation, error) {
	var document yaml.Node
	if err := yaml.Unmarshal(source, &document); err != nil {
		return Documentation{}, err
	}
	result := Documentation{Help: map[string]string{}, Order: map[string][]string{}}
	var walk func(*yaml.Node, string)
	walk = func(node *yaml.Node, path string) {
		if node.Kind == yaml.DocumentNode {
			for _, child := range node.Content {
				walk(child, path)
			}
			return
		}
		if node.Kind == yaml.MappingNode {
			for i := 0; i < len(node.Content); i += 2 {
				key, value := node.Content[i], node.Content[i+1]
				child := join(path, key.Value)
				result.Order[path] = append(result.Order[path], key.Value)
				comments := key.HeadComment + "\n" + value.HeadComment
				for _, line := range strings.Split(comments, "\n") {
					line = strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(line), "#"))
					if strings.HasPrefix(line, "-- ") {
						result.Help[child] = strings.TrimPrefix(line, "-- ")
					}
				}
				walk(value, child)
			}
		}
		if node.Kind == yaml.SequenceNode {
			for i, child := range node.Content {
				walk(child, fmt.Sprintf("%s[%d]", path, i))
			}
		}
	}
	walk(&document, "")
	return result, nil
}

func join(parent, key string) string {
	if strings.ContainsAny(key, ".[]/\"") {
		encoded, _ := json.Marshal(key)
		key = string(encoded)
	}
	if parent == "" {
		return key
	}
	return parent + "." + key
}

func Merge(defaults, supplied map[string]any) map[string]any {
	result := map[string]any{}
	for key, value := range defaults {
		result[key] = value
	}
	for key, value := range supplied {
		if value == nil {
			delete(result, key)
			continue
		}
		if object, ok := value.(map[string]any); ok {
			base, _ := result[key].(map[string]any)
			result[key] = Merge(base, object)
		} else {
			result[key] = value
		}
	}
	return result
}

func Build(ref Reference, defaults, supplied map[string]any, docs Documentation, policy Policy) Snapshot {
	var nodes func(map[string]any, map[string]any, map[string]any, string, bool) []Node
	var node func(string, string, any, any, bool, any, bool, bool) Node
	ordered := func(values map[string]any, path string) []string {
		keys := []string{}
		seen := map[string]bool{}
		for _, key := range docs.Order[path] {
			if _, ok := values[key]; ok {
				keys = append(keys, key)
				seen[key] = true
			}
		}
		extra := []string{}
		for key := range values {
			if !seen[key] {
				extra = append(extra, key)
			}
		}
		sort.Strings(extra)
		return append(keys, extra...)
	}
	nodes = func(values, base, overrides map[string]any, path string, explicit bool) []Node {
		result := []Node{}
		for _, key := range ordered(values, path) {
			b, hasDefault := base[key]
			o, present := overrides[key]
			result = append(result, node(key, join(path, key), values[key], b, hasDefault, o, present, explicit))
		}
		return result
	}
	node = func(key, path string, value, base any, hasDefault bool, override any, suppliedHere, inherited bool) Node {
		state := "default"
		if !hasDefault || !reflect.DeepEqual(value, base) {
			state = "changed"
		} else if suppliedHere || inherited {
			state = "explicit"
		}
		help := docs.Help[path]
		if help == "" {
			help = docs.Help[arrayIndex.ReplaceAllString(path, "[0]")]
		}
		n := Node{Key: key, Path: path, Kind: "scalar", State: state, Help: help, Children: []Node{}}
		if policy.Redacts(path) {
			if _, ok := value.(map[string]any); ok {
				n.Kind = "object"
			}
			if _, ok := value.([]any); ok {
				n.Kind = "array"
			}
			n.Value = "[redacted]"
			n.Redacted = true
			if hasDefault {
				text := "[redacted]"
				n.DefaultValue = &text
			}
			return n
		}
		switch value := value.(type) {
		case map[string]any:
			n.Kind = "object"
			n.Value = fmt.Sprintf("%d keys", len(value))
			b, _ := base.(map[string]any)
			o, _ := override.(map[string]any)
			n.Children = nodes(value, b, o, path, inherited)
			if hasDefault {
				text := fmt.Sprintf("%d keys", len(b))
				n.DefaultValue = &text
			}
		case []any:
			n.Kind = "array"
			n.Value = fmt.Sprintf("%d items", len(value))
			b, _ := base.([]any)
			if hasDefault {
				text, _ := json.Marshal(safeDefault(base, path, policy))
				value := string(text)
				n.DefaultValue = &value
			}
			for i, entry := range value {
				var original any
				exists := i < len(b)
				if exists {
					original = b[i]
				}
				n.Children = append(n.Children, node(fmt.Sprintf("[%d]", i), fmt.Sprintf("%s[%d]", path, i), entry, original, exists, nil, false, inherited || suppliedHere))
			}
		default:
			n.Value, n.Redacted = display(value, path, policy)
			if hasDefault {
				text, _ := display(base, path, policy)
				n.DefaultValue = &text
			}
		}
		return n
	}
	return Snapshot{FormatVersion: 1, ReleaseName: ref.ReleaseName, Namespace: ref.Namespace, Revision: ref.Revision, ChartVersion: ref.ChartVersion, CollectedAt: time.Now().UTC(), Merged: nodes(Merge(defaults, supplied), defaults, supplied, "", false), Overridden: nodes(supplied, defaults, supplied, "", false)}
}

func DecodeSnapshot(data []byte) (Snapshot, error) {
	var snapshot Snapshot
	if len(data) > MaxSnapshotBytes || json.Unmarshal(data, &snapshot) != nil || snapshot.FormatVersion != 1 || snapshot.Revision < 1 || snapshot.Merged == nil || snapshot.Overridden == nil {
		return snapshot, errors.New("Helm snapshot unavailable")
	}
	return snapshot, nil
}
