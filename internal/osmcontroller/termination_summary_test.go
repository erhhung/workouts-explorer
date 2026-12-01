package osmcontroller

import "testing"

func TestTerminationSummariesDoNotRepeatTheTaskName(t *testing.T) {
	for _, test := range []struct {
		failure ExecutionFailure
		want    string
	}{
		{ExecutionFailure{Reason: "Error", ExitCode: 1}, "Updater container exited with code 1. Review the updater pod logs for this job."},
		{ExecutionFailure{Reason: "Error", ExitCode: 1, Message: "Application database heartbeat failed: connection reset by peer"}, "Application database heartbeat failed: connection reset by peer"},
		{ExecutionFailure{Reason: "Error", ExitCode: 1, Message: "Application database heartbeat failed: ERROR: invalid updater execution (SQLSTATE 42501)"}, "Application database heartbeat failed: ERROR: invalid updater execution (SQLSTATE 42501)"},
		{ExecutionFailure{Reason: "OOMKilled", ExitCode: 137, Message: "Application database heartbeat failed: timeout"}, "Updater exceeded its configured memory limit (OOMKilled, exit 137)."},
		{ExecutionFailure{Reason: "Evicted"}, "Kubernetes evicted the updater pod. Check node memory and scratch capacity."},
		{ExecutionFailure{Reason: "OOMKilled", ExitCode: 137}, "Updater exceeded its configured memory limit (OOMKilled, exit 137)."},
	} {
		if got := test.failure.Summary(); got != test.want {
			t.Fatalf("summary=%q, want %q", got, test.want)
		}
	}
}
