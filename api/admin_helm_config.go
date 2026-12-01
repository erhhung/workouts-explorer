package api

import (
	"errors"
	"io"
	"net/http"
	"os"

	"github.com/erhhung/workouts-explorer/internal/helmconfig"
)

func (s *Server) GetAdminHelmConfig(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireSession(w, r, "administrator"); !ok {
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	snapshot, err := readHelmConfiguration(s.config.HelmConfigurationFile)
	if err == nil {
		writeJSON(w, http.StatusOK, snapshot)
		return
	}
	writeProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "Helm configuration is not available yet")
}

func readHelmConfiguration(path string) (helmconfig.Snapshot, error) {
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
