package accounts

import (
	"context"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestTablePageSizePreferenceReadinessPostgreSQL(t *testing.T) {
	dsn := os.Getenv("PROJECT_TABLE_PAGE_SIZE_TEST_DATABASE_URL")
	if dsn == "" || os.Getenv("PROJECT_TABLE_PAGE_SIZE_TEST_DISPOSABLE") != "1" {
		t.Skip("requires an explicitly disposable, migrated preference database")
	}
	config, err := pgxpool.ParseConfig(dsn)
	if err != nil || !strings.HasPrefix(config.ConnConfig.Database, "workouts_table_page_size_test_") ||
		(config.ConnConfig.Host != "127.0.0.1" && config.ConnConfig.Host != "localhost" && config.ConnConfig.Host != "::1") {
		t.Fatal("requires a named loopback preference database")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	config.MaxConns = 1
	config.ConnConfig.RuntimeParams["statement_timeout"] = "5s"
	owner, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer owner.Close()
	faults := map[string]string{
		"complete postimage": "",
		"owner column":       "ALTER TABLE app.preferences ADD COLUMN page_size integer",
		"admin column":       "ALTER TABLE app.administrator_preferences ADD COLUMN page_size integer",
		"both columns":       "ALTER TABLE app.preferences ADD COLUMN page_size integer; ALTER TABLE app.administrator_preferences ADD COLUMN page_size integer",
		"disabled RLS":       "ALTER TABLE app.administrator_preferences DISABLE ROW LEVEL SECURITY",
		"unforced RLS":       "ALTER TABLE app.administrator_preferences NO FORCE ROW LEVEL SECURITY",
		"direct API access":  "GRANT SELECT ON app.administrator_preferences TO workouts_api",
	}
	for _, signature := range []string{"app.read_admin_console_preferences(uuid)", "app.update_admin_console_preferences(uuid,jsonb,boolean,text)"} {
		faults[signature+" missing"] = "ALTER FUNCTION " + signature + " RENAME TO preference_readiness_missing"
		faults[signature+" owner"] = "ALTER FUNCTION " + signature + " OWNER TO workouts_migration"
		faults[signature+" invoker"] = "ALTER FUNCTION " + signature + " SECURITY INVOKER"
		faults[signature+" strict"] = "ALTER FUNCTION " + signature + " STRICT"
		faults[signature+" parallel"] = "ALTER FUNCTION " + signature + " PARALLEL SAFE"
		volatility := "STABLE"
		if strings.Contains(signature, "read_admin") {
			volatility = "VOLATILE"
		}
		faults[signature+" volatility"] = "ALTER FUNCTION " + signature + " " + volatility
		faults[signature+" path"] = "ALTER FUNCTION " + signature + " SET search_path=pg_catalog,app,public"
		faults[signature+" body"] = `DO $$ BEGIN EXECUTE replace(pg_get_functiondef('` + signature + `'::regprocedure), 'COALESCE', 'coalesce'); END $$`
		faults[signature+" API execute"] = "REVOKE EXECUTE ON FUNCTION " + signature + " FROM workouts_api"
		faults[signature+" grant option"] = "GRANT EXECUTE ON FUNCTION " + signature + " TO workouts_api WITH GRANT OPTION"
		for _, role := range []string{"PUBLIC", "workouts_worker", "workouts_coverage_worker", "workouts_tiles"} {
			faults[signature+" exposed "+role] = "GRANT EXECUTE ON FUNCTION " + signature + " TO " + role
		}
	}
	// Alter a substring present in both bodies, including the update routine's merge.
	faults["app.update_admin_console_preferences(uuid,jsonb,boolean,text) body"] = `DO $$ BEGIN EXECUTE replace(pg_get_functiondef('app.update_admin_console_preferences(uuid,jsonb,boolean,text)'::regprocedure), 'merged:=merged||requested', 'merged := merged || requested'); END $$`
	for name, fault := range faults {
		t.Run(name, func(t *testing.T) {
			for _, role := range []string{"workouts_api", "workouts_worker", "workouts_coverage_worker"} {
				func() {
					tx, err := owner.Begin(ctx)
					if err != nil {
						t.Fatal(err)
					}
					defer tx.Rollback(context.Background())
					if fault != "" {
						if _, err := tx.Exec(ctx, fault); err != nil {
							t.Fatal(err)
						}
					}
					if _, err := tx.Exec(ctx, "SET LOCAL ROLE "+role); err != nil {
						t.Fatal(err)
					}
					var ready bool
					err = tx.QueryRow(ctx, "SELECT ("+runtimeAdminConsoleReadinessSQL+")").Scan(&ready)
					if (err == nil && ready) != (fault == "") {
						t.Fatalf("role=%s ready=%t err=%v", role, ready, err)
					}
				}()
			}
		})
	}
}
