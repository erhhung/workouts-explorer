package worker

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"os"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestCoverageMatchingStatisticsPostgreSQL(t *testing.T) {
	if os.Getenv("COVERAGE_STATISTICS_TEST_DISPOSABLE") != "1" {
		t.Skip("owned populated statistics fixture required")
	}
	config, err := pgxpool.ParseConfig(os.Getenv("COVERAGE_STATISTICS_TEST_DATABASE_URL"))
	if err != nil || config.ConnConfig.Host != "127.0.0.1" || (config.ConnConfig.Database != "workouts_retry_eligibility_test_statistics" && config.ConnConfig.Database != "workouts_admin_test_languages") {
		t.Fatal("refusing non-fixture statistics database")
	}
	ctx := context.Background()
	admin, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer admin.Close()
	role := func(name string) *pgxpool.Pool {
		cfg := config.Copy()
		cfg.ConnConfig.RuntimeParams["role"] = name
		pool, err := pgxpool.NewWithConfig(ctx, cfg)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(pool.Close)
		return pool
	}
	api, worker := role("workouts_api"), role("workouts_coverage_worker")
	for _, name := range []string{"matched", "no evidence", "one excluded point", "canceled", "superseded"} {
		t.Run(name, func(t *testing.T) {
			f := newCoverageAutoRetryFixture(t, ctx, admin, api, worker, 1)
			runner := NewCoverageRunner(worker, nil, slog.New(slog.NewTextHandler(io.Discard, nil)))
			lease := uuid.New()
			tx := beginWorkerTestAccount(t, admin, f.account)
			defer tx.Rollback(ctx)
			if _, err := tx.Exec(ctx, `SET LOCAL session_replication_role=replica`); err != nil {
				t.Fatal(err)
			}
			if _, err := tx.Exec(ctx, `UPDATE app.workouts SET local_start_date='2026-08-01' WHERE id=$1`, f.workouts[0]); err != nil {
				t.Fatal(err)
			}
			if _, err := tx.Exec(ctx, `INSERT INTO app.workout_route_points(account_id,workout_id,sequence,recorded_at,latitude,longitude)
 SELECT $1,$2,n,'2026-08-01'::timestamptz+n*interval '1 second',0,n*0.00001 FROM generate_series(0,9) n`, f.account, f.workouts[0]); err != nil {
				t.Fatal(err)
			}
			if _, err := tx.Exec(ctx, `SET LOCAL session_replication_role=origin`); err != nil {
				t.Fatal(err)
			}
			var claimed bool
			if err := tx.QueryRow(ctx, `SELECT app.claim_job($1,$2,$3,interval '7 minutes')`, f.children[0], runner.workerID, lease).Scan(&claimed); err != nil || !claimed {
				t.Fatal("claim", err)
			}
			if err := tx.Commit(ctx); err != nil {
				t.Fatal(err)
			}
			claim := coverageClaim{accountID: f.account, jobID: f.children[0], leaseID: lease}
			payload := []byte(`[]`)
			if name != "no evidence" {
				logical := []uuid.UUID{uuid.New(), uuid.New()}
				var matches []map[string]any
				for index := range 3 {
					line := map[string]any{"type": "LineString", "coordinates": [][]float64{{0, 0}, {0.001, 0}}}
					covered := map[string]any{"type": "MultiLineString", "coordinates": [][][]float64{{{0, 0}, {0.001, 0}}}}
					matches = append(matches, map[string]any{"physicalSegmentId": uuid.New(), "logicalPathId": logical[index/2], "regionId": "geofabrik:test", "generation": 1, "derivationVersion": 1, "sourceWayId": index + 1, "sourceWayVersion": 1, "highway": "residential", "broadClass": "road", "tags": map[string]string{}, "segmentMeters": 111.0, "segmentGeometry": line, "coveredGeometry": covered, "firstTraversedAt": "2026-08-01T00:00:00Z", "firstRouteOrder": index})
				}
				for _, match := range matches {
					match["pathEnglishName"] = "Translated Road"
				}
				payload, err = json.Marshal(matches)
				if err != nil {
					t.Fatal(err)
				}
			}
			if name == "canceled" {
				tx := beginWorkerTestAccount(t, admin, f.account)
				defer tx.Rollback(ctx)
				var requested bool
				if err := tx.QueryRow(ctx, `SELECT app.request_coverage_job_cancellation($1,$2)`, f.parent, f.principal).Scan(&requested); err != nil || !requested {
					t.Fatal("cancel", err)
				}
				if err := tx.Commit(ctx); err != nil {
					t.Fatal(err)
				}
			}
			if name == "superseded" {
				tx := beginWorkerTestAccount(t, admin, f.account)
				defer tx.Rollback(ctx)
				if _, err := tx.Exec(ctx, `UPDATE app.workout_coverage_states SET route_input_revision=2 WHERE workout_id=$1`, f.workouts[0]); err != nil {
					t.Fatal(err)
				}
				if err := tx.Commit(ctx); err != nil {
					t.Fatal(err)
				}
			}
			statistics := coverageMatchingStatistics{OriginalPoints: 10, SampledPoints: 4, LimitExcludedPoints: 2}
			if name == "one excluded point" {
				statistics.LimitExcludedPoints = 1
			}
			if name == "no evidence" {
				statistics.LimitExcludedPoints = 0
			}
			generations := []byte(`[{"regionId":"geofabrik:test","generation":1}]`)
			if name == "matched" {
				bad := statistics
				bad.OriginalPoints = 9
				_, err := runner.persist(ctx, claim, 1234, generations, payload, bad)
				var pg *pgconn.PgError
				if !errors.As(err, &pg) || pg.Code != "22023" {
					t.Fatal("input-count mismatch accepted", err)
				}
				assertCountQuery(t, admin, 0, `SELECT count(*) FROM app.workout_segment_matches WHERE account_id=$1`, f.account)
				assertCountQuery(t, admin, 0, `SELECT count(*) FROM app.job_logs WHERE job_id=$1 AND code='coverage-route-applied'`, claim.jobID)
			}
			outcome, err := runner.persist(ctx, claim, 1234, generations, payload, statistics)
			if name == "canceled" {
				if !errors.Is(err, errCancellationRequested) {
					t.Fatal("cancel ignored", err)
				}
				assertCountQuery(t, admin, 0, `SELECT count(*) FROM app.job_logs WHERE job_id=$1 AND code='coverage-route-result-context'`, claim.jobID)
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if name == "superseded" {
				if outcome != "superseded" {
					t.Fatal(outcome)
				}
				assertCountQuery(t, admin, 0, `SELECT count(*) FROM app.job_logs WHERE job_id=$1 AND code='coverage-route-result-context'`, claim.jobID)
				return
			}
			if name != "no evidence" {
				assertCountQuery(t, admin, 2, `SELECT count(*) FROM app.coverage_paths WHERE account_id=$1 AND english_name='Translated Road'`, f.account)
			}
			var message string
			var fields []byte
			if err := admin.QueryRow(ctx, `SELECT safe_message,fields FROM app.job_events WHERE job_id=$1 AND code='coverage-route-statistics'`, claim.jobID).Scan(&message, &fields); err != nil {
				t.Fatal(err)
			}
			if !strings.Contains(message, "Sampled 4 GPS points out of 10 for matching") {
				t.Fatal(message)
			}
			var counts map[string]int
			if err := json.Unmarshal(fields, &counts); err != nil {
				t.Fatal(err)
			}
			segments, attributions := 3, 2
			if name == "no evidence" {
				segments, attributions = 0, 0
				if strings.Contains(message, "excluded") {
					t.Fatal(message)
				}
			}
			if len(counts) != 5 || counts["originalPoints"] != 10 || counts["sampledPoints"] != 4 || counts["segments"] != segments || counts["uniqueAttributions"] != attributions || counts["limitExcludedPoints"] != statistics.LimitExcludedPoints {
				t.Fatal("wrong persisted statistics", counts)
			}
			if name == "matched" && !strings.Contains(message, "(2 sampled GPS points were excluded due to processing limits)") {
				t.Fatal(message)
			}
			if name == "one excluded point" && !strings.Contains(message, "(1 sampled GPS point was excluded due to processing limits)") {
				t.Fatal(message)
			}
			var concise string
			var logFields []byte
			if err := admin.QueryRow(ctx, `SELECT redacted_message,fields FROM app.job_logs WHERE job_id=$1 AND code IN('coverage-route-applied','coverage-route-no-evidence')`, claim.jobID).Scan(&concise, &logFields); err != nil {
				t.Fatal(err)
			}
			if !strings.HasSuffix(concise, "after 1,234 ms.") || strings.Contains(concise, "Sampled") || string(logFields) != "{}" {
				t.Fatal("statistics leaked into concise log", concise, string(logFields))
			}
			assertCountQuery(t, admin, 0, `SELECT count(*) FROM app.job_logs WHERE job_id=$1 AND code='coverage-route-result-context'`, claim.jobID)
			// Archived enriched contexts remain immutable, but their read projection
			// uses the retained original message and hides duplicate statistics fields.
			if name == "matched" {
				tx := beginWorkerTestAccount(t, admin, f.account)
				defer tx.Rollback(ctx)
				if _, err := tx.Exec(ctx, `INSERT INTO app.job_logs(account_id,job_id,severity,code,redacted_message,fields)
 VALUES($1,$2,'info','coverage-route-result-context',$3,$4)`, f.account, claim.jobID, concise+" "+message, fields); err != nil {
					t.Fatal(err)
				}
				if err := tx.Commit(ctx); err != nil {
					t.Fatal(err)
				}
			}
			tx = beginWorkerTestAccount(t, api, f.account)
			defer tx.Rollback(ctx)
			var visible, total int
			var displayed string
			var displayedFields []byte
			contextualConcise := strings.Replace(concise, "): ", ") — ", 1)
			for _, scope := range []uuid.UUID{f.parent, claim.jobID} {
				if err := tx.QueryRow(ctx, `SELECT message,fields FROM app.read_owned_job_logs($1,100,0) WHERE code IN('coverage-route-applied','coverage-route-no-evidence','coverage-route-result-context')`, scope).Scan(&displayed, &displayedFields); err != nil || displayed != contextualConcise || string(displayedFields) != "{}" {
					t.Fatal("parent/child concise projection incorrect", displayed, string(displayedFields), err)
				}
				if err := tx.QueryRow(ctx, `SELECT message FROM app.read_owned_job_events($1,100,0) WHERE code='coverage-route-statistics'`, scope).Scan(&displayed); err != nil || displayed != "Walking (Aug 1, 2026) — "+message {
					t.Fatal("statistics event lost route context", displayed, err)
				}
				if err := tx.QueryRow(ctx, `SELECT count(*) FROM app.read_owned_job_logs($1,100,0) WHERE code IN('coverage-route-applied','coverage-route-no-evidence','coverage-route-result-context')`, scope).Scan(&visible); err != nil || visible != 1 {
					t.Fatal("duplicate result logs visible", err)
				}
			}
			if err := tx.QueryRow(ctx, `SELECT app.count_owned_job_rows($1,'log')`, f.parent).Scan(&total); err != nil {
				t.Fatal(err)
			}
			if err := tx.QueryRow(ctx, `SELECT count(*) FROM app.read_owned_job_logs($1,100,0)`, f.parent).Scan(&visible); err != nil || visible != total {
				t.Fatal("pagination disagrees", err)
			}
			if err := tx.Commit(ctx); err != nil {
				t.Fatal(err)
			}
			if _, err := runner.persist(ctx, claim, 1234, generations, payload, statistics); !errors.Is(err, errLeaseLost) {
				t.Fatal("duplicate completion", err)
			}
			assertCountQuery(t, admin, 1, `SELECT count(*) FROM app.job_events WHERE job_id=$1 AND code='coverage-route-statistics'`, claim.jobID)
			if name == "matched" {
				assertCountQuery(t, admin, 1, `SELECT count(*) FROM app.job_logs WHERE job_id=$1 AND code='coverage-route-result-context' AND position('Sampled' IN redacted_message)>0 AND fields ? 'sampledPoints'`, claim.jobID)
			}
		})
	}
	t.Run("multi-route artifact context and pagination", func(t *testing.T) {
		f := newCoverageAutoRetryFixture(t, ctx, admin, api, worker, 2)
		tx := beginWorkerTestAccount(t, admin, f.account)
		defer tx.Rollback(ctx)
		if _, err := tx.Exec(ctx, `SET LOCAL session_replication_role=replica`); err != nil {
			t.Fatal(err)
		}
		labels := []string{"Outdoor Walk", "Outdoor Run"}
		dates := []string{"May 12, 2024", "May 13, 2024"}
		for i := range f.children {
			if _, err := tx.Exec(ctx, `UPDATE app.workouts SET provider_label=$1,local_start_date='2024-05-12'::date+$2::integer WHERE id=$3`, labels[i], i, f.workouts[i]); err != nil {
				t.Fatal(err)
			}
			if _, err := tx.Exec(ctx, `INSERT INTO app.job_events(account_id,job_id,severity,code,safe_message,fields) VALUES($1,$2,'info','coverage-route-started','Coverage route matching started.','{}')`, f.account, f.children[i]); err != nil {
				t.Fatal(err)
			}
			if _, err := tx.Exec(ctx, `INSERT INTO app.job_logs(account_id,job_id,severity,code,redacted_message,fields) VALUES($1,$2,'info','coverage-route-started',$3,'{}')`, f.account, f.children[i], labels[i]+" ("+dates[i]+"): Coverage matching started."); err != nil {
				t.Fatal(err)
			}
		}
		if _, err := tx.Exec(ctx, `SET LOCAL session_replication_role=origin`); err != nil {
			t.Fatal(err)
		}
		if err := tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
		tx = beginWorkerTestAccount(t, api, f.account)
		defer tx.Rollback(ctx)
		for _, reader := range []string{"read_owned_job_events", "read_owned_job_logs"} {
			for i := range f.children {
				var text string
				if err := tx.QueryRow(ctx, `SELECT message FROM app.`+reader+`($1,100,0) WHERE job_id=$2 AND code='coverage-route-started'`, f.parent, f.children[i]).Scan(&text); err != nil || !strings.HasPrefix(text, labels[i]+" ("+dates[i]+") — ") || strings.Count(text, labels[i]) != 1 {
					t.Fatal("ambiguous or duplicated route context", text, err)
				}
			}
			var first, second int64
			if err := tx.QueryRow(ctx, `SELECT id FROM app.`+reader+`($1,1,0)`, f.parent).Scan(&first); err != nil {
				t.Fatal(err)
			}
			if err := tx.QueryRow(ctx, `SELECT id FROM app.`+reader+`($1,1,1)`, f.parent).Scan(&second); err != nil || first == second {
				t.Fatal("artifact pagination repeated a row", err)
			}
		}
		for _, original := range []string{"Coverage matching started.", "Outdoor Walk (May 12, 2024): Coverage matching started.", "Outdoor Walk (May 12, 2024) — Coverage matching started."} {
			var text string
			if err := tx.QueryRow(ctx, `SELECT app.coverage_route_artifact_message('Outdoor Walk','2024-05-12',$1,512)`, original).Scan(&text); err != nil || text != "Outdoor Walk (May 12, 2024) — Coverage matching started." {
				t.Fatal("route message formatting changed content", text, err)
			}
		}
		var bounded bool
		if err := tx.QueryRow(ctx, `SELECT length(app.coverage_route_artifact_message('Outdoor Walk','2024-05-12',repeat('x',1024),512))=512`).Scan(&bounded); err != nil || !bounded {
			t.Fatal("event message exceeded its contract", err)
		}
		if _, err := tx.Exec(ctx, `SELECT set_config('app.account_id',$1,true)`, uuid.New().String()); err != nil {
			t.Fatal(err)
		}
		var visible int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM app.read_owned_job_events($1,100,0)`, f.parent).Scan(&visible); err != nil || visible != 0 {
			t.Fatal("foreign event context leaked", err)
		}
		if err := tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
	})
	for _, bad := range []string{`null`, `[]`, `1`, `{}`, `{"originalPoints":10,"sampledPoints":11,"segments":1,"uniqueAttributions":1,"limitExcludedPoints":0}`, `{"originalPoints":10,"sampledPoints":4,"segments":1,"uniqueAttributions":2,"limitExcludedPoints":0}`, `{"originalPoints":10,"sampledPoints":4,"segments":1,"uniqueAttributions":1,"limitExcludedPoints":5}`, `{"originalPoints":10,"sampledPoints":4,"segments":1,"uniqueAttributions":1,"limitExcludedPoints":0,"sql":"private-canary"}`} {
		var valid bool
		if err := admin.QueryRow(ctx, `SELECT app.valid_coverage_statistics_fields($1::jsonb)`, bad).Scan(&valid); err != nil || valid {
			t.Fatal("unsafe statistics accepted", bad, err)
		}
	}
}
