package coverage

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const timeoutDetailCountLimit = 1_000_000
const timeoutDetailAttemptLimit = 16

// Exact ASCII grammar, including canonical unsigned decimal numbers and an
// end-of-input anchor. Length is checked before matching any stored summary.
const timeoutDetailNumber = `(0|[1-9][0-9]{0,6})`

var timeoutDetailPattern = regexp.MustCompile(`\A Last evaluation: ([a-z-]{1,32})` +
	`(?:; (primary|supplemental) window ` + timeoutDetailNumber +
	` \(initial plan ` + timeoutDetailNumber + `\), attempt ` + timeoutDetailNumber +
	`, sampled offsets \[` + timeoutDetailNumber + `,` + timeoutDetailNumber + `\))?` +
	`; completed windows ` + timeoutDetailNumber + `; points ` + timeoutDetailNumber +
	` original/` + timeoutDetailNumber + ` sampled\.\z`)

// TimeoutFailureSummaryWithProgress emits only a bounded, validated evaluation
// location. Unknown stages/phases or invalid counts fall back to the budget-only
// summary. Callers use this only for a timeout during evaluation, not later stages.
func TimeoutFailureSummaryWithProgress(budget time.Duration, progress EvaluationProgress) string {
	// Only fields that appear in the detail participate in its contract. No-window
	// stages deliberately omit any stale attempt/bounds left by matching work.
	p := EvaluationProgress{Stage: progress.Stage, Phase: progress.Phase,
		CompletedWindows: progress.CompletedWindows, OriginalPoints: progress.OriginalPoints,
		SampledPoints: progress.SampledPoints}
	if p.Phase != EvaluationNoWindow {
		p.Window, p.Attempt, p.Start, p.End = progress.Window, progress.Attempt, progress.Start, progress.End
		p.PlannedWindows = progress.PlannedWindows
	}
	base := TimeoutFailureSummary(budget)
	if !validTimeoutDetailProgress(p) {
		return base
	}
	return base + formatTimeoutEvaluationDetail(p)
}

func formatTimeoutEvaluationDetail(p EvaluationProgress) string {
	detail := fmt.Sprintf(" Last evaluation: %s", p.Stage.String())
	if p.Phase != EvaluationNoWindow {
		detail += fmt.Sprintf("; %s window %d (initial plan %d), attempt %d, sampled offsets [%d,%d)",
			p.Phase.String(), p.Window, p.PlannedWindows, p.Attempt, p.Start, p.End)
	}
	return detail + fmt.Sprintf("; completed windows %d; points %d original/%d sampled.",
		p.CompletedWindows, p.OriginalPoints, p.SampledPoints)
}

func validTimeoutDetailProgress(p EvaluationProgress) bool {
	if p.Stage < EvaluationSetup || p.Stage >= EvaluationComplete {
		return false
	}
	for _, count := range [...]int{p.Window, p.PlannedWindows, p.CompletedWindows, p.OriginalPoints, p.SampledPoints, p.Start, p.End} {
		if count < 0 || count > timeoutDetailCountLimit {
			return false
		}
	}
	if p.SampledPoints > p.OriginalPoints || p.CompletedWindows > p.SampledPoints || p.PlannedWindows > p.SampledPoints {
		return false
	}
	switch p.Phase {
	case EvaluationNoWindow:
		return p.Window == 0 && p.Attempt == 0 && p.Start == 0 && p.End == 0
	case EvaluationPrimary, EvaluationSupplemental:
		if p.Window < 1 || p.Window > p.SampledPoints || p.Attempt < 0 || p.Attempt > timeoutDetailAttemptLimit || p.End > p.SampledPoints {
			return false
		}
		if p.Phase == EvaluationPrimary && p.Window > p.CompletedWindows+1 || p.Phase == EvaluationSupplemental && p.Window > p.CompletedWindows {
			return false
		}
		if p.Attempt == 0 {
			return p.Start == 0 && p.End == 0
		}
		return p.Start < p.End
	default:
		return false
	}
}

// ParseTimeoutFailureSummary accepts a complete budget-only summary or the exact
// safe grammar emitted above. A successful detail is re-rendered from validated
// labels/numbers; no arbitrary stored text is returned. Budget zero means unknown.
func ParseTimeoutFailureSummary(summary string) (budget time.Duration, detail string, ok bool) {
	if len(summary) > 512 {
		return 0, "", false
	}
	for _, allowance := range [...]time.Duration{0, 6 * time.Minute, 10 * time.Minute, 15 * time.Minute} {
		base := TimeoutFailureSummary(allowance)
		if summary == base {
			return allowance, "", true
		}
		if !strings.HasPrefix(summary, base+" Last evaluation: ") {
			continue
		}
		parts := timeoutDetailPattern.FindStringSubmatch(summary[len(base):])
		if parts == nil {
			return 0, "", false
		}
		var p EvaluationProgress
		for stage := EvaluationSetup; stage < EvaluationComplete; stage++ {
			if parts[1] == stage.String() {
				p.Stage = stage
				break
			}
		}
		fields := [...]*int{&p.Window, &p.PlannedWindows, &p.Attempt, &p.Start, &p.End, &p.CompletedWindows, &p.OriginalPoints, &p.SampledPoints}
		for i, target := range fields {
			if parts[i+3] == "" {
				continue
			}
			value, err := strconv.Atoi(parts[i+3])
			if err != nil {
				return 0, "", false
			}
			*target = value
		}
		switch parts[2] {
		case "primary":
			p.Phase = EvaluationPrimary
		case "supplemental":
			p.Phase = EvaluationSupplemental
		}
		if !validTimeoutDetailProgress(p) {
			return 0, "", false
		}
		detail = formatTimeoutEvaluationDetail(p)
		if base+detail != summary {
			return 0, "", false
		}
		return allowance, detail, true
	}
	return 0, "", false
}
