package coverage

import "time"

// TimeoutFailureSummary only publishes the defined whole-minute allowances.
func TimeoutFailureSummary(budget time.Duration) string {
	switch budget {
	case 6 * time.Minute:
		return "Coverage matching timed out after 6 minutes."
	case 10 * time.Minute:
		return "Coverage matching timed out after 10 minutes."
	case 15 * time.Minute:
		return "Coverage matching timed out after 15 minutes."
	default:
		return "Coverage matching timed out."
	}
}
