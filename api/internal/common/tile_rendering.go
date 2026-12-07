package common

import (
	"container/list"
	"context"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/erhhung/workouts-explorer/internal/config"
	"github.com/google/uuid"
)

const (
	MaximumTileRequests = 256
	MaximumTileWaiters  = 64
	// Each occupied job owns at most a 5 MiB body, or a bounded growing read
	// buffer. Cap this independently of the configurable upstream ceiling.
	MaximumTileBodyJobs = 6
	tileUpstreamTimeout = 5 * time.Second
)

type MapTileKey struct {
	Account, Session, Selection uuid.UUID `json:"-"`
	Generation                  int64     `json:"-"`
	Coverage                    bool      `json:"-"`
	Z, X, Y                     int       `json:"-"`
}

func (k MapTileKey) source() string {
	if k.Coverage {
		return "app.coverage_mvt"
	}
	return "app.raw_route_mvt"
}

func (k MapTileKey) Kind() string {
	if k.Coverage {
		return "coverage"
	}
	return "route"
}

type MapTileResult struct {
	Body           []byte    `json:"-"`
	Status         int       `json:"-"`
	Outcome        string    `json:"-"`
	ForwardStarted time.Time `json:"-"`
	Release        func()    `json:"-"`
}

func (r MapTileResult) ReleaseBody() {
	if r.Release != nil {
		r.Release()
	}
}

func TileUnavailable(outcome string) MapTileResult {
	return MapTileResult{Status: http.StatusServiceUnavailable, Outcome: outcome}
}

type MapTileEntry struct {
	Key     MapTileKey `json:"-"`
	Body    []byte     `json:"-"`
	Expires time.Time  `json:"-"`
	Readers int        `json:"-"`
}

type MapTileJob struct {
	Key          MapTileKey                  `json:"-"`
	Ctx          context.Context             `json:"-"`
	Cancel       context.CancelFunc          `json:"-"`
	Done         chan struct{}               `json:"-"`
	Result       MapTileResult               `json:"-"`
	Waiters      int                         `json:"-"`
	Watchers     map[*mapTileWaiter]struct{} `json:"-"`
	Expires      time.Time                   `json:"-"`
	Enqueued     time.Time                   `json:"-"`
	Queued       *list.Element               `json:"-"`
	QueueTimer   *time.Timer                 `json:"-"`
	StopDeadline func() bool                 `json:"-"`
	Finished     bool                        `json:"-"`
	Running      bool                        `json:"-"`
	Occupied     bool                        `json:"-"`
}

type mapTileWaiter struct{ ctx context.Context }

type MapTileService struct {
	Mu         sync.Mutex                   `json:"-"`
	Ctx        context.Context              `json:"-"`
	Cancel     context.CancelFunc           `json:"-"`
	Config     config.MapTiles              `json:"-"`
	Base       string                       `json:"-"`
	Client     *http.Client                 `json:"-"`
	Closed     bool                         `json:"-"`
	Active     int                          `json:"-"`
	Occupied   int                          `json:"-"`
	Jobs       map[MapTileKey]*MapTileJob   `json:"-"`
	Queue      list.List                    `json:"-"`
	Cache      map[MapTileKey]*list.Element `json:"-"`
	Lru        list.List                    `json:"-"`
	CacheBytes int                          `json:"-"`
	Requests   chan struct{}                `json:"-"`
	Metrics    mapTileMetrics               `json:"-"`
}

func NewMapTileClient(concurrency int) *http.Client {
	return &http.Client{
		Timeout: tileUpstreamTimeout,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
		Transport: &http.Transport{
			Proxy: nil, DisableCompression: true,
			DialContext:     (&net.Dialer{Timeout: tileUpstreamTimeout, KeepAlive: 30 * time.Second}).DialContext,
			MaxConnsPerHost: concurrency, MaxIdleConns: concurrency, MaxIdleConnsPerHost: concurrency,
			IdleConnTimeout: 60 * time.Second, ResponseHeaderTimeout: tileUpstreamTimeout,
			TLSHandshakeTimeout: tileUpstreamTimeout, MaxResponseHeaderBytes: 32 << 10,
		},
	}
}

func NewMapTileService(ctx context.Context, cfg config.MapTiles, base string, client *http.Client) *MapTileService {
	cfg = cfg.WithDefaults()
	if client == nil {
		client = NewMapTileClient(cfg.Concurrency)
	}
	serviceCtx, cancel := context.WithCancel(ctx)
	s := &MapTileService{Ctx: serviceCtx, Cancel: cancel, Config: cfg, Base: base, Client: client,
		Jobs: make(map[MapTileKey]*MapTileJob), Cache: make(map[MapTileKey]*list.Element),
		Requests: make(chan struct{}, MaximumTileRequests), Metrics: newMapTileMetrics()}
	context.AfterFunc(ctx, s.Close)
	return s
}

func (s *MapTileService) Admit() bool {
	select {
	case s.Requests <- struct{}{}:
		if s.Ctx.Err() == nil {
			return true
		}
		<-s.Requests
	default:
	}
	return false
}

func (s *MapTileService) Close() {
	s.Mu.Lock()
	if s.Closed {
		s.Mu.Unlock()
		return
	}
	s.Closed = true
	s.Cancel()
	for _, job := range s.Jobs {
		s.finishLocked(job, TileUnavailable("shutdown"))
	}
	s.Cache = make(map[MapTileKey]*list.Element)
	s.Lru.Init()
	s.CacheBytes = 0
	s.Mu.Unlock()
	s.Client.CloseIdleConnections()
}

func (s *MapTileService) evictLocked(element *list.Element) bool {
	entry := element.Value.(*MapTileEntry)
	if entry.Readers != 0 {
		return false
	}
	s.CacheBytes -= cap(entry.Body)
	delete(s.Cache, entry.Key)
	s.Lru.Remove(element)
	return true
}

func (s *MapTileService) Forget(key MapTileKey) {
	s.Mu.Lock()
	defer s.Mu.Unlock()
	if element := s.Cache[key]; element != nil {
		element.Value.(*MapTileEntry).Expires = time.Time{}
		s.evictLocked(element)
	}
}

func (s *MapTileService) CacheLocked(job *MapTileJob, result MapTileResult) {
	if s.Config.CacheBytes == 0 || cap(result.Body) > s.Config.CacheBytes || len(result.Body) > MaximumTileBytes {
		return
	}
	now := time.Now()
	expires := now.Add(s.Config.CacheTTL)
	if job.Expires.Before(expires) {
		expires = job.Expires
	}
	if !expires.After(now) {
		return
	}
	for element := s.Lru.Back(); element != nil; {
		previous := element.Prev()
		if !element.Value.(*MapTileEntry).Expires.After(now) {
			s.evictLocked(element)
		}
		element = previous
	}
	if old := s.Cache[job.Key]; old != nil {
		if !s.evictLocked(old) {
			return
		}
	}
	for s.Lru.Len() >= s.Config.CacheEntries || s.CacheBytes+cap(result.Body) > s.Config.CacheBytes {
		victim := s.Lru.Back()
		for victim != nil && victim.Value.(*MapTileEntry).Readers != 0 {
			victim = victim.Prev()
		}
		if victim == nil {
			return
		}
		s.evictLocked(victim)
	}
	s.Cache[job.Key] = s.Lru.PushFront(&MapTileEntry{Key: job.Key, Body: result.Body, Expires: expires})
	s.CacheBytes += cap(result.Body)
}

// Publication detaches only this identity. Its slot outlives publication until
// the transport and every delivery have finished, including canceled writers.
func (s *MapTileService) finishLocked(job *MapTileJob, result MapTileResult) {
	if job.Finished {
		return
	}
	job.Finished = true
	job.Result = result
	job.Cancel()
	if job.StopDeadline != nil {
		job.StopDeadline()
	}
	if job.QueueTimer != nil {
		job.QueueTimer.Stop()
	}
	if job.Queued != nil {
		s.Metrics.queueWait.Record(s.Ctx, time.Since(job.Enqueued).Seconds())
		s.Queue.Remove(job.Queued)
		job.Queued = nil
		s.Metrics.queued.Add(s.Ctx, -1)
	}
	if s.Jobs[job.Key] == job {
		delete(s.Jobs, job.Key)
	}
	close(job.Done)
}

func (s *MapTileService) releaseSlotLocked(job *MapTileJob) {
	if !job.Occupied || job.Running || job.Waiters != 0 {
		return
	}
	job.Occupied = false
	job.Result.Body = nil
	s.Occupied--
	s.Metrics.occupied.Add(s.Ctx, -1)
	for !s.Closed && s.Occupied < min(s.Config.Concurrency, MaximumTileBodyJobs) && s.Queue.Len() > 0 {
		next := s.Queue.Front().Value.(*MapTileJob)
		if next.Ctx.Err() != nil || time.Since(next.Enqueued) >= s.Config.QueueTimeout {
			s.finishLocked(next, TileUnavailable("queue_timeout"))
			continue
		}
		s.startLocked(next)
	}
}

func (s *MapTileService) startLocked(job *MapTileJob) {
	if job.Queued != nil {
		s.Queue.Remove(job.Queued)
		job.Queued = nil
		s.Metrics.queued.Add(s.Ctx, -1)
	}
	if job.QueueTimer != nil {
		job.QueueTimer.Stop()
	}
	s.Metrics.queueWait.Record(s.Ctx, time.Since(job.Enqueued).Seconds())
	s.Active++
	s.Occupied++
	s.Metrics.occupied.Add(s.Ctx, 1)
	job.Running, job.Occupied = true, true
	s.Metrics.active.Add(s.Ctx, 1)
	go func() {
		result := s.Fetch(job.Ctx, job.Key)
		s.Mu.Lock()
		defer s.Mu.Unlock()
		s.Active--
		job.Running = false
		s.Metrics.active.Add(s.Ctx, -1)
		if !job.Finished {
			if job.Ctx.Err() != nil {
				result = TileUnavailable("deadline")
			} else if result.Status == http.StatusOK && !s.Closed {
				// A caller's cancellation can precede its goroutine detaching.
				for watcher := range job.Watchers {
					if watcher.ctx.Err() == nil {
						s.CacheLocked(job, result)
						break
					}
				}
			}
			s.finishLocked(job, result)
		}
		s.releaseSlotLocked(job)
	}()
}

func (s *MapTileService) Get(ctx context.Context, key MapTileKey, expires time.Time) (result MapTileResult) {
	defer func() { s.Metrics.Event(ctx, key, result.Outcome) }()
	s.Mu.Lock()
	if ctx.Err() != nil || s.Closed || s.Ctx.Err() != nil {
		s.Mu.Unlock()
		return TileUnavailable("canceled")
	}
	if element := s.Cache[key]; element != nil {
		entry := element.Value.(*MapTileEntry)
		if entry.Expires.After(time.Now()) {
			entry.Readers++
			release := sync.OnceFunc(func() {
				s.Mu.Lock()
				defer s.Mu.Unlock()
				entry.Readers--
				if s.Cache[key] == element && !entry.Expires.After(time.Now()) {
					s.evictLocked(element)
				}
			})
			s.Lru.MoveToFront(element)
			s.Mu.Unlock()
			s.Metrics.Event(ctx, key, "cache_hit")
			return MapTileResult{Body: entry.Body, Status: http.StatusOK, Outcome: "success", Release: release}
		}
		s.evictLocked(element)
	}
	job := s.Jobs[key]
	if job != nil && job.Ctx.Err() != nil {
		s.finishLocked(job, TileUnavailable("deadline"))
		job = nil
	}
	event := "coalesced"
	if job != nil && job.Waiters >= MaximumTileWaiters {
		s.Mu.Unlock()
		return TileUnavailable("waiter_limit")
	}
	if job == nil {
		if s.Occupied >= min(s.Config.Concurrency, MaximumTileBodyJobs) && s.Queue.Len() >= s.Config.QueueSize {
			s.Mu.Unlock()
			return TileUnavailable("queue_full")
		}
		event = "cache_miss"
		jobCtx, cancel := context.WithTimeout(s.Ctx, s.Config.RequestTimeout)
		job = &MapTileJob{Key: key, Ctx: jobCtx, Cancel: cancel, Done: make(chan struct{}),
			Expires: expires, Enqueued: time.Now(), Watchers: make(map[*mapTileWaiter]struct{})}
		s.Jobs[key] = job
		job.StopDeadline = context.AfterFunc(jobCtx, func() {
			s.Mu.Lock()
			defer s.Mu.Unlock()
			s.finishLocked(job, TileUnavailable("deadline"))
		})
		if s.Occupied < min(s.Config.Concurrency, MaximumTileBodyJobs) {
			s.startLocked(job)
		} else {
			job.Queued = s.Queue.PushBack(job)
			s.Metrics.queued.Add(s.Ctx, 1)
			job.QueueTimer = time.AfterFunc(s.Config.QueueTimeout, func() {
				s.Mu.Lock()
				defer s.Mu.Unlock()
				if job.Queued != nil {
					s.finishLocked(job, TileUnavailable("queue_timeout"))
				}
			})
		}
	}
	job.Waiters++
	watcher := &mapTileWaiter{ctx: ctx}
	job.Watchers[watcher] = struct{}{}
	if expires.Before(job.Expires) {
		job.Expires = expires
	}
	s.Mu.Unlock()
	s.Metrics.Event(ctx, key, event)
	release := sync.OnceFunc(func() {
		s.Mu.Lock()
		defer s.Mu.Unlock()
		job.Waiters--
		delete(job.Watchers, watcher)
		if job.Waiters == 0 && !job.Finished {
			s.finishLocked(job, TileUnavailable("abandoned"))
		}
		s.releaseSlotLocked(job)
	})
	transferred := false
	defer func() {
		if !transferred {
			release()
		}
	}()
	select {
	case <-ctx.Done():
		return TileUnavailable("canceled")
	case <-job.Done:
		if ctx.Err() != nil {
			return TileUnavailable("canceled")
		}
		result = job.Result
		if result.Status == http.StatusOK {
			result.Release = release
			transferred = true
		}
		return result
	}
}

func (s *MapTileService) Fetch(ctx context.Context, key MapTileKey) MapTileResult {
	result := MapTileResult{Status: http.StatusBadGateway, Outcome: "upstream_error", ForwardStarted: time.Now()}
	upstream, err := MapTileFunctionUpstreamURL(s.Base, key.source(), key.Selection, key.Account, key.Session, key.Generation, key.Z, key.X, key.Y)
	if err != nil {
		return result
	}
	ctx, cancel := context.WithTimeout(ctx, tileUpstreamTimeout)
	defer cancel()
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, upstream, nil)
	if err != nil {
		return result
	}
	request.Header.Set("Accept-Encoding", "identity")
	response, err := s.Client.Do(request)
	if err != nil {
		return result
	}
	defer response.Body.Close()
	encodings := response.Header.Values("Content-Encoding")
	if !ValidMVTResponse(response.StatusCode, response.Header.Get("Content-Type")) || response.Uncompressed ||
		len(encodings) > 1 || len(encodings) == 1 && strings.ToLower(strings.TrimSpace(encodings[0])) != "identity" && strings.TrimSpace(encodings[0]) != "" {
		result.Outcome = "invalid_response"
		return result
	}
	// Jump from 2 MiB straight to the final 5 MiB+1 cap. The largest growth
	// overlap is then 7 MiB+1, with no full-size compaction copy afterward.
	body := make([]byte, 0, 512)
	emptyReads := 0
	for {
		if len(body) == cap(body) {
			capacity := 2 * cap(body)
			if capacity >= MaximumTileBytes/2 {
				capacity = MaximumTileBytes + 1
			}
			grown := make([]byte, len(body), capacity)
			copy(grown, body)
			body = grown
		}
		n, readErr := response.Body.Read(body[len(body):cap(body)])
		body = body[:len(body)+n]
		if len(body) > MaximumTileBytes {
			result.Outcome = "too_large"
			return result
		}
		if n == 0 && readErr == nil {
			emptyReads++
		} else {
			emptyReads = 0
		}
		if ctx.Err() != nil || emptyReads >= 100 || readErr != nil && readErr != io.EOF {
			result.Outcome = "body_error"
			return result
		}
		if readErr != nil {
			break
		}
	}
	if response.StatusCode == http.StatusNoContent && len(body) != 0 {
		result.Outcome = "invalid_response"
		return result
	}
	if len(body) == 0 {
		body = nil
	} else if len(body) <= 4096 && len(body) != cap(body) {
		compact := make([]byte, len(body))
		copy(compact, body)
		body = compact
	}
	result.Body, result.Status, result.Outcome = body, http.StatusOK, "success"
	return result
}
