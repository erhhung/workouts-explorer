package sync_test

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	apiapp "github.com/erhhung/workouts-explorer/api"
	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	syncapi "github.com/erhhung/workouts-explorer/api/internal/user/sync"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestDataSyncScheduleFieldsAndTenantIsolation(t *testing.T) {
	databaseURL, migrationURL := os.Getenv("API_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL")
	if databaseURL == "" || migrationURL == "" {
		t.Skip("API_DATABASE_URL and MIGRATION_DATABASE_URL are required")
	}
	ctx := context.Background()
	apiDB, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	defer apiDB.Close()
	adminDB, err := pgxpool.New(ctx, migrationURL)
	if err != nil {
		t.Fatal(err)
	}
	defer adminDB.Close()
	server := apitestutil.IntegrationServer(t, apiDB, &apitestutil.RecordingSender{})
	routerContext, cancel := context.WithCancel(ctx)
	defer cancel()
	handler, err := apiapp.NewHandlerContext(routerContext, server.Config, apiDB, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}

	principalA, accountA := apitestutil.InsertSourceTestUser(t, adminDB)
	principalB, _ := apitestutil.InsertSourceTestUser(t, adminDB)
	bearerA := apitestutil.InsertTestSession(t, apiDB, principalA, "bearer", "")
	bearerB := apitestutil.InsertTestSession(t, apiDB, principalB, "bearer", "")
	config := apitestutil.TestICloudConfig()
	body, err := json.Marshal(map[string]any{
		"displayName":     "Scheduled API source",
		"type":            "health-auto-export-icloud",
		"autoSyncEnabled": false,
		"config":          config,
	})
	if err != nil {
		t.Fatal(err)
	}
	created := apitestutil.RouteJobRequest(handler, http.MethodPost, "/api/sources", string(body), bearerA, "", false)
	if created.Recorder.Code != http.StatusCreated {
		t.Fatalf("create data sync source: status=%d", created.Recorder.Code)
	}
	var source generated.Source
	if err := json.Unmarshal(created.Recorder.Body.Bytes(), &source); err != nil {
		t.Fatal(err)
	}
	sourceID, _ := apicore.ParseCompactUUID(source.Id)
	checkedAt := time.Now().UTC().Truncate(time.Microsecond)
	const statusCode = "source-auth-expired"
	const statusSummary = "iCloud authentication has expired. Update the source credentials."
	tx := apitestutil.IntegrationAccountTransaction(t, adminDB, accountA)
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `UPDATE app.sources SET status='connection-failed',status_code=$2,status_summary=$3,auto_sync_enabled=true,checked_at=$4 WHERE id=$1`, sourceID, statusCode, statusSummary, checkedAt); err != nil {
		t.Fatal(err)
	}
	nextRun := time.Now().UTC().Add(time.Hour).Truncate(time.Microsecond)
	lastEnqueued := nextRun.Add(-time.Hour)
	if _, err := tx.Exec(ctx, `INSERT INTO app.account_sync_schedules(account_id,next_run_at,last_enqueued_at)
		VALUES($1,$2,$3)`, accountA, nextRun, lastEnqueued); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	direct, err := server.AccountTransactionWithOptions(ctx, accountA, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadWrite})
	if err != nil {
		t.Fatalf("begin direct repeatable-read data sync transaction: %v", err)
	}
	defer direct.Rollback(ctx)
	var directCadence, directStaleDays int
	var directNext, directLast *time.Time
	var directJob *uuid.UUID
	if err := direct.QueryRow(ctx, `SELECT cadence_seconds,stale_days,next_run_at,last_enqueued_at,last_job_id
		FROM app.read_owned_sync_schedule()`).Scan(&directCadence, &directStaleDays, &directNext, &directLast, &directJob); err != nil {
		t.Fatalf("direct schedule reader: %v", err)
	}
	if directCadence < 300 || directStaleDays < 1 || directNext == nil || directLast == nil || directJob != nil {
		t.Fatalf("direct schedule values cadence=%d stale=%d next=%v last=%v job=%v", directCadence, directStaleDays, directNext, directLast, directJob)
	}
	var evaluated int
	if err := direct.QueryRow(ctx, `SELECT app.evaluate_source_staleness(NULL,$1,clock_timestamp())`, directStaleDays).Scan(&evaluated); err != nil {
		t.Fatalf("direct source staleness evaluation: %v", err)
	}
	rows, err := direct.Query(ctx, `SELECT source.id,source.display_name,source.type,source.status,source.auto_sync_enabled,source.checked_at,
		state.last_sync_started_at,state.last_sync_succeeded_at,state.last_new_export_discovered_at,state.last_new_export_date,state.stale_since
		FROM app.sources source LEFT JOIN app.source_sync_state state ON state.account_id=source.account_id AND state.source_id=source.id
		ORDER BY source.id`)
	if err != nil {
		t.Fatalf("direct sources/freshness query: %v", err)
	}
	for rows.Next() {
		var id uuid.UUID
		var displayName, sourceType, status string
		var autoSync bool
		var checkedAt, startedAt, succeededAt, discoveredAt, exportDate, staleSince *time.Time
		if err := rows.Scan(&id, &displayName, &sourceType, &status, &autoSync, &checkedAt, &startedAt, &succeededAt, &discoveredAt, &exportDate, &staleSince); err != nil {
			rows.Close()
			t.Fatalf("direct sources/freshness scan: %v", err)
		}
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		t.Fatalf("direct sources/freshness rows: %v", err)
	}
	rows.Close()
	for _, active := range []bool{true, false} {
		if _, err := syncapi.ReadDataSyncJob(ctx, direct, active); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			t.Fatalf("direct data sync job reader active=%t: %v", active, err)
		}
	}
	var notificationCount int64
	if err := direct.QueryRow(ctx, `SELECT count(*) FROM app.notifications
		WHERE state='unresolved' OR (state='remind' AND remind_at<=clock_timestamp())`).Scan(&notificationCount); err != nil {
		t.Fatalf("direct active notification count: %v", err)
	}
	if _, err := syncapi.ReadNotifications(ctx, direct, "active", 100, 0); err != nil {
		t.Fatalf("direct active notification reader: %v", err)
	}
	if err := direct.Rollback(ctx); err != nil {
		t.Fatal(err)
	}

	read := func(credential string) generated.DataSync {
		call := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/data-sync", "", credential, "", false)
		if call.Recorder.Code != http.StatusOK {
			t.Fatalf("data sync status=%d body=%s", call.Recorder.Code, call.Recorder.Body.String())
		}
		apitestutil.ValidateRecordedResponse(t, http.MethodGet, "/api/data-sync", call.Recorder)
		apitestutil.AssertICloudRedacted(t, call.Recorder.Body.Bytes())
		for _, forbidden := range []string{`"config"`, `"configEnvelope"`, `"config_envelope"`, config.Path, config.ClientID} {
			if strings.Contains(call.Recorder.Body.String(), forbidden) {
				t.Fatalf("data sync response exposed source configuration: %s", forbidden)
			}
		}
		var result generated.DataSync
		if err := json.Unmarshal(call.Recorder.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		return result
	}
	owned := read(bearerA)
	if len(owned.Sources) != 1 {
		t.Fatalf("owned source count=%d", len(owned.Sources))
	}
	status := owned.Sources[0]
	if status.Id != source.Id || status.Status != generated.DataSyncSourceStatusConnectionFailed ||
		status.StatusCode == nil || *status.StatusCode != statusCode ||
		status.StatusSummary == nil || *status.StatusSummary != statusSummary ||
		status.CheckedAt == nil || !status.CheckedAt.Equal(checkedAt) {
		t.Fatalf("owned source status=%+v", status)
	}
	if !owned.Schedule.Enabled || owned.Schedule.SourceCount != 1 || owned.Schedule.CadenceSeconds < 300 ||
		owned.Schedule.StaleDays < 1 || owned.Schedule.NextRunAt == nil || !owned.Schedule.NextRunAt.Equal(nextRun) ||
		owned.Schedule.LastEnqueuedAt == nil || !owned.Schedule.LastEnqueuedAt.Equal(lastEnqueued) {
		t.Fatalf("owned schedule=%+v", owned.Schedule)
	}
	isolated := read(bearerB)
	if len(isolated.Sources) != 0 {
		t.Fatalf("cross-account source exposure=%+v", isolated.Sources)
	}
	if isolated.Schedule.Enabled || isolated.Schedule.SourceCount != 0 || isolated.Schedule.NextRunAt != nil ||
		isolated.Schedule.LastEnqueuedAt != nil || isolated.Schedule.LastJobId != nil {
		t.Fatalf("cross-account schedule exposure=%+v", isolated.Schedule)
	}
}
