package accounts_test

import (
	"context"
	"os"
	"strings"
	"testing"

	readinessimpl "github.com/erhhung/workouts-explorer/internal/database/internal/readiness"
	accountcheck "github.com/erhhung/workouts-explorer/internal/database/internal/readiness/accounts"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestAnnouncementReadinessPostgreSQL(t *testing.T) {
	raw := os.Getenv("MIGRATION_DATABASE_URL")
	if !strings.Contains(raw, "workouts_admin_test_announcements") {
		t.Skip("isolated announcement database required")
	}
	ctx := context.Background()
	ownerConfig, err := pgxpool.ParseConfig(raw)
	if err != nil {
		t.Fatal(err)
	}
	ownerConfig.ConnConfig.User = "postgres"
	owner, err := pgxpool.NewWithConfig(ctx, ownerConfig)
	if err != nil {
		t.Fatal(err)
	}
	defer owner.Close()
	cfg, err := pgxpool.ParseConfig(raw)
	if err != nil {
		t.Fatal(err)
	}
	cfg.ConnConfig.User = "workouts_api"
	runtime, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer runtime.Close()
	var ready bool
	if err := runtime.QueryRow(ctx, "SELECT ("+accountcheck.RuntimeAnnouncementsReadinessSQL+")").Scan(&ready); err != nil || !ready {
		t.Fatal("announcements not ready", ready, err)
	}
	if !readinessimpl.Ready(ctx, runtime) {
		t.Fatal("full API readiness rejected the complete announcement schema")
	}
	tx, err := owner.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `ALTER TABLE app.announcements DISABLE ROW LEVEL SECURITY`); err != nil {
		t.Fatal(err)
	}
	var isolated bool
	if err := tx.QueryRow(ctx, `SELECT relrowsecurity FROM pg_class WHERE oid='app.announcements'::regclass`).Scan(&isolated); err != nil || isolated {
		t.Fatal("fixture mutation failed", err)
	}
	if _, err := tx.Exec(ctx, `SET LOCAL ROLE workouts_api`); err != nil {
		t.Fatal(err)
	}
	if err := tx.QueryRow(ctx, "SELECT ("+accountcheck.RuntimeAnnouncementsReadinessSQL+")").Scan(&ready); err != nil || ready {
		t.Fatal("unsafe announcement schema admitted", ready, err)
	}
}
