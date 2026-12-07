package osm

import (
	"net/http"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/google/uuid"
)

func (s *Handlers) GetAdminOSMProcessingSettings(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.RequireSession(w, r, "administrator"); !ok {
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	tx, err := s.DB.Begin(r.Context())
	if err != nil {
		apicore.WriteAdminUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	value, err := apicore.ReadOSMProcessingSettings(r.Context(), tx, false)
	if err != nil {
		apicore.WriteAdminUnavailable(w, r)
		return
	}
	if err = tx.Commit(r.Context()); err != nil {
		apicore.WriteAdminUnavailable(w, r)
		return
	}
	value.StorageMetricsConfigured = s.Config.OSMStorageMetricsEnabled
	value.MonitorDatabaseStorage = value.MonitorDatabaseStorage && value.StorageMetricsConfigured
	apicore.WriteJSON(w, 200, value)
}

func (s *Handlers) UpdateAdminOSMProcessingSettings(w http.ResponseWriter, r *http.Request, params generated.UpdateAdminOSMProcessingSettingsParams) {
	session, ok := s.RequireSession(w, r, "administrator")
	if !ok || !apicore.RequireCSRF(w, r, session, params.XCSRFToken) {
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	var command struct {
		Monitor  *bool  `json:"monitorDatabaseStorage"`
		Revision *int64 `json:"revision"`
	}
	if !apicore.DecodeOSMCommand(r, &command) || command.Monitor == nil || command.Revision == nil || *command.Revision < 1 {
		apicore.WriteProblem(w, r, 400, "Bad Request", "invalid OSM processing settings")
		return
	}
	if *command.Monitor && !s.Config.OSMStorageMetricsEnabled {
		apicore.WriteProblem(w, r, 400, "Bad Request", "storage metrics are not configured in Helm")
		return
	}
	tx, err := s.DB.Begin(r.Context())
	if err != nil {
		apicore.WriteAdminUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	if err = apicore.FenceOSMAdministrator(r.Context(), tx, session.SessionID); err != nil {
		apicore.WriteProblem(w, r, 401, "Unauthorized", "administrator session is no longer active")
		return
	}
	value, err := apicore.ReadOSMProcessingSettings(r.Context(), tx, true)
	if err != nil {
		apicore.WriteAdminUnavailable(w, r)
		return
	}
	if value.MonitorDatabaseStorage != *command.Monitor {
		if value.Revision != *command.Revision {
			apicore.WriteProblem(w, r, 409, "Conflict", "settings changed; review the latest value before saving")
			return
		}
		if err = tx.QueryRow(r.Context(), `UPDATE app.osm_processing_settings SET monitor_database_storage=$1,revision=revision+1,updated_at=clock_timestamp(),updated_by=$2 WHERE singleton RETURNING monitor_database_storage,revision,updated_at`, *command.Monitor, session.PrincipalID).Scan(&value.MonitorDatabaseStorage, &value.Revision, &value.UpdatedAt); err != nil {
			apicore.WriteAdminUnavailable(w, r)
			return
		}
		action := "osm.storage_monitoring_disabled"
		if value.MonitorDatabaseStorage {
			action = "osm.storage_monitoring_enabled"
		}
		if _, err = tx.Exec(r.Context(), `INSERT INTO app.audit_records(id,actor_principal_id,action,target_type,request_id) VALUES($1,$2,$3,'osm_processing_settings',$4)`, uuid.Must(uuid.NewV7()), session.PrincipalID, action, apicore.RequestIDFrom(r.Context())); err != nil {
			apicore.WriteAdminUnavailable(w, r)
			return
		}
	}
	if err = tx.Commit(r.Context()); err != nil {
		apicore.WriteAdminUnavailable(w, r)
		return
	}
	value.StorageMetricsConfigured = s.Config.OSMStorageMetricsEnabled
	value.MonitorDatabaseStorage = value.MonitorDatabaseStorage && value.StorageMetricsConfigured
	apicore.WriteJSON(w, 200, value)
}
