package accounts

import (
	"crypto/md5"
	"fmt"
	"regexp"
	"strings"
	"testing"

	"github.com/erhhung/workouts-explorer/api/migrations"
)

func TestAdminConsolePreferenceReadinessContract(t *testing.T) {
	source, err := migrations.Files.ReadFile("032_admin_accounts.sql")
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"read_admin_console_preferences", "update_admin_console_preferences"} {
		body := regexp.MustCompile(`(?s)CREATE FUNCTION app\.` + name + `\(.*?AS \$function\$(.*?)\$function\$;`).FindSubmatch(source)
		if len(body) != 2 {
			t.Fatal("missing preference routine", name)
		}
		hash := fmt.Sprintf("%x", md5.Sum(body[1]))
		if !strings.Contains(runtimeAdminConsoleReadinessSQL, "'"+hash+"'") {
			t.Fatalf("%s has no exact readiness body hash %s", name, hash)
		}
	}
	for _, guard := range []string{
		"attrelid IN ('app.preferences'::regclass,'app.administrator_preferences'::regclass)",
		"attname='page_size' AND NOT attisdropped",
		"TABLE(theme text, units text, timezone text, clock_format text, date_format text, initialized boolean)",
		"p.provolatile::text<>expected.volatility", "NOT p.proretset",
		"relrowsecurity AND relforcerowsecurity", "NOT has_table_privilege",
		"NOT p.prosecdef", "pg_get_userbyid(p.proowner)<>'workouts_security_owner'",
		"p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, app']",
		"has_function_privilege('workouts_api',p.oid,'EXECUTE')", "acl.is_grantable",
	} {
		if !strings.Contains(runtimeAdminConsoleReadinessSQL, guard) {
			t.Errorf("missing preference readiness guard %q", guard)
		}
	}
	for _, old := range []string{"280a22e47fdfa0ce2a268099874dafa8", "5e355b99963acbf56e83fa8969b547dd", "administrator_preferences_page_size_check"} {
		if strings.Contains(runtimeAdminConsoleReadinessSQL, old) {
			t.Errorf("strict readiness accepts obsolete contract %q", old)
		}
	}
}
