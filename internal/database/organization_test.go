package database_test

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

func TestDatabaseImplementationBoundary(t *testing.T) {
	for _, path := range []string{"internal/connection/connection.go", "internal/connection/osm_reader.go", "internal/readiness/database.go",
		"internal/readiness/base/contract.go", "internal/readiness/accounts/account_deletion_readiness.go", "internal/readiness/coverage/coverage_metadata_readiness.go",
		"internal/readiness/ingest/ingest_phase_readiness.go", "internal/readiness/maps/contract.go", "internal/readiness/sources/source_check_readiness.go",
		"internal/readiness/tasks/task_history_readiness.go", "internal/readiness/osm/osm_catalog_readiness.go"} {
		if _, err := parser.ParseFile(token.NewFileSet(), path, nil, 0); err != nil {
			t.Fatal(err)
		}
	}
	if err := filepath.WalkDir(".", func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return err
		}
		file, err := parser.ParseFile(token.NewFileSet(), path, nil, 0)
		if err != nil {
			return err
		}
		for _, imported := range file.Imports {
			value, _ := strconv.Unquote(imported.Path.Value)
			if !strings.Contains(path, "/testsupport/") && strings.Contains(value, "/database/internal/readiness/testsupport") {
				t.Errorf("production imports test fixtures: %s", path)
			}
			if strings.HasPrefix(path, "internal/") && value == "github.com/erhhung/workouts-explorer/internal/database" {
				t.Errorf("implementation imports its public facade: %s", path)
			}
		}
		if filepath.Dir(path) == "." {
			for _, declaration := range file.Decls {
				function, ok := declaration.(*ast.FuncDecl)
				if !ok {
					continue
				}
				if len(function.Body.List) != 1 {
					t.Errorf("facade contains orchestration: %s", function.Name.Name)
					continue
				}
				result, ok := function.Body.List[0].(*ast.ReturnStmt)
				if !ok || len(result.Results) != 1 {
					t.Errorf("facade must directly delegate: %s", function.Name.Name)
					continue
				}
				call, ok := result.Results[0].(*ast.CallExpr)
				if !ok {
					t.Errorf("facade must call its implementation: %s", function.Name.Name)
					continue
				}
				if selector, ok := call.Fun.(*ast.SelectorExpr); !ok || selector.Sel.Name != function.Name.Name {
					t.Errorf("facade changed public operation: %s", function.Name.Name)
				}
			}
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
}
