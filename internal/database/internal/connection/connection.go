package connection

import (
	"context"
	"fmt"
	"time"

	"github.com/exaring/otelpgx"
	"github.com/jackc/pgx/v5/pgxpool"
	semconv "go.opentelemetry.io/otel/semconv/v1.39.0"
)

func Open(ctx context.Context, databaseURL, applicationName string) (*pgxpool.Pool, error) {
	return OpenWithMaxConns(ctx, databaseURL, applicationName, 0)
}

func OpenWithMaxConns(ctx context.Context, databaseURL, applicationName string, maxConns int32) (*pgxpool.Pool, error) {
	poolConfig, err := pgxpool.ParseConfig(databaseURL)
	if err != nil {
		return nil, fmt.Errorf("parse database configuration")
	}
	poolConfig.ConnConfig.RuntimeParams["application_name"] = applicationName
	poolConfig.ConnConfig.Tracer = newTracer()
	if maxConns > 0 {
		poolConfig.MaxConns = maxConns
	}
	pool, err := pgxpool.NewWithConfig(ctx, poolConfig)
	if err != nil {
		return nil, fmt.Errorf("create database pool")
	}
	if err := recordPoolStats(pool, applicationName); err != nil {
		pool.Close()
		return nil, fmt.Errorf("register database pool metrics: %w", err)
	}
	return pool, nil
}

func recordPoolStats(pool otelpgx.PoolStats, applicationName string, options ...otelpgx.StatsOption) error {
	privacyOptions := []otelpgx.StatsOption{
		otelpgx.WithMinimumReadDBStatsInterval(5 * time.Second),
		otelpgx.WithStatsAttributes(semconv.DBClientConnectionPoolName(applicationName)),
	}
	return otelpgx.RecordStats(pool, append(privacyOptions, options...)...)
}

func newTracer(options ...otelpgx.Option) *otelpgx.Tracer {
	privacyOptions := []otelpgx.Option{
		otelpgx.WithDisableSQLStatementInAttributes(),
		otelpgx.WithDisableConnectionDetailsInAttributes(),
		otelpgx.WithSpanNameCtxFunc(func(context.Context, string) string { return "postgresql.query" }),
		otelpgx.WithTrimSQLInSpanName(),
		otelpgx.WithDisableQuerySpanNamePrefix(),
	}
	return otelpgx.NewTracer(append(privacyOptions, options...)...)
}
