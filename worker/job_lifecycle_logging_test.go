package worker

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/erhhung/workouts-explorer/internal/coverage"
	"github.com/google/uuid"
)

// Terminal-only fixture for existing diagnostic allowlist unit tests. Full
// execution tests below exercise the start/finish pair and durable reads.
func logCoverageFailureForTest(logger *slog.Logger, job uuid.UUID, stage coverageFailureStage, failure coverageFailure) {
	log := &jobLifecycle{
		logger:   logger.With(append(jobLogArgs(job, uuid.Nil), "job_type", "coverage-update-route")...),
		identity: jobLogIdentity{jobID: job, kind: "coverage-update-route", attempt: 1, attemptKnown: true},
		started:  time.Now(), failureFields: coverageFailureLogArgs(stage, failure),
	}
	_ = log.finish(context.Background(), nil, func(context.Context) (jobOutcome, error) {
		return jobOutcome{status: "failed", attempt: 1}, nil
	}, nil)
}

func TestCoverageJobLoggingLifecycle(t *testing.T) {
	privateErr := errors.New("private-error postgresql://private-host /private/path GPS=private-gps")
	for _, test := range []struct {
		name, status, result, message, reason string
		err, outcomeErr                       error
		attemptDelta                          int
		unknownClaim                          bool
	}{
		{name: "success", status: "succeeded", result: "applied", message: "job processing completed"},
		{name: "no evidence", status: "succeeded", result: "no-evidence", message: "job processing completed"},
		{name: "partial", status: "partially-succeeded", message: "job processing completed"},
		{name: "superseded", status: "succeeded", result: "superseded", message: "job processing superseded"},
		{name: "failed with nil return", status: "failed", message: "job processing failed"},
		{name: "failed with error", status: "failed", err: privateErr, message: "job processing failed"},
		{name: "canceled", status: "canceled", message: "job processing canceled"},
		{name: "still running", status: "running", message: "job processing interrupted", reason: "execution-incomplete"},
		{name: "lease recovery", status: "queued", message: "job processing interrupted", reason: "execution-incomplete"},
		{name: "recovered then externally superseded", status: "succeeded", message: "job processing interrupted", reason: "completion-unconfirmed"},
		{name: "lease lost", status: "running", err: errLeaseLost, message: "job processing interrupted", reason: "execution-incomplete"},
		{name: "shutdown", status: "running", err: context.Canceled, message: "job processing interrupted", reason: "execution-incomplete"},
		{name: "replacement success", status: "succeeded", result: "applied", attemptDelta: 1, message: "job processing interrupted", reason: "execution-replaced"},
		{name: "replacement failure", status: "failed", attemptDelta: 1, message: "job processing interrupted", reason: "execution-replaced"},
		{name: "metadata unavailable", status: "succeeded", unknownClaim: true, message: "job processing interrupted", reason: "claim-context-unavailable"},
		{name: "outcome unavailable", outcomeErr: privateErr, err: privateErr, message: "job processing interrupted", reason: "outcome-unavailable"},
	} {
		t.Run(test.name, func(t *testing.T) {
			var output coverageLogBuffer
			runner := NewCoverageRunner(nil, nil, slog.New(slog.NewJSONHandler(&output, nil)))
			claim := coverageClaim{jobID: uuid.New(), parentID: uuid.New(), logAttempt: 2, logAttemptKnown: !test.unknownClaim}
			budget := 15 * time.Minute
			claim.logTimeout = &budget
			reads := 0
			runner.outcomeReader = func(ctx context.Context, got coverageClaim) (jobOutcome, error) {
				reads++
				if ctx.Err() != nil || got.jobID != claim.jobID || got.lifecycle == nil {
					t.Fatalf("outcome read lost execution context: err=%v claim=%+v", ctx.Err(), got)
				}
				if _, ok := ctx.Deadline(); !ok {
					t.Fatal("outcome read has no deadline")
				}
				return jobOutcome{status: test.status, attempt: claim.logAttempt + test.attemptDelta, result: got.lifecycle.result}, test.outcomeErr
			}
			err := runner.executeLogged(context.Background(), claim, func(_ context.Context, got coverageClaim) error {
				if strings.Count(output.String(), "\n") != 1 || !strings.Contains(output.String(), "job processing started") {
					t.Fatalf("start did not precede work/admission: %s", output.String())
				}
				got.lifecycle.result = test.result
				got.lifecycle.resultFields = []any{"segments", 3}
				got.lifecycle.failureFields = coverageFailureLogArgs(coverageStageEvaluate, coverageFailure{
					code: "coverage-route-timeout", summary: "private-summary", sqlState: "57014", evaluation: new(coverage.EvaluationProgress),
				})
				return test.err
			})
			if test.err == nil && err != nil || test.err != nil && !errors.Is(err, test.err) {
				t.Fatalf("execution error identity changed: %v", err)
			}
			if err != nil {
				var logged loggedExecutionError
				if !errors.As(err, &logged) {
					t.Fatal("execution error not marked logged")
				}
				runner.logCycleError(err)
			}
			lines := strings.Split(strings.TrimSpace(output.String()), "\n")
			if len(lines) != 2 || reads != 1 {
				t.Fatalf("want one start, one terminal and one outcome read: reads=%d logs=%s", reads, output.String())
			}
			start, terminal := decodeLogLine(t, lines[0]), decodeLogLine(t, lines[1])
			if start["msg"] != "job processing started" || start["level"] != "INFO" || terminal["msg"] != test.message {
				t.Fatalf("incorrect lifecycle: %s", output.String())
			}
			for _, record := range []map[string]any{start, terminal} {
				if record["job_id"] != claim.jobID.String() || record["parent_id"] != strings.ToUpper(claim.parentID.String()[:8]) ||
					record["child_id"] != strings.ToUpper(claim.jobID.String()[:8]) || record["job_type"] != "coverage-update-route" ||
					record["timeout_ms"] != float64(budget.Milliseconds()) {
					t.Fatalf("lost execution identity or effective timeout: %v", record)
				}
				for _, key := range []string{"ui_job_id", "parent_job_id", "parent_job_short_id", "owner", "source_name"} {
					if _, ok := record[key]; ok {
						t.Fatalf("private/redundant attribute %q: %v", key, record)
					}
				}
			}
			if test.reason != "" && terminal["reason"] != test.reason {
				t.Fatalf("interruption reason=%v want %q", terminal["reason"], test.reason)
			}
			if _, ok := start["duration_ms"]; ok {
				t.Fatal("start contains duration")
			}
			if duration, ok := terminal["duration_ms"].(float64); !ok || duration < 0 {
				t.Fatalf("invalid duration: %v", terminal)
			}
			wantDiagnostics := test.status == "failed" && test.reason == ""
			if _, ok := terminal["stage"]; ok != wantDiagnostics {
				t.Fatalf("diagnostics were lost or attached outside an authoritative failure: %v", terminal)
			}
			if wantDiagnostics && (terminal["failure_code"] != "coverage-route-timeout" || terminal["sqlstate"] != "57014" || terminal["error"] != nil || terminal["level"] != "ERROR") {
				t.Fatalf("failure lost its bounded diagnostics: %v", terminal)
			}
			if test.reason != "" && terminal["segments"] != nil {
				t.Fatalf("attributed result counts to an incomplete/replaced execution: %v", terminal)
			}
			for _, private := range []string{"private-", "postgresql://", "GPS=", "/private/"} {
				if strings.Contains(output.String(), private) {
					t.Fatalf("lifecycle leaked %q: %s", private, output.String())
				}
			}
		})
	}
}

func TestCoverageJobLoggingIdlePolls(t *testing.T) {
	steps := []regularLoggingQuery{
		{contains: []string{"claim_next_coverage_route("}},
		{contains: []string{"claim_next_coverage_route("}},
		{contains: []string{"claim_next_coverage_route("}},
	}
	var output coverageLogBuffer
	runner := NewCoverageRunner(regularLoggingPool(t, steps), nil, slog.New(slog.NewJSONHandler(&output, nil)))
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	for range 3 {
		if worked, err := runner.RunOnce(ctx); worked || err != nil {
			t.Fatalf("idle poll worked=%t err=%v", worked, err)
		}
	}
	if output.String() != "" {
		t.Fatalf("idle polls emitted logs: %s", output.String())
	}
}

func TestCoverageJobLoggingEffectiveTimeoutMetadata(t *testing.T) {
	for _, test := range []struct {
		name, retryCount string
		want             time.Duration
	}{
		{name: "initial", retryCount: "0", want: 6 * time.Minute},
		{name: "first timeout retry", retryCount: "1", want: 10 * time.Minute},
		{name: "second timeout retry", retryCount: "2", want: 15 * time.Minute},
		{name: "unavailable"},
	} {
		t.Run(test.name, func(t *testing.T) {
			claim := coverageClaim{jobID: uuid.New(), parentID: uuid.New(), accountID: uuid.New(), leaseID: uuid.New()}
			metadata := regularLoggingQuery{
				contains: []string{"SELECT attempt,app.coverage_route_timeout_retry_count", "account_id=", claim.accountID.String(), claim.leaseID.String()},
				oids:     []uint32{23, 23}, rows: [][]string{{"2", test.retryCount}},
			}
			if test.retryCount == "" {
				metadata.nullColumns = []int{1}
			}
			steps := []regularLoggingQuery{
				{contains: []string{"begin"}},
				{contains: []string{"set_config('app.account_id'", claim.accountID.String()}},
				metadata,
				{contains: []string{"rollback"}},
			}
			var output coverageLogBuffer
			runner := NewCoverageRunner(regularLoggingPool(t, steps), nil, slog.New(slog.NewJSONHandler(&output, nil)))
			runner.outcomeReader = func(context.Context, coverageClaim) (jobOutcome, error) {
				return jobOutcome{status: "running", attempt: 2}, nil
			}
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			runner.loadJobLogContext(ctx, &claim)
			if !claim.logAttemptKnown || claim.logAttempt != 2 {
				t.Fatalf("lost fenced attempt metadata: %+v", claim)
			}
			if claim.logTimeout == nil && test.want != 0 || claim.logTimeout != nil && *claim.logTimeout != test.want {
				t.Fatalf("incorrect retry-aware timeout: got=%v want=%v", claim.logTimeout, test.want)
			}
			_ = runner.executeLogged(ctx, claim, func(context.Context, coverageClaim) error { return nil })
			start := decodeLogLine(t, strings.Split(output.String(), "\n")[0])
			if test.want == 0 {
				if _, ok := start["timeout_ms"]; ok {
					t.Fatalf("unavailable retry allowance mislabeled as an initial allowance: %v", start)
				}
			} else if start["timeout_ms"] != float64(test.want.Milliseconds()) {
				t.Fatalf("effective timeout not present in start: %v", start)
			}
		})
	}
}

func TestCoverageJobLoggingRunOnceFailure(t *testing.T) {
	jobID, parentID, accountID := uuid.New(), uuid.New(), uuid.New()
	var output coverageLogBuffer
	steps := []regularLoggingQuery{
		{contains: []string{"claim_next_coverage_route("}, oids: []uint32{2950, 2950, 2950, 2950, 20, 17, 25, 25, 25, 701, 3802}, rows: [][]string{{
			jobID.String(), accountID.String(), parentID.String(), uuid.NewString(), "1", `\x` + strings.Repeat("00", 32),
			string(coverage.ExperimentalRulesV1), string(coverage.ExperimentalSamplingV1), string(coverage.CurrentPathPolicyVersion), "5", `[{"regionId":"fixture","generation":1}]`,
		}}},
		{contains: []string{"begin"}},
		{contains: []string{"set_config('app.account_id'", accountID.String()}},
		{contains: []string{"SELECT attempt,app.coverage_route_timeout_retry_count", "account_id=", accountID.String(), "lease_token=", "worker_id="}, oids: []uint32{23, 23}, rows: [][]string{{"1", "2"}}},
		{contains: []string{"rollback"}},
		{contains: []string{"begin"}, before: func() {
			if strings.Count(output.String(), "\n") != 1 || !strings.Contains(output.String(), `"timeout_ms":900000`) {
				t.Errorf("route loading preceded the start or retry budget was mislabeled: %s", output.String())
			}
		}},
		{contains: []string{"set_config('app.account_id'", accountID.String()}},
		{contains: []string{"coverage_production_descriptor_current("}, errorMessage: "private-route-read-error GPS=private-gps"},
		{contains: []string{"rollback"}},
		{contains: []string{"begin"}},
		{contains: []string{"set_config('app.account_id'", accountID.String()}},
		{contains: []string{"fail_coverage_route("}, oids: []uint32{16}, rows: [][]string{{"t"}}},
		{contains: []string{"commit"}},
		{contains: []string{"begin"}},
		{contains: []string{"set_config('app.account_id'", accountID.String()}},
		{contains: []string{"SELECT status,attempt", "account_id=", accountID.String()}, oids: []uint32{25, 23}, rows: [][]string{{"failed", "1"}}},
		{contains: []string{"rollback"}},
	}
	runner := NewCoverageRunner(regularLoggingPool(t, steps), nil, slog.New(slog.NewJSONHandler(&output, nil)))
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if worked, err := runner.RunOnce(ctx); !worked || err != nil {
		t.Fatalf("claimed execution worked=%t err=%v", worked, err)
	}
	lines := strings.Split(strings.TrimSpace(output.String()), "\n")
	if len(lines) != 2 {
		t.Fatalf("expected one start and one diagnostic failure: %s", output.String())
	}
	terminal := decodeLogLine(t, lines[1])
	if terminal["msg"] != "job processing failed" || terminal["stage"] != "route-read" || terminal["sqlstate"] != "XX000" || terminal["failure_code"] != "coverage-route-read-failed" {
		t.Fatalf("lost failure-only diagnostics: %v", terminal)
	}
	if strings.Contains(output.String(), "private-") || strings.Contains(output.String(), "GPS=") || terminal["error"] != nil {
		t.Fatalf("raw failure details escaped allowlist: %s", output.String())
	}
}

func TestCoverageJobLoggingCommittedOutcomes(t *testing.T) {
	for _, result := range []string{"applied", "no-evidence", "superseded", "explicit-supersede"} {
		t.Run(result, func(t *testing.T) {
			claim := coverageClaim{jobID: uuid.New(), parentID: uuid.New(), accountID: uuid.New(), leaseID: uuid.New(), logAttempt: 1, logAttemptKnown: true}
			persist := regularLoggingQuery{contains: []string{"persist_coverage_route_with_statistics("}, oids: []uint32{25}, rows: [][]string{{result}}}
			if result == "explicit-supersede" {
				persist = regularLoggingQuery{contains: []string{"supersede_coverage_route("}, oids: []uint32{16}, rows: [][]string{{"t"}}}
			}
			steps := []regularLoggingQuery{
				{contains: []string{"begin"}},
				{contains: []string{"set_config('app.account_id'", claim.accountID.String()}},
				persist,
				{contains: []string{"commit"}},
				{contains: []string{"begin"}},
				{contains: []string{"set_config('app.account_id'", claim.accountID.String()}},
				{contains: []string{"SELECT status,attempt", "account_id=", claim.accountID.String()}, oids: []uint32{25, 23}, rows: [][]string{{"succeeded", "1"}}},
				{contains: []string{"rollback"}},
			}
			var output coverageLogBuffer
			runner := NewCoverageRunner(regularLoggingPool(t, steps), nil, slog.New(slog.NewJSONHandler(&output, nil)))
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			err := runner.executeLogged(ctx, claim, func(ctx context.Context, claim coverageClaim) error {
				if result == "explicit-supersede" {
					return runner.supersedeDetached(claim, time.Now())
				}
				_, err := runner.persist(ctx, claim, 1, []byte("[]"), []byte("[]"), coverageMatchingStatistics{})
				return err
			})
			if err != nil {
				t.Fatal(err)
			}
			lines := strings.Split(strings.TrimSpace(output.String()), "\n")
			if len(lines) != 2 {
				t.Fatalf("committed result did not produce one lifecycle pair: %s", output.String())
			}
			wantMessage := "job processing completed"
			wantResult := result
			if result == "superseded" || result == "explicit-supersede" {
				wantMessage, wantResult = "job processing superseded", "superseded"
			}
			terminal := decodeLogLine(t, lines[1])
			if terminal["msg"] != wantMessage || terminal["outcome"] != wantResult || terminal["job_status"] != "succeeded" {
				t.Fatalf("committed result lost its terminal distinction: %v", terminal)
			}
		})
	}
}

func TestCoverageJobLoggingConcurrentLanes(t *testing.T) {
	var output coverageLogBuffer
	runner := NewCoverageRunner(nil, nil, slog.New(slog.NewJSONHandler(&output, nil)))
	runner.outcomeReader = func(_ context.Context, claim coverageClaim) (jobOutcome, error) {
		return jobOutcome{status: "succeeded", attempt: claim.logAttempt, result: claim.lifecycle.result}, nil
	}
	var started, done sync.WaitGroup
	started.Add(8)
	gate := make(chan struct{})
	identities := make(map[string]string)
	for i := range 8 {
		claim := coverageClaim{jobID: uuid.New(), parentID: uuid.New(), logAttempt: i + 1, logAttemptKnown: true}
		identities[claim.jobID.String()] = strings.ToUpper(claim.parentID.String()[:8])
		done.Go(func() {
			if err := runner.executeLogged(context.Background(), claim, func(_ context.Context, claim coverageClaim) error {
				started.Done()
				<-gate
				claim.lifecycle.result = "applied"
				return nil
			}); err != nil {
				t.Errorf("lane failed: %v", err)
			}
		})
	}
	started.Wait()
	if strings.Count(output.String(), "job processing started") != 8 || strings.Count(output.String(), "\n") != 8 {
		t.Errorf("starts did not precede concurrent waits: %s", output.String())
	}
	close(gate)
	done.Wait()
	counts := make(map[string]int)
	for _, line := range strings.Split(strings.TrimSpace(output.String()), "\n") {
		record := decodeLogLine(t, line)
		id, _ := record["job_id"].(string)
		if record["parent_id"] != identities[id] || record["child_id"] != strings.ToUpper(id[:8]) {
			t.Fatalf("correlation leaked between lanes: %v", record)
		}
		counts[fmt.Sprint(id, "/", record["msg"])]++
	}
	for id := range identities {
		if counts[id+"/job processing started"] != 1 || counts[id+"/job processing completed"] != 1 {
			t.Fatalf("lane lacks exactly one lifecycle pair: %v", counts)
		}
	}
}

func TestSharedJobLifecycleFinishesOnce(t *testing.T) {
	var output coverageLogBuffer
	log := startJobLifecycle(context.Background(), slog.New(slog.NewJSONHandler(&output, nil)), jobLogIdentity{
		jobID: uuid.New(), kind: "workout-deletion", attempt: 1, attemptKnown: true,
	})
	read := func(context.Context) (jobOutcome, error) { return jobOutcome{status: "succeeded", attempt: 1}, nil }
	var done sync.WaitGroup
	for range 4 {
		done.Go(func() { _ = log.finish(context.Background(), nil, read, nil) })
	}
	done.Wait()
	if strings.Count(output.String(), "\n") != 2 {
		t.Fatalf("duplicate terminal entries: %s", output.String())
	}
}
