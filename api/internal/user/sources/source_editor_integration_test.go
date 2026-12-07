package sources_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"testing"
	"time"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestSourceEditorRecheckIntegration(t *testing.T) {
	apiURL, migrationURL := os.Getenv("API_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL")
	if apiURL == "" || migrationURL == "" {
		t.Skip("requires source integration databases")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, apiURL)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	owner, err := pgxpool.New(ctx, migrationURL)
	if err != nil {
		t.Fatal(err)
	}
	defer owner.Close()
	s := apitestutil.IntegrationServer(t, db, &apitestutil.RecordingSender{})
	p, account := apitestutil.InsertSourceTestUser(t, owner)
	token := apitestutil.InsertTestSession(t, db, p, "bearer", "")
	create := apitestutil.CallEndpoint(http.MethodPost, "/api/sources", `{"displayName":"Editor fixture","type":"health-auto-export-local","autoSyncEnabled":false,"config":{"version":1,"path":"/data/workouts/inbox"}}`, token, "")
	s.CreateSource(create.Recorder, create.Request, generated.CreateSourceParams{})
	if create.Recorder.Code != http.StatusCreated {
		t.Fatalf("create %d %s", create.Recorder.Code, create.Recorder.Body.String())
	}
	var source generated.Source
	if err := json.Unmarshal(create.Recorder.Body.Bytes(), &source); err != nil {
		t.Fatal(err)
	}
	id, _ := apicore.ParseCompactUUID(source.Id)
	for _, check := range []bool{false, true, false} {
		call := apitestutil.CallEndpoint(http.MethodPatch, "/api/sources/"+source.Id+"?checkConnection=true", `{"displayName":"Editor fixture","config":{"version":1,"path":"/data/workouts/inbox"}}`, token, "")
		s.UpdateSource(call.Recorder, call.Request, source.Id, generated.UpdateSourceParams{CheckConnection: &check})
		if call.Recorder.Code != http.StatusOK {
			t.Fatalf("save %d %s", call.Recorder.Code, call.Recorder.Body.String())
		}
		if err := json.Unmarshal(call.Recorder.Body.Bytes(), &source); err != nil {
			t.Fatal(err)
		}
		if source.AutoSyncEnabled {
			t.Fatal("editor changed Auto Sync")
		}
		if check && source.Generation != 2 {
			t.Fatal("explicit unchanged-config Save did not increment generation")
		}
	}
	apitestutil.AssertSourceGenerationAndJobs(t, s, account, id, 2, 2)
}

func TestSourceDailyTimeEditingIntegration(t *testing.T) {
	apiURL, migrationURL := os.Getenv("API_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL")
	if apiURL == "" || migrationURL == "" {
		t.Skip("requires disposable source databases")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, apiURL)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	owner, err := pgxpool.New(ctx, migrationURL)
	if err != nil {
		t.Fatal(err)
	}
	defer owner.Close()
	s := apitestutil.IntegrationServer(t, db, &apitestutil.RecordingSender{})
	principal, account := apitestutil.InsertSourceTestUser(t, owner)
	token := apitestutil.InsertTestSession(t, db, principal, "bearer", "")
	sources := make([]generated.Source, 2)
	for index, clock := range []string{"08:15", "21:45"} {
		create := apitestutil.CallEndpoint(http.MethodPost, "/api/sources", fmt.Sprintf(`{"displayName":"Daily %d","type":"health-auto-export-local","autoSyncEnabled":true,"autoSyncTime":%q,"config":{"version":1,"path":"/data/workouts/inbox"}}`, index, clock), token, "")
		s.CreateSource(create.Recorder, create.Request, generated.CreateSourceParams{})
		if create.Recorder.Code != http.StatusCreated {
			t.Fatalf("create %d: %s", create.Recorder.Code, create.Recorder.Body.String())
		}
		if err := json.Unmarshal(create.Recorder.Body.Bytes(), &sources[index]); err != nil {
			t.Fatal(err)
		}
		if sources[index].AutoSyncTime == nil || *sources[index].AutoSyncTime != clock {
			t.Fatal("daily time missing from source response")
		}
	}
	readTimer := func(source generated.Source) time.Time {
		t.Helper()
		tx, err := owner.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer tx.Rollback(ctx)
		if _, err := tx.Exec(ctx, `SET LOCAL ROLE workouts_security_owner`); err != nil {
			t.Fatal(err)
		}
		id, _ := apicore.ParseCompactUUID(source.Id)
		var next time.Time
		if err := tx.QueryRow(ctx, `SELECT next_run_at FROM app.source_sync_schedules WHERE source_id=$1`, id).Scan(&next); err != nil {
			t.Fatal(err)
		}
		return next
	}
	otherNext := readTimer(sources[1])
	patch := apitestutil.CallEndpoint(http.MethodPatch, "/api/sources/"+sources[0].Id, `{"autoSyncTime":"00:00"}`, token, "")
	s.UpdateSource(patch.Recorder, patch.Request, sources[0].Id, generated.UpdateSourceParams{})
	if patch.Recorder.Code != http.StatusOK {
		t.Fatalf("patch %d: %s", patch.Recorder.Code, patch.Recorder.Body.String())
	}
	var saved generated.Source
	if err := json.Unmarshal(patch.Recorder.Body.Bytes(), &saved); err != nil {
		t.Fatal(err)
	}
	if saved.AutoSyncTime == nil || *saved.AutoSyncTime != "00:00" || saved.Generation != 1 {
		t.Fatal("schedule-only edit changed connection generation or lost midnight")
	}
	if !readTimer(sources[1]).Equal(otherNext) {
		t.Fatal("editing one daily time changed another source")
	}
	firstID, _ := apicore.ParseCompactUUID(sources[0].Id)
	apitestutil.AssertSourceGenerationAndJobs(t, s, account, firstID, 1, 1)
	for _, invalid := range []string{"24:00", "12:60", "2:30", "12:30 PM", ""} {
		call := apitestutil.CallEndpoint(http.MethodPatch, "/api/sources/"+saved.Id, fmt.Sprintf(`{"autoSyncTime":%q}`, invalid), token, "")
		s.UpdateSource(call.Recorder, call.Request, saved.Id, generated.UpdateSourceParams{})
		if call.Recorder.Code != http.StatusBadRequest {
			t.Fatalf("invalid daily time %q: %d", invalid, call.Recorder.Code)
		}
	}
	foreign, _ := apitestutil.InsertSourceTestUser(t, owner)
	foreignToken := apitestutil.InsertTestSession(t, db, foreign, "bearer", "")
	call := apitestutil.CallEndpoint(http.MethodPatch, "/api/sources/"+saved.Id, `{"autoSyncTime":"10:00"}`, foreignToken, "")
	s.UpdateSource(call.Recorder, call.Request, saved.Id, generated.UpdateSourceParams{})
	if call.Recorder.Code != http.StatusNotFound {
		t.Fatal("foreign owner changed a source schedule")
	}
	transaction, err := s.AccountTransaction(ctx, account)
	if err != nil {
		t.Fatal(err)
	}
	defer transaction.Rollback(ctx)
	if _, err := transaction.Exec(ctx, `UPDATE app.preferences SET timezone='Asia/Kolkata'`); err != nil {
		t.Fatal(err)
	}
	if err := transaction.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	var localMidnight string
	tx, err := owner.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `SET LOCAL ROLE workouts_security_owner`); err != nil {
		t.Fatal(err)
	}
	if err := tx.QueryRow(ctx, `SELECT to_char(next_run_at AT TIME ZONE 'Asia/Kolkata','HH24:MI') FROM app.source_sync_schedules WHERE source_id=$1`, firstID).Scan(&localMidnight); err != nil || localMidnight != "00:00" {
		t.Fatalf("timezone change lost local schedule: %s %v", localMidnight, err)
	}
}
