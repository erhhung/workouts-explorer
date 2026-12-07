package settings

import (
	"context"
	"net/http"
	"time"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

type ApplicationSettings struct {
	NotifyOnUserRegistration bool      `json:"notifyOnUserRegistration"`
	MonitorDatabaseStorage   bool      `json:"monitorDatabaseStorage"`
	NotifyOnOSMCompletion    bool      `json:"notifyOnOSMCompletion"`
	StorageMetricsConfigured bool      `json:"storageMetricsConfigured"`
	Revision                 int64     `json:"revision"`
	OSMProcessingRevision    int64     `json:"osmProcessingRevision"`
	UpdatedAt                time.Time `json:"updatedAt"`
}

func readApplicationSettings(ctx context.Context, tx pgx.Tx, lock bool) (ApplicationSettings, error) {
	query := `SELECT notify_user_registration,notify_osm_completion,revision,updated_at FROM app.application_settings WHERE singleton`
	if lock {
		query += " FOR UPDATE"
	}
	var value ApplicationSettings
	if err := tx.QueryRow(ctx, query).Scan(&value.NotifyOnUserRegistration, &value.NotifyOnOSMCompletion, &value.Revision, &value.UpdatedAt); err != nil {
		return value, err
	}
	storage, err := apicore.ReadOSMProcessingSettings(ctx, tx, lock)
	value.MonitorDatabaseStorage = storage.MonitorDatabaseStorage
	value.OSMProcessingRevision = storage.Revision
	if storage.UpdatedAt.After(value.UpdatedAt) {
		value.UpdatedAt = storage.UpdatedAt
	}
	return value, err
}
func (s *Handlers) GetAdminApplicationSettings(w http.ResponseWriter, r *http.Request) {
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
	value, err := readApplicationSettings(r.Context(), tx, false)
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
func (s *Handlers) UpdateAdminApplicationSettings(w http.ResponseWriter, r *http.Request, params generated.UpdateAdminApplicationSettingsParams) {
	session, ok := s.RequireSession(w, r, "administrator")
	if !ok || !apicore.RequireCSRF(w, r, session, params.XCSRFToken) {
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
	if !apicore.DecodeOSMCommand(r, &command) || command.Registration == nil || command.Completion == nil || command.Revision == nil || command.OSMRevision == nil || *command.Revision < 1 || *command.OSMRevision < 1 {
		apicore.WriteProblem(w, r, 400, "Bad Request", "invalid application settings")
		return
	}
	if command.Monitor != nil && *command.Monitor && !s.Config.OSMStorageMetricsEnabled {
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
	value, err := readApplicationSettings(r.Context(), tx, true)
	if err != nil {
		apicore.WriteAdminUnavailable(w, r)
		return
	}
	flagsChanged := value.NotifyOnUserRegistration != *command.Registration || value.NotifyOnOSMCompletion != *command.Completion
	monitorChanged := command.Monitor != nil && value.MonitorDatabaseStorage != *command.Monitor
	if (flagsChanged || monitorChanged) && (value.Revision != *command.Revision || value.OSMProcessingRevision != *command.OSMRevision) {
		apicore.WriteProblem(w, r, 409, "Conflict", "settings changed; review the latest values before saving")
		return
	}
	if flagsChanged {
		err = tx.QueryRow(r.Context(), `UPDATE app.application_settings SET notify_user_registration=$1,notify_osm_completion=$2,revision=revision+1,updated_at=clock_timestamp(),updated_by=$3 WHERE singleton RETURNING notify_user_registration,notify_osm_completion,revision,updated_at`, *command.Registration, *command.Completion, session.PrincipalID).Scan(&value.NotifyOnUserRegistration, &value.NotifyOnOSMCompletion, &value.Revision, &value.UpdatedAt)
	}
	if err == nil && monitorChanged {
		err = tx.QueryRow(r.Context(), `UPDATE app.osm_processing_settings SET monitor_database_storage=$1,revision=revision+1,updated_at=clock_timestamp(),updated_by=$2 WHERE singleton RETURNING monitor_database_storage,revision,updated_at`, *command.Monitor, session.PrincipalID).Scan(&value.MonitorDatabaseStorage, &value.OSMProcessingRevision, &value.UpdatedAt)
	}
	if err == nil && (flagsChanged || monitorChanged) {
		_, err = tx.Exec(r.Context(), `INSERT INTO app.audit_records(id,actor_principal_id,action,target_type,request_id) VALUES($1,$2,'application.settings.updated','application_settings',$3)`, uuid.Must(uuid.NewV7()), session.PrincipalID, apicore.RequestIDFrom(r.Context()))
	}
	if err == nil {
		err = tx.Commit(r.Context())
	}
	if err != nil {
		apicore.WriteAdminUnavailable(w, r)
		return
	}
	value.StorageMetricsConfigured = s.Config.OSMStorageMetricsEnabled
	value.MonitorDatabaseStorage = value.MonitorDatabaseStorage && value.StorageMetricsConfigured
	apicore.WriteJSON(w, 200, value)
}
