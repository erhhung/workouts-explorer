package coverage

import (
	"context"
	"time"
)

// EvaluationStage is a closed vocabulary. Diagnostics never retain matcher data
// or errors, and unknown values can only be published as "unknown".
type EvaluationStage uint8

const (
	EvaluationUnknown EvaluationStage = iota
	EvaluationSetup
	EvaluationSampling
	EvaluationCandidatesRead
	EvaluationCandidatesProcess
	EvaluationGraphExpand
	EvaluationIncidentRead
	EvaluationGraphBuild
	EvaluationGraphCompile
	EvaluationPathDecode
	EvaluationRepairAccessory
	EvaluationRepairRoad
	EvaluationRepairPath
	EvaluationRepairParking
	EvaluationRepairEndpoints
	EvaluationSupplementalTurns
	EvaluationSupplementalTangents
	EvaluationClipping
	EvaluationClipValidation
	EvaluationUnavailableRegions
	EvaluationComplete
	evaluationStageCount
)

func (s EvaluationStage) String() string {
	switch s {
	case EvaluationSetup:
		return "setup"
	case EvaluationSampling:
		return "sampling"
	case EvaluationCandidatesRead:
		return "candidate-read"
	case EvaluationCandidatesProcess:
		return "candidate-processing"
	case EvaluationGraphExpand:
		return "graph-expansion"
	case EvaluationIncidentRead:
		return "incident-read"
	case EvaluationGraphBuild:
		return "graph-build"
	case EvaluationGraphCompile:
		return "graph-compilation"
	case EvaluationPathDecode:
		return "path-decoding"
	case EvaluationRepairAccessory:
		return "repair-accessory"
	case EvaluationRepairRoad:
		return "repair-road"
	case EvaluationRepairPath:
		return "repair-path"
	case EvaluationRepairParking:
		return "repair-parking"
	case EvaluationRepairEndpoints:
		return "repair-endpoints"
	case EvaluationSupplementalTurns:
		return "supplemental-turns"
	case EvaluationSupplementalTangents:
		return "supplemental-tangents"
	case EvaluationClipping:
		return "clipping"
	case EvaluationClipValidation:
		return "clip-validation"
	case EvaluationUnavailableRegions:
		return "unavailable-regions"
	case EvaluationComplete:
		return "complete"
	default:
		return "unknown"
	}
}

type EvaluationPhase uint8

const (
	EvaluationNoWindow EvaluationPhase = iota
	EvaluationPrimary
	EvaluationSupplemental
)

func (p EvaluationPhase) String() string {
	switch p {
	case EvaluationPrimary:
		return "primary"
	case EvaluationSupplemental:
		return "supplemental"
	default:
		return "none"
	}
}

// EvaluationProgress is a fixed-size, payload-free side channel, not coverage
// evidence. Windows/attempts are one-based; bounds are zero-based sampled-point
// offsets [start,end). PlannedWindows is the initial 128-point/overlap plan,
// not an eventual total after limit recovery. Supplemental windows identify the
// associated accepted primary window. High waters include unsuccessful attempts.
// Reads count matcher-facing calls, including cache hits and repeated attempts;
// row high waters are per returned batch, graph edges are physical edges, and
// expansion layers count completed discovery layers. Stage timings are exclusive
// client wall time, including a failed/in-flight read, never database CPU time.
type EvaluationProgress struct {
	Stage                                    EvaluationStage
	Phase                                    EvaluationPhase
	Window, Attempt, Start, End              int
	PlannedWindows, CompletedWindows         int
	OriginalPoints, SampledPoints            int
	CandidateReads, IncidentReads, ClipReads int
	CandidateRows, CandidateRowsHighWater    int
	IncidentRowsHighWater                    int
	GraphNodesHighWater, GraphEdgesHighWater int
	ExpansionLayersHighWater                 int
	ElapsedMillis, ActiveStageMillis         int64
	StageWallMillis                          [evaluationStageCount]int64
}

// EvaluationDiagnostics is owned by one evaluation goroutine. Read Snapshot only
// after Evaluate returns. Nil receivers do no clock reads or allocations. Storage
// is constant, regardless of route length, candidates, retries or graph size.
type EvaluationDiagnostics struct {
	progress                  EvaluationProgress
	done                      <-chan struct{}
	started, entered, stopped time.Time
	wall                      [evaluationStageCount]time.Duration
}

func (d *EvaluationDiagnostics) Begin(ctx context.Context, original int) {
	if d == nil {
		return
	}
	*d = EvaluationDiagnostics{progress: EvaluationProgress{OriginalPoints: original}, done: ctx.Done()}
	d.started = time.Now()
	d.Enter(EvaluationSetup)
}

func (d *EvaluationDiagnostics) Enter(stage EvaluationStage) {
	if d == nil || d.started.IsZero() || !d.stopped.IsZero() {
		return
	}
	// Repair helpers cooperatively become no-ops after cancellation. Do not let
	// subsequent helpers hide the stage that was actually interrupted. Done does
	// not add Err checkpoints to callers' cancellation behavior.
	if !d.entered.IsZero() && d.interrupted() {
		return
	}
	if stage >= evaluationStageCount {
		stage = EvaluationUnknown
	}
	now := time.Now()
	if !d.entered.IsZero() {
		d.wall[d.progress.Stage] += now.Sub(d.entered)
	}
	d.progress.Stage, d.entered = stage, now
}

// Finish freezes elapsed time but preserves the last stage on failure.
func (d *EvaluationDiagnostics) Finish() {
	if d == nil || d.started.IsZero() || !d.stopped.IsZero() {
		return
	}
	d.stopped = time.Now()
	d.done = nil
}

func (d *EvaluationDiagnostics) interrupted() bool {
	select {
	case <-d.done:
		return true
	default:
		return false
	}
}

func (d *EvaluationDiagnostics) Snapshot() EvaluationProgress {
	if d == nil || d.started.IsZero() {
		return EvaluationProgress{}
	}
	p := d.progress
	now := d.stopped
	if now.IsZero() {
		now = time.Now()
	}
	p.ElapsedMillis = now.Sub(d.started).Milliseconds()
	p.ActiveStageMillis = now.Sub(d.entered).Milliseconds()
	for i, elapsed := range d.wall {
		if EvaluationStage(i) == p.Stage {
			elapsed += now.Sub(d.entered)
		}
		p.StageWallMillis[i] = elapsed.Milliseconds()
	}
	return p
}

func (d *EvaluationDiagnostics) Sampled(count, planned int) {
	if d != nil {
		d.progress.SampledPoints, d.progress.PlannedWindows = count, planned
	}
}

func (d *EvaluationDiagnostics) Window(phase EvaluationPhase, ordinal int) {
	if d == nil || d.interrupted() {
		return
	}
	d.progress.Phase, d.progress.Window = phase, ordinal
	d.progress.Attempt, d.progress.Start, d.progress.End = 0, 0, 0
}

func (d *EvaluationDiagnostics) Attempt(start, end int) {
	if d == nil || d.interrupted() {
		return
	}
	d.progress.Attempt++
	d.progress.Start, d.progress.End = start, end
}

func (d *EvaluationDiagnostics) CompletedWindow() {
	if d != nil {
		d.progress.CompletedWindows++
	}
}

func (d *EvaluationDiagnostics) Read(stage EvaluationStage) {
	if d == nil {
		return
	}
	d.Enter(stage)
	switch stage {
	case EvaluationCandidatesRead:
		d.progress.CandidateReads++
	case EvaluationIncidentRead:
		d.progress.IncidentReads++
	case EvaluationClipping:
		d.progress.ClipReads++
	}
}

func (d *EvaluationDiagnostics) Candidates(rows int) {
	if d == nil {
		return
	}
	d.progress.CandidateRows += rows
	d.progress.CandidateRowsHighWater = max(d.progress.CandidateRowsHighWater, rows)
}

func (d *EvaluationDiagnostics) IncidentRows(rows int) {
	if d != nil {
		d.progress.IncidentRowsHighWater = max(d.progress.IncidentRowsHighWater, rows)
	}
}

func (d *EvaluationDiagnostics) Graph(nodes, edges, layers int) {
	if d == nil {
		return
	}
	d.progress.GraphNodesHighWater = max(d.progress.GraphNodesHighWater, nodes)
	d.progress.GraphEdgesHighWater = max(d.progress.GraphEdgesHighWater, edges)
	d.progress.ExpansionLayersHighWater = max(d.progress.ExpansionLayersHighWater, layers)
}
