package common

import (
	"context"
	"sync"
)

var mapTileInitialization sync.Mutex

func (s *Server) MapTiles() *MapTileService {
	mapTileInitialization.
		Lock()
	defer mapTileInitialization.Unlock()
	if s.Tiles == nil {
		ctx := s.TileContext
		if ctx == nil {
			ctx = context.Background()
		}
		s.Tiles = NewMapTileService(ctx, s.Config.MapTiles, s.Config.TileServerURL, s.TileClient)
	}
	return s.Tiles
}
