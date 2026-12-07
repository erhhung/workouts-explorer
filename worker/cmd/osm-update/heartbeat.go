package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/jackc/pgx/v5/pgconn"
)

const defaultHeartbeatFailureThreshold = 3

var (
	errPausedByAdministrator   = errors.New("Region update paused by administrator.")
	errCanceledByAdministrator = errors.New("Region update canceled by administrator.")
)

func heartbeatFailureThreshold(getenv func(string) string) (int, error) {
	value := getenv("OSM_HEARTBEAT_FAILURE_THRESHOLD")
	if value == "" {
		return defaultHeartbeatFailureThreshold, nil
	}
	threshold, err := strconv.Atoi(value)
	if err != nil || threshold < 1 || threshold > 100 {
		return 0, errors.New("OSM_HEARTBEAT_FAILURE_THRESHOLD must be an integer from 1 to 100")
	}
	return threshold, nil
}

type managedControlError struct {
	cause   error
	message string
}

func (e *managedControlError) Error() string        { return e.message }
func (e *managedControlError) Unwrap() error        { return e.cause }
func (e *managedControlError) Is(target error) bool { return target == errControlUnavailable }

var controlDatabaseURL = regexp.MustCompile(`(?i)postgres(?:ql)?://[^\s]+`)

func (c *managedControl) failure(kind string, err error) error {
	detail := err.Error()
	var postgres *pgconn.PgError
	if errors.As(err, &postgres) {
		detail = fmt.Sprintf("%s (SQLSTATE %s)", postgres.Message, postgres.Code)
	}
	for _, secret := range append([]string{c.token}, c.secrets...) {
		if secret != "" {
			detail = strings.ReplaceAll(detail, secret, "[redacted]")
		}
	}
	detail = controlDatabaseURL.ReplaceAllString(detail, "[redacted database URL]")
	detail = strings.Map(func(r rune) rune {
		if r < 0x20 || r == 0x7f {
			return ' '
		}
		return r
	}, detail)
	detail = strings.Join(strings.Fields(detail), " ")
	if runes := []rune(detail); len(runes) > 512 {
		detail = string(runes[:512])
	}
	action := "control request"
	if kind == "heartbeat" {
		action = "heartbeat"
	}
	return &managedControlError{cause: err, message: fmt.Sprintf("Application database %s failed: %s", action, detail)}
}

func startManagedHeartbeat(ctx context.Context, control *managedControl, threshold int, stopOnIntent bool, cancel context.CancelCauseFunc, log io.Writer) func() {
	monitor, stop := context.WithCancel(context.WithoutCancel(ctx))
	done := make(chan struct{})
	go func() {
		defer close(done)
		ticker := time.NewTicker(5 * time.Second)
		defer ticker.Stop()
		control.monitorHeartbeat(monitor, ticker.C, threshold, stopOnIntent, cancel, log)
	}()
	return func() { stop(); <-done }
}

func (c *managedControl) monitorHeartbeat(ctx context.Context, ticks <-chan time.Time, threshold int, stopOnIntent bool, cancel context.CancelCauseFunc, log io.Writer) {
	failures := 0
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticks:
			heartbeat, end := context.WithTimeout(ctx, 5*time.Second)
			_, err := c.event(heartbeat, osm.UpdateProgress{Type: "heartbeat"})
			end()
			if ctx.Err() != nil {
				return
			}
			if stopOnIntent {
				switch c.intent.Load() {
				case "pause":
					cancel(errPausedByAdministrator)
					return
				case "cancel":
					cancel(errCanceledByAdministrator)
					return
				}
			}
			if err == nil {
				failures = 0
				continue
			}
			failures++
			if log != nil {
				_, _ = fmt.Fprintf(log, "%s (consecutive failures: %d/%d)\n", err, failures, threshold)
			}
			var postgres *pgconn.PgError
			lostAuthority := errors.As(err, &postgres) && postgres.Code == "42501"
			if lostAuthority || failures >= threshold {
				cancel(fmt.Errorf("%w (%d consecutive failures)", err, failures))
				return
			}
		}
	}
}

func managedOutcomeError(ctx context.Context, err error) error {
	if err != nil && ctx.Err() != nil && errors.Is(err, ctx.Err()) {
		if cause := context.Cause(ctx); cause != context.Canceled {
			return cause
		}
		return errors.New("Updater shut down before the region operation finished.")
	}
	return err
}
