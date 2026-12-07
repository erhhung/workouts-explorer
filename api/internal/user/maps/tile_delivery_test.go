package maps_test

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/erhhung/workouts-explorer/internal/config"
)

func TestTileDeliveryLeasesBoundDistinctBodies(t *testing.T) {
	cfg := (config.MapTiles{}).WithDefaults()
	cfg.Concurrency, cfg.CacheBytes = 2, 0
	s, calls := apitestutil.TileTestService(t, cfg, false)
	key := apitestutil.TileTestKey()
	first := apitestutil.TileTestLease(s, context.Background(), key)
	call := apitestutil.TileTestReceive(t, calls)
	follower := apitestutil.TileTestLease(s, context.Background(), key)
	apitestutil.TileTestState(t, s, func(s *apicore.MapTileService) bool { return s.Jobs[key].Waiters == 2 })
	call.Reply <- strings.Repeat("a", apicore.MaximumTileBytes)
	a, shared := apitestutil.TileTestReceive(t, first), apitestutil.TileTestReceive(t, follower)
	defer a.ReleaseBody()
	defer shared.ReleaseBody()
	if len(a.Body) != apicore.MaximumTileBytes || &a.Body[0] != &shared.Body[0] {
		t.Fatal("coalesced deliveries must share one immutable body")
	}
	other := key
	other.X++
	second := apitestutil.TileTestLease(s, context.Background(), other)
	call = apitestutil.TileTestReceive(t, calls)
	call.Reply <- strings.Repeat("b", apicore.MaximumTileBytes)
	b := apitestutil.TileTestReceive(t, second)
	defer b.ReleaseBody()
	apitestutil.TileTestState(t, s, func(s *apicore.MapTileService) bool { return s.Active == 0 && s.Occupied == 2 })

	other.X++
	queued := apitestutil.TileTestLease(s, context.Background(), other)
	apitestutil.TileTestState(t, s, func(s *apicore.MapTileService) bool { return s.Queue.Len() == 1 })
	// Ending one follower's write cannot release the shared body's slot.
	a.ReleaseBody()
	a.ReleaseBody()
	s.Mu.Lock()
	retained := s.Occupied == 2 && s.Queue.Len() == 1
	s.Mu.Unlock()
	if !retained {
		t.Fatal("delivery released a slot before its last follower finished")
	}
	select {
	case <-calls:
		t.Fatal("slow deliveries allowed another distinct body allocation")
	default:
	}
	shared.ReleaseBody()
	call = apitestutil.TileTestReceive(t, calls)
	call.Reply <- "next"
	c := apitestutil.TileTestReceive(t, queued)
	c.ReleaseBody()
	b.ReleaseBody()
	apitestutil.TileTestState(t, s, func(s *apicore.MapTileService) bool { return s.Occupied == 0 && s.Active == 0 })
}

func TestTileCacheDeliveryPinsStayInsideByteBudget(t *testing.T) {
	cfg := (config.MapTiles{}).WithDefaults()
	cfg.Concurrency, cfg.CacheBytes, cfg.CacheEntries = 1, apicore.MaximumTileBytes+1, 1
	var calls int
	client := &http.Client{Transport: apitestutil.TileRoundTripper(func(*http.Request) (*http.Response, error) {
		calls++
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": {"application/x-protobuf"}},
			Body: io.NopCloser(strings.NewReader(strings.Repeat("x", apicore.MaximumTileBytes)))}, nil
	})}
	s := apicore.NewMapTileService(context.Background(), cfg, "http://tiles.invalid", client)
	defer s.Close()
	key := apitestutil.TileTestKey()
	first := s.Get(context.Background(), key, time.Now().Add(time.Minute))
	first.ReleaseBody()
	first.Body = nil
	hit := s.Get(context.Background(), key, time.Now().Add(time.Minute))
	shared := s.Get(context.Background(), key, time.Now().Add(time.Minute))
	defer hit.ReleaseBody()
	defer shared.ReleaseBody()
	if calls != 1 || &hit.Body[0] != &shared.Body[0] {
		t.Fatal("cache hits allocated a second response body")
	}
	s.Forget(key)
	for range 8 {
		other := key
		other.X = calls + 1
		result := s.Get(context.Background(), other, time.Now().Add(time.Minute))
		if result.Status != 200 {
			t.Fatalf("uncached delivery failed: %d", result.Status)
		}
		s.Mu.Lock()
		bounded := s.CacheBytes == cfg.CacheBytes && s.Lru.Len() == 1 && s.Occupied == 1 && s.Cache[key] != nil
		s.Mu.Unlock()
		result.ReleaseBody()
		if !bounded {
			t.Fatal("pinned cache bytes escaped accounting during replacement pressure")
		}
	}
	hit.ReleaseBody()
	s.Mu.Lock()
	retained := s.CacheBytes == cfg.CacheBytes
	s.Mu.Unlock()
	if !retained {
		t.Fatal("cache pin ended before its last delivery")
	}
	shared.ReleaseBody()
	s.Mu.Lock()
	released := s.CacheBytes == 0 && s.Lru.Len() == 0 && s.Occupied == 0
	s.Mu.Unlock()
	if !released {
		t.Fatal("expired cache body was not released with its final lease")
	}
}

func TestTileDeliverySafetyCeilingAndQueuedCancellation(t *testing.T) {
	cfg := (config.MapTiles{}).WithDefaults()
	cfg.Concurrency, cfg.CacheBytes = 16, 0
	s, calls := apitestutil.TileTestService(t, cfg, false)
	key := apitestutil.TileTestKey()
	var leases []apicore.MapTileResult
	defer func() {
		for _, result := range leases {
			result.ReleaseBody()
		}
	}()
	for range apicore.MaximumTileBodyJobs {
		key.X++
		pending := apitestutil.TileTestLease(s, context.Background(), key)
		call := apitestutil.TileTestReceive(t, calls)
		call.Reply <- "retained"
		leases = append(leases, apitestutil.TileTestReceive(t, pending))
	}
	ctx, cancel := context.WithCancel(context.Background())
	key.X++
	queued := apitestutil.TileTestLease(s, ctx, key)
	apitestutil.TileTestState(t, s, func(s *apicore.MapTileService) bool {
		return s.Active == 0 && s.Occupied == apicore.MaximumTileBodyJobs && s.Queue.Len() == 1
	})
	cancel()
	if result := apitestutil.TileTestReceive(t, queued); result.Status != 503 {
		t.Fatal("queued cancellation must remain responsive behind slow deliveries")
	}
	select {
	case <-calls:
		t.Fatal("configured concurrency bypassed the body-memory ceiling")
	default:
	}
	for _, result := range leases {
		result.ReleaseBody()
	}
	apitestutil.TileTestState(t, s, func(s *apicore.MapTileService) bool { return s.Occupied == 0 && s.Queue.Len() == 0 })
}

func TestTileCacheLeaseReleaseAfterShutdown(t *testing.T) {
	s, calls := apitestutil.TileTestService(t, config.MapTiles{}, false)
	key := apitestutil.TileTestKey()
	pending := apitestutil.TileTestLease(s, context.Background(), key)
	call := apitestutil.TileTestReceive(t, calls)
	call.Reply <- "cache"
	result := apitestutil.TileTestReceive(t, pending)
	result.ReleaseBody()
	hit := s.Get(context.Background(), key, time.Now().Add(time.Minute))
	s.Close()
	hit.ReleaseBody()
	hit.ReleaseBody()
	s.Mu.Lock()
	defer s.Mu.Unlock()
	if s.CacheBytes != 0 || s.Lru.Len() != 0 || s.Occupied != 0 {
		t.Fatal("shutdown plus late cache lease release corrupted accounting")
	}
}
