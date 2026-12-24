package maps_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	apiapp "github.com/erhhung/workouts-explorer/api"
	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	mapsapi "github.com/erhhung/workouts-explorer/api/internal/user/maps"
	"github.com/erhhung/workouts-explorer/internal/config"
	"github.com/erhhung/workouts-explorer/internal/coverage"
	"github.com/erhhung/workouts-explorer/internal/coverage/readerplacement"
	"github.com/erhhung/workouts-explorer/internal/coverage/routepipeline"
	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/google/uuid"
	"go.opentelemetry.io/otel"
	sdkmetric "go.opentelemetry.io/otel/sdk/metric"
	"go.opentelemetry.io/otel/sdk/metric/metricdata"
	semconv "go.opentelemetry.io/otel/semconv/v1.39.0"
)

func TestCoverageDiagnosticServiceDisabledSkipsPool(t *testing.T) {
	service, err := apicore.NewCoverageDiagnosticService(context.Background(), config.CoverageDiagnostics{OSMDatabaseURL: "invalid"})
	if err != nil || service.Enabled || service.Reader != nil || service.Begin != nil || service.Gate != nil {
		t.Fatalf("disabled diagnostics initialized a pool: service=%+v err=%v", service, err)
	}
}

func TestCoverageDiagnosticServicePreservesWhatIfRules(t *testing.T) {
	service, err := apicore.NewCoverageDiagnosticService(context.Background(), config.CoverageDiagnostics{
		MinimumTraversalMeters: 19, MotorLaneWidthMeters: 4, BicycleLaneWidthMeters: 2,
		ParkingLaneWidthMeters: 3, SidewalkSetbackMeters: 7, DirectionalDriftMeters: 9, DeadEndEndpointAllowanceMeters: 13,
	})
	want := coverage.RoadGeometryRules{MotorLaneWidthMeters: 4, BicycleLaneWidthMeters: 2,
		ParkingLaneWidthMeters: 3, SidewalkSetbackMeters: 7, DirectionalDriftMeters: 9, DeadEndEndpointAllowanceMeters: 13}
	if err != nil || service.MinimumTraversalMeters != 19 || service.RoadGeometry != want || service.RoadGeometry == coverage.DefaultRoadGeometryRules() {
		t.Fatalf("what-if configuration changed: service=%+v err=%v", service, err)
	}
}

func TestCoverageDiagnosticPoolErrorOmitsCredentials(t *testing.T) {
	const secret = "private-diagnostic-password"
	_, err := apicore.NewCoverageDiagnosticService(context.Background(), config.CoverageDiagnostics{
		Enabled: true, Concurrency: 2, OSMDatabaseURL: "postgresql://user:" + secret + "@%zz",
	})
	if err == nil || strings.Contains(err.Error(), secret) {
		t.Fatalf("invalid diagnostic configuration returned unsafe error: %v", err)
	}
}

func TestCoverageDiagnosticPoolExportsSafeNameAndConcurrencyLimit(t *testing.T) {
	reader := sdkmetric.NewManualReader()
	provider := sdkmetric.NewMeterProvider(sdkmetric.WithReader(reader))
	previous := otel.GetMeterProvider()
	otel.SetMeterProvider(provider)
	defer func() {
		otel.SetMeterProvider(previous)
		_ = provider.Shutdown(context.Background())
	}()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	service, err := apicore.NewCoverageDiagnosticService(ctx, config.CoverageDiagnostics{
		Enabled: true, Concurrency: 2,
		OSMDatabaseURL: "postgresql://user:private-password@private-host.invalid/private-database?pool_max_conns=7&application_name=private-app",
	})
	if err != nil {
		t.Fatal(err)
	}
	if !service.Enabled || service.Reader == nil || service.Begin != nil || cap(service.Gate) != 2 {
		t.Fatalf("unexpected enabled service: %+v", service)
	}
	var metrics metricdata.ResourceMetrics
	if err := reader.Collect(context.Background(), &metrics); err != nil {
		t.Fatal(err)
	}
	for _, forbidden := range []string{"private-password", "private-host", "private-database", "private-app"} {
		if strings.Contains(fmt.Sprint(metrics), forbidden) {
			t.Fatalf("diagnostic pool metrics expose %q", forbidden)
		}
	}
	for _, scope := range metrics.ScopeMetrics {
		for _, instrument := range scope.Metrics {
			if instrument.Name != "pgxpool.max_connections" {
				continue
			}
			gauge, ok := instrument.Data.(metricdata.Gauge[int64])
			if !ok || len(gauge.DataPoints) != 1 || gauge.DataPoints[0].Value != 2 {
				t.Fatalf("unexpected pool maximum: %+v", instrument)
			}
			name, ok := gauge.DataPoints[0].Attributes.Value(semconv.DBClientConnectionPoolNameKey)
			if !ok || name.AsString() != "workouts-api-coverage-diagnostics" {
				t.Fatalf("unexpected pool name: %v", name)
			}
			return
		}
	}
	t.Fatal("diagnostic pool maximum was not exported")
}

func TestDisabledCoverageDiagnosticsReturnsNotFoundWithoutOSM(t *testing.T) {
	called := false
	server := apiapp.NewServer(&apicore.Server{Diagnostics: &apicore.CoverageDiagnosticService{Begin: func(context.Context) (apicore.CoverageDiagnosticSnapshot, error) {
		called = true
		return nil, nil
	}}})
	request := httptest.NewRequest(http.MethodPost, "/api/workouts/00000000000000000000000000000000/coverage-diagnostic-runs", strings.NewReader(`{}`))
	response := httptest.NewRecorder()
	server.CreateCoverageDiagnosticRun(response, request, generated.WorkoutID("00000000000000000000000000000000"), generated.CreateCoverageDiagnosticRunParams{})
	if response.Code != http.StatusNotFound || called {
		t.Fatalf("status=%d osm_called=%t", response.Code, called)
	}
}

func TestDiagnosticMovementMode(t *testing.T) {
	for input, want := range map[string]string{"Outdoor Cycling": "bicycle", "Trail Running": "foot", "Other": "shared-public"} {
		if got := string(mapsapi.DiagnosticMovementMode("", input)); got != want {
			t.Errorf("mode(%q)=%q want %q", input, got, want)
		}
	}
}

func TestDiagnosticResponseReportsCurrentPathPolicy(t *testing.T) {
	response := mapsapi.DiagnosticResponse(mapsapi.DiagnosticResult{UnavailableRegions: []osm.MatcherUnavailableRegion{{RegionID: "geofabrik:new-york", DisplayName: "New York"}}})
	if response.PathPolicyVersion != generated.CoveragePathPolicyExperimentalV83 {
		t.Fatalf("path policy version=%q", response.PathPolicyVersion)
	}
	if response.Generations == nil {
		t.Fatal("no-evidence diagnostic must return an empty generation array, not null")
	}
	if len(response.UnavailableRegions) != 1 || response.UnavailableRegions[0].RegionId != "geofabrik:new-york" || response.UnavailableRegions[0].DisplayName != "New York" {
		t.Fatalf("unavailable regions=%+v", response.UnavailableRegions)
	}
}

func TestValidDiagnosticClipRejectsDegenerateGeometry(t *testing.T) {
	valid := osm.MatcherClippedPortion{LengthMeters: 4, GeoJSON: []byte(`{"type":"LineString","coordinates":[[-122,37],[-122.0001,37.0001]]}`)}
	if !mapsapi.ValidDiagnosticClip(valid) {
		t.Fatal("valid line rejected")
	}
	for _, clip := range []osm.MatcherClippedPortion{
		{LengthMeters: 0, GeoJSON: valid.GeoJSON},
		{LengthMeters: 4, GeoJSON: []byte(`{"type":"LineString","coordinates":[[-122,37],[-122,37]]}`)},
		{LengthMeters: 4, GeoJSON: []byte(`{"type":"Point","coordinates":[-122,37]}`)},
	} {
		if mapsapi.ValidDiagnosticClip(clip) {
			t.Fatalf("degenerate clip accepted: %+v", clip)
		}
	}
}

func TestDiagnosticSnapshotCleanupRequiresPhysicalConfirmation(t *testing.T) {
	failure := errors.New("fixture evaluation failure")
	for _, evaluated := range []bool{false, true} {
		for _, physicalClosed := range []bool{false, true} {
			for _, closeFailed := range []bool{false, true} {
				t.Run(fmt.Sprintf("evaluated_%t/physical_closed_%t/close_failed_%t", evaluated, physicalClosed, closeFailed), func(t *testing.T) {
					closed := false
					snapshot := &apitestutil.DiagnosticPhysicalSnapshotFixture{
						DiagnosticSnapshotFixture: &apitestutil.DiagnosticSnapshotFixture{},
					}
					// Confirmation must be checked after Close, not before it.
					snapshot.CloseFunc = func(context.Context) { closed, snapshot.PhysicalClosed = true, physicalClosed }
					if !evaluated {
						snapshot.GenerationErr = failure
					}
					if closeFailed {
						snapshot.CloseErr = errors.New("fixture close failure")
					}
					server := apiapp.NewServer(&apicore.Server{Diagnostics: &apicore.CoverageDiagnosticService{
						MinimumTraversalMeters: 5,
						Begin:                  func(context.Context) (apicore.CoverageDiagnosticSnapshot, error) { return snapshot, nil },
					}})
					result, err := server.EvaluateCoverageDiagnostic(context.Background(), mapsapi.DiagnosticWorkout{}, time.Now(), uuid.Nil, uuid.Nil, uuid.Nil)
					if !closed || errors.Is(err, readerplacement.ErrCleanupUnconfirmed) == physicalClosed {
						t.Fatalf("close=%t physically_closed=%t err=%v", closed, physicalClosed, err)
					}
					if !evaluated && !errors.Is(err, failure) {
						t.Fatalf("cleanup lost evaluation error: %v", err)
					}
					if !physicalClosed && result.RunID != uuid.Nil {
						t.Fatal("unconfirmed cleanup returned a persistable diagnostic result")
					}
					if evaluated && physicalClosed && err != nil {
						t.Fatalf("confirmed physical closure prevents release: %v", err)
					}
				})
			}
		}
	}
}

func TestDiagnosticFailedBeginPreservesUnconfirmedCleanup(t *testing.T) {
	failure := errors.Join(context.Canceled, readerplacement.ErrCleanupUnconfirmed)
	server := apiapp.NewServer(&apicore.Server{Diagnostics: &apicore.CoverageDiagnosticService{
		Begin: func(context.Context) (apicore.CoverageDiagnosticSnapshot, error) { return nil, failure },
	}})
	_, err := server.EvaluateCoverageDiagnostic(context.Background(), mapsapi.DiagnosticWorkout{}, time.Now(), uuid.Nil, uuid.Nil, uuid.Nil)
	if !errors.Is(err, context.Canceled) || !errors.Is(err, readerplacement.ErrCleanupUnconfirmed) {
		t.Fatalf("failed Begin lost its cleanup fence: %v", err)
	}
}

func TestDiagnosticInjectedSnapshotClosesOnEveryEvaluationOutcome(t *testing.T) {
	failure := errors.New("fixture evaluation failed")
	for _, stage := range []string{"success", "generations", "candidates", "unavailable", "canceled"} {
		t.Run(stage, func(t *testing.T) {
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			closed := 0
			snapshot := &apitestutil.DiagnosticSnapshotFixture{
				Unavailable: []osm.MatcherUnavailableRegion{{RegionID: "fixture:region", DisplayName: "Unavailable"}},
				CloseFunc: func(closeCtx context.Context) {
					closed++
					if closeCtx.Err() != nil {
						t.Errorf("cleanup inherits request cancellation: %v", closeCtx.Err())
					}
					if _, ok := closeCtx.Deadline(); !ok {
						t.Error("cleanup is unbounded")
					}
				},
			}
			switch stage {
			case "generations":
				snapshot.GenerationErr = failure
			case "candidates":
				snapshot.CandidateErr = failure
			case "unavailable":
				snapshot.UnavailableErr = failure
			case "canceled":
				cancel()
				snapshot.GenerationErr = context.Canceled
			}
			server := apiapp.NewServer(&apicore.Server{Diagnostics: &apicore.CoverageDiagnosticService{
				MinimumTraversalMeters: 5,
				RoadGeometry:           coverage.DefaultRoadGeometryRules(),
				Begin:                  func(context.Context) (apicore.CoverageDiagnosticSnapshot, error) { return snapshot, nil },
			}})
			// Injected snapshots still accept routes without a placement target vector.
			workout := mapsapi.DiagnosticWorkout{Mode: coverage.MovementFoot, Points: []coverage.GeographicObservation{
				{Longitude: -122, Latitude: 37, Time: time.Now()},
				{Sequence: 1, Longitude: -122.001, Latitude: 37, Time: time.Now().Add(time.Minute)},
			}}
			result, err := server.EvaluateCoverageDiagnostic(ctx, workout, time.Now(), uuid.Nil, uuid.Nil, uuid.Nil)
			if stage == "success" {
				if err != nil || result.Counts.OriginalPoints != 2 || len(result.UnavailableRegions) != 1 {
					t.Fatalf("injected diagnostic result=%+v err=%v", result, err)
				}
			} else {
				want := failure
				if stage == "canceled" {
					want = context.Canceled
				}
				if !errors.Is(err, want) {
					t.Fatalf("evaluation error=%v want %v", err, want)
				}
			}
			if closed != 1 {
				t.Fatalf("snapshot closed %d times", closed)
			}
		})
	}
}

func TestDiagnosticProductionRequiresTargetsWithoutLegacyFallback(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	service, err := apicore.NewCoverageDiagnosticService(ctx, config.CoverageDiagnostics{
		Enabled: true, Concurrency: 1,
		OSMDatabaseURL: "postgresql://user:private-password@private-host.invalid/private-database",
	})
	if err != nil {
		t.Fatal(err)
	}
	called := false
	service.Begin = func(context.Context) (apicore.CoverageDiagnosticSnapshot, error) {
		called = true
		return nil, errors.New("legacy fallback used")
	}
	server := apiapp.NewServer(&apicore.Server{Diagnostics: service})
	_, err = server.EvaluateCoverageDiagnostic(ctx, mapsapi.DiagnosticWorkout{}, time.Now(), uuid.New(), uuid.New(), uuid.New())
	if !errors.Is(err, osm.ErrMatcherReplicaNotReady) || called {
		t.Fatalf("missing placement targets err=%v fallback=%t", err, called)
	}
	if status := mapsapi.DiagnosticErrorStatus(ctx, err); status != http.StatusServiceUnavailable {
		t.Fatalf("not-ready status=%d", status)
	}
}

func TestDiagnosticTimeoutIsInconclusive(t *testing.T) {
	const canary = "raw-diagnostic-timeout-canary"
	for _, ctx := range []context.Context{context.Background(), func() context.Context {
		ctx, cancel := context.WithDeadline(context.Background(), time.Now().Add(-time.Second))
		t.Cleanup(cancel)
		return ctx
	}()} {
		status := mapsapi.DiagnosticErrorStatus(ctx, errors.Join(context.DeadlineExceeded, errors.New(canary)))
		response := httptest.NewRecorder()
		mapsapi.WriteDiagnosticProblem(response, httptest.NewRequest(http.MethodPost, "/", nil), status)
		if response.Code != http.StatusGatewayTimeout || !strings.Contains(response.Body.String(), "inconclusive") || !strings.Contains(response.Body.String(), "does not indicate a production matching failure") || strings.Contains(response.Body.String(), canary) {
			t.Fatalf("timeout response=%d %s", response.Code, response.Body.String())
		}
	}
}

func TestDiagnosticProcessingLimitsTakePriorityOverDeadline(t *testing.T) {
	const canary = "raw-diagnostic-limit-canary"
	expired, cancel := context.WithDeadline(context.Background(), time.Now().Add(-time.Second))
	defer cancel()
	for name, cause := range map[string]error{
		"graph node":  &coverage.OSMEvaluationLimitError{Field: "graph node", Limit: 2048},
		"graph edge":  &coverage.OSMEvaluationLimitError{Field: "graph edge", Limit: 4096},
		"graph layer": &coverage.OSMEvaluationLimitError{Field: "graph layer", Limit: 64},
		"graph field": &coverage.OSMEvaluationLimitError{Field: canary, Limit: 1},
		"pipeline":    &routepipeline.LimitError{Field: canary, Limit: 12000},
		"bounds":      &osm.MatcherBoundsError{},
		"overflow":    &osm.MatcherOverflowError{},
	} {
		for contextName, ctx := range map[string]context.Context{"active": context.Background(), "expired": expired} {
			for errorName, err := range map[string]error{
				"direct":          cause,
				"wrapped":         fmt.Errorf("%s: %w", canary, cause),
				"joined deadline": fmt.Errorf("%s: %w", canary, errors.Join(context.DeadlineExceeded, cause)),
			} {
				t.Run(name+"/"+contextName+"/"+errorName, func(t *testing.T) {
					status := mapsapi.DiagnosticErrorStatus(ctx, err)
					response := httptest.NewRecorder()
					mapsapi.WriteDiagnosticProblem(response, httptest.NewRequest(http.MethodPost, "/", nil), status)
					if status != http.StatusRequestEntityTooLarge || response.Code != status || !strings.Contains(response.Body.String(), "exceeds the allowed bound") || strings.Contains(response.Body.String(), canary) {
						t.Fatalf("limit response=%d %s", response.Code, response.Body.String())
					}
				})
			}
		}
	}
}

func TestDiagnosticUnknownFailureDoesNotClaimTemporaryOrExposeCause(t *testing.T) {
	const canary = "raw-diagnostic-permanent-error-canary"
	status := mapsapi.DiagnosticErrorStatus(context.Background(), fmt.Errorf("unsupported diagnostic input: %s", canary))
	response := httptest.NewRecorder()
	mapsapi.WriteDiagnosticProblem(response, httptest.NewRequest(http.MethodPost, "/", nil), status)
	var problem generated.Problem
	if err := json.Unmarshal(response.Body.Bytes(), &problem); err != nil {
		t.Fatal(err)
	}
	if status != http.StatusServiceUnavailable || response.Code != status || problem.Detail == nil || *problem.Detail != "coverage diagnostic could not be completed" || strings.Contains(response.Body.String(), "temporar") || strings.Contains(response.Body.String(), canary) {
		t.Fatalf("unknown failure response=%d %s", response.Code, response.Body.String())
	}
}

func TestDiagnosticMatchesProductionPipelineWithSameRulesAndLimits(t *testing.T) {
	ctx := context.Background()
	workout := mapsapi.DiagnosticWorkout{Mode: coverage.MovementFoot, Points: []coverage.GeographicObservation{
		{Sequence: 0, Longitude: 0.0002, Time: time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC), AccuracyMeters: 3},
		{Sequence: 1, Longitude: 0.0008, Time: time.Date(2026, 1, 1, 0, 0, 10, 0, time.UTC), AccuracyMeters: 3},
	}}
	server := apiapp.NewServer(&apicore.Server{Diagnostics: &apicore.CoverageDiagnosticService{
		MinimumTraversalMeters: 5, RoadGeometry: coverage.DefaultRoadGeometryRules(),
		Begin: func(context.Context) (apicore.CoverageDiagnosticSnapshot, error) {
			return &apitestutil.DiagnosticParitySnapshot{}, nil
		},
	}})
	got, err := server.EvaluateCoverageDiagnostic(ctx, workout, time.Now(), uuid.Nil, uuid.Nil, uuid.Nil)
	if err != nil {
		t.Fatal(err)
	}
	want, err := routepipeline.Evaluate(ctx, &apitestutil.DiagnosticParitySnapshot{}, workout.Points, routepipeline.Config{
		Rules: coverage.ExperimentalRules().WithMinimumTraversalMeters(5), Sampling: coverage.ExperimentalSamplingRules(),
		RoadGeometry: coverage.DefaultRoadGeometryRules(), MovementMode: workout.Mode, Limits: routepipeline.DefaultLimits(),
	})
	if err != nil {
		t.Fatal(err)
	}
	counts := routepipeline.Counts{OriginalPoints: got.Counts.OriginalPoints, SampledPoints: got.Counts.SampledPoints,
		MatchedPoints: got.Counts.MatchedPoints, AmbiguousPoints: got.Counts.AmbiguousPoints, UnmatchedPoints: got.Counts.UnmatchedPoints,
		RejectedPoints: got.Counts.RejectedPoints, Traversals: got.Counts.Traversals, Portions: got.Counts.Portions, UniqueSegments: got.Counts.UniqueSegments}
	if counts != want.Counts || len(got.Evidence) == 0 || len(got.Evidence) != len(want.Evidence) || !reflect.DeepEqual(got.Generations, want.Generations) {
		t.Fatalf("diagnostic counts=%+v evidence=%d; production counts=%+v evidence=%d", counts, len(got.Evidence), want.Counts, len(want.Evidence))
	}
	for i, evidence := range got.Evidence {
		if !reflect.DeepEqual(evidence.Portion, want.Evidence[i].Portion) || evidence.Class != want.Evidence[i].Class || !reflect.DeepEqual(evidence.Clipped, want.Evidence[i].Clipped) {
			t.Fatalf("evidence %d differs", i)
		}
	}
	workout.IncludeRejected = true
	withRejected, err := server.EvaluateCoverageDiagnostic(ctx, workout, time.Now(), uuid.Nil, uuid.Nil, uuid.Nil)
	if err != nil || len(withRejected.Evidence) != len(got.Evidence) {
		t.Fatalf("selected candidates were also rejected: evidence=%d err=%v", len(withRejected.Evidence), err)
	}
	for i, evidence := range withRejected.Evidence {
		if !reflect.DeepEqual(evidence.Clipped, got.Evidence[i].Clipped) || evidence.Class != got.Evidence[i].Class {
			t.Fatal("candidate observation changed selected evidence")
		}
	}
	server.Diagnostics.MinimumTraversalMeters = 100
	workout.IncludeRejected = false
	custom, err := server.EvaluateCoverageDiagnostic(ctx, workout, time.Now(), uuid.Nil, uuid.Nil, uuid.Nil)
	if err != nil || len(custom.Evidence) != 0 || mapsapi.DiagnosticResponse(custom).MinimumTraversalMeters != 100 {
		t.Fatalf("what-if minimum was lost: evidence=%d minimum=%g err=%v", len(custom.Evidence), custom.MinimumTraversalMeters, err)
	}
	workout.IncludeRejected = true
	rejected, err := server.EvaluateCoverageDiagnostic(ctx, workout, time.Now(), uuid.Nil, uuid.Nil, uuid.Nil)
	if err != nil || len(rejected.Evidence) != 1 || rejected.Evidence[0].Class != "rejected" || rejected.Counts.Portions != 0 || rejected.Counts.UniqueSegments != 0 {
		t.Fatalf("rejected candidate missing or counted as selected: %+v err=%v", rejected, err)
	}
	response := mapsapi.DiagnosticResponse(rejected)
	if response.Outcome != generated.CoverageDiagnosticRunOutcomeNoEvidence || response.Overlay.Features[0].Properties.PortionOrdinal != 0 || response.Overlay.Features[0].Properties.EvidenceClass != "rejected" {
		t.Fatalf("rejected review ordinal/outcome lost: %+v", response)
	}
}

func TestDiagnosticSharedSampledPointBoundary(t *testing.T) {
	for _, count := range []int{10001, 12000, 12001} {
		t.Run(fmt.Sprint(count), func(t *testing.T) {
			workout := mapsapi.DiagnosticWorkout{Mode: coverage.MovementFoot, Points: make([]coverage.GeographicObservation, count)}
			for i := range workout.Points {
				workout.Points[i] = coverage.GeographicObservation{Sequence: i, Longitude: float64(i) * 0.0001}
			}
			server := apiapp.NewServer(&apicore.Server{Diagnostics: &apicore.CoverageDiagnosticService{
				MinimumTraversalMeters: 5, RoadGeometry: coverage.DefaultRoadGeometryRules(),
				Begin: func(context.Context) (apicore.CoverageDiagnosticSnapshot, error) {
					return &apitestutil.DiagnosticSnapshotFixture{}, nil
				},
			}})
			result, err := server.EvaluateCoverageDiagnostic(context.Background(), workout, time.Now(), uuid.Nil, uuid.Nil, uuid.Nil)
			if count <= routepipeline.DefaultLimits().SampledPoints {
				if err != nil || result.Counts.OriginalPoints != count || result.Counts.SampledPoints != count {
					t.Fatalf("diagnostic rejected shared capacity: counts=%+v err=%v", result.Counts, err)
				}
			} else {
				var limit *routepipeline.LimitError
				if !errors.As(err, &limit) || limit.Field != "sampled points" || limit.Limit != 12000 {
					t.Fatalf("sampled overflow error=%v", err)
				}
			}
		})
	}
}

func TestDiagnosticOpenAPIPointLimits(t *testing.T) {
	document, err := generated.GetSwagger()
	if err != nil {
		t.Fatal(err)
	}
	schema := document.Components.Schemas["CoverageDiagnosticCounts"].Value
	for _, test := range []struct {
		original, sampled int
		valid             bool
	}{{50000, 12000, true}, {50001, 12000, false}, {50000, 12001, false}} {
		data, err := json.Marshal(generated.CoverageDiagnosticCounts{OriginalPoints: test.original, SampledPoints: test.sampled})
		if err != nil {
			t.Fatal(err)
		}
		var value any
		if err := json.Unmarshal(data, &value); err != nil {
			t.Fatal(err)
		}
		if err := schema.VisitJSON(value); (err == nil) != test.valid {
			t.Fatalf("OpenAPI %d/%d valid=%t: %v", test.original, test.sampled, test.valid, err)
		}
	}
}
