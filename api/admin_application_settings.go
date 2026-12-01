package api

import (
	"context"
	"github.com/erhhung/workouts-explorer/api/generated"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"net/http"
	"time"
)

type applicationSettings struct {
	NotifyOnUserRegistration bool      `json:"notifyOnUserRegistration"`
	MonitorDatabaseStorage   bool      `json:"monitorDatabaseStorage"`
	NotifyOnOSMCompletion    bool      `json:"notifyOnOSMCompletion"`
	StorageMetricsConfigured bool      `json:"storageMetricsConfigured"`
	Revision                 int64     `json:"revision"`
	OSMProcessingRevision    int64     `json:"osmProcessingRevision"`
	UpdatedAt                time.Time `json:"updatedAt"`
}

func readApplicationSettings(ctx context.Context, tx pgx.Tx, lock bool) (applicationSettings, error) {
	query := `SELECT notify_user_registration,notify_osm_completion,revision,updated_at FROM app.application_settings WHERE singleton`
	if lock {
		query += " FOR UPDATE"
	}
	var value applicationSettings
	if err := tx.QueryRow(ctx, query).Scan(&value.NotifyOnUserRegistration, &value.NotifyOnOSMCompletion, &value.Revision, &value.UpdatedAt); err != nil {
		return value, err
	}
	storage, err := readOSMProcessingSettings(ctx, tx, lock)
	value.MonitorDatabaseStorage = storage.MonitorDatabaseStorage
	value.OSMProcessingRevision = storage.Revision
	if storage.UpdatedAt.After(value.UpdatedAt) {
		value.UpdatedAt = storage.UpdatedAt
	}
	return value, err
}
func (s *Server) GetAdminApplicationSettings(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireSession(w, r, "administrator"); !ok {
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	tx, err := s.db.Begin(r.Context())
	if err != nil {
		writeAdminUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	value, err := readApplicationSettings(r.Context(), tx, false)
	if err != nil {
		writeAdminUnavailable(w, r)
		return
	}
	if err = tx.Commit(r.Context()); err != nil {
		writeAdminUnavailable(w, r)
		return
	}
	value.StorageMetricsConfigured = s.config.OSMStorageMetricsEnabled
	value.MonitorDatabaseStorage = value.MonitorDatabaseStorage && value.StorageMetricsConfigured
	writeJSON(w, 200, value)
}
func (s *Server) UpdateAdminApplicationSettings(w http.ResponseWriter, r *http.Request, params generated.UpdateAdminApplicationSettingsParams) {
	session, ok := s.requireSession(w, r, "administrator")
	if !ok || !requireCSRF(w, r, session, params.XCSRFToken) {
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	var command struct {
		Registration *bool  `json:"notifyOnUserRegistration"`
		Completion   *bool  `json:"notifyOnOSMCompletion"`
		Monitor      *bool  `json:"monitorDatabaseStorage"`
		Revision     *int64 `json:"revision"`
		OSMRevision  *int64 `json:"osmProcessingRevision"`
	}
	if !decodeOSMCommand(r, &command) || command.Registration == nil || command.Completion == nil || command.Revision == nil || command.OSMRevision == nil || *command.Revision < 1 || *command.OSMRevision < 1 {
		writeProblem(w, r, 400, "Bad Request", "invalid application settings")
		return
	}
	if command.Monitor != nil && *command.Monitor && !s.config.OSMStorageMetricsEnabled {
		writeProblem(w, r, 400, "Bad Request", "storage metrics are not configured in Helm")
		return
	}
	tx, err := s.db.Begin(r.Context())
	if err != nil {
		writeAdminUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	if err = fenceOSMAdministrator(r.Context(), tx, session.sessionID); err != nil {
		writeProblem(w, r, 401, "Unauthorized", "administrator session is no longer active")
		return
	}
	value, err := readApplicationSettings(r.Context(), tx, true)
	if err != nil {
		writeAdminUnavailable(w, r)
		return
	}
	flagsChanged := value.NotifyOnUserRegistration != *command.Registration || value.NotifyOnOSMCompletion != *command.Completion
	monitorChanged := command.Monitor != nil && value.MonitorDatabaseStorage != *command.Monitor
	if (flagsChanged || monitorChanged) && (value.Revision != *command.Revision || value.OSMProcessingRevision != *command.OSMRevision) {
		writeProblem(w, r, 409, "Conflict", "settings changed; review the latest values before saving")
		return
	}
	if flagsChanged {
		err = tx.QueryRow(r.Context(), `UPDATE app.application_settings SET notify_user_registration=$1,notify_osm_completion=$2,revision=revision+1,updated_at=clock_timestamp(),updated_by=$3 WHERE singleton RETURNING notify_user_registration,notify_osm_completion,revision,updated_at`, *command.Registration, *command.Completion, session.principalID).Scan(&value.NotifyOnUserRegistration, &value.NotifyOnOSMCompletion, &value.Revision, &value.UpdatedAt)
	}
	if err == nil && monitorChanged {
		err = tx.QueryRow(r.Context(), `UPDATE app.osm_processing_settings SET monitor_database_storage=$1,revision=revision+1,updated_at=clock_timestamp(),updated_by=$2 WHERE singleton RETURNING monitor_database_storage,revision,updated_at`, *command.Monitor, session.principalID).Scan(&value.MonitorDatabaseStorage, &value.OSMProcessingRevision, &value.UpdatedAt)
	}
	if err == nil && (flagsChanged || monitorChanged) {
		_, err = tx.Exec(r.Context(), `INSERT INTO app.audit_records(id,actor_principal_id,action,target_type,request_id) VALUES($1,$2,'application.settings.updated','application_settings',$3)`, uuid.Must(uuid.NewV7()), session.principalID, requestIDFrom(r.Context()))
	}
	if err == nil {
		err = tx.Commit(r.Context())
	}
	if err != nil {
		writeAdminUnavailable(w, r)
		return
	}
	value.StorageMetricsConfigured = s.config.OSMStorageMetricsEnabled
	value.MonitorDatabaseStorage = value.MonitorDatabaseStorage && value.StorageMetricsConfigured
	writeJSON(w, 200, value)
}
