package worker

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
)

func TestIngestFenceRetryTransientAcquisition(t *testing.T) {
	attempts, observations := 0, 0
	err := retryIngestFence(context.Background(), time.Second, func(context.Context) error {
		attempts++
		if attempts < 3 {
			return fmt.Errorf("fence: %w", &pgconn.PgError{Code: "55P03"})
		}
		return nil
	}, func(context.Context) error {
		observations++
		return nil
	})
	if err != nil || attempts != 3 || observations != 2 {
		t.Fatalf("attempts=%d observations=%d err=%v", attempts, observations, err)
	}
}

func TestIngestFenceRetryPreservesPermanentFailures(t *testing.T) {
	for _, cause := range []error{
		errLeaseLost, errCancellationRequested,
		&pgconn.PgError{Code: "40001", Message: "source generation changed"},
		&pgconn.PgError{Code: "40001", Message: "workout ownership epoch changed"},
		&pgconn.PgError{Code: "40P01"},
		&pgconn.PgError{Code: "42501"},
		&pgconn.PgError{Code: "55000"},
	} {
		t.Run(cause.Error(), func(t *testing.T) {
			attempts := 0
			err := retryIngestFence(context.Background(), time.Second, func(context.Context) error {
				attempts++
				return cause
			}, func(context.Context) error {
				t.Fatal("permanent failure reached retry observation")
				return nil
			})
			if err != cause || attempts != 1 {
				t.Fatalf("attempts=%d err=%v want=%v", attempts, err, cause)
			}
		})
	}
}

func TestIngestFenceRetryStopsForLostAuthority(t *testing.T) {
	for _, cause := range []error{errLeaseLost, errCancellationRequested} {
		t.Run(cause.Error(), func(t *testing.T) {
			attempts := 0
			err := retryIngestFence(context.Background(), time.Second, func(context.Context) error {
				attempts++
				return &pgconn.PgError{Code: "55P03"}
			}, func(context.Context) error { return cause })
			if err != cause || attempts != 1 {
				t.Fatalf("attempts=%d err=%v want=%v", attempts, err, cause)
			}
		})
	}
}

func TestIngestFenceRetryCancellationDuringBackoff(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	attempts := 0
	err := retryIngestFence(ctx, time.Second, func(context.Context) error {
		attempts++
		return &pgconn.PgError{Code: "55P03"}
	}, func(context.Context) error {
		cancel()
		return nil
	})
	if !errors.Is(err, context.Canceled) || attempts != 1 {
		t.Fatalf("attempts=%d err=%v", attempts, err)
	}
}

func TestIngestFenceRetryBudgetRetainsContentionError(t *testing.T) {
	cause := &pgconn.PgError{Code: "55P03"}
	attempts := 0
	started := time.Now()
	err := retryIngestFence(context.Background(), time.Millisecond, func(context.Context) error {
		attempts++
		return cause
	}, func(context.Context) error { return nil })
	if err != cause || attempts != 1 || time.Since(started) < time.Millisecond {
		t.Fatalf("attempts=%d elapsed=%v err=%v", attempts, time.Since(started), err)
	}
}

func TestIngestFenceRetryAlreadyCanceled(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	err := retryIngestFence(ctx, time.Second, func(context.Context) error {
		t.Fatal("canceled operation acquired a transaction")
		return nil
	}, func(context.Context) error { return nil })
	if !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
}
