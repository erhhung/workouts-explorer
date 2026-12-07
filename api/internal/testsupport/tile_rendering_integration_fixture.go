package testsupport

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"sync"
	"testing"

	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// This suite never uses ambient role URLs without the explicit synthetic-test
// switch and a matching named loopback test database. It creates no databases.
func TileTestDatabases(t *testing.T) (*pgxpool.Pool, *pgxpool.Pool) {
	t.Helper()
	if os.Getenv("MAP_TILE_TEST_DISPOSABLE") != "1" {
		t.Skip("MAP_TILE_TEST_DISPOSABLE=1 and named loopback test role URLs required")
	}
	var endpoint string
	var pools []*pgxpool.Pool
	for _, variable := range []string{"API_DATABASE_URL", "MIGRATION_DATABASE_URL"} {
		raw := os.Getenv(variable)
		cfg, err := pgx.ParseConfig(raw)
		if raw == "" || err != nil {
			t.Fatal("explicit disposable role URL required: " + variable)
		}
		name := strings.ToLower(cfg.Database)
		if (cfg.Host != "127.0.0.1" && cfg.Host != "localhost" && cfg.Host != "::1") ||
			(!strings.HasPrefix(name, "test_") && !strings.Contains(name, "_test")) ||
			strings.Contains(name, "clone") || strings.Contains(name, "actual") || strings.Contains(name, "live") {
			t.Fatal("tile fixtures require a named loopback test database, never a live/actual-data clone")
		}
		for _, fallback := range cfg.Fallbacks {
			if fallback.Host != cfg.Host || fallback.Port != cfg.Port {
				t.Fatal("alternate database endpoints prohibited")
			}
		}
		target := cfg.Host + ":" + strconv.Itoa(int(cfg.Port)) + "/" + cfg.Database
		if endpoint != "" && endpoint != target {
			t.Fatal("tile test roles must address the same disposable database")
		}
		endpoint = target
		pool, err := pgxpool.New(context.Background(), raw)
		if err != nil {
			t.Fatal("cannot open tile test database")
		}
		t.Cleanup(pool.Close)
		pools = append(pools, pool)
	}
	for index, role := range []string{"workouts_api", "workouts_migration"} {
		var actual string
		if err := pools[index].QueryRow(context.Background(), `SELECT current_user`).Scan(&actual); err != nil || actual != role {
			t.Fatal("tile integration fixtures require the actual runtime/migration roles")
		}
	}
	return pools[0], pools[1]
}

type TileSlowDeliveryWriter struct {
	*httptest.ResponseRecorder
	Entered chan struct{} `json:"-"`
	Resume  chan struct{} `json:"-"`
}

func (w *TileSlowDeliveryWriter) Write(body []byte) (int, error) {
	close(w.Entered)
	<-w.Resume
	return len(body), nil
}

type TileCachedDeliveryWriter struct {
	*httptest.ResponseRecorder
	Service *apicore.MapTileService `json:"-"`
	Key     apicore.MapTileKey      `json:"-"`
	Entered chan struct{}           `json:"-"`
	Once    sync.Once               `json:"-"`
}

func (w *TileCachedDeliveryWriter) Header() http.Header {
	w.Service.Mu.Lock()
	entry := w.Service.Cache[w.Key]
	pinned := entry != nil && entry.Value.(*apicore.MapTileEntry).Readers > 0
	w.Service.Mu.Unlock()
	if pinned {
		w.Once.Do(func() { close(w.Entered) })
	}
	return w.ResponseRecorder.Header()
}
