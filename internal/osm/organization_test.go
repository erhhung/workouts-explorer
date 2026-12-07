package osm_test

import (
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

func TestOSMImplementationBoundariesAndFacade(t *testing.T) {
	for _, path := range []string{"internal/catalog/geofabrik.go", "internal/matching/matcher.go", "internal/matching/regions.go",
		"internal/schema/schema.go", "internal/storage/storage_preflight.go", "internal/processing/update.go", "internal/processing/attribution_batch.go",
		"internal/common/model.go", "internal/testsupport/http.go"} {
		if _, err := parser.ParseFile(token.NewFileSet(), path, nil, 0); err != nil {
			t.Fatal(err)
		}
	}
	if err := filepath.WalkDir(".", func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return err
		}
		if strings.HasPrefix(path, "migrations/") || strings.HasPrefix(path, "timezone/") {
			return nil
		}
		file, err := parser.ParseFile(token.NewFileSet(), path, nil, 0)
		if err != nil {
			return err
		}
		for _, imported := range file.Imports {
			value, _ := strconv.Unquote(imported.Path.Value)
			if strings.HasPrefix(path, "internal/") && value == "github.com/erhhung/workouts-explorer/internal/osm" {
				t.Errorf("implementation imports its public facade: %s", path)
			}
			if !strings.HasPrefix(path, "internal/testsupport/") && strings.Contains(value, "/osm/internal/testsupport") {
				t.Errorf("production imports test fixtures: %s", path)
			}
			if strings.HasPrefix(path, "internal/common/") && strings.Contains(value, "/osm/internal/") {
				t.Errorf("common primitives import a feature: %s", path)
			}
		}
		if filepath.Dir(path) == "." {
			for _, declaration := range file.Decls {
				switch node := declaration.(type) {
				case *ast.FuncDecl:
					if len(node.Body.List) != 1 {
						t.Errorf("facade contains orchestration: %s", node.Name.Name)
						continue
					}
					result, ok := node.Body.List[0].(*ast.ReturnStmt)
					if !ok || len(result.Results) != 1 {
						t.Errorf("facade must directly delegate: %s", node.Name.Name)
						continue
					}
					call, ok := result.Results[0].(*ast.CallExpr)
					if !ok {
						t.Errorf("facade must call its implementation: %s", node.Name.Name)
						continue
					}
					if selector, ok := call.Fun.(*ast.SelectorExpr); !ok || selector.Sel.Name != node.Name.Name {
						t.Errorf("facade changed operation: %s", node.Name.Name)
					}
				case *ast.GenDecl:
					for _, spec := range node.Specs {
						if alias, ok := spec.(*ast.TypeSpec); ok && !alias.Assign.IsValid() {
							t.Errorf("facade must alias, not copy, public type: %s", alias.Name.Name)
						}
					}
				}
			}
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
}
