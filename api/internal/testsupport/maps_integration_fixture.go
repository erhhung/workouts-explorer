package testsupport

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"

	"github.com/jackc/pgx/v5"
)

type MapCoverageQueryHook func(context.Context, pgx.TraceQueryStartData)

func (hook MapCoverageQueryHook) TraceQueryStart(ctx context.Context, _ *pgx.Conn, query pgx.TraceQueryStartData) context.Context {
	hook(ctx, query)
	return ctx
}

func (MapCoverageQueryHook) TraceQueryEnd(context.Context, *pgx.Conn, pgx.TraceQueryEndData) {}

func RouteMapRequest(handler http.Handler, method, path, body, bearer string) *httptest.ResponseRecorder {
	request := httptest.NewRequest(method, path, strings.NewReader(body))
	request.Header.Set("Authorization", "Bearer "+bearer)
	if body != "" {
		request.Header.Set("Content-Type", "application/json")
	}
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	return response
}
