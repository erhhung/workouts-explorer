package migrations_test

import (
	"crypto/md5"
	"fmt"
	"regexp"
	"strings"
	"testing"

	"github.com/erhhung/workouts-explorer/api/migrations"
)

func TestTablePageSizeRemovedFromAccountFoundations(t *testing.T) {
	for _, name := range []string{"002_account_lifecycle.sql", "032_admin_accounts.sql"} {
		source, err := migrations.Files.ReadFile(name)
		if err != nil {
			t.Fatal(err)
		}
		if strings.Contains(string(source), "page_size") || strings.Contains(string(source), "pageSize") {
			t.Fatalf("%s retains an account-level table page size", name)
		}
	}
	source, err := migrations.Files.ReadFile("032_admin_accounts.sql")
	if err != nil {
		t.Fatal(err)
	}
	for name, hash := range map[string]string{
		"read_admin_console_preferences":   "1365dbc2a0b7c883ada8abb4d30f5bed",
		"update_admin_console_preferences": "b27a688e884945a876f4afa84ff1d988",
	} {
		definition := regexp.MustCompile(`(?s)CREATE FUNCTION app\.` + name + `\(.*?\$function\$;`).FindString(string(source))
		if !strings.Contains(definition, "RETURNS TABLE(theme text,units text,timezone text,clock_format text,date_format text,initialized boolean)") {
			t.Fatalf("%s must retain exactly the six non-page-size outputs", name)
		}
		body := strings.Split(definition, "$function$")
		if len(body) != 3 || fmt.Sprintf("%x", md5.Sum([]byte(body[1]))) != hash {
			t.Fatalf("%s body must match the strict readiness contract", name)
		}
	}
}
