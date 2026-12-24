package api_test

import (
	"encoding/json"
	"regexp"
	"strings"
	"testing"

	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/getkin/kin-openapi/openapi3"
)

func TestApplicationEnumIdentifiersUseKebabCase(t *testing.T) {
	schema, err := openapi3.NewLoader().LoadFromData(apitestutil.OpenAPIDocument())
	if err != nil {
		t.Fatal(err)
	}
	var document any
	identifier := regexp.MustCompile(`^[a-z0-9]+(?:-[a-z0-9]+)*$`)
	propertyKey := regexp.MustCompile(`^[a-z][A-Za-z0-9]*$`)
	protocol := map[string]bool{"Bearer": true, "Feature": true, "FeatureCollection": true, "LineString": true, "MultiLineString": true, "s/km": true, "s/mi": true, "mm/dd/yyyy": true, "dd/mm/yyyy": true, "yyyy/mm/dd": true, "/api/me/avatar": true, "/api/admin/me/avatar": true}
	var walk func(any, string)
	walk = func(value any, path string) {
		switch node := value.(type) {
		case map[string]any:
			if properties, ok := node["properties"].(map[string]any); ok {
				for key := range properties {
					if key != "$ref" && !propertyKey.MatchString(key) {
						t.Errorf("%s: property key %q is not camelCase", path, key)
					}
				}
			}
			if values, ok := node["enum"].([]any); ok {
				for _, entry := range values {
					text, ok := entry.(string)
					if !ok || protocol[text] {
						continue
					}
					field, direction, composite := strings.Cut(text, ":")
					if identifier.MatchString(text) || (composite && identifier.MatchString(field) && (direction == "asc" || direction == "desc")) {
						continue
					}
					t.Errorf("%s: enum identifier %q is not kebab-case", path, text)
				}
			}
			for key, child := range node {
				walk(child, path+"."+key)
			}
		case []any:
			for _, child := range node {
				walk(child, path)
			}
		}
	}
	encoded, err := json.Marshal(schema)
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(encoded, &document); err != nil {
		t.Fatal(err)
	}
	walk(document, "OpenAPI")
}
