package api_test

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	apiapp "github.com/erhhung/workouts-explorer/api"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestBootstrapCreatesMissingAdminAndPreservesExistingCredentialsPostgreSQL(t *testing.T) {
	if os.Getenv("M10_ADMIN_TEST_DISPOSABLE") != "1" {
		t.Skip("owned bootstrap fixture required")
	}
	ctx := context.Background()
	cfg, err := pgxpool.ParseConfig(os.Getenv("MIGRATION_DATABASE_URL"))
	if err != nil || cfg.ConnConfig.Host != "127.0.0.1" || !strings.HasPrefix(cfg.ConnConfig.Database, "workouts_admin_test_") {
		t.Fatal("refusing non-test bootstrap database")
	}
	db, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	file := filepath.Join(t.TempDir(), "password")
	if err = os.WriteFile(file, []byte("initial synthetic bootstrap password"), 0600); err != nil {
		t.Fatal(err)
	}
	options := apiapp.BootstrapAdminOptions{Username: "admin", Email: "bootstrap-fixture@example.test", PasswordFile: file, PasswordMin: 12}
	if err = apiapp.BootstrapAdmin(ctx, db, options); err != nil {
		t.Fatal(err)
	}
	var id uuid.UUID
	if err = db.QueryRow(ctx, `SELECT id FROM app.authentication_principals WHERE canonical_username='admin'`).Scan(&id); err != nil {
		t.Fatal(err)
	}
	replacement, err := apicore.NewPasswordHasher(12).Hash(ctx, "changed in the application password")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, `UPDATE app.authentication_principals SET password_hash=$2,full_name='Preserved Administrator',email='updated@example.test',canonical_email='updated@example.test',updated_at=clock_timestamp() WHERE id=$1`, id, replacement); err != nil {
		t.Fatal(err)
	}
	snapshot := func() string {
		t.Helper()
		var value string
		if err := db.QueryRow(ctx, `SELECT md5(to_jsonb(p)::text) FROM app.authentication_principals p WHERE id=$1`, id).Scan(&value); err != nil {
			t.Fatal(err)
		}
		return value
	}
	before := snapshot()
	var auditsBefore int
	if err = db.QueryRow(ctx, `SELECT count(*) FROM app.audit_records WHERE actor_principal_id=$1`, id).Scan(&auditsBefore); err != nil {
		t.Fatal(err)
	}
	stale := options
	stale.Email = "not an email"
	stale.PasswordFile = filepath.Join(t.TempDir(), "does-not-exist")
	stale.PasswordMin = 64
	if err = apiapp.BootstrapAdmin(ctx, db, stale); err != nil {
		t.Fatal("existing admin required initialization credentials", err)
	}
	if snapshot() != before {
		t.Fatal("no-op bootstrap changed current profile or credentials")
	}
	var auditsAfter int
	if err = db.QueryRow(ctx, `SELECT count(*) FROM app.audit_records WHERE actor_principal_id=$1`, id).Scan(&auditsAfter); err != nil || auditsBefore != auditsAfter {
		t.Fatal("no-op bootstrap created an audit mutation", err)
	}
	rotate := options
	rotate.Email = "updated@example.test"
	rotate.RotateExistingPassword = true
	if err = apiapp.BootstrapAdmin(ctx, db, rotate); err != nil {
		t.Fatal("explicit rotation no longer works", err)
	}
	var hash string
	if err = db.QueryRow(ctx, `SELECT password_hash FROM app.authentication_principals WHERE id=$1`, id).Scan(&hash); err != nil {
		t.Fatal(err)
	}
	valid, _, err := apicore.NewPasswordHasher(12).Verify(ctx, "initial synthetic bootstrap password", hash)
	if err != nil || !valid {
		t.Fatal("explicit rotation did not change the database hash", err)
	}
}
