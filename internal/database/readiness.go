package database

import (
	"context"

	readinessimpl "github.com/erhhung/workouts-explorer/internal/database/internal/readiness"
	"github.com/jackc/pgx/v5/pgxpool"
)

func OSMReady(ctx context.Context, pool *pgxpool.Pool) bool {
	return readinessimpl.OSMReady(ctx, pool)
}
func Ready(ctx context.Context, pool *pgxpool.Pool) bool {
	return readinessimpl.Ready(ctx, pool)
}

const SupportedSchemaVersion = readinessimpl.SupportedSchemaVersion
