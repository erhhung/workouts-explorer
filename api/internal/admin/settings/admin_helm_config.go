package settings

import (
	"errors"
	"io"
	"net/http"
	"os"

	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/erhhung/workouts-explorer/internal/helmconfig"
)

func (s *Handlers) GetAdminHelmConfig(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.RequireSession(w, r, "administrator"); !ok {
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	snapshot, err := ReadHelmConfiguration(s.Config.HelmConfigurationFile)
	if err == nil {
		apicore.WriteJSON(w, http.StatusOK, snapshot)
		return
	}
	apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "Helm configuration is not available yet")
}

func ReadHelmConfiguration(path string) (helmconfig.Snapshot, error) {
	file, err := os.Open(path)
	if err == nil {
		defer file.Close()
		var data []byte
		data, err = io.ReadAll(io.LimitReader(file, helmconfig.MaxSnapshotBytes+1))
		if err == nil {
			var snapshot helmconfig.Snapshot
			snapshot, err = helmconfig.DecodeSnapshot(data)
			if err == nil {
				return snapshot, nil
			}
		}
	}
	return helmconfig.Snapshot{}, errors.New("Helm configuration is not available yet")
}
