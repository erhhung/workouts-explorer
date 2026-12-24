package sync_test

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"os"
	"reflect"
	"regexp"
	"testing"

	apiapp "github.com/erhhung/workouts-explorer/api"
	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestJobMetadataCasingIntegration(t *testing.T) {
	if os.Getenv("API_DATABASE_URL") == "" || os.Getenv("MIGRATION_DATABASE_URL") == "" || os.Getenv("WORKER_DATABASE_URL") == "" {
		t.Skip("dedicated databases required")
	}
	ctx := context.Background()
	open := func(key string) *pgxpool.Pool {
		db, err := pgxpool.New(ctx, os.Getenv(key))
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(db.Close)
		return db
	}
	apiDB, admin, worker := open("API_DATABASE_URL"), open("MIGRATION_DATABASE_URL"), open("WORKER_DATABASE_URL")
	principal, account := apitestutil.InsertSourceTestUser(t, admin)
	fixture := apitestutil.InsertWorkoutReadFixtures(t, admin, worker, account)
	server := apitestutil.IntegrationServer(t, apiDB, &apitestutil.RecordingSender{})
	handler, err := apiapp.NewHandlerContext(ctx, server.Config, apiDB, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	token := apitestutil.InsertTestSession(t, apiDB, principal, "bearer", "")
	cases := []struct{ code, fields, message string }{
		{"coverage-route-statistics", `{"originalPoints":3283,"sampledPoints":1405,"segments":36,"uniqueAttributions":7,"limitExcludedPoints":0}`, "Coverage matching completed."},
		{"coverage-route-limit", `{"limitType":"matcher-overflow","limitField":"query-incident-edges","limit":60,"stage":"evaluate","provenance":"worker"}`, "Processing limit exceeded: query-incident-edges."},
		{"ingest-discovery-summary", `{"filesSelected":5,"uploadsFailed":1,"filesProcessed":3,"filesRemaining":1}`, "filesSelected: 5; uploadsFailed: 1; filesProcessed: 3; filesRemaining: 1."},
		{"ingest-phase-preparing", `{"attempt":1,"current":2,"total":5}`, "Preparing import."},
	}
	tx := apitestutil.IntegrationAccountTransaction(t, admin, account)
	for _, entry := range cases {
		for _, table := range []string{"job_events", "job_logs"} {
			column := "safe_message"
			if table == "job_logs" {
				column = "redacted_message"
			}
			var fields, message string
			if err := tx.QueryRow(ctx, `INSERT INTO app.`+table+`(account_id,job_id,severity,code,`+column+`,fields)VALUES($1,$2,'info',$3,$4,$5::jsonb)RETURNING fields,`+column, account, fixture.JobID, entry.code, entry.message, entry.fields).Scan(&fields, &message); err != nil {
				t.Fatal(entry.code, err)
			}
			var got, want any
			_ = json.Unmarshal([]byte(fields), &got)
			_ = json.Unmarshal([]byte(entry.fields), &want)
			if !reflect.DeepEqual(got, want) || message != entry.message {
				t.Fatal("record metadata changed", table, fields, message)
			}
		}
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	validKey := regexp.MustCompile(`^[a-z][A-Za-z0-9]*$`)
	for _, kind := range []string{"events", "logs"} {
		response := apitestutil.RouteJobRequest(handler, http.MethodGet, "/api/jobs/"+apicore.CompactUUID(fixture.JobID)+"/"+kind+"?page=1&pageSize=100", "", token, "", false)
		var body generated.JobEventList
		if err := json.Unmarshal(response.Recorder.Body.Bytes(), &body); err != nil || response.Recorder.Code != 200 {
			t.Fatal(response.Recorder.Code, response.Recorder.Body.String(), err)
		}
		found := map[string]int{}
		for _, item := range body.Items {
			for _, entry := range cases {
				if item.Code == entry.code {
					found[item.Code]++
					encoded, _ := json.Marshal(item.Fields)
					var got, want any
					_ = json.Unmarshal(encoded, &got)
					_ = json.Unmarshal([]byte(entry.fields), &want)
					if !reflect.DeepEqual(got, want) || item.Message != entry.message {
						t.Fatal("API changed stored metadata", item)
					}
					for key := range item.Fields {
						if !validKey.MatchString(key) {
							t.Fatal("non-camel key", key)
						}
					}
				}
			}
		}
		for _, entry := range cases {
			if found[entry.code] != 1 {
				t.Fatal("event/log code changed or record missing", kind, entry.code, found)
			}
		}
	}
	tx = apitestutil.IntegrationAccountTransaction(t, admin, account)
	defer tx.Rollback(ctx)
	for _, bad := range []string{
		`{"original_points":10,"sampled_points":4,"segments":1,"unique_attributions":1,"limit_excluded_points":0}`,
		`{"originalPoints":10,"sampledPoints":11,"segments":1,"uniqueAttributions":1,"limitExcludedPoints":0}`,
		`{"originalPoints":10,"sampledPoints":4,"segments":1,"uniqueAttributions":1,"limitExcludedPoints":0,"sql":"private-canary"}`,
		`{"limitType":"matcher-overflow","limitField":"private-canary","limit":60,"stage":"evaluate"}`} {
		var accepted bool
		if err := tx.QueryRow(ctx, `SELECT app.valid_job_safe_fields($1::jsonb)`, bad).Scan(&accepted); err != nil || accepted {
			t.Fatal("noncanonical or unsafe metadata accepted", bad, accepted, err)
		}
	}
}
