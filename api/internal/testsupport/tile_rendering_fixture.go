package testsupport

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

	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/erhhung/workouts-explorer/internal/config"
	"github.com/google/uuid"
)

type TileRoundTripper func(*http.Request) (*http.Response, error)

func AllowTileTestDelivery() bool { return true }

func (f TileRoundTripper) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

type tileTestCall struct {
	Request *http.Request `json:"-"`
	Reply   chan string   `json:"-"`
}

func TileTestService(t *testing.T, cfg config.MapTiles, ignoreCancellation bool) (*apicore.MapTileService, <-chan tileTestCall) {
	t.Helper()
	calls := make(chan tileTestCall, 32)
	client := &http.Client{Transport: TileRoundTripper(func(r *http.Request) (*http.Response, error) {
		call := tileTestCall{Request: r, Reply: make(chan string, 1)}
		calls <- call
		var body string
		if ignoreCancellation {
			body = <-call.Reply
		} else {
			select {
			case body = <-call.Reply:
			case <-r.Context().Done():
				return nil, r.Context().Err()
			}
		}
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": {"application/x-protobuf"}},
			Body: io.NopCloser(strings.NewReader(body))}, nil
	})}
	s := apicore.NewMapTileService(context.Background(), cfg, "http://tiles.invalid", client)
	t.Cleanup(s.Close)
	return s, calls
}

func TileTestKey() apicore.MapTileKey {
	return apicore.MapTileKey{Account: uuid.New(), Session: uuid.New(), Selection: uuid.New(), Generation: 7, Z: 3, X: 1, Y: 1}
}

func TileTestGet(s *apicore.MapTileService, ctx context.Context, key apicore.MapTileKey) <-chan apicore.MapTileResult {
	result := make(chan apicore.MapTileResult, 1)
	go func() {
		value := s.Get(ctx, key, time.Now().Add(time.Minute))
		value.ReleaseBody()
		result <- value
	}()
	return result
}

func TileTestReceive[T any](t *testing.T, ch <-chan T) T {
	t.Helper()
	select {
	case value := <-ch:
		return value
	case <-time.After(3 * time.Second):
		t.Fatal("tile test did not complete")
		var zero T
		return zero
	}
}

func TileTestState(t *testing.T, s *apicore.MapTileService, predicate func(*apicore.MapTileService) bool) {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for {
		s.Mu.Lock()
		ok := predicate(s)
		s.Mu.Unlock()
		if ok {
			return
		}
		if time.Now().After(deadline) {
			t.Fatal("tile service state did not settle")
		}
		time.Sleep(time.Millisecond)
	}
}

type TileDeadlineWriter struct {
	*httptest.ResponseRecorder
	Deadline time.Time `json:"-"`
}

func (w *TileDeadlineWriter) SetWriteDeadline(deadline time.Time) error {
	w.Deadline = deadline
	return nil
}

type TileLifecycleTransport struct {
	Closed *atomic.Bool `json:"-"`
}

func (t *TileLifecycleTransport) RoundTrip(*http.Request) (*http.Response, error) {
	return nil, errors.New("unexpected request")
}

func (t *TileLifecycleTransport) CloseIdleConnections() { t.Closed.Store(true) }
