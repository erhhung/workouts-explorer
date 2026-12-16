package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/erhhung/workouts-explorer/internal/osm"
)

type finishReporter struct {
	err    error
	events []osm.UpdateProgress
}

func (r *finishReporter) Report(_ context.Context, event osm.UpdateProgress) error {
	r.events = append(r.events, event)
	return r.err
}

func TestAcknowledgedAdministrativeStopsExitCleanly(t *testing.T) {
	realFailure := errors.New("fixture pipeline or cleanup failure")
	for _, test := range []struct {
		name, outcome  string
		update, report error
		want           int
	}{
		{"succeeded", "succeeded", nil, nil, 0},
		{"pause", "paused", errPausedByAdministrator, nil, 0},
		{"wrapped pause", "paused", fmt.Errorf("OSM stage: %w", errPausedByAdministrator), nil, 0},
		{"repeated pause causes", "paused", errors.Join(errPausedByAdministrator, errPausedByAdministrator), nil, 0},
		{"cancel", "canceled", errCanceledByAdministrator, nil, 0},
		{"real failure with pause intent", "paused", realFailure, nil, 1},
		{"cleanup failure", "canceled", realFailure, nil, 1},
		{"unacknowledged pause", "paused", errPausedByAdministrator, errControlUnavailable, 1},
		{"unacknowledged cancel", "canceled", errCanceledByAdministrator, errControlUnavailable, 1},
		{"mixed failure", "paused", errors.Join(errPausedByAdministrator, realFailure), nil, 1},
		{"control failure wrapping pause", "paused", &managedControlError{cause: errPausedByAdministrator, message: "fixture control failure"}, nil, 1},
		{"wrong administrative cause", "paused", errCanceledByAdministrator, nil, 1},
		{"ordinary shutdown", "failed", context.Canceled, nil, 1},
		{"matching text is not authority", "paused", errors.New(errPausedByAdministrator.Error()), nil, 1},
	} {
		t.Run(test.name, func(t *testing.T) {
			reporter := &finishReporter{err: test.report}
			var stdout, stderr bytes.Buffer
			err := reportManagedFinish(context.Background(), reporter, osm.UpdateProgress{Type: "finish", Outcome: test.outcome}, test.update, &stdout)
			if code := commandExitCode(err, &stderr, func(string) error { return nil }); code != test.want {
				t.Fatalf("exit=%d want=%d error=%v", code, test.want, err)
			}
			if len(reporter.events) != 1 || reporter.events[0].Outcome != test.outcome || reporter.events[0].Promoted {
				t.Fatalf("stop was relabeled as a promotion: %+v", reporter.events)
			}
			if test.want == 0 {
				if stderr.Len() != 0 {
					t.Fatalf("clean stop wrote an error: %s", stderr.String())
				}
				if test.update != nil && !strings.Contains(stdout.String(), "stopped cleanly") {
					t.Fatalf("missing informational stop log: %s", stdout.String())
				}
			} else if stderr.Len() == 0 {
				t.Fatal("real failure was suppressed")
			}
		})
	}
}

func TestCommandControlFailuresKeepTerminationEvidence(t *testing.T) {
	failure := &managedControlError{cause: errors.New("fixture control failure"), message: "Application database heartbeat failed: fixture"}
	var stderr bytes.Buffer
	var termination string
	if code := commandExitCode(failure, &stderr, func(message string) error { termination = message; return nil }); code != 1 || termination != failure.Error() || !strings.Contains(stderr.String(), failure.Error()) {
		t.Fatalf("control failure evidence lost: exit message=%q stderr=%q", termination, stderr.String())
	}
}

type maintenanceProgress struct {
	events []osm.UpdateProgress
}

func (p *maintenanceProgress) Report(_ context.Context, event osm.UpdateProgress) error {
	p.events = append(p.events, event)
	return nil
}

type maintenanceStore struct {
	progress *maintenanceProgress
	fail     string
}

func (s maintenanceStore) check(timing string) error {
	for _, event := range s.progress.events {
		if event.Completed {
			return errors.New("maintenance began after reporting completion")
		}
	}
	if len(s.progress.events) == 0 || s.progress.events[0].Type != "start" || s.progress.events[0].Task != len(osm.UpdateTasks) {
		return errors.New("maintenance did not reopen the final task")
	}
	if s.fail == timing {
		return errors.New("fixture maintenance failed")
	}
	return nil
}

func (s maintenanceStore) ProcessStorageGC(ctx context.Context) error {
	return s.checkContext(ctx, "cleanup")
}
func (s maintenanceStore) RefreshStatistics(ctx context.Context) error {
	return s.checkContext(ctx, "statistics")
}
func (s maintenanceStore) checkContext(ctx context.Context, phase string) error {
	deadline, ok := ctx.Deadline()
	if !ok || time.Until(deadline) < 89*time.Minute || time.Until(deadline) > 90*time.Minute {
		return errors.New("retry finalization did not receive an independent bounded maintenance budget")
	}
	return s.check(phase)
}

func TestPromotedMaintenanceReopensFinalTaskAndCompletesOnlyOnSuccess(t *testing.T) {
	for _, failure := range []string{"", "cleanup", "statistics"} {
		t.Run(failure, func(t *testing.T) {
			progress := &maintenanceProgress{}
			err := finishPromotedMaintenance(context.Background(), progress, maintenanceStore{progress: progress, fail: failure})
			if (err != nil) != (failure != "") {
				t.Fatal(err)
			}
			last := progress.events[len(progress.events)-1]
			if last.Completed != (failure == "") || (last.Completed && last.Type != "settled") {
				t.Fatal("incorrect final completion boundary", last)
			}
		})
	}
}
