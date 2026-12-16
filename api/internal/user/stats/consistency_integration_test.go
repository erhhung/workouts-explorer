package stats_test

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"testing"
	"time"

	apiapp "github.com/erhhung/workouts-explorer/api"
	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	statsapi "github.com/erhhung/workouts-explorer/api/internal/user/stats"
	"github.com/erhhung/workouts-explorer/internal/database"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestConsistencyOwnerReadsIntegration(t *testing.T) {
	urls := []string{os.Getenv("API_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL"), os.Getenv("WORKER_DATABASE_URL")}
	if urls[0] == "" || urls[1] == "" || urls[2] == "" {
		t.Skip("requires disposable role-specific PostgreSQL URLs")
	}
	ctx := context.Background()
	apiDB, err := pgxpool.New(ctx, urls[0])
	if err != nil {
		t.Fatal(err)
	}
	defer apiDB.Close()
	adminDB, err := pgxpool.New(ctx, urls[1])
	if err != nil {
		t.Fatal(err)
	}
	defer adminDB.Close()
	workerDB, err := pgxpool.New(ctx, urls[2])
	if err != nil {
		t.Fatal(err)
	}
	defer workerDB.Close()
	user, account := apitestutil.InsertSourceTestUser(t, adminDB)
	fixture := apitestutil.InsertWorkoutReadFixtures(t, adminDB, workerDB, account)
	ids := fixture.Workouts
	server := apitestutil.IntegrationServer(t, apiDB, &apitestutil.RecordingSender{})
	routerContext, cancel := context.WithCancel(ctx)
	defer cancel()
	handler, err := apiapp.NewHandlerContext(routerContext, server.Config, apiDB, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	bearer := apitestutil.InsertTestSession(t, apiDB, user, "bearer", "")
	read := func(path string) generated.ConsistencyReport {
		t.Helper()
		response := apitestutil.RouteOwnerRead(handler, path, bearer)
		if response.Code != http.StatusOK {
			t.Fatalf("%s status=%d body=%s", path, response.Code, response.Body.String())
		}
		apitestutil.ValidateRecordedResponse(t, http.MethodGet, path, response)
		if response.Header().Get("Cache-Control") != "private, no-store" {
			t.Fatal("private report is cacheable")
		}
		var result generated.ConsistencyReport
		if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		return result
	}
	base := "/api/stats/consistency?startDate=2026-03-07&endDate=2026-03-09"
	weekly := read(base + "&groupBy=week&firstWeekday=monday")
	if len(weekly.Buckets) != 2 || weekly.Buckets[0].BucketStart.Format(time.DateOnly) != "2026-03-02" || weekly.Buckets[0].WorkoutCount != 2 || weekly.Buckets[0].ActiveDays != 2 || weekly.Buckets[0].Duration != "360.25" {
		t.Fatalf("weekly=%#v", weekly)
	}
	first := weekly.Buckets[0]
	distance, _ := first.Distance.Get()
	calories, _ := first.Calories.Get()
	maximum, _ := first.LongestDuration.Get()
	if distance.Value != "8.5" || calories.Value != "450.5" || maximum != "240.125" {
		t.Fatalf("exact first bucket=%#v", first)
	}
	if !weekly.Buckets[1].Calories.IsNull() {
		t.Fatal("missing energy was converted to zero")
	}
	sunday := read(base + "&groupBy=week&firstWeekday=sunday")
	if len(sunday.Buckets) != 2 || sunday.Buckets[0].ActiveDays != 1 || sunday.Buckets[1].ActiveDays != 2 || sunday.Buckets[1].BucketStart.Format(time.DateOnly) != "2026-03-08" {
		t.Fatalf("Sunday buckets=%#v", sunday)
	}
	monthly := read(base + "&groupBy=month")
	if len(monthly.Buckets) != 1 || monthly.Buckets[0].ActiveDays != 3 || monthly.Buckets[0].Duration != "600.375" {
		t.Fatalf("monthly=%#v", monthly)
	}
	maximumDistance, _ := monthly.Buckets[0].LongestDistance.Get()
	maximumCalories, _ := monthly.Buckets[0].HighestCalories.Get()
	if maximumDistance.Value != "5.5" || maximumCalories.Value != "300.25" {
		t.Fatal("incorrect maxima")
	}
	if len(monthly.FilterOptions.Types) != 2 || len(monthly.FilterOptions.DistanceTypes) != 2 {
		t.Fatalf("unfiltered type options=%#v", monthly.FilterOptions)
	}
	running := read(base + "&typeIds=" + url.QueryEscape(`["`+apicore.CompactUUID(fixture.RunningID)+`"]`))
	runDistance, _ := running.Buckets[0].Distance.Get()
	if running.Buckets[0].WorkoutCount != 1 || running.Buckets[0].ActiveDays != 1 || running.Buckets[0].Duration != "240.125" || runDistance.Value != "5.5" || len(running.FilterOptions.Types) != 2 {
		t.Fatalf("running filter or stable options=%#v", running)
	}
	var cyclingID string
	for _, item := range monthly.FilterOptions.Types {
		if item.Key == "cycling" {
			cyclingID = item.Id
		}
	}
	cycling := read(base + "&groupBy=month&typeIds=" + url.QueryEscape(`["`+cyclingID+`"]`))
	cyclingDistance, _ := cycling.Buckets[0].LongestDistance.Get()
	cyclingCalories, _ := cycling.Buckets[0].HighestCalories.Get()
	if cycling.Buckets[0].WorkoutCount != 1 || cyclingDistance.Value != "3" || cyclingCalories.Value != "150.25" {
		t.Fatalf("maxima were not filtered: %#v", cycling)
	}
	for _, filter := range []string{`[]`, `["` + apicore.CompactUUID(uuid.New()) + `"]`} {
		none := read(base + "&typeIds=" + url.QueryEscape(filter))
		if len(none.Buckets) != 2 || len(none.FilterOptions.Types) != 2 {
			t.Fatal("filter changed the calendar or available types")
		}
		for _, bucket := range none.Buckets {
			distance, _ := bucket.Distance.Get()
			if bucket.WorkoutCount != 0 || bucket.ActiveDays != 0 || distance.Value != "0" || !bucket.LongestDistance.IsNull() {
				t.Fatalf("empty filtered bucket=%#v", bucket)
			}
		}
	}
	noDistance := read("/api/stats/consistency?startDate=2026-03-09&endDate=2026-03-09")
	if len(noDistance.FilterOptions.Types) != 1 || len(noDistance.FilterOptions.DistanceTypes) != 0 {
		t.Fatalf("distance types must have in-range measurements: %#v", noDistance.FilterOptions)
	}
	for _, invalid := range []string{`null`, `{}`, `[null]`, `["bad"]`, `["` + fixture.RunningID.String() + `","` + apicore.CompactUUID(fixture.RunningID) + `"]`} {
		if got := apitestutil.RouteOwnerRead(handler, base+"&typeIds="+url.QueryEscape(invalid), bearer); got.Code != 400 {
			t.Fatalf("invalid typeIds %s status=%d", invalid, got.Code)
		}
	}
	partial := read("/api/stats/consistency?startDate=2026-03-08&endDate=2026-03-08&groupBy=week")
	if len(partial.Buckets) != 1 || partial.Buckets[0].WorkoutCount != 1 || partial.Buckets[0].Duration != "120.125" {
		t.Fatal("partial bucket included out-of-range workouts")
	}
	empty := read("/api/stats/consistency?startDate=2026-02-01&endDate=2026-02-28&groupBy=month")
	zero, _ := empty.Buckets[0].Distance.Get()
	if len(empty.Buckets) != 1 || empty.Buckets[0].ActiveDays != 0 || zero.Value != "0" || !empty.Buckets[0].LongestDuration.IsNull() {
		t.Fatal("empty buckets not preserved")
	}
	foreignUser, _ := apitestutil.InsertSourceTestUser(t, adminDB)
	foreignBearer := apitestutil.InsertTestSession(t, apiDB, foreignUser, "bearer", "")
	response := apitestutil.RouteOwnerRead(handler, base, foreignBearer)
	if response.Code != http.StatusOK {
		t.Fatalf("foreign report status=%d", response.Code)
	}
	var foreign generated.ConsistencyReport
	if err := json.Unmarshal(response.Body.Bytes(), &foreign); err != nil {
		t.Fatal(err)
	}
	for _, bucket := range foreign.Buckets {
		if bucket.WorkoutCount != 0 {
			t.Fatal("foreign account read workout data")
		}
	}
	for _, path := range []string{base + "&groupBy=year", base + "&firstWeekday=tuesday", "/api/stats/consistency?startDate=2026-03-09&endDate=2026-03-07"} {
		if got := apitestutil.RouteOwnerRead(handler, path, bearer); got.Code != 400 {
			t.Fatalf("invalid selector status=%d", got.Code)
		}
	}
	if got := apitestutil.RouteOwnerRead(handler, "/api/stats/consistency?startDate=0001-01-08&endDate=9999-12-31&groupBy=week", bearer); got.Code != 422 {
		t.Fatalf("unbounded chart response status=%d", got.Code)
	}
	// Within a fenced rollback, two workouts share a local date across DST.
	readTx := apitestutil.IntegrationAccountTransaction(t, apiDB, account)
	defer readTx.Rollback(ctx)
	clock := time.Date(2026, 3, 8, 12, 0, 0, 0, time.UTC)
	from, _ := time.Parse(time.DateOnly, "2026-01-01")
	until, _ := time.Parse(time.DateOnly, "2026-12-31")
	through, err := statsapi.QueryConsistency(ctx, readTx, apicore.ResolvedRange{Start: from, End: until, Timezone: "UTC"}, generated.ConsistencyGroupingMonth, "monday", clock)
	if err != nil || len(through.Buckets) != 3 || through.Buckets[2].WorkoutCount != 2 || through.Buckets[2].Duration != "360.25" || through.Range.EndDate.Time != until {
		t.Fatalf("future month clipping=%#v err=%v", through, err)
	}
	throughWeek, err := statsapi.QueryConsistency(ctx, readTx, apicore.ResolvedRange{Start: from, End: until, Timezone: "UTC", AllTime: true}, generated.ConsistencyGroupingWeek, "monday", clock)
	if err != nil || throughWeek.Buckets[len(throughWeek.Buckets)-1].BucketStart.Format(time.DateOnly) != "2026-03-02" {
		t.Fatalf("future week clipping=%#v err=%v", throughWeek, err)
	}
	var total int64
	for _, bucket := range throughWeek.Buckets {
		total += bucket.WorkoutCount
	}
	if total != 2 {
		t.Fatalf("all time included future-dated workout: %d", total)
	}
	futureStart := clock.AddDate(0, 0, 1)
	future, err := statsapi.QueryConsistency(ctx, readTx, apicore.ResolvedRange{Start: futureStart, End: until, Timezone: "UTC"}, generated.ConsistencyGroupingWeek, "monday", clock)
	if err != nil || len(future.Buckets) != 0 {
		t.Fatalf("future-only result=%#v err=%v", future, err)
	}
	readTx.Rollback(ctx)

	tx, err := workerDB.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `SELECT set_config('app.account_id',$1,true)`, account.String()); err != nil {
		t.Fatal(err)
	}
	var source uuid.UUID
	if err := tx.QueryRow(ctx, `SELECT source_id FROM app.fence_ingest_job($1,'read-fixture',$2,$3)`, fixture.JobID, fixture.ChildLease, database.SupportedSchemaVersion).Scan(&source); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `UPDATE app.workouts SET local_start_date='2026-03-08' WHERE id=$1`, ids[2]); err != nil {
		t.Fatal(err)
	}
	start, _ := time.Parse(time.DateOnly, "2026-03-07")
	end, _ := time.Parse(time.DateOnly, "2026-03-09")
	dedup, err := statsapi.QueryConsistency(ctx, tx, apicore.ResolvedRange{Start: start, End: end, Timezone: "UTC"}, generated.ConsistencyGroupingMonth, "monday")
	if err != nil || dedup.Buckets[0].ActiveDays != 2 || dedup.Buckets[0].WorkoutCount != 3 {
		t.Fatalf("active day dedup=%#v err=%v", dedup, err)
	}
	dance, unused := uuid.New(), uuid.New()
	if _, err := tx.Exec(ctx, `INSERT INTO app.workout_types(id,account_id,type_key,provider_label) VALUES
		($1,$3,'cardio_dance','Cardio Dance'),($2,$3,'unused_type','Unused type')`, dance, unused, account); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `UPDATE app.workouts SET workout_type_id=$1 WHERE id=$2`, dance, ids[2]); err != nil {
		t.Fatal(err)
	}
	applicable, err := statsapi.QueryConsistency(ctx, tx, apicore.ResolvedRange{Start: start, End: end, Timezone: "UTC"}, generated.ConsistencyGroupingMonth, "monday")
	if err != nil || len(applicable.FilterOptions.Types) != 3 || len(applicable.FilterOptions.DistanceTypes) != 2 {
		t.Fatalf("only used, applicable types=%#v err=%v", applicable.FilterOptions, err)
	}
	if _, err := tx.Exec(ctx, `UPDATE app.workout_aggregates SET value=0,unit='km' WHERE workout_id=$1 AND metric='distance'`, ids[2]); err != nil {
		t.Fatal(err)
	}
	zeroDistance, err := statsapi.QueryConsistency(ctx, tx, apicore.ResolvedRange{Start: start, End: end, Timezone: "UTC"}, generated.ConsistencyGroupingMonth, "monday")
	if err != nil || len(zeroDistance.FilterOptions.DistanceTypes) != 3 {
		t.Fatalf("zero is a recorded distance: %#v err=%v", zeroDistance.FilterOptions, err)
	}
	if _, err := tx.Exec(ctx, `UPDATE app.workouts SET local_start_date=NULL WHERE id=$1`, ids[0]); err != nil {
		t.Fatal(err)
	}
	undated, err := statsapi.QueryConsistency(ctx, tx, apicore.ResolvedRange{Start: start, End: end, Timezone: "UTC", AllTime: true}, generated.ConsistencyGroupingMonth, "monday")
	if err != nil || undated.UndatedWorkoutCount != 1 || undated.Buckets[0].WorkoutCount != 2 {
		t.Fatalf("undated report=%#v err=%v", undated, err)
	}
}
