package processing

import (
	"context"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestManagedUpdaterWaitersKeepTheirConnections(t *testing.T) {
	url := os.Getenv("OSM_CATALOG_TEST_OWNER_URL")
	if url == "" {
		t.Skip("isolated OSM database required")
	}
	if !strings.Contains(url, "osm_catalog_test") {
		t.Fatal("refusing non-test database")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	blocker, err := pool.Acquire(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer blocker.Release()
	if _, err = blocker.Exec(ctx, `SELECT pg_advisory_lock(hashtextextended('workouts-osm-updater',0))`); err != nil {
		t.Fatal(err)
	}
	done := make(chan error, 2)
	for range 2 {
		go func() {
			store := PostgreSQLUpdateStore{Pool: pool, WaitForLock: true}
			unlock, err := store.LockUpdater(ctx)
			if err == nil {
				time.Sleep(30 * time.Millisecond)
				unlock()
			}
			done <- err
		}()
	}
	time.Sleep(100 * time.Millisecond)
	if _, err = blocker.Exec(ctx, `SELECT pg_advisory_unlock(hashtextextended('workouts-osm-updater',0))`); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := <-done; err != nil {
			t.Fatal("waiting updater was mistaken for a stale writer:", err)
		}
	}
}

func TestManagedUpdaterPreservesGenerationFencedCleanup(t *testing.T) {
	raw := os.Getenv("OSM_CATALOG_TEST_OWNER_URL")
	if raw == "" {
		t.Skip("isolated OSM database required")
	}
	if !strings.Contains(raw, "osm_catalog_test_") {
		t.Fatal("refusing non-test database")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	pool, err := pgxpool.New(ctx, raw)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	schema := "osm_build_lock_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	if _, err := pool.Exec(ctx, "CREATE SCHEMA "+schema+"; CREATE TABLE "+schema+".scratch(id integer)"); err != nil {
		t.Fatal(err)
	}
	defer pool.Exec(context.Background(), "DROP SCHEMA "+schema+" CASCADE")
	for _, name := range []string{"workouts-osm-candidate-cleanup", "foreign-writer"} {
		t.Run(name, func(t *testing.T) {
			cfg, err := pgxpool.ParseConfig(raw)
			if err != nil {
				t.Fatal(err)
			}
			cfg.ConnConfig.RuntimeParams["application_name"] = name
			cleanup, err := pgxpool.NewWithConfig(ctx, cfg)
			if err != nil {
				t.Fatal(err)
			}
			defer cleanup.Close()
			unlockGeneration, err := (PostgreSQLUpdateStore{Pool: cleanup}).LockGeneration(ctx, 987654321)
			if err != nil {
				t.Fatal(err)
			}
			defer unlockGeneration()
			tx, err := cleanup.Begin(ctx)
			if err != nil {
				t.Fatal(err)
			}
			defer tx.Rollback(ctx)
			if _, err := tx.Exec(ctx, "INSERT INTO "+schema+".scratch VALUES(1)"); err != nil {
				t.Fatal(err)
			}
			unlock, err := (PostgreSQLUpdateStore{Pool: pool}).LockUpdater(ctx)
			allowed := name == "workouts-osm-candidate-cleanup"
			if (err == nil) != allowed {
				t.Fatalf("updater lock result: %v", err)
			}
			if unlock != nil {
				defer unlock()
			}
			if _, err := tx.Exec(ctx, "SELECT 1"); err != nil {
				t.Fatal("cleanup/foreign backend was terminated", err)
			}
		})
	}
}
