package sync_test

import (
	"context"
	"os"
	"testing"
	"time"

	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	syncapi "github.com/erhhung/workouts-explorer/api/internal/user/sync"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestDataSyncDefaultJobSelectionPostgreSQL(t *testing.T) {
	if os.Getenv("DATA_SYNC_SELECTION_TEST_DISPOSABLE") != "1" {
		t.Skip("owned selection fixture required")
	}
	cfg, err := pgxpool.ParseConfig(os.Getenv("DATA_SYNC_SELECTION_TEST_DATABASE_URL"))
	if err != nil || cfg.ConnConfig.Host != "127.0.0.1" || cfg.ConnConfig.Database != "workouts_retry_eligibility_test_selection" {
		t.Fatal("refusing non-fixture selection database")
	}
	ctx := context.Background()
	admin, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer admin.Close()
	type job struct {
		kind, status      string
		created, finished time.Duration
		parent, retry     uuid.UUID
		foreign           bool
	}
	root := func(kind, status string, created, finished time.Duration) job {
		return job{kind: kind, status: status, created: created, finished: finished}
	}
	id := func(n int) uuid.UUID { var value uuid.UUID; value[15] = byte(n + 1); return value }
	for _, fixture := range []struct {
		name string
		jobs []job
		want int
	}{
		{"oldest running regardless of type", []job{root("manual_ingest", "running", -time.Hour, 0), root("coverage_update", "running", -2*time.Hour, 0), {kind: "coverage_update_route", status: "running", parent: id(1), created: -time.Hour}}, 1},
		{"running deletion beats recent failure", []job{root("workout_deletion", "running", -time.Hour, 0), root("manual_ingest", "failed", -time.Minute, -time.Second)}, 0},
		{"recent failure beats oldest queue", []job{root("coverage_update", "queued", -10*time.Hour, 0), root("workout_deletion", "failed", -time.Hour, -time.Minute)}, 1},
		{"newest failure by creation not completion", []job{root("workout_deletion", "failed", -10*time.Hour, -time.Second), root("manual_ingest", "failed", -time.Hour, -time.Minute)}, 1},
		{"partial failure included", []job{root("coverage_update", "queued", -10*time.Hour, 0), root("manual_ingest", "partially_succeeded", -time.Hour, -time.Second)}, 1},
		{"exactly 24 hours included", []job{root("coverage_update", "queued", -time.Hour, 0), root("manual_ingest", "failed", -25*time.Hour, -24*time.Hour)}, 1},
		{"older failure does not outrank queue", []job{root("coverage_update", "queued", -time.Hour, 0), root("manual_ingest", "failed", -25*time.Hour, -24*time.Hour-time.Microsecond)}, 0},
		{"recent finish can have an old creation", []job{root("coverage_update", "queued", -time.Hour, 0), root("manual_ingest", "failed", -100*time.Hour, -time.Minute)}, 1},
		{"future finish excluded", []job{root("coverage_update", "queued", -time.Hour, 0), root("manual_ingest", "failed", -time.Hour, time.Minute)}, 0},
		{"oldest queue regardless of type", []job{root("manual_ingest", "queued", -time.Hour, 0), root("workout_deletion", "queued", -2*time.Hour, 0)}, 1},
		{"canceled does not outrank queue", []job{root("coverage_update", "queued", -10*time.Hour, 0), root("manual_ingest", "canceled", -time.Hour, -time.Second)}, 0},
		{"ingest fallback beats newer coverage", []job{root("scheduled_ingest", "succeeded", -2*time.Hour, -time.Hour), root("coverage_update", "succeeded", -time.Hour, -time.Second)}, 0},
		{"newest ingest of either trigger", []job{root("scheduled_ingest", "succeeded", -2*time.Hour, -time.Hour), root("manual_ingest", "canceled", -time.Hour, -time.Second)}, 1},
		{"newest any parent fallback", []job{root("coverage_update", "succeeded", -2*time.Hour, -time.Hour), root("workout_deletion", "succeeded", -time.Hour, -time.Second)}, 1},
		{"child cannot be initial selection", []job{root("coverage_update", "succeeded", -time.Hour, -time.Second), {kind: "coverage_update_route", status: "running", parent: id(0), created: -2 * time.Hour}}, 0},
		{"waiting coverage is queued not running", []job{root("coverage_update", "running", -2*time.Hour, 0), root("manual_ingest", "running", -time.Hour, 0)}, 1},
		{"unsupported root cannot displace a run", []job{root("source_connection_check", "running", -2*time.Hour, 0), root("coverage_update", "succeeded", -time.Hour, -time.Second)}, 1},
		{"foreign running job is isolated", []job{{kind: "workout_deletion", status: "running", created: -2 * time.Hour, foreign: true}, root("coverage_update", "succeeded", -time.Hour, -time.Second)}, 1},
		{"retried ancestor excluded", []job{root("manual_ingest", "failed", -2*time.Hour, -time.Hour), {kind: "manual_ingest", status: "queued", created: -time.Hour, retry: id(0)}}, 1},
		{"oldest active tie stable", []job{root("manual_ingest", "running", -time.Hour, 0), root("manual_ingest", "running", -time.Hour, 0)}, 0},
		{"newest fallback tie stable", []job{root("coverage_update", "succeeded", -time.Hour, -time.Second), root("workout_deletion", "succeeded", -time.Hour, -time.Second)}, 1},
		{"no supported jobs", []job{root("source_connection_check", "succeeded", -time.Hour, -time.Second)}, -1},
		{"empty", nil, -1},
	} {
		t.Run(fixture.name, func(t *testing.T) {
			_, account := apitestutil.InsertSourceTestUser(t, admin)
			_, foreign := apitestutil.InsertSourceTestUser(t, admin)
			tx := apitestutil.IntegrationAccountTransaction(t, admin, account)
			defer tx.Rollback(ctx)
			if _, err := tx.Exec(ctx, `SET LOCAL session_replication_role=replica`); err != nil {
				t.Fatal(err)
			}
			for i, spec := range fixture.jobs {
				owner := account
				if spec.foreign {
					owner = foreign
				}
				var parent, retry any
				if spec.parent != uuid.Nil {
					parent = spec.parent
				}
				if spec.retry != uuid.Nil {
					retry = spec.retry
				}
				leased := spec.status == "running" && spec.kind != "manual_ingest" && spec.kind != "scheduled_ingest" && spec.kind != "coverage_update"
				_, err := tx.Exec(ctx, `INSERT INTO app.jobs(id,account_id,parent_job_id,retry_of_job_id,kind,priority,status,created_at,updated_at,started_at,terminal_at,worker_id,lease_token,claimed_at,heartbeat_at,lease_expires_at)
 VALUES($1,$2,$3,$4,$5,20,$6,now()+$7::bigint*interval '1 microsecond',now(),
 CASE WHEN $6<>'queued' THEN now()+$7::bigint*interval '1 microsecond' END,
 CASE WHEN $6 NOT IN('running','queued') THEN now()+$8::bigint*interval '1 microsecond' END,
 CASE WHEN $9 THEN 'synthetic-selection' END,CASE WHEN $9 THEN gen_random_uuid() END,
 CASE WHEN $9 THEN now() END,CASE WHEN $9 THEN now() END,CASE WHEN $9 THEN now()+interval '1 hour' END)`, id(i), owner, parent, retry, spec.kind, spec.status, spec.created.Microseconds(), spec.finished.Microseconds(), leased)
				if err != nil {
					t.Fatal(err)
				}
			}
			if _, err := tx.Exec(ctx, `SET LOCAL session_replication_role=origin;SET LOCAL ROLE workouts_api`); err != nil {
				t.Fatal(err)
			}
			selected, err := syncapi.ReadDataSyncDefaultJob(ctx, tx)
			if err != nil {
				t.Fatal(err)
			}
			if fixture.want < 0 {
				if selected != nil {
					t.Fatal("unexpected default", *selected)
				}
				return
			}
			if selected == nil || string(*selected) != apicore.CompactUUID(id(fixture.want)) {
				t.Fatalf("selected=%v expected=%s", selected, apicore.CompactUUID(id(fixture.want)))
			}
		})
	}
}
