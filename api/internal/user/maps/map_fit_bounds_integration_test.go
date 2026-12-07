package maps_test

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"os"
	"strings"
	"testing"

	apiapp "github.com/erhhung/workouts-explorer/api"
	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestMapSelectionFitUsesDisplayedGeometryIntegration(t *testing.T) {
	url, apiURL, workerURL := os.Getenv("MIGRATION_DATABASE_URL"), os.Getenv("API_DATABASE_URL"), os.Getenv("WORKER_DATABASE_URL")
	if url == "" || apiURL == "" || workerURL == "" {
		t.Skip("owned route-fit fixture required")
	}
	if !strings.Contains(url, "workouts_admin_test_") {
		t.Fatal("refusing non-test fit fixture")
	}
	ctx := context.Background()
	connect := func(url string) *pgxpool.Pool {
		p, e := pgxpool.New(ctx, url)
		if e != nil {
			t.Fatal(e)
		}
		t.Cleanup(p.Close)
		return p
	}
	owner, apiDB, worker := connect(url), connect(apiURL), connect(workerURL)
	principal, account := apitestutil.InsertSourceTestUser(t, owner)
	fixture := apitestutil.InsertWorkoutReadFixtures(t, owner, worker, account)
	server := apitestutil.IntegrationServer(t, apiDB, &apitestutil.RecordingSender{})
	handler, err := apiapp.NewHandlerContext(ctx, server.Config, apiDB, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	bearer := apitestutil.InsertTestSession(t, apiDB, principal, "bearer", "")
	response := apitestutil.RouteMapRequest(handler, http.MethodPost, "/api/map-selections", `{"startDate":"2026-03-07","endDate":"2026-03-09"}`, bearer)
	if response.Code != http.StatusCreated {
		t.Fatal(response.Code, response.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodPost, "/api/map-selections", response)
	var selection generated.MapSelection
	if err = json.Unmarshal(response.Body.Bytes(), &selection); err != nil || len(selection.Workouts) != 2 {
		t.Fatal(err)
	}
	for _, workout := range selection.Workouts {
		box := workout.Bounds
		// Imported extrema are deliberately wider than the drawn fixture lines.
		if workout.Id == apicore.CompactUUID(fixture.Workouts[0]) && (box.MaximumLatitude > 39.901 || box.MaximumLongitude > -105.099) {
			t.Fatal("2D route fits undrawn observations", box)
		}
		if workout.Id == apicore.CompactUUID(fixture.Workouts[1]) && (box.MaximumLatitude > 40.001 || box.MaximumLongitude > -104.999) {
			t.Fatal("3D route fits undrawn observations", box)
		}
	}
	var storedNorth float64
	if err = owner.QueryRow(ctx, `SELECT maximum_latitude FROM app.workout_routes WHERE account_id=$1 AND workout_id=$2`, account, fixture.Workouts[1]).Scan(&storedNorth); err != nil || storedNorth != 40.1 {
		t.Fatal("fit correction modified imported metadata", storedNorth, err)
	}
	box, err := selection.Bounds.Get()
	if err != nil || box.MaximumLatitude > 40.001 {
		t.Fatal("aggregate fit still contains imported extrema", box, err)
	}
	t.Log("owner-scoped map selection uses visible 2D/3D bounds without changing raw observations/metadata")
}
