package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"strings"
	"testing"
	"time"

	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type heartbeatDB func(context.Context) pgx.Row

func (f heartbeatDB) QueryRow(ctx context.Context, _ string, _ ...any) pgx.Row { return f(ctx) }

type heartbeatRow struct {
	intent string
	err    error
}

func (r heartbeatRow) Scan(values ...any) error {
	if r.err != nil {
		return r.err
	}
	*values[0].(*[]byte) = []byte(fmt.Sprintf(`{"intent":%q}`, r.intent))
	return nil
}

func TestHeartbeatFailureThresholdConfiguration(t *testing.T) {
	for _, value := range []string{"", "1", "3", "7", "100", "0", "-1", "101", "1.5", "three"} {
		t.Run(value, func(t *testing.T) {
			got, err := heartbeatFailureThreshold(func(string) string { return value })
			want := map[string]int{"": 3, "1": 1, "3": 3, "7": 7, "100": 100}[value]
			if (err != nil) != (want == 0) || got != want {
				t.Fatalf("threshold=%d err=%v want=%d", got, err, want)
			}
		})
	}
}

func TestHeartbeatConsecutiveFailuresResetOnSuccessAndPreserveCause(t *testing.T) {
	for _, threshold := range []int{1, 3, 5} {
		t.Run(fmt.Sprint(threshold), func(t *testing.T) {
			work, cancel := context.WithCancelCause(context.Background())
			defer cancel(nil)
			transient := errors.New("read tcp 10.0.0.1:5432: connection reset by peer")
			sequence := make([]error, 0, 2*threshold)
			for i := 0; i < threshold-1; i++ {
				sequence = append(sequence, transient)
			}
			sequence = append(sequence, nil)
			for i := 0; i < threshold; i++ {
				sequence = append(sequence, transient)
			}
			calls := 0
			control := &managedControl{db: heartbeatDB(func(ctx context.Context) pgx.Row {
				if work.Err() != nil || calls >= len(sequence) {
					t.Fatal("heartbeat stopped too early or continued after threshold")
				}
				deadline, ok := ctx.Deadline()
				if !ok || time.Until(deadline) <= 0 || time.Until(deadline) > 5*time.Second {
					t.Fatal("heartbeat request must have a five-second deadline")
				}
				result := heartbeatRow{intent: "run", err: sequence[calls]}
				calls++
				return result
			})}
			control.intent.Store("run")
			ticks := make(chan time.Time, len(sequence))
			for range sequence {
				ticks <- time.Now()
			}
			var log bytes.Buffer
			control.monitorHeartbeat(context.Background(), ticks, threshold, true, cancel, &log)
			cause := context.Cause(work)
			if calls != len(sequence) || !errors.Is(cause, transient) || !errors.Is(cause, errControlUnavailable) {
				t.Fatalf("calls=%d cause=%v", calls, cause)
			}
			for _, text := range []string{"Application database heartbeat failed:", "connection reset by peer", fmt.Sprintf("%d consecutive failures", threshold)} {
				if !strings.Contains(cause.Error(), text) {
					t.Fatalf("missing %q in %v", text, cause)
				}
			}
			if strings.Contains(cause.Error(), "context canceled") || !strings.Contains(log.String(), fmt.Sprintf("consecutive failures: %d/%d", threshold, threshold)) {
				t.Fatal("cancellation cause or heartbeat diagnostics lost")
			}
			if got := managedOutcomeError(work, fmt.Errorf("stage: %w", work.Err())); got != cause {
				t.Fatalf("cancellation cause overwritten: %v", got)
			}
		})
	}
}

func TestHeartbeatStopsImmediatelyForIntentAndLostAuthority(t *testing.T) {
	for _, intent := range []string{"pause", "cancel", "authority"} {
		t.Run(intent, func(t *testing.T) {
			work, cancel := context.WithCancelCause(context.Background())
			defer cancel(nil)
			result := heartbeatRow{intent: intent}
			if intent == "authority" {
				result.err = &pgconn.PgError{Code: "42501", Message: "invalid updater execution"}
			}
			control := &managedControl{db: heartbeatDB(func(context.Context) pgx.Row { return result })}
			control.intent.Store("run")
			ticks := make(chan time.Time, 1)
			ticks <- time.Now()
			control.monitorHeartbeat(context.Background(), ticks, 3, true, cancel, io.Discard)
			cause := context.Cause(work)
			if cause == nil || strings.Contains(cause.Error(), "context canceled") {
				t.Fatalf("stop intent was delayed or lost: %v", cause)
			}
			if intent == "authority" && !strings.Contains(cause.Error(), "SQLSTATE 42501") {
				t.Fatal("lost execution authority was hidden")
			}
			if intent == "pause" && cause != errPausedByAdministrator || intent == "cancel" && cause != errCanceledByAdministrator {
				t.Fatalf("administrative stop identity was lost: %v", cause)
			}
		})
	}
}

func TestHeartbeatMonitorShutdownDoesNotFailWork(t *testing.T) {
	monitor, stop := context.WithCancel(context.Background())
	work, cancel := context.WithCancelCause(context.Background())
	defer cancel(nil)
	control := &managedControl{db: heartbeatDB(func(ctx context.Context) pgx.Row {
		stop()
		return heartbeatRow{err: ctx.Err()}
	})}
	ticks := make(chan time.Time, 1)
	ticks <- time.Now()
	control.monitorHeartbeat(monitor, ticks, 1, true, cancel, io.Discard)
	if work.Err() != nil {
		t.Fatal("stopping heartbeat monitor falsely failed the operation")
	}
}

func TestControlErrorsRetainDatabaseDetailsWithoutCredentials(t *testing.T) {
	control := &managedControl{token: "capability-canary", secrets: []string{"password-canary"}}
	for _, raw := range []error{
		errors.New("dial tcp: connection refused postgresql://owner:private@database/workouts password-canary capability-canary\n"),
		&pgconn.PgError{Code: "57014", Message: "canceling statement due to statement timeout", Detail: "password-canary"},
		context.DeadlineExceeded,
	} {
		err := control.failure("heartbeat", raw)
		if !errors.Is(err, raw) || !errors.Is(err, errControlUnavailable) || !strings.HasPrefix(err.Error(), "Application database heartbeat failed: ") {
			t.Fatalf("database cause lost: %v", err)
		}
		for _, secret := range []string{"password-canary", "capability-canary", "owner:private", "\n"} {
			if strings.Contains(err.Error(), secret) {
				t.Fatalf("private detail leaked: %s", secret)
			}
		}
	}
	control.db = heartbeatDB(func(context.Context) pgx.Row { return heartbeatRow{err: io.EOF} })
	if _, err := control.event(context.Background(), osm.UpdateProgress{Type: "heartbeat"}); !errors.Is(err, io.EOF) {
		t.Fatalf("database error replaced at RPC boundary: %v", err)
	}
}
