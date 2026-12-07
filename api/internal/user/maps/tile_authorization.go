package maps

import (
	"net/http"
	"time"

	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/jackc/pgx/v5"
)

func (s *Handlers) authorizeMapTile(w http.ResponseWriter, r *http.Request, session apicore.AuthenticatedSession, key apicore.MapTileKey) (time.Time, bool) {
	tx, err := s.SessionAccountTransactionWithOptions(r.Context(), session, pgx.TxOptions{AccessMode: pgx.ReadOnly})
	var expires *time.Time
	if err == nil {
		defer tx.Rollback(r.Context())
		err = tx.QueryRow(r.Context(), `SELECT app.authorize_map_tile($1,$2,$3,$4,$5)`,
			key.Account, key.Session, key.Selection, key.Generation, key.Coverage).Scan(&expires)
		if err == nil {
			err = tx.Commit(r.Context())
		}
	}
	if err != nil || r.Context().Err() != nil {
		s.MapTiles().Metrics.Event(r.Context(), key, "authorization_error")
		w.Header().Set("Retry-After", "1")
		writeMapUnavailable(w, r)
		return time.Time{}, false
	}
	if expires == nil || !expires.After(time.Now()) {
		s.MapTiles().Metrics.Event(r.Context(), key, "authorization_denied")
		s.MapTiles().Forget(key)
		apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "map selection is unavailable")
		return time.Time{}, false
	}
	return *expires, true
}
