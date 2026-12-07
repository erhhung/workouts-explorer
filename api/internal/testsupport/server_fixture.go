package testsupport

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	apiapp "github.com/erhhung/workouts-explorer/api"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/erhhung/workouts-explorer/internal/config"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestHandler(t *testing.T) http.Handler {
	t.Helper()
	db, err := pgxpool.New(context.Background(), "postgresql://127.0.0.1:1/unavailable?connect_timeout=1")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	handler, err := apiapp.NewHandlerContext(ctx, TestAPIConfig(t), db, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	return handler
}

func TestAPIConfig(t *testing.T) config.API {
	t.Helper()
	keyring := t.TempDir() + "/keyring.json"
	if err := os.WriteFile(keyring, []byte(`{"activeKeyId":"test","keys":{"test":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	return config.API{Common: config.Common{SourceKeyringFile: keyring, LocalSourceRoots: []string{"/data/workouts"}}, PollingIntervalSeconds: 30, MapFitPaddingPixels: 48}
}

func CaptureAccessLog(t *testing.T, path string, status int) map[string]any {
	t.Helper()
	var output bytes.Buffer
	handler := apicore.AccessLog(slog.New(slog.NewJSONHandler(&output, nil)))(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(status)
	}))
	request := httptest.NewRequest(http.MethodGet, path, nil)
	request = request.WithContext(context.WithValue(request.Context(), apicore.RequestIDKey{}, "request-id"))
	handler.ServeHTTP(httptest.NewRecorder(), request)

	var record map[string]any
	if err := json.Unmarshal(output.Bytes(), &record); err != nil {
		t.Fatalf("decode access log: %v; output=%q", err, output.String())
	}
	return record
}
