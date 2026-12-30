package api_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	apiapp "github.com/erhhung/workouts-explorer/api"
	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/erhhung/workouts-explorer/internal/config"
	"github.com/getkin/kin-openapi/openapi3"
)

func TestPublicConfigTableRowsDefault(t *testing.T) {
	for _, test := range []struct{ rows, maximum int }{{0, 0}, {10, 25}, {25, 25}, {50, 50}, {75, 100}, {100, 100}, {50, 1000}} {
		t.Run(fmt.Sprintf("rows=%d/maximum=%d", test.rows, test.maximum), func(t *testing.T) {
			cfg := apitestutil.TestAPIConfig(t)
			cfg.PageSizeMaximum = test.maximum
			wantRows, wantMaximum := test.rows, test.maximum
			if test.rows == 0 {
				wantRows = 25
			} else {
				users := config.DefaultUsers()
				users.DefaultPreferences.TableRowsPerPage = test.rows
				cfg.Users = &users
			}
			if wantMaximum == 0 {
				wantMaximum = 100
			}
			// Public bootstrap configuration must not depend on any account or database.
			server := apiapp.NewServer(&apicore.Server{Config: cfg})
			response := httptest.NewRecorder()
			server.GetPublicConfig(response, httptest.NewRequest(http.MethodGet, "/api/config", nil))
			var public generated.PublicConfig
			if err := json.Unmarshal(response.Body.Bytes(), &public); err != nil {
				t.Fatal(err)
			}
			if int(public.DefaultTableRowsPerPage) != wantRows || public.PageSizeMaximum != wantMaximum {
				t.Fatalf("default=%d maximum=%d, want default=%d maximum=%d", public.DefaultTableRowsPerPage, public.PageSizeMaximum, wantRows, wantMaximum)
			}
			apitestutil.ValidateRecordedResponse(t, http.MethodGet, "/api/config", response)
			var body any
			if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
				t.Fatal(err)
			}
			embedded, err := generated.GetSwagger()
			if err != nil {
				t.Fatal(err)
			}
			if err := embedded.Components.Schemas["PublicConfig"].Value.VisitJSON(body); err != nil {
				t.Fatalf("generated response schema: %v", err)
			}
		})
	}
}

func TestPublicConfigTableRowsSchemaParity(t *testing.T) {
	document, err := openapi3.NewLoader().LoadFromData(apitestutil.OpenAPIDocument())
	if err != nil {
		t.Fatal(err)
	}
	embedded, err := generated.GetSwagger()
	if err != nil {
		t.Fatal(err)
	}
	writtenSchema, err := json.Marshal(document.Components.Schemas["PublicConfig"])
	if err != nil {
		t.Fatal(err)
	}
	generatedSchema, err := json.Marshal(embedded.Components.Schemas["PublicConfig"])
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(writtenSchema, generatedSchema) {
		t.Fatal("public configuration YAML and generated embedded schemas differ")
	}
	for _, spec := range []*openapi3.T{document, embedded} {
		if ref := spec.Paths.Find("/api/config").Get.Responses.Value("200").Value.Content.Get("application/json").Schema.Ref; ref != "#/components/schemas/PublicConfig" {
			t.Fatalf("public configuration response schema = %q", ref)
		}
		schema := spec.Components.Schemas["PublicConfig"].Value
		property := schema.Properties["defaultTableRowsPerPage"].Value
		if !slices.Contains(schema.Required, "defaultTableRowsPerPage") || !property.Type.Is("integer") || property.Nullable || property.Default != float64(25) {
			t.Fatalf("table rows default must be a required non-null integer with default 25: %+v", property)
		}
		if !slices.Equal(property.Enum, []any{float64(10), float64(25), float64(50), float64(75), float64(100)}) {
			t.Fatalf("table rows enum = %v", property.Enum)
		}
	}
}
