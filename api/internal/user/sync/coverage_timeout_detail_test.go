package sync_test

import (
	"strings"
	"testing"
	"time"

	syncapi "github.com/erhhung/workouts-explorer/api/internal/user/sync"
	"github.com/erhhung/workouts-explorer/internal/coverage"
)

func TestCoverageTimeoutSummaryUsesDefinedAllowancesAndEligibility(t *testing.T) {
	initial := coverage.TimeoutFailureSummary(6 * time.Minute)
	configured := coverage.TimeoutFailureSummary(10 * time.Minute)
	historicalMaximum := coverage.TimeoutFailureSummary(15 * time.Minute)
	private := "driver error with private route details"
	for _, fixture := range []struct {
		name    string
		retries int
		stored  *string
		allowed bool
		want    string
	}{
		{"initial", 0, &initial, true, "Coverage matching timed out after 6 minutes. 10 minutes will be allowed on the next retry."},
		{"first retry", 1, nil, true, "Coverage matching timed out after 10 minutes. 15 minutes will be allowed on the next retry."},
		{"first retry unavailable", 1, nil, false, "Coverage matching timed out after 10 minutes."},
		{"maximum", 2, nil, true, "Coverage matching timed out after 15 minutes."},
		{"later maximum", 16, nil, true, "Coverage matching timed out after 15 minutes."},
		{"initial already at ten", 0, &configured, true, "Coverage matching timed out after 10 minutes."},
		{"legacy unknown initial", 0, nil, true, "Coverage matching timed out."},
		{"legacy maximum without retry provenance", 0, &historicalMaximum, true, "Coverage matching timed out."},
		{"private stored text", 0, &private, true, "Coverage matching timed out."},
		{"legacy retry ignores raw text", 1, &private, true, "Coverage matching timed out after 10 minutes. 15 minutes will be allowed on the next retry."},
		{"invalid negative counter", -1, nil, true, "Coverage matching timed out."},
		{"invalid counter", 17, nil, true, "Coverage matching timed out."},
	} {
		t.Run(fixture.name, func(t *testing.T) {
			if got := syncapi.CoverageTimeoutSummary(fixture.retries, fixture.stored, fixture.allowed); got != fixture.want {
				t.Fatalf("got %q, want %q", got, fixture.want)
			}
		})
	}
}

func TestCoverageTimeoutSummaryPreservesSharedWorkerDetailAndGuidance(t *testing.T) {
	p := coverage.EvaluationProgress{Stage: coverage.EvaluationIncidentRead, Phase: coverage.EvaluationPrimary,
		Window: 12, PlannedWindows: 95, Attempt: 2, Start: 1397, End: 1461,
		CompletedWindows: 11, OriginalPoints: 14398, SampledPoints: 12000}
	const detail = " Last evaluation: incident-read; primary window 12 (initial plan 95), attempt 2, sampled offsets [1397,1461); completed windows 11; points 14398 original/12000 sampled."
	for _, test := range []struct {
		name     string
		budget   time.Duration
		retries  int
		canRetry bool
		guidance string
	}{
		{"initial", 6 * time.Minute, 0, true, " 10 minutes will be allowed on the next retry."},
		{"initial ineligible", 6 * time.Minute, 0, false, ""},
		{"initial configured at ten", 10 * time.Minute, 0, true, ""},
		{"first retry", 10 * time.Minute, 1, true, " 15 minutes will be allowed on the next retry."},
		{"first retry ineligible", 10 * time.Minute, 1, false, ""},
		{"capped", 15 * time.Minute, 2, true, ""},
		{"later capped", 15 * time.Minute, 16, true, ""},
		{"unknown historical budget", 0, 0, true, ""},
	} {
		t.Run(test.name, func(t *testing.T) {
			stored := coverage.TimeoutFailureSummaryWithProgress(test.budget, p)
			want := coverage.TimeoutFailureSummary(test.budget) + detail + test.guidance
			got := syncapi.CoverageTimeoutSummary(test.retries, &stored, test.canRetry)
			if got != want || len(got) > 512 {
				t.Fatalf("worker detail/budget/guidance changed: got %q, want %q", got, want)
			}
		})
	}
	stored := coverage.TimeoutFailureSummaryWithProgress(6*time.Minute, p)
	// Retry ancestry keeps precedence over a recorded initial allowance.
	want := coverage.TimeoutFailureSummary(10*time.Minute) + detail + " 15 minutes will be allowed on the next retry."
	if got := syncapi.CoverageTimeoutSummary(1, &stored, true); got != want {
		t.Fatalf("retry-budget inference changed: got %q, want %q", got, want)
	}
	for _, retries := range []int{-1, 17} {
		if got := syncapi.CoverageTimeoutSummary(retries, &stored, true); got != coverage.TimeoutFailureSummary(0) {
			t.Fatalf("invalid retry ancestry exposed a stored detail: %q", got)
		}
	}
}

func TestCoverageTimeoutSummaryDiscardsMalformedOrPrivateDetails(t *testing.T) {
	p := coverage.EvaluationProgress{Stage: coverage.EvaluationCandidatesRead, Phase: coverage.EvaluationPrimary,
		Window: 1, PlannedWindows: 3, Attempt: 1, Start: 0, End: 128, OriginalPoints: 321, SampledPoints: 321}
	valid := coverage.TimeoutFailureSummaryWithProgress(6*time.Minute, p)
	for _, stored := range []string{
		valid + " /private/route-path password-canary",
		valid + "\n",
		valid + valid,
		strings.Replace(valid, "candidate-read", "unknown", 1),
		strings.Replace(valid, "candidate-read", "/private/route-path", 1),
		strings.Replace(valid, "primary window", "private-phase window", 1),
		strings.Replace(valid, "attempt 1", "attempt 17", 1),
		strings.Replace(valid, "window 1", "window -1", 1),
		strings.Replace(valid, "321 original", "1000001 original", 1),
		strings.Replace(valid, "321 sampled", "322 sampled", 1),
		strings.Replace(valid, "[0,128)", "[128,0)", 1),
		strings.Replace(valid, "[0,128)", "[0,128.0)", 1),
		strings.Replace(valid, "attempt 1", "attempt 01", 1),
	} {
		for _, test := range []struct {
			retries int
			want    string
		}{
			{0, coverage.TimeoutFailureSummary(0)},
			{1, coverage.TimeoutFailureSummary(10*time.Minute) + " 15 minutes will be allowed on the next retry."},
			{2, coverage.TimeoutFailureSummary(15 * time.Minute)},
		} {
			if got := syncapi.CoverageTimeoutSummary(test.retries, &stored, true); got != test.want {
				t.Errorf("malformed/private detail or inferred allowance escaped: stored=%q retries=%d got=%q want=%q", stored, test.retries, got, test.want)
			}
		}
	}
}
