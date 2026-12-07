package maps_test

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	apiapp "github.com/erhhung/workouts-explorer/api"
	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	mapsapi "github.com/erhhung/workouts-explorer/api/internal/user/maps"
	"github.com/erhhung/workouts-explorer/internal/config"
	"github.com/google/uuid"
	"go.opentelemetry.io/otel"
	sdkmetric "go.opentelemetry.io/otel/sdk/metric"
	"go.opentelemetry.io/otel/sdk/metric/metricdata"
)

func TestTileCoalescingFirstWaiterCancellationAndCache(t *testing.T) {
	for _, coverage := range []bool{false, true} {
		t.Run(apicore.MapTileKey{Coverage: coverage}.Kind(), func(t *testing.T) {
			s, calls := apitestutil.TileTestService(t, config.MapTiles{}, false)
			key := apitestutil.TileTestKey()
			key.Coverage = coverage
			ctx, cancel := context.WithCancel(context.Background())
			first := apitestutil.TileTestGet(s, ctx, key)
			call := apitestutil.TileTestReceive(t, calls)
			wantPath := "/app.raw_route_mvt/3/1/1"
			if coverage {
				wantPath = "/app.coverage_mvt/3/1/1"
			}
			if call.Request.URL.Path != wantPath {
				t.Fatalf("upstream path=%q, want %q", call.Request.URL.Path, wantPath)
			}
			query := call.Request.URL.Query()
			if len(query) != 4 || query.Get("target_account_id") != key.Account.String() ||
				query.Get("target_session_id") != key.Session.String() || query.Get("target_selection_id") != key.Selection.String() ||
				query.Get("target_generation") != "7" {
				t.Fatal("upstream did not receive exactly the authorized scope")
			}
			second := apitestutil.TileTestGet(s, context.Background(), key)
			apitestutil.TileTestState(t, s, func(s *apicore.MapTileService) bool { return s.Jobs[key].Waiters == 2 })
			cancel()
			if got := apitestutil.TileTestReceive(t, first); got.Status != 503 {
				t.Fatalf("canceled first waiter=%+v", got)
			}
			if call.Request.Context().Err() != nil {
				t.Fatal("first caller canceled shared request")
			}
			call.Reply <- "private tile"
			if got := apitestutil.TileTestReceive(t, second); got.Status != 200 || string(got.Body) != "private tile" {
				t.Fatalf("follower=%+v", got)
			}
			hit := s.Get(context.Background(), key, time.Now().Add(time.Minute))
			defer hit.ReleaseBody()
			if hit.Status != 200 || string(hit.Body) != "private tile" || !hit.ForwardStarted.IsZero() {
				t.Fatalf("cache hit=%+v", hit)
			}
			select {
			case <-calls:
				t.Fatal("coalescing/cache issued an extra call")
			default:
			}
		})
	}
}

func TestTileAbandonedActiveRetainsSlotAndCannotOverwriteReplacement(t *testing.T) {
	cfg := (config.MapTiles{}).WithDefaults()
	cfg.Concurrency = 1
	s, calls := apitestutil.TileTestService(t, cfg, true)
	key := apitestutil.TileTestKey()
	ctx, cancel := context.WithCancel(context.Background())
	first := apitestutil.TileTestGet(s, ctx, key)
	old := apitestutil.TileTestReceive(t, calls)
	cancel()
	apitestutil.TileTestReceive(t, first)
	if old.Request.Context().Err() == nil {
		t.Fatal("last waiter did not cancel upstream")
	}
	replacement := apitestutil.TileTestGet(s, context.Background(), key)
	apitestutil.TileTestState(t, s, func(s *apicore.MapTileService) bool { return s.Active == 1 && s.Queue.Len() == 1 })
	select {
	case <-calls:
		t.Fatal("replacement exceeded active limit while old transport still running")
	default:
	}
	old.Reply <- "abandoned secret"
	next := apitestutil.TileTestReceive(t, calls)
	apitestutil.TileTestState(t, s, func(s *apicore.MapTileService) bool { return len(s.Cache) == 0 && s.Jobs[key] != nil })
	next.Reply <- "replacement"
	if got := apitestutil.TileTestReceive(t, replacement); string(got.Body) != "replacement" || got.Status != 200 {
		t.Fatalf("replacement=%+v", got)
	}
	hit := s.Get(context.Background(), key, time.Now().Add(time.Minute))
	defer hit.ReleaseBody()
	if string(hit.Body) != "replacement" {
		t.Fatal("old completion overwrote replacement cache")
	}
}

func TestTileFIFOQueueLimitsAndQueuedLastCancellation(t *testing.T) {
	cfg := (config.MapTiles{}).WithDefaults()
	cfg.Concurrency, cfg.QueueSize = 1, 2
	s, calls := apitestutil.TileTestService(t, cfg, false)
	key := apitestutil.TileTestKey()
	first := apitestutil.TileTestGet(s, context.Background(), key)
	active := apitestutil.TileTestReceive(t, calls)
	a, b, c := key, key, key
	a.X, a.Coverage, b.X, c.X = 2, true, 3, 4
	ctx, cancel := context.WithCancel(context.Background())
	queuedA := apitestutil.TileTestGet(s, ctx, a)
	apitestutil.TileTestState(t, s, func(s *apicore.MapTileService) bool { return s.Queue.Len() == 1 })
	queuedB := apitestutil.TileTestGet(s, context.Background(), b)
	apitestutil.TileTestState(t, s, func(s *apicore.MapTileService) bool { return s.Queue.Len() == 2 })
	if got := s.Get(context.Background(), c, time.Now().Add(time.Minute)); got.Outcome != "queue_full" {
		t.Fatalf("full queue=%+v", got)
	}
	cancel()
	apitestutil.TileTestReceive(t, queuedA)
	queuedC := apitestutil.TileTestGet(s, context.Background(), c)
	apitestutil.TileTestState(t, s, func(s *apicore.MapTileService) bool { return s.Queue.Len() == 2 })
	active.Reply <- "first"
	apitestutil.TileTestReceive(t, first)
	next := apitestutil.TileTestReceive(t, calls)
	if !strings.HasSuffix(next.Request.URL.Path, "/3/3/1") {
		t.Fatalf("FIFO selected wrong job: %s", next.Request.URL.Path)
	}
	next.Reply <- "second"
	apitestutil.TileTestReceive(t, queuedB)
	next = apitestutil.TileTestReceive(t, calls)
	if !strings.HasSuffix(next.Request.URL.Path, "/3/4/1") {
		t.Fatal("FIFO did not retain order after removal")
	}
	next.Reply <- "third"
	apitestutil.TileTestReceive(t, queuedC)
}

func TestTileQueueTimeoutAndWholeJobDeadline(t *testing.T) {
	for _, queued := range []bool{true, false} {
		t.Run(map[bool]string{true: "queue", false: "active"}[queued], func(t *testing.T) {
			cfg := (config.MapTiles{}).WithDefaults()
			cfg.Concurrency = 1
			cfg.QueueTimeout = 20 * time.Millisecond
			if !queued {
				cfg.RequestTimeout = 20 * time.Millisecond
			}
			s, calls := apitestutil.TileTestService(t, cfg, true)
			key := apitestutil.TileTestKey()
			first := apitestutil.TileTestGet(s, context.Background(), key)
			call := apitestutil.TileTestReceive(t, calls)
			if queued {
				other := key
				other.X++
				result := apitestutil.TileTestReceive(t, apitestutil.TileTestGet(s, context.Background(), other))
				if result.Status != 503 || result.Outcome != "queue_timeout" {
					t.Fatalf("queue deadline=%+v", result)
				}
				call.Reply <- "first"
				apitestutil.TileTestReceive(t, first)
			} else {
				result := apitestutil.TileTestReceive(t, first)
				if result.Status != 503 || result.Outcome != "deadline" {
					t.Fatalf("job deadline=%+v", result)
				}
				call.Reply <- "late"
			}
			apitestutil.TileTestState(t, s, func(s *apicore.MapTileService) bool { return s.Active == 0 && s.Queue.Len() == 0 && len(s.Jobs) == 0 })
		})
	}
}

func TestTileQueuedJobKeepsOriginalDeadlineAndFollower(t *testing.T) {
	cfg := (config.MapTiles{}).WithDefaults()
	cfg.Concurrency = 1
	// A short internal budget makes the parent's fixed deadline observable
	// rather than the separate five-second forwarding cap.
	cfg.RequestTimeout = 2 * time.Second
	s, calls := apitestutil.TileTestService(t, cfg, false)
	key := apitestutil.TileTestKey()
	active := apitestutil.TileTestGet(s, context.Background(), key)
	first := apitestutil.TileTestReceive(t, calls)
	key.Coverage = true
	ctx, cancel := context.WithCancel(context.Background())
	queued := apitestutil.TileTestGet(s, ctx, key)
	apitestutil.TileTestState(t, s, func(s *apicore.MapTileService) bool { return s.Queue.Len() == 1 })
	follower := apitestutil.TileTestGet(s, context.Background(), key)
	apitestutil.TileTestState(t, s, func(s *apicore.MapTileService) bool { return s.Jobs[key].Waiters == 2 })
	s.Mu.Lock()
	deadline, _ := s.Jobs[key].Ctx.Deadline()
	s.Mu.Unlock()
	cancel()
	apitestutil.TileTestReceive(t, queued)
	apitestutil.TileTestState(t, s, func(s *apicore.MapTileService) bool { return s.Queue.Len() == 1 && s.Jobs[key].Waiters == 1 })
	first.Reply <- "route"
	apitestutil.TileTestReceive(t, active)
	next := apitestutil.TileTestReceive(t, calls)
	actual, _ := next.Request.Context().Deadline()
	if !actual.Equal(deadline) {
		t.Fatal("queue dispatch reset the shared job's deadline")
	}
	next.Reply <- "coverage"
	if result := apitestutil.TileTestReceive(t, follower); result.Status != 200 || string(result.Body) != "coverage" {
		t.Fatalf("queued follower result=%+v", result)
	}
}

func TestTileWaiterAndRequestBounds(t *testing.T) {
	s, calls := apitestutil.TileTestService(t, config.MapTiles{}, false)
	key := apitestutil.TileTestKey()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	results := []<-chan apicore.MapTileResult{apitestutil.TileTestGet(s, ctx, key)}
	apitestutil.TileTestReceive(t, calls)
	for range apicore.MaximumTileWaiters - 1 {
		results = append(results, apitestutil.TileTestGet(s, ctx, key))
	}
	apitestutil.TileTestState(t, s, func(s *apicore.MapTileService) bool { return s.Jobs[key].Waiters == apicore.MaximumTileWaiters })
	if got := s.Get(ctx, key, time.Now().Add(time.Minute)); got.Outcome != "waiter_limit" {
		t.Fatalf("waiter bound=%+v", got)
	}
	for range apicore.MaximumTileRequests {
		if !s.Admit() {
			t.Fatal("request capacity prematurely exhausted")
		}
	}
	if s.Admit() {
		t.Fatal("unbounded admitted requests")
	}
	for range apicore.MaximumTileRequests {
		<-s.Requests
	}
	cancel()
	for _, result := range results {
		apitestutil.TileTestReceive(t, result)
	}
	apitestutil.TileTestState(t, s, func(s *apicore.MapTileService) bool { return s.Active == 0 })
}

func TestTileCacheBoundsExpiryScopeAndEmpty(t *testing.T) {
	cfg := (config.MapTiles{}).WithDefaults()
	cfg.CacheBytes, cfg.CacheEntries = 6, 2
	var calls atomic.Int64
	client := &http.Client{Transport: apitestutil.TileRoundTripper(func(r *http.Request) (*http.Response, error) {
		calls.Add(1)
		body := "abc"
		if strings.Contains(r.URL.Path, "coverage") {
			body = ""
		}
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": {"application/x-protobuf"}}, Body: io.NopCloser(strings.NewReader(body))}, nil
	})}
	s := apicore.NewMapTileService(context.Background(), cfg, "http://tiles.invalid", client)
	defer s.Close()
	key := apitestutil.TileTestKey()
	get := func(key apicore.MapTileKey) {
		t.Helper()
		got := s.Get(context.Background(), key, time.Now().Add(time.Minute))
		defer got.ReleaseBody()
		if got.Status != 200 {
			t.Fatalf("get=%+v", got)
		}
	}
	get(key)
	get(key)
	if calls.Load() != 1 {
		t.Fatal("cache miss on identical scope")
	}
	for _, mutate := range []func(*apicore.MapTileKey){
		func(k *apicore.MapTileKey) { k.Account = uuid.New() }, func(k *apicore.MapTileKey) { k.Session = uuid.New() },
		func(k *apicore.MapTileKey) { k.Selection = uuid.New() }, func(k *apicore.MapTileKey) { k.Generation++ },
		func(k *apicore.MapTileKey) { k.Coverage = true }, func(k *apicore.MapTileKey) { k.Z++ },
		func(k *apicore.MapTileKey) { k.X++ }, func(k *apicore.MapTileKey) { k.Y++ },
	} {
		other := key
		mutate(&other)
		before := calls.Load()
		get(other)
		if calls.Load() != before+1 {
			t.Fatal("distinct scope reused cache")
		}
	}
	empty := key
	empty.Coverage = true
	get(empty)
	before := calls.Load()
	get(empty)
	if calls.Load() != before {
		t.Fatal("empty successful tile was not cached")
	}
	s.Mu.Lock()
	entry := s.Cache[empty].Value.(*apicore.MapTileEntry)
	entry.Expires = time.Now().Add(-time.Second)
	s.Cache[empty].Value = entry
	s.Mu.Unlock()
	get(empty)
	if calls.Load() != before+1 {
		t.Fatal("expired tile was served")
	}
	s.Forget(empty)
	get(empty)
	s.Mu.Lock()
	if s.CacheBytes > cfg.CacheBytes || s.Lru.Len() > cfg.CacheEntries {
		t.Fatal("cache exceeds bounds")
	}
	s.Mu.Unlock()

	// Completion cannot extend the capability lifetime, and hits do not slide TTL.
	s.Forget(key)
	expires := time.Now().Add(200 * time.Millisecond)
	expiring := s.Get(context.Background(), key, expires)
	expiring.ReleaseBody()
	s.Mu.Lock()
	firstExpiry := s.Cache[key].Value.(*apicore.MapTileEntry).Expires
	s.Mu.Unlock()
	get(key)
	s.Mu.Lock()
	if firstExpiry.After(expires) || s.Cache[key].Value.(*apicore.MapTileEntry).Expires != firstExpiry {
		t.Fatal("cache extended authorization expiry or TTL")
	}
	s.Mu.Unlock()
}

func TestTileZeroCacheAndZeroQueue(t *testing.T) {
	cfg := (config.MapTiles{}).WithDefaults()
	cfg.Concurrency, cfg.QueueSize, cfg.CacheBytes = 1, 0, 0
	s, calls := apitestutil.TileTestService(t, cfg, false)
	key := apitestutil.TileTestKey()
	first := apitestutil.TileTestGet(s, context.Background(), key)
	call := apitestutil.TileTestReceive(t, calls)
	other := key
	other.X++
	if got := s.Get(context.Background(), other, time.Now().Add(time.Minute)); got.Outcome != "queue_full" {
		t.Fatal("explicit zero queue not respected")
	}
	call.Reply <- "tile"
	apitestutil.TileTestReceive(t, first)
	second := apitestutil.TileTestGet(s, context.Background(), key)
	call = apitestutil.TileTestReceive(t, calls)
	call.Reply <- "fresh"
	if got := apitestutil.TileTestReceive(t, second); string(got.Body) != "fresh" {
		t.Fatal("disabled cache returned old body")
	}
}

func TestTileTransportAndResponsePrivacy(t *testing.T) {
	client := apicore.NewMapTileClient(4)
	transport := client.Transport.(*http.Transport)
	if transport.Proxy != nil || !transport.DisableCompression || transport.MaxConnsPerHost != 4 ||
		transport.MaxIdleConnsPerHost != 4 || transport.IdleConnTimeout == 0 || client.Timeout != 5*time.Second {
		t.Fatal("dedicated transport limits/privacy changed")
	}
	const canary = "CANARY-private-credential"
	for _, tc := range []struct {
		name, encoding, content, body string
		status                        int
	}{
		{"empty", "", "", "", 204},
		{"exact size", "identity", "application/x-protobuf", strings.Repeat("x", apicore.MaximumTileBytes), 200},
		{"oversize", "", "application/x-protobuf", strings.Repeat("x", apicore.MaximumTileBytes+1), 200},
		{"encoding", "gzip", "application/x-protobuf", canary, 200},
		{"html", "", "text/html", canary, 200},
		{"error", "", "application/x-protobuf", canary, 500},
		{"redirect", "", "application/x-protobuf", canary, 302},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var count atomic.Int64
			upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				count.Add(1)
				if r.Header.Get("Authorization") != "" || r.Header.Get("Cookie") != "" || r.Header.Get("Accept-Encoding") != "identity" || len(r.URL.Query()) != 4 {
					t.Error("credentials/unapproved parameters or encoding reached upstream")
				}
				w.Header().Set("Content-Type", tc.content)
				if tc.encoding != "" {
					w.Header().Set("Content-Encoding", tc.encoding)
				}
				w.Header().Set("Set-Cookie", canary)
				w.Header().Set("Location", "/"+canary)
				w.WriteHeader(tc.status)
				_, _ = io.WriteString(w, tc.body)
			}))
			defer upstream.Close()
			s := apicore.NewMapTileService(context.Background(), config.MapTiles{}, upstream.URL, nil)
			defer s.Close()
			key := apitestutil.TileTestKey()
			for range 2 {
				result := s.Get(context.Background(), key, time.Now().Add(time.Minute))
				request := httptest.NewRequest(http.MethodGet, "/?target_account_id="+canary, nil)
				request.Header.Set("Authorization", "Bearer "+canary)
				request.Header.Set("Cookie", canary)
				w := httptest.NewRecorder()
				mapsapi.WriteMapTileResult(w, request, "route", result, apitestutil.AllowTileTestDelivery)
				result.ReleaseBody()
				want := 502
				if tc.name == "empty" || tc.name == "exact size" {
					want = 200
				}
				if w.Code != want || w.Header().Get("Cache-Control") != "private, no-store" || w.Header().Get("Vary") != "Cookie, Authorization, Accept-Encoding" ||
					w.Header().Get("Set-Cookie") != "" || w.Header().Get("Location") != "" || strings.Contains(w.Body.String(), canary) {
					t.Fatalf("unsafe response status=%d headers=%v", w.Code, w.Header())
				}
			}
			if tc.name != "empty" && tc.name != "exact size" && count.Load() != 2 {
				t.Fatal("failure was cached or redirect followed")
			}
		})
	}
}

func TestTileBodyTimeoutAndShutdownCancel(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/x-protobuf")
		w.WriteHeader(200)
		w.(http.Flusher).Flush()
		<-r.Context().Done()
	}))
	defer upstream.Close()
	client := apicore.NewMapTileClient(1)
	client.Timeout = 30 * time.Millisecond
	s := apicore.NewMapTileService(context.Background(), config.MapTiles{}, upstream.URL, client)
	defer s.Close()
	if got := s.Get(context.Background(), apitestutil.TileTestKey(), time.Now().Add(time.Minute)); got.Status != 502 || got.Outcome != "body_error" {
		t.Fatalf("body timeout=%+v", got)
	}
	cfg := (config.MapTiles{}).WithDefaults()
	cfg.Concurrency = 1
	service, calls := apitestutil.TileTestService(t, cfg, false)
	key := apitestutil.TileTestKey()
	active := apitestutil.TileTestGet(service, context.Background(), key)
	call := apitestutil.TileTestReceive(t, calls)
	key.X++
	queued := apitestutil.TileTestGet(service, context.Background(), key)
	apitestutil.TileTestState(t, service, func(s *apicore.MapTileService) bool { return s.Queue.Len() == 1 })
	service.Close()
	if apitestutil.TileTestReceive(t, active).Status != 503 || apitestutil.TileTestReceive(t, queued).Status != 503 || call.Request.Context().Err() == nil || service.Admit() {
		t.Fatal("shutdown did not reject/cancel all work")
	}
	apitestutil.TileTestState(t, service, func(s *apicore.MapTileService) bool { return s.Active == 0 && len(s.Jobs) == 0 && s.Queue.Len() == 0 })
}

func TestTileHeaderTimeout(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		<-r.Context().Done()
	}))
	defer upstream.Close()
	client := apicore.NewMapTileClient(1)
	client.Timeout = 30 * time.Millisecond
	s := apicore.NewMapTileService(context.Background(), config.MapTiles{}, upstream.URL, client)
	defer s.Close()
	if got := s.Get(context.Background(), apitestutil.TileTestKey(), time.Now().Add(time.Minute)); got.Status != 502 || got.Outcome != "upstream_error" {
		t.Fatalf("header timeout=%+v", got)
	}
}

func TestTileCanceledRequestNeverStarts(t *testing.T) {
	s, calls := apitestutil.TileTestService(t, config.MapTiles{}, false)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if got := s.Get(ctx, apitestutil.TileTestKey(), time.Now().Add(time.Minute)); got.Status != 503 {
		t.Fatal("canceled request accepted")
	}
	select {
	case <-calls:
		t.Fatal("canceled request dispatched")
	default:
	}
	writer := httptest.NewRecorder()
	mapsapi.WriteMapTileResult(writer, httptest.NewRequest(http.MethodGet, "/", nil), "route", apicore.TileUnavailable("queue_full"), nil)
	if writer.Header().Get("Retry-After") != "1" {
		t.Fatal("admission retry header missing")
	}
	if !errors.Is(context.Canceled, ctx.Err()) {
		t.Fatal("unexpected test cancellation")
	}
}

func TestTileDeadlineBeforeAuthenticationAndPrivateValidationErrors(t *testing.T) {
	server := apiapp.NewServer(&apicore.Server{})
	defer server.MapTiles().Close()
	ctx, cancel := context.WithDeadline(context.Background(), time.Now().Add(time.Second))
	defer cancel()
	original, _ := ctx.Deadline()
	request := httptest.NewRequest(http.MethodGet, "/", nil).WithContext(ctx)
	w := &apitestutil.TileDeadlineWriter{ResponseRecorder: httptest.NewRecorder()}
	server.GetMapSelectionRouteTile(w, request, generated.MapSelectionID(apicore.CompactUUID(uuid.New())), 1, 0, 0, 0)
	if w.Code != 401 || w.Deadline.IsZero() || w.Deadline.After(original) ||
		w.Header().Get("Cache-Control") != "private, no-store" || w.Header().Get("Vary") != "Cookie, Authorization, Accept-Encoding" {
		t.Fatal("authentication response lacks original write deadline or private headers")
	}
	// A syntactically valid credential with an expired context must fail before
	// consulting a database (this server deliberately has none).
	token, _, err := apicore.RandomToken()
	if err != nil {
		t.Fatal(err)
	}
	cancel()
	request.Header.Set("Authorization", "Bearer "+token)
	w = &apitestutil.TileDeadlineWriter{ResponseRecorder: httptest.NewRecorder()}
	server.GetMapSelectionCoverageTile(w, request, generated.MapSelectionID(apicore.CompactUUID(uuid.New())), 1, 0, 0, 0)
	if w.Code != 503 || w.Header().Get("Retry-After") != "1" {
		t.Fatal("pre-authentication cancellation did not use bounded unavailable response")
	}
	handler := apitestutil.TestHandler(t)
	for _, kind := range []string{"route", "coverage"} {
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, httptest.NewRequest(http.MethodGet,
			"/api/map-selections/"+apicore.CompactUUID(uuid.New())+"/"+kind+"-tiles/1/not-an-integer/0/0.pbf", nil))
		if w.Code != 400 || w.Header().Get("Cache-Control") != "private, no-store" || w.Header().Get("Vary") != "Cookie, Authorization, Accept-Encoding" {
			t.Fatalf("contract validation error is cacheable: status=%d", w.Code)
		}
	}
}

func TestTileLifecycleContextCancellation(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	var closed atomic.Bool
	client := &http.Client{Transport: &apitestutil.TileLifecycleTransport{Closed: &closed}}
	s := apicore.NewMapTileService(ctx, config.MapTiles{}, "http://tiles.invalid", client)
	cancel()
	apitestutil.TileTestState(t, s, func(s *apicore.MapTileService) bool { return s.Closed && len(s.Jobs) == 0 && len(s.Cache) == 0 })
	deadline := time.Now().Add(time.Second)
	for !closed.Load() && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	if !closed.Load() || s.Admit() {
		t.Fatal("lifecycle cancellation did not close idle connections and admission")
	}
}

func TestTileCacheUsesLRUAndByteBound(t *testing.T) {
	for _, byteBound := range []bool{true, false} {
		cfg := (config.MapTiles{}).WithDefaults()
		cfg.CacheEntries = 2
		if byteBound {
			cfg.CacheBytes, cfg.CacheEntries = 6, 100
		}
		s := apicore.NewMapTileService(context.Background(), cfg, "http://tiles.invalid", nil)
		key := apitestutil.TileTestKey()
		a, b, c := key, key, key
		b.X, c.X = 2, 3
		put := func(k apicore.MapTileKey, body string) {
			buffer := make([]byte, len(body))
			copy(buffer, body)
			s.CacheLocked(&apicore.MapTileJob{Key: k, Expires: time.Now().Add(time.Minute)}, apicore.MapTileResult{Body: buffer, Status: 200})
		}
		s.Mu.Lock()
		put(a, "aaa")
		put(b, "bbb")
		s.Lru.MoveToFront(s.Cache[a])
		put(c, "ccc")
		if s.Cache[b] != nil || s.Cache[a] == nil || s.Cache[c] == nil || s.CacheBytes != 6 {
			t.Fatal("LRU/byte eviction retained the wrong entries")
		}
		if byteBound {
			put(b, "1234567")
			if s.Cache[b] != nil || s.CacheBytes != 6 {
				t.Fatal("oversized cache object disturbed retained entries")
			}
		}
		s.Mu.Unlock()
		s.Close()
	}
}

func TestTileMetricsContainOnlyBoundedDimensions(t *testing.T) {
	reader := sdkmetric.NewManualReader()
	provider := sdkmetric.NewMeterProvider(sdkmetric.WithReader(reader))
	previous := otel.GetMeterProvider()
	otel.SetMeterProvider(provider)
	t.Cleanup(func() {
		otel.SetMeterProvider(previous)
		_ = provider.Shutdown(context.Background())
	})
	const canary = "CANARY-do-not-log-URL-or-credentials"
	s := apicore.NewMapTileService(context.Background(), config.MapTiles{}, "http://tiles.invalid", &http.Client{
		Transport: apitestutil.TileRoundTripper(func(*http.Request) (*http.Response, error) { return nil, errors.New(canary) }),
	})
	defer s.Close()
	key := apitestutil.TileTestKey()
	result := s.Get(context.Background(), key, time.Now().Add(time.Minute))
	w := httptest.NewRecorder()
	mapsapi.WriteMapTileResult(w, httptest.NewRequest(http.MethodGet, "/", nil), key.Kind(), result, nil)
	var collected metricdata.ResourceMetrics
	if err := reader.Collect(context.Background(), &collected); err != nil {
		t.Fatal(err)
	}
	seen := map[string]bool{}
	for _, scope := range collected.ScopeMetrics {
		for _, instrument := range scope.Metrics {
			seen[instrument.Name] = true
			sets := []metricdata.DataPoint[int64]{}
			switch data := instrument.Data.(type) {
			case metricdata.Sum[int64]:
				sets = data.DataPoints
			case metricdata.Histogram[float64]:
				for _, point := range data.DataPoints {
					sets = append(sets, metricdata.DataPoint[int64]{Attributes: point.Attributes})
				}
			}
			for _, point := range sets {
				for _, attribute := range point.Attributes.ToSlice() {
					if attribute.Key != "tile_kind" && attribute.Key != "outcome" && attribute.Key != "http.response.status_code" {
						t.Fatalf("unbounded metric dimension %s", attribute.Key)
					}
					value := attribute.Value.Emit()
					if strings.Contains(value, canary) || strings.Contains(value, key.Account.String()) || strings.Contains(value, key.Selection.String()) || strings.Contains(value, "http://") {
						t.Fatal("private metric dimension")
					}
				}
			}
		}
	}
	for _, name := range []string{"workouts.api.tile.events", "workouts.api.tile.active", "workouts.api.tile.queue.duration", "workouts.api.tile.duration"} {
		if !seen[name] {
			t.Fatalf("missing tile instrument %s", name)
		}
	}
}
