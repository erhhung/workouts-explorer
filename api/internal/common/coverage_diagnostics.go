package common

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/erhhung/workouts-explorer/internal/config"
	"github.com/erhhung/workouts-explorer/internal/coverage"
	"github.com/erhhung/workouts-explorer/internal/coverage/readerplacement"
	"github.com/erhhung/workouts-explorer/internal/database"
	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/google/uuid"
)

type CoverageDiagnosticSnapshot interface {
	Candidates(context.Context, []osm.MatcherObservation, int) ([]osm.MatcherCandidate, error)
	IncidentEdges(context.Context, []uuid.UUID, int) ([]osm.MatcherIncidentEdge, error)
	ClipPortions(context.Context, []osm.MatcherPortionRef) ([]osm.MatcherClippedPortion, error)
	Generations(context.Context) ([]osm.MatcherGeneration, error)
	UnavailableRegions(context.Context, []osm.MatcherObservation) ([]osm.MatcherUnavailableRegion, error)
	Close(context.Context) error
}

type CoverageDiagnosticService struct {
	Enabled bool                     `json:"-"`
	Timeout time.Duration            `json:"-"`
	Gate    chan struct{}            `json:"-"`
	OwnerID string                   `json:"-"`
	Reader  *readerplacement.Manager `json:"-"`
	// begin is an injected snapshot factory for tests without reader placement.
	Begin                  func(context.Context) (CoverageDiagnosticSnapshot, error) `json:"-"`
	MinimumTraversalMeters float64                                                   `json:"-"`
	RoadGeometry           coverage.RoadGeometryRules                                `json:"-"`
}

func NewCoverageDiagnosticService(ctx context.Context, cfg config.CoverageDiagnostics) (*CoverageDiagnosticService, error) {
	service := &CoverageDiagnosticService{
		Enabled: cfg.Enabled, Timeout: cfg.Timeout, MinimumTraversalMeters: cfg.MinimumTraversalMeters,
		OwnerID: "coverage-diagnostics-" + uuid.NewString(),
		RoadGeometry: coverage.RoadGeometryRules{
			MotorLaneWidthMeters: cfg.MotorLaneWidthMeters, BicycleLaneWidthMeters: cfg.BicycleLaneWidthMeters,
			ParkingLaneWidthMeters: cfg.ParkingLaneWidthMeters, SidewalkSetbackMeters: cfg.SidewalkSetbackMeters,
			DirectionalDriftMeters: cfg.DirectionalDriftMeters, DeadEndEndpointAllowanceMeters: cfg.DeadEndEndpointAllowanceMeters,
		},
	}
	if !cfg.Enabled {
		return service, nil
	}
	pool, err := database.OpenOSMReader(ctx, cfg.OSMDatabaseURL, "workouts-api-coverage-diagnostics", int32(cfg.Concurrency), cfg.UseReadReplicasOnly)
	if err != nil {
		return nil, fmt.Errorf("open coverage diagnostics OSM database pool: %w", err)
	}
	service.Reader, err = readerplacement.New(pool, cfg.UseReadReplicasOnly, cfg.Concurrency)
	if err != nil {
		pool.Close()
		return nil, errors.New("initialize coverage diagnostics OSM reader placement")
	}
	go func() {
		<-ctx.Done()
		service.Reader.Close()
		pool.Close()
	}()
	service.Gate = make(chan struct{}, cfg.Concurrency)
	return service, nil
}
