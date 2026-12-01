package worker

import (
	"context"
	"io"
	"log/slog"
	"os"
	"testing"
	"time"

	"github.com/erhhung/workouts-explorer/internal/sourcecrypto"
	"github.com/google/uuid"
)

func TestIndependentDailySourceSchedulesIntegration(t *testing.T) {
	workerURL, migrationURL := os.Getenv("WORKER_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL")
	if workerURL == "" || migrationURL == "" {
		t.Skip("requires disposable scheduler databases")
	}
	ctx := context.Background()
	db, owner := openWorkerTestPool(t, ctx, workerURL), openWorkerTestPool(t, ctx, migrationURL)
	keys := testKeyring(t)
	scheduler := NewScheduler(db, slog.New(slog.NewTextHandler(io.Discard, nil)), keys, []string{"/synthetic"}, SchedulerOptions{PollInterval: time.Minute, Lease: 5 * time.Minute})
	account := uuid.New()
	first, second := uuid.New(), uuid.New()
	tx := beginWorkerTestAccount(t, owner, account)
	if _, err := tx.Exec(ctx, `INSERT INTO app.accounts(id) VALUES($1);`, account); err != nil {
		t.Fatal(err)
	}
	for index, id := range []uuid.UUID{first, second} {
		envelope, err := keys.Encrypt(sourcecrypto.Context{Purpose: sourcecrypto.SourceConfig, AccountID: account, RecordID: id}, []byte(`{"version":1,"path":"/synthetic/exports"}`))
		if err != nil {
			t.Fatal(err)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO app.sources(id,account_id,display_name,canonical_display_name,type,status,auto_sync_enabled,auto_sync_time,config_envelope)
			VALUES($1,$2,$3,$3,'health-auto-export-local','connected',true,$4,$5)`, id, account, id.String(), []string{"08:00", "18:30"}[index], envelope); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := tx.Exec(ctx, `INSERT INTO app.account_sync_schedules(account_id,next_run_at) VALUES($1,clock_timestamp()+interval '1 day')`, account); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	forceDue := func(id uuid.UUID) {
		t.Helper()
		tx := beginWorkerTestAccount(t, owner, account)
		defer tx.Rollback(ctx)
		if _, err := tx.Exec(ctx, `SET LOCAL ROLE workouts_security_owner`); err != nil {
			t.Fatal(err)
		}
		if _, err := tx.Exec(ctx, `UPDATE app.source_sync_schedules SET next_run_at=clock_timestamp()-interval '1 hour' WHERE source_id=$1`, id); err != nil {
			t.Fatal(err)
		}
		if err := tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
	}
	for _, sourceID := range []uuid.UUID{first, second} {
		forceDue(sourceID)
		claimed, token, err := scheduler.claim(ctx)
		if err != nil || claimed != account {
			t.Fatalf("claim account=%s error=%v", claimed, err)
		}
		if _, err := scheduler.enqueue(ctx, account, uuid.New()); err == nil {
			t.Fatal("foreign lease could enqueue timed sources")
		}
		parent, err := scheduler.enqueue(ctx, account, token)
		if err != nil || parent == nil {
			t.Fatalf("enqueue source %s: %v", sourceID, err)
		}
		tx := beginWorkerTestAccount(t, owner, account)
		var count int
		var actual uuid.UUID
		if err := tx.QueryRow(ctx, `SELECT count(*),min(source_id::text)::uuid FROM app.job_source_contexts WHERE job_id IN (SELECT id FROM app.jobs WHERE parent_job_id=$1)`, *parent).Scan(&count, &actual); err != nil {
			t.Fatal(err)
		}
		if count != 1 || actual != sourceID {
			t.Fatal("scheduler included a source whose independent time was not due")
		}
		if _, err := tx.Exec(ctx, `SET LOCAL ROLE workouts_security_owner`); err != nil {
			t.Fatal(err)
		}
		var next time.Time
		if err := tx.QueryRow(ctx, `SELECT next_run_at FROM app.source_sync_schedules WHERE source_id=$1`, sourceID).Scan(&next); err != nil || !next.After(time.Now()) {
			t.Fatalf("daily timer did not advance: %v", err)
		}
		_ = tx.Rollback(ctx)
	}
	// A legacy account-cadence wake must not include either timed source again.
	tx = beginWorkerTestAccount(t, owner, account)
	if _, err := tx.Exec(ctx, `UPDATE app.account_sync_schedules SET next_run_at='-infinity' WHERE account_id=$1`, account); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	claimed, token, err := scheduler.claim(ctx)
	if err != nil || claimed != account {
		t.Fatalf("legacy wake: %v", err)
	}
	if parent, err := scheduler.enqueue(ctx, account, token); err != nil || parent != nil {
		t.Fatalf("timed sources leaked into legacy wake: %v", err)
	}
}

func TestDailySourceScheduleDSTIntegration(t *testing.T) {
	url := os.Getenv("MIGRATION_DATABASE_URL")
	if url == "" {
		t.Skip("requires disposable scheduler database")
	}
	ctx := context.Background()
	db := openWorkerTestPool(t, ctx, url)
	tx, err := db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `SET LOCAL ROLE workouts_security_owner`); err != nil {
		t.Fatal(err)
	}
	for _, fixture := range []struct{ clock, after, want string }{
		{"02:30", "2026-03-08T08:00:00Z", "2026-03-08T10:30:00Z"},
		{"02:30", "2026-03-08T11:00:00Z", "2026-03-09T09:30:00Z"},
		{"01:30", "2026-11-01T07:00:00Z", "2026-11-01T09:30:00Z"},
		{"01:30", "2026-11-01T09:31:00Z", "2026-11-02T09:30:00Z"},
		{"00:00", "2026-11-23T08:00:00Z", "2026-11-24T08:00:00Z"},
	} {
		var next time.Time
		if err := tx.QueryRow(ctx, `SELECT app.next_daily_sync_run($1,'America/Los_Angeles',$2::timestamptz)`, fixture.clock, fixture.after).Scan(&next); err != nil || next.UTC().Format(time.RFC3339) != fixture.want {
			t.Fatalf("next %s after %s: %s, error=%v", fixture.clock, fixture.after, next, err)
		}
	}
}

func TestSourceIntervalClockAndSaveAnchorIntegration(t *testing.T) {
	if os.Getenv("MIGRATION_DATABASE_URL") == "" {
		t.Skip("requires disposable scheduler database")
	}
	ctx := context.Background()
	db := openWorkerTestPool(t, ctx, os.Getenv("MIGRATION_DATABASE_URL"))
	for _, fixture := range []struct{ interval, clock, zone, anchor, after, want string }{
		{"12 hours", "05:00", "America/Los_Angeles", "2026-11-28T23:00:00Z", "2026-11-28T23:00:00Z", "2026-11-29T11:00:00Z"},
		{"12 hours", "05:00", "Asia/Tokyo", "2026-11-28T23:00:00Z", "2026-11-29T12:00:00Z", "2026-11-29T23:00:00Z"},
		{"48 hours", "05:00", "America/Los_Angeles", "2026-11-28T23:00:00Z", "2026-11-28T23:00:00Z", "2026-11-29T13:00:00Z"},
		{"48 hours", "05:00", "America/Los_Angeles", "2026-11-28T23:00:00Z", "2026-11-29T14:00:00Z", "2026-12-01T13:00:00Z"},
		{"48 hours", "02:30", "America/Los_Angeles", "2026-03-06T20:00:00Z", "2026-03-07T11:00:00Z", "2026-03-09T09:30:00Z"},
		{"48 hours", "01:30", "America/Los_Angeles", "2026-10-30T20:00:00Z", "2026-10-31T09:00:00Z", "2026-11-02T09:30:00Z"},
		{"24 hours", "02:30", "America/Los_Angeles", "2026-03-07T20:00:00Z", "2026-03-08T08:00:00Z", "2026-03-08T10:30:00Z"},
	} {
		var actual time.Time
		if err := db.QueryRow(ctx, `SELECT app.next_source_sync_run($1,$2,$3::timestamptz,$4::timestamptz,$5::interval)`, fixture.clock, fixture.zone, fixture.anchor, fixture.after, fixture.interval).Scan(&actual); err != nil || actual.UTC().Format(time.RFC3339) != fixture.want {
			t.Fatalf("interval=%s anchor=%s after=%s got=%s want=%s error=%v", fixture.interval, fixture.anchor, fixture.after, actual, fixture.want, err)
		}
	}
	account, source := uuid.New(), uuid.New()
	tx := beginWorkerTestAccount(t, db, account)
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `INSERT INTO app.accounts(id) VALUES($1)`, account); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `INSERT INTO app.preferences(account_id,timezone) VALUES($1,'America/Los_Angeles')`, account); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `SELECT app.configure_auto_sync_policy(interval '12 hours',3)`); err != nil {
		t.Fatal(err)
	}
	envelope, err := testKeyring(t).Encrypt(sourcecrypto.Context{Purpose: sourcecrypto.SourceConfig, AccountID: account, RecordID: source}, []byte(`{"version":1,"path":"/synthetic/exports"}`))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `INSERT INTO app.sources(id,account_id,display_name,canonical_display_name,type,status,auto_sync_enabled,auto_sync_time,config_envelope)
        VALUES($1,$2,'interval fixture','interval fixture','health-auto-export-local','connected',true,'07:15',$3)`, source, account, envelope); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `SET LOCAL ROLE workouts_security_owner`); err != nil {
		t.Fatal(err)
	}
	var anchor, next time.Time
	if err := tx.QueryRow(ctx, `SELECT anchor_at,next_run_at FROM app.source_sync_schedules WHERE source_id=$1`, source).Scan(&anchor, &next); err != nil || next.Sub(anchor) != 12*time.Hour {
		t.Fatal("new source was not scheduled one interval after Save", err)
	}
	if _, err := tx.Exec(ctx, `UPDATE app.source_sync_schedules SET anchor_at=anchor_at-interval '3 hours' WHERE source_id=$1;`, source); err != nil {
		t.Fatal(err)
	}
	beforeSave := time.Now()
	if _, err := tx.Exec(ctx, `SELECT app.set_owned_source_sync_time($1,'07:15')`, source); err != nil {
		t.Fatal(err)
	}
	if err := tx.QueryRow(ctx, `SELECT anchor_at,next_run_at FROM app.source_sync_schedules WHERE source_id=$1`, source).Scan(&anchor, &next); err != nil || anchor.Before(beforeSave.Add(-time.Second)) || next.Sub(anchor) != 12*time.Hour {
		t.Fatal("unchanged Save did not reset the interval anchor", err)
	}
	if _, err := tx.Exec(ctx, `SELECT app.configure_auto_sync_policy(interval '48 hours',3)`); err != nil {
		t.Fatal(err)
	}
	var expected time.Time
	if err := tx.QueryRow(ctx, `SELECT timer.next_run_at,app.next_source_sync_run(timer.local_time,timer.timezone,timer.anchor_at,clock_timestamp(),interval '48 hours') FROM app.source_sync_schedules timer WHERE source_id=$1`, source).Scan(&next, &expected); err != nil || !next.Equal(expected) {
		t.Fatal("policy change did not reschedule on the chosen local clock", err)
	}
}
