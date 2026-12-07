package processing

import (
	"context"
	"encoding/json"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestRegionUpdateStepTimingPostgreSQL(t *testing.T) {
	if os.Getenv("M10_ADMIN_TEST_DISPOSABLE") != "1" {
		t.Skip("owned disposable database required")
	}
	config, err := pgxpool.ParseConfig(os.Getenv("MIGRATION_DATABASE_URL"))
	if err != nil || config.ConnConfig.Host != "127.0.0.1" || !strings.HasPrefix(config.ConnConfig.Database, "workouts_admin_test_") {
		t.Fatal("loopback owned database required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	db, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	// Exercise the production query with synthetic rows, without touching APP data.
	query := `WITH timing_events AS (
		SELECT $1::uuid AS update_id,value.* FROM jsonb_to_recordset($2::jsonb)
		AS value(id bigint,task_order integer,event_type text,happened_at timestamptz)
	), timing_steps AS (
		SELECT $1::uuid AS update_id,value.* FROM jsonb_to_recordset($3::jsonb)
		AS value(task_order integer,name text,repeated boolean,state text,batch_index integer,batch_total integer,
		started_at timestamptz,finished_at timestamptz,elapsed_total_ms bigint)
	),` + strings.TrimPrefix(strings.ReplaceAll(strings.ReplaceAll(RegionUpdateStepTimingSQL,
		"app.osm_region_update_events", "timing_events"), "app.osm_region_update_steps", "timing_steps"), "\nWITH ")
	base := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	type event struct {
		kind   string
		task   int
		second int
	}
	for _, test := range []struct {
		name     string
		events   []event
		finished int
		state    string
		seconds  []float64
		batches  []int
	}{
		{"interrupted attempt followed by resumed batch", []event{{"execution", 0, 0}, {"start", 1, 0}, {"executor.failed", 0, 10}, {"execution", 0, 20}, {"start", 1, 30}, {"settled", 1, 40}, {"finish", 0, 50}}, 40, "completed", []float64{20}, []int{2}},
		{"pause and queued gap are not task work", []event{{"execution", 0, 0}, {"start", 1, 0}, {"finish", 0, 10}, {"osm.region_update_resume", 0, 20}, {"execution", 0, 30}, {"start", 1, 40}, {"settled", 1, 50}, {"finish", 0, 60}}, 50, "completed", []float64{20}, []int{2}},
		{"unsettled paused unit stops at its execution boundary", []event{{"execution", 0, 0}, {"start", 1, 5}, {"finish", 0, 10}}, -1, "paused", []float64{5}, nil},
		{"interleaved phases retain separate unit totals", []event{{"execution", 0, 0}, {"start", 1, 0}, {"settled", 1, 4}, {"start", 2, 4}, {"settled", 2, 9}, {"start", 1, 9}, {"settled", 1, 12}, {"finish", 0, 13}}, 12, "completed", []float64{7, 5}, []int{2, 1}},
		{"next start bounds an unsettled unit in the same execution", []event{{"execution", 0, 0}, {"start", 1, 0}, {"start", 1, 10}, {"settled", 1, 15}, {"finish", 0, 20}}, 15, "completed", []float64{15}, []int{2}},
		{"legacy records retain stored elapsed and batch values", nil, 15, "completed", []float64{12.345}, []int{3}},
	} {
		t.Run(test.name, func(t *testing.T) {
			events := make([]map[string]any, 0, len(test.events))
			for i, event := range test.events {
				var task any
				if event.task > 0 {
					task = event.task
				}
				events = append(events, map[string]any{"id": i + 1, "task_order": task, "event_type": event.kind, "happened_at": base.Add(time.Duration(event.second) * time.Second)})
			}
			var finished any
			if test.finished >= 0 {
				finished = base.Add(time.Duration(test.finished) * time.Second)
			}
			var steps []map[string]any
			for i := range test.seconds {
				steps = append(steps, map[string]any{"task_order": i + 1, "name": "fixture", "repeated": true, "state": test.state,
					"batch_index": 3, "batch_total": 3, "started_at": base, "finished_at": finished, "elapsed_total_ms": 12345})
			}
			eventJSON, _ := json.Marshal(events)
			stepJSON, _ := json.Marshal(steps)
			rows, err := db.Query(ctx, query, uuid.New(), eventJSON, stepJSON)
			if err != nil {
				t.Fatal(err)
			}
			defer rows.Close()
			index := 0
			for rows.Next() {
				var order, batch, batches int
				var name, state string
				var repeated bool
				var startedAt, finishedAt *time.Time
				var seconds float64
				if err := rows.Scan(&order, &name, &repeated, &state, &batch, &batches, &startedAt, &finishedAt, &seconds); err != nil {
					t.Fatal(err)
				}
				if seconds != test.seconds[index] || order != index+1 {
					t.Fatalf("task %d elapsed=%v want=%v", order, seconds, test.seconds[index])
				}
				if test.batches != nil && (batch != test.batches[index] || batches != batch) {
					t.Fatalf("task %d batch=%d/%d want=%d", order, batch, batches, test.batches[index])
				}
				index++
			}
			if err := rows.Err(); err != nil || index != len(test.seconds) {
				t.Fatalf("task rows=%d want=%d error=%v", index, len(test.seconds), err)
			}
		})
	}
}
