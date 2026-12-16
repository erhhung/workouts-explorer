package routepipeline

import (
	"context"

	"github.com/erhhung/workouts-explorer/internal/osm"
)

type candidateObserver struct {
	Snapshot
	observe func([]osm.MatcherObservation, []osm.MatcherCandidate)
}

func (snapshot candidateObserver) Candidates(ctx context.Context, points []osm.MatcherObservation, limit int) ([]osm.MatcherCandidate, error) {
	rows, err := snapshot.Snapshot.Candidates(ctx, points, limit)
	if err == nil {
		snapshot.observe(points, rows)
	}
	return rows, err
}
