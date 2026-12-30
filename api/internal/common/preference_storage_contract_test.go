package common_test

import (
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"testing"

	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
)

func TestPreferenceStorageHasNoPageSizeDependency(t *testing.T) {
	_, file, _, _ := runtime.Caller(0)
	for _, name := range []string{
		"workouts.go", "../public/accounts/accounts.go", "../admin/preferences/admin_preferences.go",
		"../user/workouts/workouts.go", "../user/maps/maps.go", "../user/stats/stats.go",
	} {
		source, err := os.ReadFile(filepath.Join(filepath.Dir(file), name))
		if err != nil {
			t.Fatal(err)
		}
		if strings.Contains(string(source), "page_size") {
			t.Errorf("%s depends on removed account column", name)
		}
	}
	if value := reflect.TypeFor[apicore.ReadPreferences](); value.NumField() != 2 {
		t.Fatalf("shared range preferences must contain only timezone and first weekday: %v", value)
	}
}

func TestOwnerPreferenceSQLKeepsRetainedArguments(t *testing.T) {
	_, file, _, _ := runtime.Caller(0)
	source := filepath.Join(filepath.Dir(file), "../public/accounts/accounts.go")
	parsed, err := parser.ParseFile(token.NewFileSet(), source, nil, 0)
	if err != nil {
		t.Fatal(err)
	}
	placeholders := regexp.MustCompile(`\$(\d+)`)
	registration, updates := 0, 0
	ast.Inspect(parsed, func(node ast.Node) bool {
		call, ok := node.(*ast.CallExpr)
		if !ok || len(call.Args) < 2 {
			return true
		}
		literal, ok := call.Args[1].(*ast.BasicLit)
		if !ok || literal.Kind != token.STRING {
			return true
		}
		query, err := strconv.Unquote(literal.Value)
		if err != nil {
			t.Fatal(err)
		}
		wantArguments := 0
		switch {
		case strings.HasPrefix(query, "INSERT INTO app.preferences("):
			registration++
			wantArguments = 12
			const columns = "account_id,theme,units,timezone,clock_format,date_format,first_weekday,custom_date_range_limit,workout_columns,initialized_at,prefer_english_map_labels,max_concurrent_uploads"
			if !strings.HasPrefix(query, "INSERT INTO app.preferences("+columns+")") {
				t.Error("registration must seed exactly the retained account preferences")
			}
		case strings.HasPrefix(query, "UPDATE app.preferences SET"):
			updates++
			wantArguments = 14
		default:
			return true
		}
		maxPlaceholder := 0
		for _, match := range placeholders.FindAllStringSubmatch(query, -1) {
			value, _ := strconv.Atoi(match[1])
			maxPlaceholder = max(maxPlaceholder, value)
		}
		if len(call.Args)-2 != wantArguments || maxPlaceholder != wantArguments {
			t.Errorf("retained SQL arguments=%d max placeholder=%d, want %d", len(call.Args)-2, maxPlaceholder, wantArguments)
		}
		return true
	})
	if registration != 1 || updates != 1 {
		t.Fatalf("expected registration and owner update statements: registration=%d updates=%d", registration, updates)
	}
}
