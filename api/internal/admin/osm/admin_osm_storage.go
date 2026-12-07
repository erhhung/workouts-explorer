package osm

import (
	"context"
	"net/http"
	"time"

	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/erhhung/workouts-explorer/internal/osm"
)

func (s *Handlers) GetAdminOSMStorageUsage(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.RequireSession(w, r, "administrator"); !ok {
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	if !s.Config.OSMStorageMetricsEnabled || s.StorageUsage == nil || !s.StorageUsage.Configured() {
		apicore.WriteJSON(w, http.StatusOK, osm.StorageUsage{Configured: false, CheckedAt: time.Now().UTC(), Databases: []string{}, Nodes: []osm.StorageUsageNode{}})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	value, err := s.StorageUsage.Read(ctx)
	if err != nil {
		apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "Storage usage could not be measured. Please try again.")
		return
	}
	apicore.WriteJSON(w, http.StatusOK, value)
}
