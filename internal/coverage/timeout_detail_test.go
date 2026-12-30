package coverage

import (
	"strings"
	"testing"
	"time"
)

func timeoutDetailFixture() EvaluationProgress {
	return EvaluationProgress{Stage: EvaluationIncidentRead, Phase: EvaluationPrimary,
		Window: 12, PlannedWindows: 95, Attempt: 2, Start: 1397, End: 1461,
		CompletedWindows: 11, OriginalPoints: 14398, SampledPoints: 12000}
}

func TestTimeoutDetailRoundTrip(t *testing.T) {
	for stage := EvaluationSetup; stage < EvaluationComplete; stage++ {
		for _, phase := range []EvaluationPhase{EvaluationNoWindow, EvaluationPrimary, EvaluationSupplemental} {
			for _, budget := range []time.Duration{0, 6 * time.Minute, 10 * time.Minute, 15 * time.Minute} {
				p := timeoutDetailFixture()
				p.Stage, p.Phase = stage, phase
				if phase == EvaluationSupplemental {
					p.Window = 11
				}
				summary := TimeoutFailureSummaryWithProgress(budget, p)
				gotBudget, detail, ok := ParseTimeoutFailureSummary(summary)
				if !ok || gotBudget != budget || detail == "" || summary != TimeoutFailureSummary(budget)+detail || len(summary) > 512 {
					t.Fatalf("failed round trip: stage=%s phase=%s summary=%q budget=%s detail=%q valid=%t", stage, phase, summary, gotBudget, detail, ok)
				}
			}
		}
	}
	for _, budget := range []time.Duration{0, 6 * time.Minute, 10 * time.Minute, 15 * time.Minute} {
		got, detail, ok := ParseTimeoutFailureSummary(TimeoutFailureSummary(budget))
		if !ok || got != budget || detail != "" {
			t.Fatalf("legacy budget-only summary changed: budget=%s detail=%q valid=%t", got, detail, ok)
		}
	}
}

func TestTimeoutDetailNumericBoundsAndUnstartedAttempt(t *testing.T) {
	for _, p := range []EvaluationProgress{
		{Stage: EvaluationSetup, OriginalPoints: timeoutDetailCountLimit},
		{Stage: EvaluationCandidatesRead, Phase: EvaluationPrimary, Window: 1, PlannedWindows: 1,
			OriginalPoints: 128, SampledPoints: 128},
		{Stage: EvaluationCandidatesRead, Phase: EvaluationPrimary, Window: 1, PlannedWindows: 1,
			Attempt: 1, Start: 0, End: 128, OriginalPoints: 128, SampledPoints: 128},
		{Stage: EvaluationIncidentRead, Phase: EvaluationPrimary, Window: timeoutDetailCountLimit,
			PlannedWindows: timeoutDetailCountLimit, Attempt: timeoutDetailAttemptLimit,
			Start: timeoutDetailCountLimit - 1, End: timeoutDetailCountLimit,
			CompletedWindows: timeoutDetailCountLimit - 1, OriginalPoints: timeoutDetailCountLimit,
			SampledPoints: timeoutDetailCountLimit},
	} {
		summary := TimeoutFailureSummaryWithProgress(6*time.Minute, p)
		_, detail, ok := ParseTimeoutFailureSummary(summary)
		guidance := " 10 minutes will be allowed on the next retry."
		if !ok || detail == "" || len(summary)+len(guidance) > 512 {
			t.Fatalf("valid bounded progress was lost or oversized: progress=%+v summary=%q", p, summary)
		}
	}
}

func TestTimeoutDetailRejectsNoncanonicalOrPrivateStoredText(t *testing.T) {
	base := TimeoutFailureSummary(6 * time.Minute)
	valid := TimeoutFailureSummaryWithProgress(6*time.Minute, timeoutDetailFixture())
	for _, bad := range []string{
		"driver error containing /private/route-path",
		base + " /private/path credentials-canary",
		valid + " /private/path",
		valid + "\n",
		valid + valid,
		" " + valid,
		strings.Replace(valid, "incident-read", "unknown", 1),
		strings.Replace(valid, "incident-read", "complete", 1),
		strings.Replace(valid, "incident-read", "private-stage", 1),
		strings.Replace(valid, "incident-read", "/private/path", 1),
		strings.Replace(valid, "incident-read", "incident-read\nSELECT password", 1),
		strings.Replace(valid, "primary window", "none window", 1),
		strings.Replace(valid, "primary window", "private-phase window", 1),
		strings.Replace(valid, "window 12", "window 0", 1),
		strings.Replace(valid, "window 12", "window 13", 1),
		strings.Replace(valid, "window 12", "window 1000001", 1),
		strings.Replace(valid, "window 12", "window 012", 1),
		strings.Replace(valid, "window 12", "window +12", 1),
		strings.Replace(valid, "window 12", "window -12", 1),
		strings.Replace(valid, "window 12", "window 12.0", 1),
		strings.Replace(valid, "window 12", "window 1e1", 1),
		strings.Replace(valid, "window 12", "window １２", 1),
		strings.Replace(valid, "plan 95", "plan 12001", 1),
		strings.Replace(valid, "attempt 2", "attempt 17", 1),
		strings.Replace(valid, "attempt 2", "attempt 0", 1),
		strings.Replace(valid, "[1397,1461)", "[1461,1397)", 1),
		strings.Replace(valid, "[1397,1461)", "[1397,12001)", 1),
		strings.Replace(valid, "completed windows 11", "completed windows -1", 1),
		strings.Replace(valid, "completed windows 11", "completed windows 12001", 1),
		strings.Replace(valid, "14398 original", "1000001 original", 1),
		strings.Replace(valid, "12000 sampled", "14399 sampled", 1),
		strings.Replace(valid, "12000 sampled", strings.Repeat("9", 1000)+" sampled", 1),
		strings.Replace(valid, "6 minutes", "8 minutes", 1),
		strings.Replace(valid, "6 minutes", "06 minutes", 1),
		strings.Replace(valid, "; points", ";  points", 1),
		strings.TrimSuffix(valid, "."),
	} {
		if budget, detail, ok := ParseTimeoutFailureSummary(bad); ok || budget != 0 || detail != "" {
			t.Errorf("unsafe stored summary accepted: %q => budget=%s detail=%q valid=%t", bad, budget, detail, ok)
		}
	}
}

func TestTimeoutDetailFormatterFailsClosedForInvalidProgress(t *testing.T) {
	for _, mutate := range []func(*EvaluationProgress){
		func(p *EvaluationProgress) { p.Stage = EvaluationUnknown },
		func(p *EvaluationProgress) { p.Stage = EvaluationComplete },
		func(p *EvaluationProgress) { p.Stage = 255 },
		func(p *EvaluationProgress) { p.Phase = 255 },
		func(p *EvaluationProgress) { p.Attempt = -1 },
		func(p *EvaluationProgress) { p.Attempt = timeoutDetailAttemptLimit + 1 },
		func(p *EvaluationProgress) { p.OriginalPoints = timeoutDetailCountLimit + 1 },
		func(p *EvaluationProgress) { p.SampledPoints = p.OriginalPoints + 1 },
		func(p *EvaluationProgress) { p.End = p.Start },
	} {
		p := timeoutDetailFixture()
		mutate(&p)
		if got := TimeoutFailureSummaryWithProgress(6*time.Minute, p); got != TimeoutFailureSummary(6*time.Minute) {
			t.Errorf("invalid progress was serialized: %+v => %q", p, got)
		}
	}
}
