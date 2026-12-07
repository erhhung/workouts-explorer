package database

import (
	"context"

	connectionimpl "github.com/erhhung/workouts-explorer/internal/database/internal/connection"
	"github.com/jackc/pgx/v5/pgxpool"
)

// IsRetryableOSMConnectionError recognizes raw and sanitized connection failures.
// Callers must check their parent context before retrying a bounded reader timeout.
// Authentication, permissions, workload SQL errors and cancellation are not retried.
// Every branch must be retryable; unknown or incomplete branches fail closed.
func IsRetryableOSMConnectionError(err error) bool {
	return connectionimpl.IsRetryableOSMConnectionError(err)
}
func Open(ctx context.Context, databaseURL, applicationName string) (*pgxpool.Pool, error) {
	return connectionimpl.Open(ctx, databaseURL, applicationName)
}

// OpenOSMReader opens a lazy OSM pool. With useReadReplicasOnly, databaseURL
// should name the all-node headless DNS service (or list all possible hosts).
// Role is checked at connection and checkout, not during an acquired connection
// or transaction: promotion cannot reroute an in-flight transaction.
// DNS shuffling spreads new connections, not individual jobs, among standbys.
// Callers must use RedactOSMConnectionError before exposing acquisition errors;
// connection/acquisition telemetry is sanitized, but pgxpool returns raw errors.
func OpenOSMReader(ctx context.Context, databaseURL, applicationName string, maxConns int32, useReadReplicasOnly bool) (*pgxpool.Pool, error) {
	return connectionimpl.OpenOSMReader(ctx, databaseURL, applicationName, maxConns, useReadReplicasOnly)
}
func OpenWithMaxConns(ctx context.Context, databaseURL, applicationName string, maxConns int32) (*pgxpool.Pool, error) {
	return connectionimpl.OpenWithMaxConns(ctx, databaseURL, applicationName, maxConns)
}

// RedactOSMConnectionError removes private details from driver connection errors
// before logging them. Other errors, including workload SQL errors, are unchanged.
// Its bounded unwrap graph contains only safe classification metadata; consumers
// must inspect all branches rather than letting an incidental deadline win. An
// uninspectable (cyclic or over-budget) graph is also redacted and fails closed.
func RedactOSMConnectionError(err error) error {
	return connectionimpl.RedactOSMConnectionError(err)
}
