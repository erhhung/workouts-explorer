package workouts_test

import (
	"context"
	"encoding/json"
	"os"
	"strings"
	"testing"

	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestWorkoutTimezonePriorityPostgreSQL(t *testing.T) {
	if os.Getenv("M10_ADMIN_TEST_DISPOSABLE") != "1" {
		t.Skip("owned timezone fixture required")
	}
	ctx := context.Background()
	cfg, err := pgxpool.ParseConfig(os.Getenv("TILE_FIXTURE_ADMIN_DATABASE_URL"))
	if err != nil || cfg.ConnConfig.Host != "127.0.0.1" || !strings.HasPrefix(cfg.ConnConfig.Database, "workouts_admin_test_timezone_priority") {
		t.Fatal("refusing non-disposable timezone database")
	}
	owner, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer owner.Close()
	_, account := apitestutil.InsertSourceTestUser(t, owner)
	insert := func(start string, offset int, zone, source string) uuid.UUID {
		t.Helper()
		id := uuid.Must(uuid.NewV7())
		tx, err := owner.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer tx.Rollback(ctx)
		_, err = tx.Exec(ctx, `SET LOCAL session_replication_role=replica`)
		if err != nil {
			t.Fatal(err)
		}
		sourceID, typeID := uuid.New(), uuid.New()
		_, err = tx.Exec(ctx, `INSERT INTO app.sources(id,account_id,display_name,canonical_display_name,type,config_envelope) VALUES($1,$2,$3,$3,'health-auto-export-local',decode('01','hex'));`, sourceID, account, sourceID.String())
		if err != nil {
			t.Fatal(err)
		}
		err = tx.QueryRow(ctx, `INSERT INTO app.workout_types(id,account_id,type_key,provider_label) VALUES($1,$2,'outdoor_walk','Outdoor Walk') ON CONFLICT(account_id,type_key) DO UPDATE SET provider_label=EXCLUDED.provider_label RETURNING id`, typeID, account).Scan(&typeID)
		if err != nil {
			t.Fatal(err)
		}
		var z, s, release any
		if zone != "" {
			z, s, release = zone, source, "fixture"
		}
		_, err = tx.Exec(ctx, `INSERT INTO app.workouts(id,account_id,source_id,source_file_id,workout_type_id,provider_id,content_sha256,provider_label,started_at,ended_at,start_offset_minutes,end_offset_minutes,local_start_date,provider_duration,timezone_name,timezone_source,timezone_dataset_release) VALUES($1,$2,$3,$4,$5,$6,decode(repeat('01',32),'hex'),'Synthetic Walk',$7,$7::timestamptz+interval '1 hour',$8,$8,($7::timestamptz AT TIME ZONE 'UTC')::date,3600,$9,$10,$11)`, id, account, sourceID, uuid.New(), typeID, id.String(), start, offset, z, s, release)
		if err != nil {
			t.Fatal(err)
		}
		if err = tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
		return id
	}
	seed := insert("2024-05-13T22:50:26Z", -420, "America/New_York", "route_boundary")
	target := insert("2024-05-14T16:58:26Z", -420, "", "")
	_ = insert("2024-05-16T05:12:41Z", -420, "America/Los_Angeles", "route_boundary")
	var before []byte
	err = owner.QueryRow(ctx, `SELECT (to_jsonb(w)-'timezone_name'-'timezone_source'-'timezone_reference_workout_id'-'timezone_dataset_release'-'updated_at')::text FROM app.workouts w WHERE id=$1`, target).Scan(&before)
	if err != nil {
		t.Fatal(err)
	}
	var changed int
	if err = owner.QueryRow(ctx, `SELECT app.reconcile_account_workout_timezones_internal($1)`, account).Scan(&changed); err != nil {
		t.Fatal(err)
	}
	var zone, source string
	var reference uuid.UUID
	if err = owner.QueryRow(ctx, `SELECT timezone_name,timezone_source,timezone_reference_workout_id FROM app.workouts WHERE id=$1`, target).Scan(&zone, &source, &reference); err != nil {
		t.Fatal(err)
	}
	if zone != "America/New_York" || source != "nearest_route_boundary" || reference != seed {
		t.Fatal("nearer GPS seed was vetoed by conflicting export offset")
	}
	var after []byte
	_ = owner.QueryRow(ctx, `SELECT (to_jsonb(w)-'timezone_name'-'timezone_source'-'timezone_reference_workout_id'-'timezone_dataset_release'-'updated_at')::text FROM app.workouts w WHERE id=$1`, target).Scan(&after)
	var a, b any
	_ = json.Unmarshal(before, &a)
	_ = json.Unmarshal(after, &b)
	aJSON, _ := json.Marshal(a)
	bJSON, _ := json.Marshal(b)
	if string(aJSON) != string(bJSON) {
		t.Fatal("timezone reconciliation modified provider data")
	}
	_, other := apitestutil.InsertSourceTestUser(t, owner)
	old := account
	account = other
	_ = insert("2024-07-01T12:00:00Z", -420, "America/New_York", "route_boundary")
	winter := insert("2024-01-01T12:00:00Z", -300, "", "")
	if err = owner.QueryRow(ctx, `SELECT app.reconcile_account_workout_timezones_internal($1)`, account).Scan(&changed); err != nil {
		t.Fatal(err)
	}
	if err = owner.QueryRow(ctx, `SELECT timezone_name FROM app.workouts WHERE id=$1`, winter).Scan(&zone); err != nil || zone != "America/New_York" {
		t.Fatal("cross-season seed inference lost historical IANA zone", err)
	}
	account = old
}
