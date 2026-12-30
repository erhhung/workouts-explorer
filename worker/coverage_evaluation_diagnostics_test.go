package worker

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"strings"
	"testing"
	"time"

	"github.com/erhhung/workouts-explorer/internal/coverage"
	"github.com/google/uuid"
)

func evaluationFailureProgress() coverage.EvaluationProgress {
	p := coverage.EvaluationProgress{Stage: coverage.EvaluationIncidentRead, Phase: coverage.EvaluationPrimary,
		Window: 12, Attempt: 2, Start: 1397, End: 1461, PlannedWindows: 95, CompletedWindows: 11,
		OriginalPoints: 14398, SampledPoints: 12000, CandidateReads: 13, IncidentReads: 40,
		CandidateRows: 4096, CandidateRowsHighWater: 1024, IncidentRowsHighWater: 2048,
		GraphNodesHighWater: 1536, GraphEdgesHighWater: 3072, ExpansionLayersHighWater: 8,
		ElapsedMillis: 900718, ActiveStageMillis: 12000}
	p.StageWallMillis[coverage.EvaluationCandidatesRead] = 1000
	p.StageWallMillis[coverage.EvaluationIncidentRead] = 2000
	return p
}

func TestCoverageEvaluationDiagnosticsTimeoutSummary(t *testing.T) {
	p := evaluationFailureProgress()
	failure := classifyCoverageFailure(context.Background(), coverageStageEvaluate, context.DeadlineExceeded)
	failure = withCoverageEvaluationDiagnostics(failure, coverageStageEvaluate, 15*time.Minute, p)
	if failure.summary != coverage.TimeoutFailureSummaryWithProgress(15*time.Minute, p) {
		t.Fatal("worker bypassed shared timeout summary contract")
	}
	if budget, detail, ok := coverage.ParseTimeoutFailureSummary(failure.summary); !ok || budget != 15*time.Minute || detail == "" {
		t.Fatal("worker summary cannot be safely consumed by the API")
	}
	for _, text := range []string{"after 15 minutes", "Last evaluation: incident-read", "primary window 12 (initial plan 95)",
		"attempt 2", "sampled offsets [1397,1461)", "completed windows 11", "14398 original/12000 sampled"} {
		if !strings.Contains(failure.summary, text) {
			t.Fatalf("summary missing %q: %s", text, failure.summary)
		}
	}
	if len(failure.summary) > 512 || failure.code != "coverage-route-timeout" || failure.limitType != "" || failure.limitField != "" || failure.limitValue != 0 {
		t.Fatalf("timeout violated existing failure contract: %+v", failure)
	}
	for _, stage := range []coverageFailureStage{coverageStagePrepare, coverageStagePersist, coverageStageVerifyGenerations} {
		other := withCoverageEvaluationDiagnostics(failure, stage, 15*time.Minute, p)
		if other.summary != coverage.TimeoutFailureSummary(15*time.Minute) {
			t.Fatalf("stale evaluation location on %s: %s", stage, other.summary)
		}
	}
	for _, substage := range []coverage.EvaluationStage{coverage.EvaluationSampling, coverage.EvaluationClipping, 255} {
		p.Stage, p.Phase, p.Window = substage, coverage.EvaluationNoWindow, 0
		other := withCoverageEvaluationDiagnostics(failure, coverageStageEvaluate, time.Second, p)
		if substage == 255 {
			if other.summary != coverage.TimeoutFailureSummary(time.Second) {
				t.Fatalf("unknown stage did not fall back safely: %s", other.summary)
			}
			continue
		}
		if strings.Contains(other.summary, "primary window") || !strings.Contains(other.summary, substage.String()) || len(other.summary) > 512 {
			t.Fatalf("unsafe or stale setup/clip location: %s", other.summary)
		}
	}
}

func TestCoverageEvaluationDiagnosticsPreserveLimitPrecedence(t *testing.T) {
	err := errors.Join(context.DeadlineExceeded, &coverage.OSMEvaluationLimitError{Field: "graph node", Limit: 2048})
	failure := classifyCoverageFailure(context.Background(), coverageStageEvaluate, err)
	want := failure.summary
	failure = withCoverageEvaluationDiagnostics(failure, coverageStageEvaluate, 15*time.Minute, evaluationFailureProgress())
	if failure.code != "coverage-route-too-large" || failure.summary != want || failure.limitType != "osm-evaluation" || failure.limitField != "graph-node" || failure.limitValue != 2048 {
		t.Fatalf("observational progress changed typed limit precedence: %+v", failure)
	}
}

func TestCoverageEvaluationDiagnosticsStructuredLog(t *testing.T) {
	var output bytes.Buffer
	runner := NewCoverageRunner(nil, nil, slog.New(slog.NewJSONHandler(&output, nil)))
	failure := classifyCoverageFailure(context.Background(), coverageStageEvaluate, context.DeadlineExceeded)
	failure = withCoverageEvaluationDiagnostics(failure, coverageStageEvaluate, 15*time.Minute, evaluationFailureProgress())
	failure.summary = "private-summary-canary postgresql://credentials /private/path SELECT coordinates"
	logCoverageFailureForTest(runner.logger, uuid.New(), coverageStageEvaluate, failure)
	var record map[string]any
	if err := json.Unmarshal(output.Bytes(), &record); err != nil {
		t.Fatal(err)
	}
	if bytes.Count(output.Bytes(), []byte{'\n'}) != 1 || record["msg"] != "job processing failed" {
		t.Fatalf("diagnostics must be attached to exactly one existing failure log entry: %s", output.String())
	}
	for field, want := range map[string]any{
		"stage": "evaluate", "failure_code": "coverage-route-timeout", "evaluation_substage": "incident-read",
		"evaluation_window_kind": "primary", "evaluation_window": float64(12), "evaluation_attempt": float64(2),
		"evaluation_sampled_start": float64(1397), "evaluation_sampled_end": float64(1461),
		"evaluation_completed_windows": float64(11), "evaluation_planned_windows": float64(95),
		"evaluation_original_points": float64(14398), "evaluation_sampled_points": float64(12000),
		"evaluation_candidate_reads": float64(13), "evaluation_incident_reads": float64(40),
		"evaluation_candidate_rows": float64(4096), "evaluation_candidate_rows_high_water": float64(1024),
		"evaluation_incident_rows_high_water": float64(2048), "evaluation_graph_nodes_high_water": float64(1536),
		"evaluation_graph_edges_high_water": float64(3072), "evaluation_expansion_layers_high_water": float64(8),
		"evaluation_elapsed_ms": float64(900718), "evaluation_active_substage_ms": float64(12000),
	} {
		if record[field] != want {
			t.Errorf("%s=%v, want %v", field, record[field], want)
		}
	}
	timings, ok := record["evaluation_stage_wall_ms"].(map[string]any)
	if !ok || timings["candidate-read"] != float64(1000) || timings["incident-read"] != float64(2000) {
		t.Fatalf("missing honestly labeled read wall times: %v", timings)
	}
	for _, forbidden := range []string{"canary", "postgresql://", "coordinates", "SELECT", "private", `"limit"`, `"limit_type"`, `"limit_field"`, "database_cpu", `"error"`} {
		if strings.Contains(output.String(), forbidden) {
			t.Fatalf("unsafe/unrelated metadata %q in %s", forbidden, output.String())
		}
	}
	output.Reset()
	failure.evaluation.Stage, failure.evaluation.Phase = 255, 255
	logCoverageFailureForTest(runner.logger, uuid.New(), coverageStageEvaluate, failure)
	if !strings.Contains(output.String(), `"evaluation_substage":"unknown"`) || strings.Contains(output.String(), `"evaluation_window_kind"`) {
		t.Fatal("unknown labels bypassed allowlist")
	}
}

func TestCoverageEvaluationDiagnosticsOmitUnusedFields(t *testing.T) {
	for _, test := range []struct {
		name     string
		progress coverage.EvaluationProgress
		want     map[string]any
	}{
		{"setup", coverage.EvaluationProgress{Stage: coverage.EvaluationSetup, OriginalPoints: 321}, map[string]any{
			"evaluation_substage": "setup", "evaluation_original_points": float64(321),
		}},
		{"first-window", coverage.EvaluationProgress{Stage: coverage.EvaluationCandidatesRead, Phase: coverage.EvaluationPrimary,
			Window: 1, Attempt: 1, Start: 0, End: 128, CandidateReads: 1}, map[string]any{
			"evaluation_substage": "candidate-read", "evaluation_window_kind": "primary", "evaluation_window": float64(1),
			"evaluation_attempt": float64(1), "evaluation_sampled_start": float64(0), "evaluation_sampled_end": float64(128),
			"evaluation_candidate_reads": float64(1),
		}},
		{"clipping", coverage.EvaluationProgress{Stage: coverage.EvaluationClipping, CompletedWindows: 3, ClipReads: 1}, map[string]any{
			"evaluation_substage": "clipping", "evaluation_completed_windows": float64(3), "evaluation_clip_reads": float64(1),
		}},
	} {
		t.Run(test.name, func(t *testing.T) {
			var output bytes.Buffer
			runner := NewCoverageRunner(nil, nil, slog.New(slog.NewJSONHandler(&output, nil)))
			failure := classifyCoverageFailure(context.Background(), coverageStageEvaluate, context.DeadlineExceeded)
			failure = withCoverageEvaluationDiagnostics(failure, coverageStageEvaluate, 15*time.Minute, test.progress)
			logCoverageFailureForTest(runner.logger, uuid.New(), coverageStageEvaluate, failure)
			var record map[string]any
			if err := json.Unmarshal(output.Bytes(), &record); err != nil {
				t.Fatal(err)
			}
			for field, value := range record {
				if strings.HasPrefix(field, "evaluation_") && test.want[field] != value {
					t.Errorf("empty, meaningless or incorrect field %s=%v", field, value)
				}
			}
			for field, want := range test.want {
				if record[field] != want {
					t.Errorf("%s=%v, want %v", field, record[field], want)
				}
			}
			if bytes.Count(output.Bytes(), []byte{'\n'}) != 1 {
				t.Fatalf("expected one failure log: %s", output.String())
			}
		})
	}
}
