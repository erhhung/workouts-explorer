package migrations_test

import (
	"context"
	"crypto/sha256"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/erhhung/workouts-explorer/api/migrations"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
)

func tablePageSizeFixture(t *testing.T) (context.Context, *pgx.Conn) {
	t.Helper()
	dsn := os.Getenv("PROJECT_TABLE_PAGE_SIZE_TEST_DATABASE_URL")
	if dsn == "" || os.Getenv("PROJECT_TABLE_PAGE_SIZE_TEST_DISPOSABLE") != "1" {
		t.Skip("requires an explicitly disposable preference cluster")
	}
	config, err := pgx.ParseConfig(dsn)
	if err != nil || !strings.HasPrefix(config.Database, "workouts_table_page_size_test_") ||
		(config.Host != "127.0.0.1" && config.Host != "localhost" && config.Host != "::1") {
		t.Fatal("requires a named loopback preference database")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	t.Cleanup(cancel)
	admin, err := pgx.ConnectConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	name := fmt.Sprintf("workouts_table_page_size_test_path_%d_%d", os.Getpid(), time.Now().UnixNano())
	if _, err := admin.Exec(ctx, "CREATE DATABASE "+name+" OWNER workouts_migration"); err != nil {
		admin.Close(ctx)
		t.Fatal(err)
	}
	t.Cleanup(func() {
		defer admin.Close(context.Background())
		if _, err := admin.Exec(context.Background(), "DROP DATABASE "+name); err != nil {
			t.Error(err)
		}
	})
	fixtureConfig := config.Copy()
	fixtureConfig.Database = name
	owner, err := pgx.ConnectConfig(ctx, fixtureConfig)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { owner.Close(context.Background()) })
	if _, err := owner.Exec(ctx, "CREATE EXTENSION postgis; CREATE EXTENSION btree_gist WITH SCHEMA public"); err != nil {
		t.Fatal(err)
	}
	fixtureConfig.RuntimeParams["role"] = "workouts_migration"
	db := stdlib.OpenDB(*fixtureConfig)
	t.Cleanup(func() { db.Close() })
	provider, err := goose.NewProvider(goose.DialectPostgres, db, migrations.Files)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := provider.Up(ctx); err != nil {
		t.Fatal(err)
	}
	if err := migrations.ValidateHistory(ctx, db); err != nil {
		t.Fatal(err)
	}
	return ctx, owner
}

const tablePageSizeRetainedRowsSQL = `SELECT jsonb_build_object(
	'owner',(SELECT COALESCE(jsonb_agg(to_jsonb(p)-'page_size' ORDER BY account_id),'[]') FROM app.preferences p),
	'admin',(SELECT COALESCE(jsonb_agg(to_jsonb(p)-'page_size' ORDER BY principal_id),'[]') FROM app.administrator_preferences p),
	'metadata',(SELECT jsonb_agg(to_jsonb(m)) FROM app.schema_metadata m),
	'ledger',(SELECT jsonb_agg(to_jsonb(v) ORDER BY id) FROM public.goose_db_version v))::text`

func tablePageSizeRows(t *testing.T, ctx context.Context, owner *pgx.Conn) string {
	t.Helper()
	var result string
	if err := owner.QueryRow(ctx, tablePageSizeRetainedRowsSQL).Scan(&result); err != nil {
		t.Fatal(err)
	}
	return result
}

func tablePageSizePostimage(t *testing.T, ctx context.Context, owner *pgx.Conn) {
	t.Helper()
	var valid bool
	if err := owner.QueryRow(ctx, `SELECT schema_version=34 AND minimum_runtime_version=32 AND migration_baseline=27
		AND (SELECT count(*)=35 AND count(DISTINCT version_id)=35 AND min(version_id)=0 AND max(version_id)=34 AND bool_and(is_applied) FROM public.goose_db_version)
		AND NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid IN('app.preferences'::regclass,'app.administrator_preferences'::regclass) AND attname='page_size' AND NOT attisdropped)
		AND NOT EXISTS(SELECT 1 FROM (VALUES
			('app.read_admin_console_preferences(uuid)','1365dbc2a0b7c883ada8abb4d30f5bed'),
			('app.update_admin_console_preferences(uuid,jsonb,boolean,text)','b27a688e884945a876f4afa84ff1d988')) expected(signature,hash)
			LEFT JOIN pg_proc p ON p.oid=to_regprocedure(expected.signature)
			WHERE p.oid IS NULL OR md5(p.prosrc)<>expected.hash
			OR pg_get_function_result(p.oid)<>'TABLE(theme text, units text, timezone text, clock_format text, date_format text, initialized boolean)')
		FROM app.schema_metadata WHERE singleton`).Scan(&valid); err != nil || !valid {
		t.Fatal("invalid browser-only preference postimage/history", valid, err)
	}
}

func TestTablePageSizeFreshInstallPostgreSQL(t *testing.T) {
	ctx, owner := tablePageSizeFixture(t)
	tablePageSizePostimage(t, ctx, owner)
}

func TestTablePageSizePopulatedAdoptionPostgreSQL(t *testing.T) {
	planPath := os.Getenv("PROJECT_TABLE_PAGE_SIZE_ADOPTION_SQL")
	preimagePath := os.Getenv("PROJECT_TABLE_PAGE_SIZE_PREIMAGE_SQL")
	if planPath == "" || preimagePath == "" {
		t.Skip("private guarded adoption SQL and frozen 032 preimage are required")
	}
	// These artifacts are deliberately external to ordered Goose migrations.
	planBytes, err := os.ReadFile(filepath.Clean(planPath))
	if err != nil {
		t.Fatal(err)
	}
	oldBytes, err := os.ReadFile(filepath.Clean(preimagePath))
	if err != nil || fmt.Sprintf("%x", sha256.Sum256(oldBytes)) != "351adb4cc09e848a13289d1bc6c6019e568c28200fb0a11cadcafd4c7c4f2287" {
		t.Fatal("frozen 032 preimage mismatch", err)
	}
	plan := string(planBytes)
	const finish = "ROLLBACK; -- APPROVAL_REQUIRED_FOR_COMMIT"
	if strings.Count(plan, finish) != 1 || strings.Count(plan, "\nBEGIN;\n") != 1 || strings.Contains(plan, "CASCADE") {
		t.Fatal("expected bounded, rollback-only private adoption plan")
	}
	body := strings.Replace(strings.Replace(plan, "\nBEGIN;\n", "\n", 1), finish, "", 1)
	readPrivate := func(name string) string {
		t.Helper()
		data, err := os.ReadFile(filepath.Join(filepath.Dir(planPath), name))
		if err != nil {
			t.Fatal(err)
		}
		return string(data)
	}
	bridge, strict := readPrivate("transitional-readiness.sql"), readPrivate("strict-readiness.sql")
	newBytes, err := migrations.Files.ReadFile("032_admin_accounts.sql")
	if err != nil {
		t.Fatal(err)
	}
	routine := func(source, name string) string {
		t.Helper()
		value := regexp.MustCompile(`(?s)CREATE FUNCTION app\.` + name + `\(.*?\$function\$;`).FindString(source)
		if value == "" {
			t.Fatal("missing preference routine", name)
		}
		return value
	}
	const security = `GRANT CREATE ON SCHEMA app TO workouts_security_owner;
		ALTER FUNCTION app.read_admin_console_preferences(uuid) OWNER TO workouts_security_owner;
		ALTER FUNCTION app.update_admin_console_preferences(uuid,jsonb,boolean,text) OWNER TO workouts_security_owner;
		REVOKE CREATE ON SCHEMA app FROM workouts_security_owner;
		REVOKE ALL ON FUNCTION app.read_admin_console_preferences(uuid),app.update_admin_console_preferences(uuid,jsonb,boolean,text)
		FROM PUBLIC,workouts_api,workouts_worker,workouts_coverage_worker,workouts_tiles;
		GRANT EXECUTE ON FUNCTION app.read_admin_console_preferences(uuid),app.update_admin_console_preferences(uuid,jsonb,boolean,text) TO workouts_api;`
	replaceRoutine := func(name, signature string) string {
		return "DROP FUNCTION app." + signature + ";" + routine(string(newBytes), name) + security
	}
	ctx, owner := tablePageSizeFixture(t)
	exec := func(sql string) {
		t.Helper()
		if _, err := owner.Exec(ctx, sql); err != nil {
			t.Fatal(err)
		}
	}
	exec(`SET ROLE workouts_migration;
		ALTER TABLE app.preferences ADD COLUMN page_size integer NOT NULL DEFAULT 25 CHECK(page_size>=10);
		ALTER TABLE app.administrator_preferences ADD COLUMN page_size integer NOT NULL DEFAULT 25 CHECK(page_size IN(10,25,50,75,100));
		DROP FUNCTION app.update_admin_console_preferences(uuid,jsonb,boolean,text);
		DROP FUNCTION app.read_admin_console_preferences(uuid);` +
		routine(string(oldBytes), "read_admin_console_preferences") + routine(string(oldBytes), "update_admin_console_preferences") + security + "RESET ROLE;")
	exec(`INSERT INTO app.accounts(id) VALUES('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
		INSERT INTO app.preferences(account_id,page_size,theme,units,timezone,clock_format,date_format,initialized_at,updated_at,recent_custom_date_ranges)
		VALUES('00000000-0000-4000-8000-000000000001',100,'light','metric','America/Denver','24h','yyyy/mm/dd','2001-01-01','2002-01-01',ARRAY['2026-01-01/2026-01-02']),
		('00000000-0000-4000-8000-000000000002',10,'dark','imperial','UTC','12h','mm/dd/yyyy',NULL,'2003-01-01','{}');
		INSERT INTO app.authentication_principals(id,role,username,canonical_username,email,canonical_email,canonicalization_version,password_hash,full_name)
		VALUES('00000000-0000-4000-8000-000000000003','administrator','admin','admin','fixture@example.test','fixture@example.test',1,'unused','Preference Fixture');
		INSERT INTO app.administrators(principal_id) VALUES('00000000-0000-4000-8000-000000000003');
		INSERT INTO app.administrator_preferences(principal_id,page_size,theme,units,timezone,clock_format,date_format,initialized_at,updated_at)
		VALUES('00000000-0000-4000-8000-000000000003',75,'light','metric','America/Denver','24h','yyyy/mm/dd','2004-01-01','2005-01-01');`)
	before := tablePageSizeRows(t, ctx, owner)
	var oldRows string
	fullRowsSQL := strings.ReplaceAll(tablePageSizeRetainedRowsSQL, "-'page_size'", "")
	if err := owner.QueryRow(ctx, fullRowsSQL).Scan(&oldRows); err != nil {
		t.Fatal(err)
	}
	readiness := func(t *testing.T, fault string, wantBridge, wantStrict bool) {
		t.Helper()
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
				for _, check := range []struct {
					sql  string
					want bool
				}{{bridge, wantBridge}, {strict, wantStrict}} {
					var ready bool
					err := tx.QueryRow(ctx, check.sql).Scan(&ready)
					if (err == nil && ready) != check.want {
						t.Fatalf("role=%s ready=%t want=%t err=%v", role, ready, check.want, err)
					}
				}
			}()
		}
	}
	readiness(t, "", true, false)
	newRead := replaceRoutine("read_admin_console_preferences", "read_admin_console_preferences(uuid)")
	newUpdate := replaceRoutine("update_admin_console_preferences", "update_admin_console_preferences(uuid,jsonb,boolean,text)")
	faults := map[string]string{
		"unknown body": `DO $$ BEGIN EXECUTE replace(pg_get_functiondef('app.read_admin_console_preferences(uuid)'::regprocedure),'SELECT COALESCE','select COALESCE'); END $$;`,
		"unknown path": "ALTER FUNCTION app.read_admin_console_preferences(uuid) SET search_path=pg_catalog,app,public;",
		"mixed read":   newRead, "mixed update": newUpdate,
		"new pair with old columns":     newRead + newUpdate,
		"new pair with owner column":    newRead + newUpdate + "ALTER TABLE app.administrator_preferences DROP COLUMN page_size;",
		"new pair with admin column":    newRead + newUpdate + "ALTER TABLE app.preferences DROP COLUMN page_size;",
		"old pair without owner column": "ALTER TABLE app.preferences DROP COLUMN page_size;",
		"old pair without admin column": "ALTER TABLE app.administrator_preferences DROP COLUMN page_size;",
		"old pair without columns":      "ALTER TABLE app.preferences DROP COLUMN page_size; ALTER TABLE app.administrator_preferences DROP COLUMN page_size;",
		"missing constraint":            "ALTER TABLE app.administrator_preferences DROP CONSTRAINT administrator_preferences_page_size_check;",
		"missing NOT NULL":              "ALTER TABLE app.preferences ALTER COLUMN page_size DROP NOT NULL;",
		"extra page constraint":         "ALTER TABLE app.preferences ADD CONSTRAINT unapproved_page_size_check CHECK(page_size<=1000);",
		"common RLS guard":              "ALTER TABLE app.administrator_preferences DISABLE ROW LEVEL SECURITY;",
		"common routine hash":           `DO $$ BEGIN EXECUTE replace(pg_get_functiondef('app.update_admin_console_profile(uuid,text,text)'::regprocedure),'BEGIN','begin'); END $$;`,
	}
	for name, fault := range faults {
		t.Run(name, func(t *testing.T) {
			readiness(t, fault, false, false)
			tx, err := owner.Begin(ctx)
			if err != nil {
				t.Fatal(err)
			}
			defer tx.Rollback(context.Background())
			if _, err := tx.Exec(ctx, fault+"SET LOCAL ROLE workouts_migration;"+body); err == nil {
				t.Fatal("adoption admitted an unapproved preimage")
			}
		})
	}
	// Even a failure after all DDL and postimage checks must restore the complete old state.
	t.Run("late failure rollback", func(t *testing.T) {
		tx, err := owner.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer tx.Rollback(context.Background())
		if _, err := tx.Exec(ctx, "SET LOCAL ROLE workouts_migration;"+body+`DO $$ BEGIN RAISE EXCEPTION 'injected late failure'; END $$;`); err == nil || !strings.Contains(err.Error(), "injected late failure") {
			t.Fatal("adoption did not reach late rollback boundary", err)
		}
		if err := tx.Rollback(ctx); err != nil {
			t.Fatal(err)
		}
	})
	if before != tablePageSizeRows(t, ctx, owner) {
		t.Fatal("rejected/rolled-back adoption changed retained rows or history")
	}
	readiness(t, "", true, false)
	exec("SET ROLE workouts_migration;" + plan + "RESET ROLE;")
	if before != tablePageSizeRows(t, ctx, owner) {
		t.Fatal("default rehearsal changed rows or history")
	}
	readiness(t, "", true, false)
	var rehearsedRows string
	if err := owner.QueryRow(ctx, fullRowsSQL).Scan(&rehearsedRows); err != nil || rehearsedRows != oldRows {
		t.Fatal("rollback did not restore the original page-size values and retained rows", err)
	}
	// Commit is permitted only here, in the generated owned scratch database.
	exec("SET ROLE workouts_migration; BEGIN;" + body + "COMMIT; RESET ROLE;")
	tablePageSizePostimage(t, ctx, owner)
	if before != tablePageSizeRows(t, ctx, owner) {
		t.Fatal("populated adoption changed retained preferences, timestamps or ledger")
	}
	readiness(t, "", true, true)
	if _, err := owner.Exec(ctx, "SET ROLE workouts_migration;"+plan); err == nil {
		t.Fatal("duplicate adoption accepted")
	}
	exec("ROLLBACK; RESET ROLE;")
	tablePageSizePostimage(t, ctx, owner)
	if before != tablePageSizeRows(t, ctx, owner) {
		t.Fatal("duplicate adoption changed retained rows or history")
	}
}
