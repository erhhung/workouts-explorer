package coverage

import (
	"testing"
	"time"
)

func TestTimeoutFailureSummaryDoesNotRoundElapsedOrCustomDurations(t *testing.T) {
	for _, budget := range []time.Duration{0, -time.Second, 5 * time.Second, 90 * time.Second, 8 * time.Minute, 10*time.Minute + time.Millisecond, 16 * time.Minute} {
		if got := TimeoutFailureSummary(budget); got != "Coverage matching timed out." {
			t.Fatalf("undefined whole-minute allowance %s became %q", budget, got)
		}
	}
}
