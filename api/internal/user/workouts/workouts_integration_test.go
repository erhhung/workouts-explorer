package workouts_test

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	apiapp "github.com/erhhung/workouts-explorer/api"
	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	workoutsapi "github.com/erhhung/workouts-explorer/api/internal/user/workouts"
	"github.com/erhhung/workouts-explorer/internal/database"
	"github.com/erhhung/workouts-explorer/internal/healthautoexport"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestWorkoutOwnerReadsIntegration(t *testing.T) {
	apiURL, migrationURL, workerURL := os.Getenv("API_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL"), os.Getenv("WORKER_DATABASE_URL")
	if apiURL == "" || migrationURL == "" || workerURL == "" {
		t.Skip("API_DATABASE_URL, MIGRATION_DATABASE_URL, and WORKER_DATABASE_URL are required")
	}
	ctx := context.Background()
	apiDB, err := pgxpool.New(ctx, apiURL)
	if err != nil {
		t.Fatal(err)
	}
	defer apiDB.Close()
	adminDB, err := pgxpool.New(ctx, migrationURL)
	if err != nil {
		t.Fatal(err)
	}
	defer adminDB.Close()
	workerDB, err := pgxpool.New(ctx, workerURL)
	if err != nil {
		t.Fatal(err)
	}
	defer workerDB.Close()

	principalID, accountID := apitestutil.InsertSourceTestUser(t, adminDB)
	fixture := apitestutil.InsertWorkoutReadFixtures(t, adminDB, workerDB, accountID)
	workouts := fixture.Workouts
	bearer := apitestutil.InsertTestSession(t, apiDB, principalID, "bearer", "")
	server := apitestutil.IntegrationServer(t, apiDB, &apitestutil.RecordingSender{})
	routerContext, cancel := context.WithCancel(ctx)
	defer cancel()
	handler, err := apiapp.NewHandlerContext(routerContext, server.Config, apiDB, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	types := apitestutil.RouteOwnerRead(handler, "/api/workout-types", bearer)
	if types.Code != http.StatusOK {
		t.Fatalf("types status=%d body=%s", types.Code, types.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodGet, "/api/workout-types", types)
	var typeList generated.WorkoutTypeList
	if err := json.Unmarshal(types.Body.Bytes(), &typeList); err != nil || len(typeList.Items) != 2 || typeList.Items[0].DisplayName != "Cycling" || typeList.Items[1].DisplayName != "Running" {
		t.Fatalf("types=%#v err=%v", typeList, err)
	}

	page := apitestutil.RouteOwnerRead(handler, "/api/workouts?startDate=2026-03-07&endDate=2026-03-09&tz=Not%2FAZone&page=1&pageSize=2&sort=distance:asc", bearer)
	if page.Code != http.StatusOK {
		t.Fatalf("workouts status=%d body=%s", page.Code, page.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodGet, "/api/workouts?startDate=2026-03-07&endDate=2026-03-09&tz=Not%2FAZone&page=1&pageSize=2&sort=distance:asc", page)
	var list generated.WorkoutList
	if err := json.Unmarshal(page.Body.Bytes(), &list); err != nil {
		t.Fatal(err)
	}
	if list.Range.Timezone != "UTC" || list.Pagination.TotalItems != 3 || list.Pagination.TotalPages != 2 || len(list.Items) != 2 || list.Items[0].Id != apicore.CompactUUID(workouts[1]) || list.Items[1].Id != apicore.CompactUUID(workouts[0]) {
		t.Fatalf("unexpected first page=%#v", list)
	}
	extentDuration, extentDurationErr := list.ColumnExtents.Duration.Get()
	extentDistance, extentDistanceErr := list.ColumnExtents.Distance.Get()
	extentPace, extentPaceErr := list.ColumnExtents.Pace.Get()
	extentCalories, extentCaloriesErr := list.ColumnExtents.Calories.Get()
	extentHeartRate, extentHeartRateErr := list.ColumnExtents.HeartRate.Get()
	extentElevationGain, extentElevationGainErr := list.ColumnExtents.ElevationGain.Get()
	if extentDurationErr != nil || extentDuration != "240.125" || extentDistanceErr != nil || extentDistance.Value != "5.5" ||
		extentPaceErr != nil || extentPace.Value != "0.72765151515151515152" || extentCaloriesErr != nil || extentCalories.Value != "300.25" ||
		extentHeartRateErr != nil || extentHeartRate.Value != "123.5" || extentElevationGainErr != nil || extentElevationGain.Value != "42.75" {
		t.Fatalf("column extents=%#v", list.ColumnExtents)
	}
	if list.FilterOptions.TotalItems != 3 || len(list.FilterOptions.Types) != 2 {
		t.Fatalf("unfiltered choices=%#v", list.FilterOptions)
	}
	for _, test := range []struct {
		name, filters string
		count         int64
		first         int
	}{
		{"weekday", `{"weekdays":[0]}`, 1, 1},
		{"no weekdays", `{"weekdays":[]}`, 0, 0},
		{"no types", `{"typeIds":[]}`, 0, 0},
		{"type", `{"typeIds":["` + apicore.CompactUUID(fixture.RunningID) + `"]}`, 2, 2},
		{"duration exclusive", `{"duration":{"operator":"gt","value":"240.125"}}`, 0, 0},
		{"duration inclusive", `{"duration":{"operator":"gte","value":"240.125"}}`, 2, 2},
		{"distance inclusive", `{"distance":{"operator":"lte","value":"3"}}`, 1, 1},
		{"distance exclusive", `{"distance":{"operator":"lt","value":"3"}}`, 0, 0},
		{"pace", `{"pace":{"operator":"lt","value":"0.7"}}`, 1, 1},
		{"calories", `{"calories":{"operator":"gte","value":"300.25"}}`, 1, 0},
		{"average heart rate", `{"heartRate":{"operator":"gte","value":"123.5"}}`, 1, 1},
		{"elevation gain", `{"elevationGain":{"operator":"lte","value":"42.75"}}`, 1, 1},
		{"all columns", `{"weekdays":[0],"typeIds":["` + list.FilterOptions.Types[0].Id + `"],"duration":{"operator":"gte","value":"120.125"},"distance":{"operator":"gte","value":"3"},"pace":{"operator":"lt","value":"0.7"},"calories":{"operator":"lte","value":"150.25"},"heartRate":{"operator":"gt","value":"123"},"elevationGain":{"operator":"gte","value":"42.75"}}`, 1, 1},
	} {
		t.Run("column filter "+test.name, func(t *testing.T) {
			requestPath := "/api/workouts?startDate=2026-03-07&endDate=2026-03-09&pageSize=1&sort=date:desc&filters=" + url.QueryEscape(test.filters)
			response := apitestutil.RouteOwnerRead(handler, requestPath, bearer)
			if response.Code != http.StatusOK {
				t.Fatalf("status=%d body=%s", response.Code, response.Body.String())
			}
			apitestutil.ValidateRecordedResponse(t, http.MethodGet, requestPath, response)
			var filtered generated.WorkoutList
			if err := json.Unmarshal(response.Body.Bytes(), &filtered); err != nil {
				t.Fatal(err)
			}
			if filtered.Pagination.TotalItems != test.count || filtered.Pagination.TotalPages != test.count ||
				filtered.FilterOptions.TotalItems != 3 || len(filtered.FilterOptions.Types) != 2 {
				t.Fatalf("filtered pagination/choices=%#v %#v", filtered.Pagination, filtered.FilterOptions)
			}
			if test.count > 0 && (len(filtered.Items) != 1 || filtered.Items[0].Id != apicore.CompactUUID(workouts[test.first])) {
				t.Fatalf("filter returned wrong workout: %#v", filtered.Items)
			}
			if test.count == 0 && len(filtered.Items) != 0 {
				t.Fatal("empty filter returned workouts")
			}
			maximum, _ := filtered.ColumnExtents.Distance.Get()
			if maximum.Value != "5.5" {
				t.Fatal("filter changed the unfiltered slider maximum")
			}
		})
	}
	displayTimezone, _ := list.Items[0].DisplayTimezone.Get()
	for _, unit := range []struct{ name, distance string }{{"s/km", "3"}, {"s/mi", "4.828032"}} {
		t.Run("exact pace boundary "+unit.name, func(t *testing.T) {
			tx, err := workerDB.Begin(ctx)
			if err != nil {
				t.Fatal(err)
			}
			defer tx.Rollback(ctx)
			if _, err := tx.Exec(ctx, `SELECT set_config('app.account_id',$1,true)`, accountID.String()); err != nil {
				t.Fatal(err)
			}
			var sourceID uuid.UUID
			if err := tx.QueryRow(ctx, `SELECT source_id FROM app.fence_ingest_job($1,'read-fixture',$2,$3)`, fixture.JobID, fixture.ChildLease, database.SupportedSchemaVersion).Scan(&sourceID); err != nil {
				t.Fatal(err)
			}
			if _, err := tx.Exec(ctx, `UPDATE app.workouts SET provider_duration=180 WHERE id=$1`, workouts[1]); err != nil {
				t.Fatal(err)
			}
			if _, err := tx.Exec(ctx, `UPDATE app.workout_aggregates SET value=$2::numeric WHERE workout_id=$1 AND metric='distance' AND unit='km'`, workouts[1], unit.distance); err != nil {
				t.Fatal(err)
			}
			for _, op := range []string{"gt", "gte", "lt", "lte"} {
				raw := `{"typeIds":["` + list.FilterOptions.Types[0].Id + `"],"pace":{"operator":"` + op + `","value":"60","unit":"` + unit.name + `"}}`
				filters, err := workoutsapi.ParseWorkoutFilters(&raw)
				if err != nil {
					t.Fatal(err)
				}
				count, err := workoutsapi.QueryFilteredWorkoutCount(ctx, tx, apicore.ResolvedRange{AllTime: true}, filters)
				want := int64(0)
				if op == "gte" || op == "lte" {
					want = 1
				}
				if err != nil || count != want {
					t.Fatalf("%s %s: count=%d want=%d err=%v", unit.name, op, count, want, err)
				}
			}
		})
	}
	if list.Items[0].Duration != "120.125" || list.Items[0].RoutePointCount != 2 || !list.Items[0].RouteAvailable || displayTimezone != "UTC-07:00" {
		t.Fatalf("exact/fallback/route fields=%#v", list.Items[0])
	}
	totalCalories, totalCaloriesErr := list.Items[0].Calories.Get()
	activeCalories, activeCaloriesErr := list.Items[0].ActiveCalories.Get()
	heartRateMaximum, heartRateMaximumErr := list.Items[0].MaximumHeartRate.Get()
	minimumElevation, minimumElevationErr := list.Items[0].MinimumElevation.Get()
	if totalCaloriesErr != nil || totalCalories.Value != "150.25" || activeCaloriesErr != nil || activeCalories.Value != "100.25" ||
		heartRateMaximumErr != nil || heartRateMaximum.Value != "180" || minimumElevationErr != nil || minimumElevation.Value != "1600.25" {
		t.Fatalf("workout detail metrics=%#v", list.Items[0])
	}
	pointsPath := "/api/workouts/" + strings.ToLower(workouts[1].String()) + "/route/points"
	pointsResponse := apitestutil.RouteOwnerRead(handler, pointsPath, bearer)
	if pointsResponse.Code != http.StatusOK {
		t.Fatalf("points status=%d body=%s", pointsResponse.Code, pointsResponse.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodGet, pointsPath, pointsResponse)
	if disposition := pointsResponse.Header().Get("Content-Disposition"); disposition != `attachment; filename="2026-03-08-cycling.json"` {
		t.Fatalf("points content disposition=%q", disposition)
	}
	if cache := pointsResponse.Header().Get("Cache-Control"); cache != "private, no-store" {
		t.Fatalf("points cache control=%q", cache)
	}
	var points generated.WorkoutPointsExport
	if err := json.Unmarshal(pointsResponse.Body.Bytes(), &points); err != nil {
		t.Fatal(err)
	}
	altitude, altitudeErr := points.Points[0].AltitudeMeters.Get()
	if points.SchemaVersion != generated.N2 || points.WorkoutId != apicore.CompactUUID(workouts[1]) || points.WorkoutType != "Cycling" || len(points.Points) != 2 ||
		points.Points[0].Sequence != 0 || points.Points[1].Sequence != 1 || !points.Points[0].RecordedAt.Equal(points.Points[1].RecordedAt) || altitudeErr != nil || altitude != 1600.25 || points.Points[1].AltitudeMeters.IsNull() {
		t.Fatalf("normalized points=%#v altitude=%v err=%v", points, altitude, altitudeErr)
	}
	geoPath := "/api/workouts/" + apicore.CompactUUID(workouts[1]) + "/route"
	geoResponse := apitestutil.RouteOwnerRead(handler, geoPath, bearer)
	if geoResponse.Code != http.StatusOK || geoResponse.Header().Get("Content-Type") != "application/geo+json" || geoResponse.Header().Get("Content-Disposition") != `attachment; filename="2026-03-08-cycling.geojson"` {
		t.Fatalf("GeoJSON status=%d headers=%v body=%s", geoResponse.Code, geoResponse.Header(), geoResponse.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodGet, geoPath, geoResponse)
	var geo generated.WorkoutGeoJSONFeature
	if err := json.Unmarshal(geoResponse.Body.Bytes(), &geo); err != nil {
		t.Fatal(err)
	}
	elevation, elevationErr := geo.Properties.ElevationSummary.Get()
	line, lineErr := geo.Geometry.AsGeoJSONLineString()
	if lineErr != nil || geo.Type != generated.WorkoutGeoJSONFeatureTypeFeature || line.Type != generated.LineString || len(line.Coordinates) != 2 || len(line.Coordinates[0]) != 3 ||
		line.Coordinates[0][0] != -105 || line.Coordinates[0][2] != 1600.25 || elevationErr != nil || elevation.GainMeters != 1 || geo.Properties.Bounds.MaximumLatitude != 40.0001 {
		t.Fatalf("3D GeoJSON=%#v elevation=%#v err=%v", geo, elevation, elevationErr)
	}
	twoDimensional := apitestutil.RouteOwnerRead(handler, "/api/workouts/"+apicore.CompactUUID(workouts[0])+"/route", bearer)
	var twoDimensionalGeo generated.WorkoutGeoJSONFeature
	decodeErr := json.Unmarshal(twoDimensional.Body.Bytes(), &twoDimensionalGeo)
	twoLine, twoErr := twoDimensionalGeo.Geometry.AsGeoJSONLineString()
	if decodeErr != nil || twoErr != nil || twoDimensional.Code != http.StatusOK || len(twoLine.Coordinates) != 2 || len(twoLine.Coordinates[0]) != 2 || !twoDimensionalGeo.Properties.ElevationSummary.IsNull() {
		t.Fatalf("2D GeoJSON status=%d feature=%#v err=%v", twoDimensional.Code, twoDimensionalGeo, err)
	}
	noRoute := apitestutil.RouteOwnerRead(handler, "/api/workouts/"+apicore.CompactUUID(workouts[2])+"/route/points", bearer)
	if noRoute.Code != http.StatusConflict {
		t.Fatalf("route-less export status=%d body=%s", noRoute.Code, noRoute.Body.String())
	}
	provenancePath := "/api/workouts/" + strings.ToLower(workouts[1].String()) + "/provenance"
	provenanceResponse := apitestutil.RouteOwnerRead(handler, provenancePath, bearer)
	if provenanceResponse.Code != http.StatusOK {
		t.Fatalf("provenance status=%d body=%s", provenanceResponse.Code, provenanceResponse.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodGet, provenancePath, provenanceResponse)
	var provenance generated.WorkoutProvenance
	if err := json.Unmarshal(provenanceResponse.Body.Bytes(), &provenance); err != nil {
		t.Fatal(err)
	}
	if provenance.WorkoutId != apicore.CompactUUID(workouts[1]) || len(provenance.Items) != 3 ||
		provenance.Items[0].Kind != generated.Created || provenance.Items[1].Kind != generated.Updated || provenance.Items[2].Kind != generated.MatchedUnchanged {
		t.Fatalf("provenance chronology=%#v", provenance)
	}
	if provenance.Items[0].SourceName != "Archived NFS" || provenance.Items[0].SourceType != "health-auto-export-local" || provenance.Items[0].SourceFile != "fixture.json" || len(provenance.Items[1].Warnings) != 1 || provenance.Items[1].Warnings[0].RoutePoint == nil || *provenance.Items[1].Warnings[0].RoutePoint != 0 {
		t.Fatalf("provenance context=%#v", provenance.Items)
	}
	if malformed := apitestutil.RouteOwnerRead(handler, "/api/workouts/not-a-uuid/provenance", bearer); malformed.Code != http.StatusBadRequest {
		t.Fatalf("malformed workout ID status=%d body=%s", malformed.Code, malformed.Body.String())
	}

	nulls := apitestutil.RouteOwnerRead(handler, "/api/workouts?startDate=2026-03-07&endDate=2026-03-09&page=2&pageSize=2&sort=distance:asc", bearer)
	var nullPage generated.WorkoutList
	if err := json.Unmarshal(nulls.Body.Bytes(), &nullPage); err != nil || len(nullPage.Items) != 1 || nullPage.Items[0].Id != apicore.CompactUUID(workouts[2]) || !nullPage.Items[0].Distance.IsNull() {
		t.Fatalf("null-last page=%#v err=%v", nullPage, err)
	}
	if !nullPage.Items[0].Pace.IsNull() || !nullPage.Items[0].Calories.IsNull() || !nullPage.Items[0].ActiveCalories.IsNull() || !nullPage.Items[0].HeartRate.IsNull() || !nullPage.Items[0].MaximumHeartRate.IsNull() || !nullPage.Items[0].ElevationGain.IsNull() || !nullPage.Items[0].DisplayTimezone.IsNull() {
		t.Fatalf("suspicious units or unknown timezone were exposed: %#v", nullPage.Items[0])
	}
	canonical := apitestutil.RouteOwnerRead(handler, "/api/workouts?startDate=2026-03-07&endDate=2026-03-09&pageSize=3&sort=pace:asc", bearer)
	var canonicalList generated.WorkoutList
	if err := json.Unmarshal(canonical.Body.Bytes(), &canonicalList); err != nil || len(canonicalList.Items) != 3 {
		t.Fatalf("canonical metric list=%#v err=%v", canonicalList, err)
	}
	pace, paceErr := canonicalList.Items[0].Pace.Get()
	if paceErr != nil || pace.Unit != "min/km" || pace.Value != "0.66736111111111111111" || canonicalList.Items[0].Id != apicore.CompactUUID(workouts[1]) {
		t.Fatalf("canonical pace was not safely derived or sorted: %#v", canonicalList.Items)
	}

	tie := apitestutil.RouteOwnerRead(handler, "/api/workouts?startDate=2026-03-07&endDate=2026-03-09&pageSize=3&sort=duration:desc", bearer)
	var tieList generated.WorkoutList
	if err := json.Unmarshal(tie.Body.Bytes(), &tieList); err != nil || len(tieList.Items) != 3 {
		t.Fatalf("tie list=%#v err=%v", tieList, err)
	}
	if tieList.Items[0].Duration == tieList.Items[1].Duration && tieList.Items[0].StartedAt.Before(tieList.Items[1].StartedAt) {
		t.Fatal("equal sort values did not use descending workout date as the secondary order")
	}

	tooLarge := apitestutil.RouteOwnerRead(handler, "/api/workouts?dateRangeEnum=this-month&pageSize=101", bearer)
	if tooLarge.Code != http.StatusBadRequest {
		t.Fatalf("page max status=%d body=%s", tooLarge.Code, tooLarge.Body.String())
	}
	prefTx := apitestutil.IntegrationAccountTransaction(t, adminDB, accountID)
	defer prefTx.Rollback(ctx)
	if _, err := prefTx.Exec(ctx, `UPDATE app.preferences SET page_size=250 WHERE account_id=$1`, accountID); err != nil {
		t.Fatal(err)
	}
	if err := prefTx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	clamped := apitestutil.RouteOwnerRead(handler, "/api/workouts?startDate=2026-03-07&endDate=2026-03-09", bearer)
	var clampedList generated.WorkoutList
	if err := json.Unmarshal(clamped.Body.Bytes(), &clampedList); err != nil || clampedList.Pagination.PageSize != 100 {
		t.Fatalf("default page size was not server-bounded: %#v err=%v", clampedList.Pagination, err)
	}

	summary := apitestutil.RouteOwnerRead(handler, "/api/summary?startDate=2026-03-07&endDate=2026-03-09", bearer)
	if summary.Code != http.StatusOK {
		t.Fatalf("summary status=%d body=%s", summary.Code, summary.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodGet, "/api/summary?startDate=2026-03-07&endDate=2026-03-09", summary)
	var aggregate generated.WorkoutSummary
	if err := json.Unmarshal(summary.Body.Bytes(), &aggregate); err != nil {
		t.Fatal(err)
	}
	distance, _ := aggregate.Totals.Distance.Get()
	energy, _ := aggregate.Totals.Energy.Get()
	routedDistance, _ := aggregate.Totals.RoutedDistance.Get()
	if aggregate.Totals.Count != 3 || aggregate.Totals.DistanceCount != 2 || aggregate.Totals.Duration != "600.375" || distance.Value != "8.5" || energy.Value != "450.5" || aggregate.Totals.RouteCount != 2 || routedDistance.Value != "8.5" || len(aggregate.ByType) != 2 {
		t.Fatalf("summary=%#v", aggregate)
	}
	runningDistance, _ := aggregate.ByType[1].Totals.Distance.Get()
	runningEnergy, _ := aggregate.ByType[1].Totals.Energy.Get()
	if aggregate.ByType[1].Type.DisplayName != "Running" || aggregate.ByType[1].Totals.Count != 2 || aggregate.ByType[1].Totals.DistanceCount != 1 || runningDistance.Value != "5.5" || runningEnergy.Value != "300.25" || aggregate.ByType[1].Totals.RouteCount != 1 {
		t.Fatalf("mixed-unit type totals included suspicious values: %#v", aggregate.ByType[1])
	}
	unknownSummary := apitestutil.RouteOwnerRead(handler, "/api/summary?startDate=2026-03-09&endDate=2026-03-09", bearer)
	var unknownAggregate generated.WorkoutSummary
	if err := json.Unmarshal(unknownSummary.Body.Bytes(), &unknownAggregate); err != nil || unknownAggregate.Totals.Count != 1 || unknownAggregate.Totals.DistanceCount != 0 || unknownAggregate.Totals.Duration != "240.125" || !unknownAggregate.Totals.Distance.IsNull() || !unknownAggregate.Totals.Energy.IsNull() || unknownAggregate.Totals.RouteCount != 0 || !unknownAggregate.Totals.RoutedDistance.IsNull() || len(unknownAggregate.ByType) != 1 || unknownAggregate.ByType[0].Totals.DistanceCount != 0 || !unknownAggregate.ByType[0].Totals.Distance.IsNull() || !unknownAggregate.ByType[0].Totals.Energy.IsNull() {
		t.Fatalf("suspicious-only summary did not remain unavailable: %#v err=%v", unknownAggregate, err)
	}

	t.Run("measured distance independent of GPS and tenant", func(t *testing.T) {
		_, otherAccount := apitestutil.InsertSourceTestUser(t, adminDB)
		otherFixture := apitestutil.InsertWorkoutReadFixtures(t, adminDB, workerDB, otherAccount)
		type measurement struct {
			label, value, unit, day string
			routed                  bool
		}
		measurements := []measurement{
			{"IndoorRun", "4", "km", "2026-04-01", false},
			{"IndoorRun", "8", "km", "2026-04-01", false},
			{"IndoorRun", "", "", "2026-04-01", true},
			{"IndoorWalk", "0", "km", "2026-04-02", false},
			{"Snowboard", "2.1234567890123456789", "km", "2026-04-01", false},
			{"Snowboard", "3.00000000000000000001", "km", "2026-04-01", false},
			{"Novel Provider Rowing", "1.1", "km", "2026-04-01", false},
			{"No Distance", "", "", "2026-04-03", false},
			{"No Distance", "999", "mi", "2026-04-03", false},
		}
		for _, owner := range []struct {
			account      uuid.UUID
			fixture      apitestutil.WorkoutReadFixture
			measurements []measurement
		}{
			{accountID, fixture, measurements},
			{otherAccount, otherFixture, []measurement{{"IndoorRun", "999999", "km", "2026-04-01", false}}},
		} {
			tx := apitestutil.IntegrationAccountTransaction(t, workerDB, owner.account)
			defer tx.Rollback(ctx)
			var sourceID uuid.UUID
			if err := tx.QueryRow(ctx, `SELECT source_id FROM app.fence_ingest_job($1,'read-fixture',$2,$3)`, owner.fixture.JobID, owner.fixture.ChildLease, database.SupportedSchemaVersion).Scan(&sourceID); err != nil {
				t.Fatal(err)
			}
			types := map[string]uuid.UUID{}
			for _, m := range owner.measurements {
				typeID, exists := types[m.label]
				if !exists {
					typeID = uuid.Must(uuid.NewV7())
					types[m.label] = typeID
					if _, err := tx.Exec(ctx, `INSERT INTO app.workout_types(id,account_id,type_key,provider_label) VALUES($1,$2,$3,$4)`, typeID, owner.account, healthautoexport.NormalizedTypeKey(m.label), m.label); err != nil {
						t.Fatal(err)
					}
				}
				id := uuid.Must(uuid.NewV7())
				day, err := time.Parse(time.DateOnly, m.day)
				if err != nil {
					t.Fatal(err)
				}
				if _, err := tx.Exec(ctx, `INSERT INTO app.workouts(id,account_id,source_id,source_file_id,workout_type_id,provider_id,content_sha256,provider_label,started_at,ended_at,local_start_date,provider_duration)
					VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,$10,0)`, id, owner.account, sourceID, owner.fixture.FileID, typeID, id.String(), owner.fixture.Hash[:], m.label, day, day); err != nil {
					t.Fatal(err)
				}
				if m.value != "" {
					if _, err := tx.Exec(ctx, `INSERT INTO app.workout_aggregates(account_id,workout_id,metric,value,unit,origin) VALUES($1,$2,'distance',$3::numeric,$4,'provider-direct')`, owner.account, id, m.value, m.unit); err != nil {
						t.Fatal(err)
					}
				}
				if m.routed {
					if _, err := tx.Exec(ctx, `INSERT INTO app.workout_route_points(account_id,workout_id,sequence,recorded_at,longitude,latitude)
						VALUES($1,$2,0,$3,-105,40),($1,$2,1,$3,-104.9,40.1)`, owner.account, id, day); err != nil {
						t.Fatal(err)
					}
					var replaced bool
					if err := tx.QueryRow(ctx, `SELECT app.replace_workout_route_summary($1,2,-105,40,-104.9,40.1,NULL,NULL,NULL,false)`, id).Scan(&replaced); err != nil || !replaced {
						t.Fatalf("routed fixture replaced=%v err=%v", replaced, err)
					}
				}
			}
			if err := tx.Commit(ctx); err != nil {
				t.Fatal(err)
			}
		}
		roleTx := apitestutil.IntegrationAccountTransaction(t, apiDB, accountID)
		defer roleTx.Rollback(ctx)
		var superuser, bypassRLS bool
		if err := roleTx.QueryRow(ctx, `SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user`).Scan(&superuser, &bypassRLS); err != nil || superuser || bypassRLS {
			t.Fatalf("owner read must use an actual RLS role: superuser=%v bypass=%v err=%v", superuser, bypassRLS, err)
		}
		for _, test := range []struct {
			start, end, distance    string
			count, measured, routed int64
		}{
			{"2026-04-01", "2026-04-03", "18.22345678901234567891", 9, 6, 1},
			{"2026-04-02", "2026-04-02", "0", 1, 1, 0},
			{"2026-04-03", "2026-04-03", "", 2, 0, 0},
		} {
			path := "/api/summary?startDate=" + test.start + "&endDate=" + test.end
			response := apitestutil.RouteOwnerRead(handler, path, bearer)
			if response.Code != http.StatusOK {
				t.Fatalf("summary status=%d body=%s", response.Code, response.Body.String())
			}
			apitestutil.ValidateRecordedResponse(t, http.MethodGet, path, response)
			var summary generated.WorkoutSummary
			if err := json.Unmarshal(response.Body.Bytes(), &summary); err != nil {
				t.Fatal(err)
			}
			if summary.Totals.Count != test.count || summary.Totals.DistanceCount != test.measured || summary.Totals.RouteCount != test.routed || summary.Totals.Duration != "0" || !summary.Totals.RoutedDistance.IsNull() || !summary.Totals.Energy.IsNull() {
				t.Fatalf("measured totals=%+v", summary.Totals)
			}
			if test.distance == "" {
				if !summary.Totals.Distance.IsNull() {
					t.Fatal("nonempty unmeasured total must remain null")
				}
			} else if metric, err := summary.Totals.Distance.Get(); err != nil || metric.Value != test.distance || metric.Unit != "km" {
				t.Fatalf("exact distance=%+v err=%v", metric, err)
			}
			var measured int64
			for _, item := range summary.ByType {
				measured += item.Totals.DistanceCount
				want := map[string]struct {
					count, measured, routed int64
					distance                string
				}{
					"Indoor Run":            {3, 2, 1, "12"},
					"Indoor Walk":           {1, 1, 0, "0"},
					"Snowboard":             {2, 2, 0, "5.12345678901234567891"},
					"Novel Provider Rowing": {1, 1, 0, "1.1"},
					"No Distance":           {2, 0, 0, ""},
				}[item.Type.DisplayName]
				if item.Totals.Count != want.count || item.Totals.DistanceCount != want.measured || item.Totals.RouteCount != want.routed || !item.Totals.RoutedDistance.IsNull() {
					t.Fatalf("per-type measurement denominator=%+v", item)
				}
				if want.distance == "" {
					if !item.Totals.Distance.IsNull() {
						t.Fatal("unmeasured type must remain null")
					}
				} else if metric, err := item.Totals.Distance.Get(); err != nil || metric.Value != want.distance || metric.Unit != "km" {
					t.Fatalf("per-type exact distance=%+v err=%v", metric, err)
				}
			}
			if measured != test.measured {
				t.Fatalf("per-type measured count=%d want=%d", measured, test.measured)
			}
		}
	})

	snapshot, err := server.AccountTransactionWithOptions(ctx, accountID, pgx.TxOptions{IsoLevel: pgx.RepeatableRead})
	if err != nil {
		t.Fatal(err)
	}
	defer snapshot.Rollback(ctx)
	var snapshotCount int64
	if err := snapshot.QueryRow(ctx, `SELECT count(*) FROM app.workouts WHERE local_start_date BETWEEN '2026-03-07' AND '2026-03-09'`).Scan(&snapshotCount); err != nil {
		t.Fatal(err)
	}
	apitestutil.InsertConcurrentWorkout(t, workerDB, accountID, fixture)
	snapshotItems, err := workoutsapi.QueryWorkouts(ctx, snapshot, apicore.ResolvedRange{Start: apicore.DateOnly(time.Date(2026, 3, 7, 0, 0, 0, 0, time.UTC)), End: apicore.DateOnly(time.Date(2026, 3, 9, 0, 0, 0, 0, time.UTC))}, 1, 100, []workoutsapi.WorkoutSort{{"date", "desc"}})
	if err != nil || snapshotCount != 3 || len(snapshotItems) != 3 {
		t.Fatalf("repeatable-read count/page diverged: count=%d items=%d err=%v", snapshotCount, len(snapshotItems), err)
	}
	if err := snapshot.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	fresh := apitestutil.RouteOwnerRead(handler, "/api/workouts?startDate=2026-03-07&endDate=2026-03-09", bearer)
	var freshList generated.WorkoutList
	if err := json.Unmarshal(fresh.Body.Bytes(), &freshList); err != nil || freshList.Pagination.TotalItems != 4 || len(freshList.Items) != 4 {
		t.Fatalf("concurrent insert was not visible to a fresh request: %#v err=%v", freshList.Pagination, err)
	}

	foreignPrincipal, _ := apitestutil.InsertSourceTestUser(t, adminDB)
	foreignBearer := apitestutil.InsertTestSession(t, apiDB, foreignPrincipal, "bearer", "")
	foreignProvenance := apitestutil.RouteOwnerRead(handler, "/api/workouts/"+apicore.CompactUUID(workouts[1])+"/provenance", foreignBearer)
	if foreignProvenance.Code != http.StatusNotFound {
		t.Fatalf("foreign provenance status=%d body=%s", foreignProvenance.Code, foreignProvenance.Body.String())
	}
	foreignPoints := apitestutil.RouteOwnerRead(handler, "/api/workouts/"+apicore.CompactUUID(workouts[1])+"/route/points", foreignBearer)
	if foreignPoints.Code != http.StatusNotFound {
		t.Fatalf("foreign points status=%d body=%s", foreignPoints.Code, foreignPoints.Body.String())
	}
	foreignGeoJSON := apitestutil.RouteOwnerRead(handler, "/api/workouts/"+apicore.CompactUUID(workouts[1])+"/route", foreignBearer)
	if foreignGeoJSON.Code != http.StatusNotFound {
		t.Fatalf("foreign GeoJSON status=%d body=%s", foreignGeoJSON.Code, foreignGeoJSON.Body.String())
	}
	isolated := apitestutil.RouteOwnerRead(handler, "/api/workouts?startDate=2026-03-07&endDate=2026-03-09", foreignBearer)
	var isolatedList generated.WorkoutList
	if err := json.Unmarshal(isolated.Body.Bytes(), &isolatedList); err != nil || isolatedList.Pagination.TotalItems != 0 || len(isolatedList.Items) != 0 {
		t.Fatalf("account isolation=%#v err=%v", isolatedList, err)
	}
	empty := apitestutil.RouteOwnerRead(handler, "/api/summary?startDate=1999-01-01&endDate=1999-01-01", bearer)
	var emptySummary generated.WorkoutSummary
	if err := json.Unmarshal(empty.Body.Bytes(), &emptySummary); err != nil {
		t.Fatal(err)
	}
	emptyDistance, _ := emptySummary.Totals.Distance.Get()
	emptyEnergy, _ := emptySummary.Totals.Energy.Get()
	if emptySummary.Totals.Count != 0 || emptySummary.Totals.DistanceCount != 0 || emptySummary.Totals.Duration != "0" || emptyDistance.Value != "0" || emptyEnergy.Value != "0" || len(emptySummary.ByType) != 0 {
		t.Fatalf("empty summary=%#v", emptySummary)
	}
	foreignDelete := apitestutil.RouteWorkoutDelete(handler, workouts[1], foreignBearer)
	if foreignDelete.Code != http.StatusNotFound {
		t.Fatalf("foreign delete status=%d body=%s", foreignDelete.Code, foreignDelete.Body.String())
	}
	deleted := apitestutil.RouteWorkoutDelete(handler, workouts[1], bearer)
	if deleted.Code != http.StatusAccepted || deleted.Header().Get("Location") == "" {
		t.Fatalf("delete status=%d headers=%v body=%s", deleted.Code, deleted.Header(), deleted.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodDelete, "/api/workouts/"+apicore.CompactUUID(workouts[1]), deleted)
	var accepted generated.WorkoutDeletionAccepted
	if err := json.Unmarshal(deleted.Body.Bytes(), &accepted); err != nil || accepted.Reused || accepted.TargetCount != 1 || accepted.Status != "queued" {
		t.Fatalf("deletion accepted=%#v err=%v", accepted, err)
	}
	hidden := apitestutil.RouteOwnerRead(handler, "/api/workouts?startDate=2026-03-07&endDate=2026-03-09", bearer)
	var hiddenList generated.WorkoutList
	if err := json.Unmarshal(hidden.Body.Bytes(), &hiddenList); err != nil || hiddenList.Pagination.TotalItems != 3 {
		t.Fatalf("logically hidden list=%#v err=%v", hiddenList.Pagination, err)
	}
	if hiddenProvenance := apitestutil.RouteOwnerRead(handler, "/api/workouts/"+apicore.CompactUUID(workouts[1])+"/provenance", bearer); hiddenProvenance.Code != http.StatusNotFound {
		t.Fatalf("hidden provenance status=%d body=%s", hiddenProvenance.Code, hiddenProvenance.Body.String())
	}
	reusedDelete := apitestutil.RouteWorkoutDelete(handler, workouts[1], bearer)
	var reused generated.WorkoutDeletionAccepted
	if err := json.Unmarshal(reusedDelete.Body.Bytes(), &reused); err != nil || reusedDelete.Code != http.StatusAccepted || !reused.Reused || reused.JobId != accepted.JobId {
		t.Fatalf("reused deletion status=%d value=%#v err=%v", reusedDelete.Code, reused, err)
	}
	job := apitestutil.RouteOwnerRead(handler, "/api/jobs/"+accepted.JobId, bearer)
	if job.Code != http.StatusOK {
		t.Fatalf("deletion job status=%d body=%s", job.Code, job.Body.String())
	}
	listedJobs := apitestutil.RouteOwnerRead(handler, "/api/jobs?page=1&pageSize=100&operation=workout-deletion", bearer)
	var jobList generated.JobList
	if err := json.Unmarshal(listedJobs.Body.Bytes(), &jobList); err != nil {
		t.Fatal(err)
	}
	listedDeletion := false
	for _, item := range jobList.Items {
		if item.Id == accepted.JobId && item.Operation != nil && *item.Operation == generated.JobSummaryOperationWorkoutDeletion {
			listedDeletion = true
		}
	}
	if listedJobs.Code != http.StatusOK || !listedDeletion {
		t.Fatalf("deletion job is missing from history: status=%d list=%#v", listedJobs.Code, jobList)
	}
	rangeDelete := apitestutil.RouteWorkoutRangeDelete(handler, "2026-03-07", "2026-03-09", bearer)
	var rangeAccepted generated.WorkoutDeletionAccepted
	if err := json.Unmarshal(rangeDelete.Body.Bytes(), &rangeAccepted); err != nil || rangeDelete.Code != http.StatusAccepted || rangeAccepted.TargetCount != 3 || rangeAccepted.Reused {
		t.Fatalf("range deletion status=%d accepted=%#v err=%v", rangeDelete.Code, rangeAccepted, err)
	}
	afterRange := apitestutil.RouteOwnerRead(handler, "/api/workouts?startDate=2026-03-07&endDate=2026-03-09", bearer)
	var afterRangeList generated.WorkoutList
	if err := json.Unmarshal(afterRange.Body.Bytes(), &afterRangeList); err != nil || afterRangeList.Pagination.TotalItems != 0 {
		t.Fatalf("range deletion visibility=%#v err=%v", afterRangeList.Pagination, err)
	}
	reusedRange := apitestutil.RouteWorkoutRangeDelete(handler, "2026-03-07", "2026-03-09", bearer)
	var reusedRangeAccepted generated.WorkoutDeletionAccepted
	if err := json.Unmarshal(reusedRange.Body.Bytes(), &reusedRangeAccepted); err != nil || reusedRange.Code != http.StatusAccepted || !reusedRangeAccepted.Reused || reusedRangeAccepted.JobId != rangeAccepted.JobId || reusedRangeAccepted.TargetCount != 3 {
		t.Fatalf("reused range deletion status=%d accepted=%#v err=%v", reusedRange.Code, reusedRangeAccepted, err)
	}
}
