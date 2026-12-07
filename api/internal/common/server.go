package common

import (
	"context"
	"encoding/json"
	"net/http"

	"github.com/erhhung/workouts-explorer/api/generated"
	"github.com/erhhung/workouts-explorer/internal/config"
	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/erhhung/workouts-explorer/internal/sourcecrypto"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Server struct {
	Config       config.API                 `json:"-"`
	DB           *pgxpool.Pool              `json:"-"`
	TileClient   *http.Client               `json:"-"`
	Tiles        *MapTileService            `json:"-"`
	TileContext  context.Context            `json:"-"`
	Swagger      http.Handler               `json:"-"`
	Passwords    *passwordHasher            `json:"-"`
	Delivery     *DeliveryService           `json:"-"`
	Avatars      *avatarService             `json:"-"`
	SourceKeys   *sourcecrypto.Keyring      `json:"-"`
	Diagnostics  *CoverageDiagnosticService `json:"-"`
	StorageUsage *osm.StorageUsageReader    `json:"-"`
}

func WriteProblem(w http.ResponseWriter, r *http.Request, status int, title, detail string) {
	w.Header().Set("Content-Type", "application/problem+json")
	WriteJSON(w, status, generated.Problem{
		Type:      "about:blank",
		Title:     title,
		Status:    status,
		Detail:    &detail,
		RequestId: RequestIDFrom(r.Context()),
	})
}

func WriteValidationProblem(w http.ResponseWriter, r *http.Request, status int, detail string, fields ...generated.ValidationError) {
	w.Header().Set("Content-Type", "application/problem+json")
	WriteJSON(w, status, generated.Problem{Type: "https://workouts-explorer.invalid/problems/validation", Title: http.StatusText(status), Status: status, Detail: &detail, RequestId: RequestIDFrom(r.Context()), Errors: &fields})
}

func WriteJSON(w http.ResponseWriter, status int, value any) {
	if w.Header().Get("Content-Type") == "" {
		w.Header().Set("Content-Type", "application/json")
	}
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

type RequestIDKey struct{}

func RequestIDFrom(ctx context.Context) string {
	id, _ := ctx.Value(RequestIDKey{}).(string)
	return id
}
