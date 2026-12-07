package testsupport

import (
	"context"
	"strings"
	"testing"

	apiapp "github.com/erhhung/workouts-explorer/api"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Query hooks mutate synthetic state exactly after verification, or inject a
// database cancellation. They do not change production interfaces or DB schema.
type AdminPasswordQueryHook struct {
	Match  string `json:"-"`
	Skip   int    `json:"-"`
	Run    func() `json:"-"`
	Cancel bool   `json:"-"`
	Fired  bool   `json:"-"`
}

func (h *AdminPasswordQueryHook) TraceQueryStart(ctx context.Context, _ *pgx.Conn, data pgx.TraceQueryStartData) context.Context {
	if !h.Fired && strings.Contains(data.SQL, h.Match) {
		if h.Skip > 0 {
			h.Skip--
			return ctx
		}
		h.Fired = true
		if h.Run != nil {
			h.Run()
		}
		if h.Cancel {
			canceled, cancel := context.WithCancel(ctx)
			cancel()
			return canceled
		}
	}
	return ctx
}

func (*AdminPasswordQueryHook) TraceQueryEnd(context.Context, *pgx.Conn, pgx.TraceQueryEndData) {}

func AdminPasswordHookedServer(t *testing.T, server *apiapp.Server, hook *AdminPasswordQueryHook) *apiapp.Server {
	t.Helper()
	cfg := server.DB.Config()
	cfg.ConnConfig.Tracer = hook
	pool, err := pgxpool.NewWithConfig(context.Background(), cfg)
	if err != nil {
		t.Fatal("create synthetic failure pool")
	}
	t.Cleanup(pool.Close)
	copy := *server
	copy.DB = pool
	return &copy
}
