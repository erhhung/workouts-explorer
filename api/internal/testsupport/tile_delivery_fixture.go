package testsupport

import (
	"context"
	"time"

	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
)

func TileTestLease(s *apicore.MapTileService, ctx context.Context, key apicore.MapTileKey) <-chan apicore.MapTileResult {
	result := make(chan apicore.MapTileResult, 1)
	go func() { result <- s.Get(ctx, key, time.Now().Add(time.Minute)) }()
	return result
}
