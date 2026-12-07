package sync_test

import (
	"testing"
	"time"

	syncapi "github.com/erhhung/workouts-explorer/api/internal/user/sync"
	"github.com/erhhung/workouts-explorer/internal/coverage"
)

func TestCoverageTimeoutSummaryUsesDefinedAllowancesAndEligibility(t *testing.T) {
	initial := coverage.TimeoutFailureSummary(6 * time.Minute)
	configured := coverage.TimeoutFailureSummary(10 * time.Minute)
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
