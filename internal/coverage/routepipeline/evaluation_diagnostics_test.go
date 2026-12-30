package routepipeline

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"reflect"
	"testing"
	"time"

	"github.com/erhhung/workouts-explorer/internal/coverage"
	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/google/uuid"
)

func TestEvaluationDiagnosticsNeverLogProgressOrSuccess(t *testing.T) {
	var output bytes.Buffer
	previous := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(&output, &slog.HandlerOptions{Level: slog.LevelDebug})))
	t.Cleanup(func() { slog.SetDefault(previous) })
	for _, fail := range []bool{false, true} {
		cfg := fixtureConfig()
		cfg.PathPolicyVersion = coverage.ExperimentalPathPolicyV85
		var diagnostics coverage.EvaluationDiagnostics
		cfg.Diagnostics = &diagnostics
		snapshot := &windowSnapshot{roads: fixtureRoads(fixturePoint{0, 0}, fixturePoint{1000, 0})}
		if fail {
			snapshot.fail = func(points []osm.MatcherObservation) error {
				if observationIndex(points[0]) >= 127 {
					return context.DeadlineExceeded
				}
				return nil
			}
		}
		result, err := Evaluate(context.Background(), snapshot, fixtureObservations(321), cfg)
		if fail {
			if err != context.DeadlineExceeded || diagnostics.Snapshot().CompletedWindows != 1 {
				t.Fatalf("fixture did not fail after completed work: err=%v progress=%+v", err, diagnostics.Snapshot())
			}
		} else if err != nil || len(result.Evidence) == 0 || diagnostics.Snapshot().CompletedWindows != 3 {
			t.Fatalf("fixture did not complete multiple windows: err=%v progress=%+v", err, diagnostics.Snapshot())
		}
		if output.Len() != 0 {
			t.Fatalf("evaluation emitted success/per-window/per-candidate diagnostics: %s", output.String())
		}
	}
}

type diagnosticsTimeoutSnapshot struct {
	*windowSnapshot
	block                         coverage.EvaluationStage
	candidateCalls, incidentCalls int
}

func (s *diagnosticsTimeoutSnapshot) Candidates(ctx context.Context, points []osm.MatcherObservation, limit int) ([]osm.MatcherCandidate, error) {
	s.candidateCalls++
	if s.block == coverage.EvaluationCandidatesRead && s.candidateCalls == 2 {
		<-ctx.Done()
		return nil, ctx.Err()
	}
	return s.windowSnapshot.Candidates(ctx, points, limit)
}

func (s *diagnosticsTimeoutSnapshot) IncidentEdges(ctx context.Context, nodes []uuid.UUID, limit int) ([]osm.MatcherIncidentEdge, error) {
	s.incidentCalls++
	if s.block == coverage.EvaluationIncidentRead && s.incidentCalls == 2 {
		<-ctx.Done()
		return nil, ctx.Err()
	}
	return s.windowSnapshot.IncidentEdges(ctx, nodes, limit)
}

func (s *diagnosticsTimeoutSnapshot) ClipPortions(ctx context.Context, refs []osm.MatcherPortionRef) ([]osm.MatcherClippedPortion, error) {
	if s.block == coverage.EvaluationClipping {
		<-ctx.Done()
		return nil, ctx.Err()
	}
	return s.windowSnapshot.ClipPortions(ctx, refs)
}

func TestEvaluationDiagnosticsSurviveTimeoutWithoutPartialResult(t *testing.T) {
	for _, stage := range []coverage.EvaluationStage{coverage.EvaluationCandidatesRead, coverage.EvaluationIncidentRead, coverage.EvaluationClipping} {
		t.Run(stage.String(), func(t *testing.T) {
			points := fixtureObservations(321)
			cfg := fixtureConfig()
			cfg.PathPolicyVersion = coverage.ExperimentalPathPolicyV85
			var diagnostics coverage.EvaluationDiagnostics
			cfg.Diagnostics = &diagnostics
			snapshot := &diagnosticsTimeoutSnapshot{windowSnapshot: &windowSnapshot{
				roads: fixtureRoads(fixturePoint{0, 0}, fixturePoint{1000, 0})}, block: stage}
			ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
			defer cancel()
			result, err := Evaluate(ctx, snapshot, points, cfg)
			if !errors.Is(err, context.DeadlineExceeded) || !reflect.DeepEqual(result, Result{}) {
				t.Fatalf("timeout returned partial result: result=%+v err=%v", result, err)
			}
			p := diagnostics.Snapshot()
			if p.Stage != stage || p.OriginalPoints != 321 || p.SampledPoints != 321 || p.PlannedWindows != 3 {
				t.Fatalf("missing failure location/counts: %+v", p)
			}
			if stage == coverage.EvaluationClipping {
				if p.CompletedWindows != 3 || p.Window != 0 || p.Phase != coverage.EvaluationNoWindow || p.ClipReads != 1 {
					t.Fatalf("clipping retained a stale active window: %+v", p)
				}
			} else if p.CompletedWindows != 1 || p.Window != 2 || p.Attempt != 1 || p.Start != 127 || p.End != 255 || p.Phase != coverage.EvaluationPrimary {
				t.Fatalf("completed window progress was lost: %+v", p)
			}
			if p.CandidateReads < 2 || p.CandidateRows < 128 || p.CandidateRowsHighWater != 128 ||
				p.GraphNodesHighWater != 2 || p.GraphEdgesHighWater != 1 || p.IncidentReads < 1 || p.IncidentRowsHighWater != 2 {
				t.Fatalf("bounded high waters lost earlier successful work: %+v", p)
			}
			if p.ElapsedMillis < 50 || p.StageWallMillis[stage] < 20 || p.ActiveStageMillis < 20 {
				t.Fatalf("blocked client wall time was not recorded: %+v", p)
			}
			if later := diagnostics.Snapshot(); later != p {
				t.Fatal("diagnostics continued timing after evaluation returned")
			}
		})
	}
}

type diagnosticsGroupedSnapshot struct {
	*groupedWindowSnapshot
	optimized int
}

func (s *diagnosticsGroupedSnapshot) OptimizeRouteQueries(context.Context) error {
	s.optimized++
	return nil
}

func TestEvaluationDiagnosticsPreserveSuccessfulResultsAndOptionalInterfaces(t *testing.T) {
	for _, recoverLimits := range []bool{false, true} {
		t.Run(map[bool]string{false: "adaptive", true: "recovery"}[recoverLimits], func(t *testing.T) {
			cfg := fixtureConfig()
			cfg.PathPolicyVersion = coverage.ExperimentalPathPolicyV85
			cfg.MemoizeSnapshot, cfg.RecoverProcessingLimits = true, recoverLimits
			makeSnapshot := func() *diagnosticsGroupedSnapshot {
				snapshot := &diagnosticsGroupedSnapshot{groupedWindowSnapshot: &groupedWindowSnapshot{
					windowSnapshot: &windowSnapshot{roads: fixtureRoads(fixturePoint{0, 0}, fixturePoint{1000, 0})}}}
				if recoverLimits {
					snapshot.dense = map[int]bool{95: true, 96: true, 127: true, 128: true}
				}
				return snapshot
			}
			baseline := makeSnapshot()
			want, err := Evaluate(context.Background(), baseline, fixtureObservations(321), cfg)
			if err != nil || len(want.Evidence) == 0 {
				t.Fatalf("baseline: %+v %v", want, err)
			}
			var diagnostics coverage.EvaluationDiagnostics
			cfg.Diagnostics = &diagnostics
			observed := 0
			cfg.ObserveCandidates = func([]osm.MatcherObservation, []osm.MatcherCandidate) { observed++ }
			snapshot := makeSnapshot()
			got, err := Evaluate(context.Background(), snapshot, fixtureObservations(321), cfg)
			if err != nil || !reflect.DeepEqual(got, want) {
				t.Fatalf("observational instrumentation changed result: %+v %v", got, err)
			}
			if snapshot.optimized != 1 || snapshot.queried != baseline.queried || !reflect.DeepEqual(snapshot.calls, baseline.calls) || observed < 3 {
				t.Fatalf("optional interfaces/caching changed: optimized=%d grouped points=%d baseline=%d observed=%d", snapshot.optimized, snapshot.queried, baseline.queried, observed)
			}
			p := diagnostics.Snapshot()
			if p.Stage != coverage.EvaluationComplete || p.CompletedWindows != want.Stats.Windows || p.ClipReads != 1 {
				t.Fatalf("successful completion not captured: %+v", p)
			}
			encoded, err := json.Marshal(cfg)
			if err != nil {
				t.Fatal(err)
			}
			cfg.Diagnostics, cfg.ObserveCandidates = nil, nil
			plain, err := json.Marshal(cfg)
			if err != nil || string(plain) != string(encoded) {
				t.Fatalf("observer changed JSON/rules hash input: %s versus %s, %v", encoded, plain, err)
			}
		})
	}
}

func TestEvaluationDiagnosticsRetainAdaptiveAttempt(t *testing.T) {
	var diagnostics coverage.EvaluationDiagnostics
	cfg := fixtureConfig()
	cfg.Diagnostics = &diagnostics
	snapshot := &windowSnapshot{roads: fixtureRoads(fixturePoint{0, 0}, fixturePoint{1000, 0})}
	snapshot.fail = func(points []osm.MatcherObservation) error {
		if len(points) == WindowSize {
			return &coverage.OSMEvaluationLimitError{Field: "graph node", Limit: 2048}
		}
		return context.DeadlineExceeded
	}
	result, err := Evaluate(context.Background(), snapshot, fixtureObservations(321), cfg)
	p := diagnostics.Snapshot()
	if err != context.DeadlineExceeded || !reflect.DeepEqual(result, Result{}) || p.Window != 1 || p.Attempt != 2 || p.End != 64 || p.Stage != coverage.EvaluationCandidatesRead {
		t.Fatalf("lost bounded retry position: result=%+v error=%v progress=%+v", result, err, p)
	}
}
