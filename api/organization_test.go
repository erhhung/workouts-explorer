package api_test

import (
	"encoding/json"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	apiapp "github.com/erhhung/workouts-explorer/api"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
)

func TestFeatureHandlersShareOneRuntime(t *testing.T) {
	state := &apicore.Server{}
	server := reflect.ValueOf(apiapp.NewServer(state)).Elem()
	for index := 0; index < server.NumField(); index++ {
		field := server.Field(index)
		if field.IsNil() {
			t.Fatalf("handler %s was not wired", server.Type().Field(index).Name)
		}
		if index != 0 {
			field = field.Elem().FieldByName("Server")
		}
		if field.Pointer() != reflect.ValueOf(state).Pointer() {
			t.Fatalf("handler %s uses a different runtime", server.Type().Field(index).Name)
		}
	}
}

func TestInternalRuntimeFieldsRemainExcludedFromJSON(t *testing.T) {
	csrf := "synthetic-csrf"
	for _, value := range []any{
		apicore.Server{},
		apiapp.NewServer(&apicore.Server{}),
		apicore.AuthenticatedSession{Username: "synthetic", CSRFToken: &csrf},
		apicore.SourceRecord{DisplayName: "synthetic", ConfigEnvelope: []byte("synthetic-envelope")},
		apicore.DeliveryWork{Subject: "synthetic", Done: func(string) bool { return true }},
	} {
		body, err := json.Marshal(value)
		if err != nil || string(body) != "{}" {
			t.Fatalf("internal state %T gained JSON-visible fields: %s (%v)", value, body, err)
		}
	}
}

func TestCommonFoundationDoesNotImportHandlersOrFixtures(t *testing.T) {
	err := filepath.WalkDir("internal/common", func(path string, entry os.DirEntry, err error) error {
		if err != nil || entry.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return err
		}
		file, err := parser.ParseFile(token.NewFileSet(), path, nil, parser.ImportsOnly)
		if err != nil {
			return err
		}
		for _, imported := range file.Imports {
			if strings.Contains(imported.Path.Value, "/api/internal/admin/") ||
				strings.Contains(imported.Path.Value, "/api/internal/user/") ||
				strings.Contains(imported.Path.Value, "/api/internal/public/") ||
				strings.Contains(imported.Path.Value, "/api/internal/testsupport") {
				t.Errorf("foundation %s imports a higher-level package %s", path, imported.Path.Value)
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}
