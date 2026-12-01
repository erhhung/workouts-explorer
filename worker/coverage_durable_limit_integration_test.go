package worker

import (
	"context"
	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/jackc/pgx/v5/pgxpool"
	"os"
	"strings"
	"testing"
)

func TestCoverageDurableLimitPostgreSQL(t *testing.T) {
	if os.Getenv("M10_ADMIN_TEST_DISPOSABLE") != "1" {
		t.Skip("owned durable limit fixture required")
	}
	config, err := pgxpool.ParseConfig(os.Getenv("TILE_FIXTURE_ADMIN_DATABASE_URL"))
	if err != nil || config.ConnConfig.Host != "127.0.0.1" || config.ConnConfig.Database != "workouts_admin_test_durable_limit" {
		t.Fatal("refusing non-fixture database")
	}
	ctx := context.Background()
	admin, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer admin.Close()
	role := func(name string) *pgxpool.Pool {
		c := config.Copy()
		c.ConnConfig.RuntimeParams["role"] = name
		p, err := pgxpool.NewWithConfig(ctx, c)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(p.Close)
		return p
	}
	f := newCoverageAutoRetryFixture(t, ctx, admin, role("workouts_api"), role("workouts_coverage_worker"), 1)
	failure := f.finishClassified(coverageStageEvaluate, &osm.MatcherOverflowError{Operation: "incident edges", Limit: 60}, false)
	if failure.limitField != "query_incident_edges" {
		t.Fatal("wrong fixture guard")
	}
	for _, table := range []string{"job_events", "job_logs"} {
		var count int
		err = admin.QueryRow(ctx, `SELECT count(*) FROM app.`+table+` WHERE job_id=$1 AND code='coverage-route-limit' AND fields->>'limit_type'='matcher_overflow' AND fields->>'limit_field'='query_incident_edges' AND fields->>'limit'='60'`, f.children[0]).Scan(&count)
		if err != nil || count != 1 {
			t.Fatal("durable detail missing", table, err)
		}
	}
	for _, bad := range []string{`null`, `[]`, `{"limit_type":"matcher_overflow","limit_field":"query_incident_edges","limit":60,"stage":null}`, `{"limit_type":"matcher_overflow","limit_field":"private-canary","limit":60,"stage":"evaluate"}`, `{"limit_type":"matcher_overflow","limit_field":"query_incident_edges","limit":60,"stage":"evaluate","sql":"private-canary"}`} {
		var valid bool
		if err = admin.QueryRow(ctx, `SELECT app.valid_coverage_limit_fields($1::jsonb)`, bad).Scan(&valid); err != nil || valid {
			t.Fatal("unsafe fields accepted", err)
		}
	}
	var message string
	if err = admin.QueryRow(ctx, `SELECT redacted_message FROM app.job_logs WHERE job_id=$1 AND code='coverage-route-limit'`, f.children[0]).Scan(&message); err != nil || !strings.Contains(message, "query_incident_edges") || !strings.Contains(message, "60") {
		t.Fatal("durable description missing", err)
	}
}
