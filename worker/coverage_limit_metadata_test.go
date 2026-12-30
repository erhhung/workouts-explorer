package worker

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"log/slog"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"github.com/erhhung/workouts-explorer/internal/coverage"
	"github.com/erhhung/workouts-explorer/internal/coverage/routepipeline"
	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/google/uuid"
)

func limitCause(family, field string, bound int) error {
	switch family {
	case "osm-evaluation":
		return &coverage.OSMEvaluationLimitError{Field: field, Limit: bound}
	case "route-pipeline":
		return &routepipeline.LimitError{Field: field, Limit: bound}
	case "matcher-bounds":
		return &osm.MatcherBoundsError{Field: field, Limit: bound}
	default:
		return &osm.MatcherOverflowError{Operation: field, Limit: bound}
	}
}

func TestCoverageLimitInventoryHasSafeLogMetadata(t *testing.T) {
	guards := map[string]map[string]bool{}
	for _, directory := range []string{"../internal/coverage", "../internal/osm", "."} {
		err := filepath.WalkDir(directory, func(path string, entry fs.DirEntry, walkErr error) error {
			if walkErr != nil {
				return walkErr
			}
			if entry.IsDir() {
				if directory == "." && path != "." {
					return filepath.SkipDir
				}
				return nil
			}
			if !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
				return nil
			}
			parsed, err := parser.ParseFile(token.NewFileSet(), path, nil, 0)
			if err != nil {
				return err
			}
			ast.Inspect(parsed, func(node ast.Node) bool {
				literal, ok := node.(*ast.CompositeLit)
				if !ok {
					return true
				}
				name := ""
				switch kind := literal.Type.(type) {
				case *ast.Ident:
					name = kind.Name
				case *ast.SelectorExpr:
					name = kind.Sel.Name
				}
				family := ""
				switch name {
				case "OSMEvaluationLimitError":
					family = "osm-evaluation"
				case "MatcherBoundsError":
					family = "matcher-bounds"
				case "MatcherOverflowError":
					family = "matcher-overflow"
				case "LimitError":
					if strings.Contains(path, "routepipeline") || filepath.Base(path) == "coverage_runner.go" {
						family = "route-pipeline"
					}
				}
				if family == "" {
					return true
				}
				for _, element := range literal.Elts {
					pair, ok := element.(*ast.KeyValueExpr)
					if !ok {
						continue
					}
					key, ok := pair.Key.(*ast.Ident)
					if !ok || key.Name != "Field" && key.Name != "Operation" {
						continue
					}
					value, ok := pair.Value.(*ast.BasicLit)
					if !ok {
						t.Errorf("guard in %s needs a finite field identifier", path)
						continue
					}
					field, err := strconv.Unquote(value.Value)
					if err != nil {
						t.Error(err)
						continue
					}
					if guards[family] == nil {
						guards[family] = map[string]bool{}
					}
					guards[family][field] = true
				}
				return true
			})
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	for family, fields := range guards {
		for field := range fields {
			t.Run(family+"/"+field, func(t *testing.T) {
				want := coverageLimitField(family, field)
				if want == "" {
					t.Fatal("production limit missing from safe metadata map")
				}
				cause := limitCause(family, field, 16)
				for _, err := range []error{cause, fmt.Errorf("private-wrapper-canary: %w", cause), errors.Join(context.DeadlineExceeded, cause)} {
					failure := classifyCoverageFailure(context.Background(), coverageStageEvaluate, err)
					if failure.code != "coverage-route-too-large" || failure.limitType != family || failure.limitField != want {
						t.Fatalf("missing safe guard identity: %+v", failure)
					}
					var output bytes.Buffer
					r := NewCoverageRunner(nil, nil, slog.New(slog.NewJSONHandler(&output, nil)))
					logCoverageFailureForTest(r.logger, uuid.New(), coverageStageEvaluate, failure)
					var record map[string]any
					if err := json.Unmarshal(output.Bytes(), &record); err != nil {
						t.Fatal(err)
					}
					if record["limit_type"] != family || record["limit_field"] != want || record["limit"] != float64(16) {
						t.Fatal("guard not present in emitted log")
					}
					if strings.Contains(output.String(), "canary") {
						t.Fatal("native error leaked")
					}
				}
			})
		}
		t.Logf("%s: %d named production guards", family, len(fields))
	}
	for family, minimum := range map[string]int{"route-pipeline": 7, "osm-evaluation": 10, "matcher-bounds": 19, "matcher-overflow": 4} {
		if len(guards[family]) < minimum {
			t.Fatalf("incomplete guard discovery for %s: %d", family, len(guards[family]))
		}
	}
}

func TestCoverageLimitUnknownFieldsOnlyLogSafeFamily(t *testing.T) {
	for _, family := range []string{"route-pipeline", "osm-evaluation", "matcher-bounds", "matcher-overflow"} {
		failure := classifyCoverageFailure(context.Background(), coverageStageEvaluate, limitCause(family, "private-query GPS secret canary", 16))
		var output bytes.Buffer
		r := NewCoverageRunner(nil, nil, slog.New(slog.NewJSONHandler(&output, nil)))
		logCoverageFailureForTest(r.logger, uuid.New(), coverageStageEvaluate, failure)
		var record map[string]any
		_ = json.Unmarshal(output.Bytes(), &record)
		if record["limit_type"] != family || record["limit_field"] != nil || record["limit"] != nil || strings.Contains(output.String(), "canary") {
			t.Fatal("unknown native field was not safely bounded")
		}
	}
}
