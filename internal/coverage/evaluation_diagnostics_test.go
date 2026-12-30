package coverage

import (
	"context"
	"encoding/json"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestMatchOSMDiagnosticsRetainInterruptedCPUStage(t *testing.T) {
	for _, test := range []struct {
		function string
		stage    EvaluationStage
	}{
		{".attributionCandidatesContext", EvaluationCandidatesProcess},
		{".expandOSMGraph", EvaluationGraphExpand},
		{".compileGraphContext", EvaluationGraphCompile},
		{".transitionStates", EvaluationPathDecode},
		{".repairRawSupportedAccessoryShortcuts", EvaluationRepairAccessory},
	} {
		t.Run(test.stage.String(), func(t *testing.T) {
			ctx := newCPUCancelContext(t, test.function, false, 1)
			var d EvaluationDiagnostics
			d.Begin(ctx, 2)
			d.Window(EvaluationPrimary, 1)
			d.Attempt(0, 2)
			options := DefaultOSMEvaluationOptions()
			options.Diagnostics = &d
			result, _, err := MatchOSM(ctx, &fakeOSMTopology{}, []GeographicObservation{
				{Sequence: 1, Longitude: 0.0002}, {Sequence: 2, Longitude: 0.0008},
			}, ExperimentalRules(), options)
			d.Finish()
			assertCPUStopped(t, ctx)
			p := d.Snapshot()
			if err != context.Canceled || !reflect.DeepEqual(result, Result{}) || p.Stage != test.stage ||
				p.Window != 1 || p.Attempt != 1 || p.CandidateRows != 2 {
				t.Fatalf("CPU interruption lost stage or atomicity: result=%+v error=%v progress=%+v", result, err, p)
			}
		})
	}
}

func TestEvaluationDiagnosticsFreezeInterruptedRepairStage(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	var d EvaluationDiagnostics
	d.Begin(ctx, 100)
	d.Window(EvaluationPrimary, 2)
	d.Attempt(127, 255)
	d.Enter(EvaluationRepairParking)
	cancel()
	d.Window(EvaluationNoWindow, 0)
	d.Attempt(0, 1)
	d.Enter(EvaluationRepairEndpoints)
	d.Enter(EvaluationComplete)
	d.Finish()
	p := d.Snapshot()
	if p.Stage != EvaluationRepairParking || p.Phase != EvaluationPrimary || p.Window != 2 || p.Attempt != 1 || p.Start != 127 || p.End != 255 {
		t.Fatalf("cancellation hid interrupted repair: %+v", p)
	}
	time.Sleep(time.Millisecond)
	if d.Snapshot() != p {
		t.Fatal("finished evaluation timing was not frozen")
	}
}

func TestEvaluationDiagnosticsAreExcludedFromOptionsJSON(t *testing.T) {
	options := DefaultOSMEvaluationOptions()
	want, err := json.Marshal(options)
	if err != nil {
		t.Fatal(err)
	}
	options.Diagnostics = &EvaluationDiagnostics{}
	got, err := json.Marshal(options)
	if err != nil || string(got) != string(want) {
		t.Fatalf("observer changed rules JSON: %s %s %v", got, want, err)
	}
	if EvaluationStage(255).String() != "unknown" || EvaluationPhase(255).String() != "none" || strings.Contains(string(got), "Diagnostics") {
		t.Fatal("diagnostics vocabulary or serialization is not closed")
	}
}

func TestNilEvaluationDiagnostics(t *testing.T) {
	var d *EvaluationDiagnostics
	if allocations := testing.AllocsPerRun(100, func() {
		d.Begin(context.Background(), 10)
		d.Enter(EvaluationSetup)
		d.Window(EvaluationPrimary, 1)
		d.Attempt(0, 10)
		d.Read(EvaluationCandidatesRead)
		d.Candidates(10)
		d.IncidentRows(2)
		d.Graph(2, 1, 1)
		d.Sampled(10, 1)
		d.CompletedWindow()
		d.Finish()
		if d.Snapshot() != (EvaluationProgress{}) {
			t.Fatal("nil observer returned progress")
		}
	}); allocations != 0 {
		t.Fatalf("nil diagnostics allocated %v times", allocations)
	}
}
