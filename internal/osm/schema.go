package osm

import (
	"context"

	schemaimpl "github.com/erhhung/workouts-explorer/internal/osm/internal/schema"
	"github.com/jackc/pgx/v5/pgxpool"
)

const MinimumSchemaVersion = schemaimpl.MinimumSchemaVersion

func Ready(ctx context.Context, pool *pgxpool.Pool) bool {
	return schemaimpl.Ready(ctx, pool)
}

const SupportedSchemaVersion = schemaimpl.SupportedSchemaVersion
