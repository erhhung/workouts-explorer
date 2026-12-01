package workouttimezone

import (
	"context"
	"time"
	_ "time/tzdata"

	"github.com/erhhung/workouts-explorer/internal/healthautoexport"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const RouteBoundarySource = "route_boundary"

type Resolution struct {
	Name    *string
	Source  *string
	Release *string
}

// ResolveRoute treats the GPS boundary as authoritative; exported offsets are fallback data.
func ResolveRoute(ctx context.Context, pool *pgxpool.Pool, _ time.Time, _ *int, route []healthautoexport.RoutePoint) (Resolution, error) {
	if pool == nil || len(route) == 0 {
		return Resolution{}, nil
	}
	return ResolveCoordinate(ctx, pool, route[0].Longitude, route[0].Latitude)
}

func ResolveCoordinate(ctx context.Context, pool *pgxpool.Pool, longitude, latitude float64) (Resolution, error) {
	if pool == nil {
		return Resolution{}, nil
	}
	return resolveCoordinate(ctx, pool, longitude, latitude)
}

type boundaryReader interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

func resolveCoordinate(ctx context.Context, reader boundaryReader, longitude, latitude float64) (Resolution, error) {
	var name, release string
	err := reader.QueryRow(ctx, `
		SELECT zone.name,dataset.release
		  FROM osm_catalog.timezone_datasets dataset
		 CROSS JOIN LATERAL (SELECT osm_active.timezone_at($1,$2) AS name) zone
		 WHERE dataset.state='active' AND zone.name IS NOT NULL`, longitude, latitude).Scan(&name, &release)
	if err == pgx.ErrNoRows {
		return Resolution{}, nil
	}
	if err != nil {
		return Resolution{}, err
	}
	if _, err := time.LoadLocation(name); err != nil {
		return Resolution{}, nil
	}
	source := RouteBoundarySource
	return Resolution{Name: &name, Source: &source, Release: &release}, nil
}

func MatchesRecordedOffset(name string, instant time.Time, offsetMinutes *int) bool {
	location, err := time.LoadLocation(name)
	if err != nil {
		return false
	}
	if offsetMinutes == nil {
		return true
	}
	_, seconds := instant.In(location).Zone()
	return seconds == *offsetMinutes*60
}
