package osm

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

func updateJSON(ctx context.Context, tx pgx.Tx, id uuid.UUID) (osm.RegionUpdate, error) {
	var raw []byte
	var result osm.RegionUpdate
	err := tx.QueryRow(ctx, `SELECT `+osm.RegionUpdateJSON+` FROM app.osm_region_updates WHERE id=$1`, id).Scan(&raw)
	if err == nil {
		err = json.Unmarshal(raw, &result)
	}
	return result, err
}

func (s *Handlers) CreateAdminOSMRegionUpdate(w http.ResponseWriter, r *http.Request, params generated.CreateAdminOSMRegionUpdateParams) {
	session, ok := s.RequireSession(w, r, "administrator")
	if !ok || !apicore.RequireCSRF(w, r, session, params.XCSRFToken) {
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	if !s.Config.OSMUpdatesEnabled {
		apicore.WriteProblem(w, r, 503, "Service Unavailable", "region updates are not enabled")
		return
	}
	var command struct {
		RegionID string `json:"regionId"`
		Action   string `json:"action"`
	}
	if !apicore.DecodeOSMCommand(r, &command) || len(command.RegionID) > 257 || (command.Action != "download" && command.Action != "reprocess" && command.Action != "delete") {
		apicore.WriteProblem(w, r, 400, "Bad Request", "invalid region update command")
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
	if _, err = tx.Exec(r.Context(), `SELECT pg_advisory_xact_lock(hashtextextended('osm-region-update-command',0))`); err != nil {
		apicore.WriteAdminUnavailable(w, r)
		return
	}
	var available bool
	err = tx.QueryRow(r.Context(), `SELECT COALESCE((payload->>'available')::boolean,true) FROM app.osm_region_catalog WHERE id=$1 AND provider=ANY($2::text[])`, command.RegionID, s.osmProviders()).Scan(&available)
	if errors.Is(err, pgx.ErrNoRows) {
		apicore.WriteProblem(w, r, 404, "Not Found", "region not found")
		return
	}
	if err != nil {
		apicore.WriteAdminUnavailable(w, r)
		return
	}
	if !available && command.Action != "delete" {
		apicore.WriteProblem(w, r, 409, "Conflict", "the provider extract is unavailable")
		return
	}
	var existing uuid.UUID
	var state, operation string
	err = tx.QueryRow(r.Context(), `SELECT id,state,operation FROM app.osm_region_updates WHERE region_id=$1 AND (slot_held OR state IN('waiting','downloading','processing','pausing','canceling','paused','deleting') OR state='failed' AND(resumable OR promoted))
        AND NOT (`+osm.RegionUpdateClearedSQL+`) ORDER BY created_at DESC LIMIT 1 FOR UPDATE`, command.RegionID).Scan(&existing, &state, &operation)
	if err == nil {
		if command.Action == "delete" && (state == "paused" || state == "failed") {
			var held bool
			if err = tx.QueryRow(r.Context(), `SELECT slot_held FROM app.osm_region_updates WHERE id=$1`, existing).Scan(&held); err != nil {
				apicore.WriteAdminUnavailable(w, r)
				return
			}
			if held {
				apicore.WriteProblem(w, r, 409, "Conflict", "wait for the updater to stop before deleting the region")
				return
			}
			if _, err = tx.Exec(r.Context(), `UPDATE app.osm_region_updates SET state='canceled',finished_at=clock_timestamp(),error_summary='Superseded by region deletion.' WHERE id=$1`, existing); err != nil {
				apicore.WriteAdminUnavailable(w, r)
				return
			}
			if err = recordOSMUpdateAudit(r.Context(), tx, session.PrincipalID, existing, "osm.region_update_superseded", apicore.RequestIDFrom(r.Context())); err != nil {
				apicore.WriteAdminUnavailable(w, r)
				return
			}
			err = pgx.ErrNoRows
		} else {
			if (command.Action == "delete") != (operation == "delete") {
				apicore.WriteProblem(w, r, 409, "Conflict", "wait for the current region operation to finish")
				return
			}
			if state == "paused" || state == "failed" {
				apicore.WriteProblem(w, r, 409, "Conflict", "resume or cancel the paused update first")
				return
			}
			value, err := updateJSON(r.Context(), tx, existing)
			if err != nil {
				apicore.WriteAdminUnavailable(w, r)
				return
			}
			if err = recordOSMUpdateAudit(r.Context(), tx, session.PrincipalID, existing, "osm.region_update_coalesced", apicore.RequestIDFrom(r.Context())); err != nil {
				apicore.WriteAdminUnavailable(w, r)
				return
			}
			if tx.Commit(r.Context()) != nil {
				apicore.WriteAdminUnavailable(w, r)
				return
			}
			apicore.WriteJSON(w, 202, value)
			return
		}
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		apicore.WriteAdminUnavailable(w, r)
		return
	}
	id := uuid.Must(uuid.NewV7())
	if _, err = tx.Exec(r.Context(), `INSERT INTO app.osm_region_updates(id,administrator_id,region_id,operation) VALUES($1,$2,$3,$4)`, id, session.PrincipalID, command.RegionID, command.Action); err != nil {
		apicore.WriteAdminUnavailable(w, r)
		return
	}
	if command.Action == "delete" {
		// INSERT privileges intentionally exclude state/phase; set them through the
		// same narrow UPDATE privileges used by other administrator commands.
		if _, err = tx.Exec(r.Context(), `UPDATE app.osm_region_updates SET state='deleting' WHERE id=$1`, id); err != nil {
			apicore.WriteAdminUnavailable(w, r)
			return
		}
	}
	tasks := osm.UpdateTasks
	if command.Action == "delete" {
		tasks = osm.DeleteTasks
	}
	definitions, _ := json.Marshal(tasks)
	if _, err = tx.Exec(r.Context(), `INSERT INTO app.osm_region_update_steps(update_id,task_order,name,repeated)
        SELECT $1,(value->>'order')::integer,value->>'name',(value->>'repeated')::boolean FROM jsonb_array_elements($2::jsonb) value`, id, definitions); err != nil {
		apicore.WriteAdminUnavailable(w, r)
		return
	}
	if err = recordOSMUpdateAudit(r.Context(), tx, session.PrincipalID, id, "osm.region_update_requested", apicore.RequestIDFrom(r.Context())); err != nil {
		apicore.WriteAdminUnavailable(w, r)
		return
	}
	value, err := updateJSON(r.Context(), tx, id)
	if err == nil {
		err = tx.Commit(r.Context())
	}
	if err != nil {
		apicore.WriteAdminUnavailable(w, r)
		return
	}
	w.Header().Set("Location", "/api/admin/osm/region-updates/"+value.ID)
	apicore.WriteJSON(w, 202, value)
}

func recordOSMUpdateAudit(ctx context.Context, tx pgx.Tx, actor, target uuid.UUID, action, request string) error {
	if _, err := tx.Exec(ctx, `INSERT INTO app.audit_records(id,actor_principal_id,action,target_type,target_id,request_id) VALUES($1,$2,$3,'osm_region_update',$4,$5)`, uuid.Must(uuid.NewV7()), actor, action, target, request); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `INSERT INTO app.osm_region_update_events(update_id,event_type) VALUES($1,$2)`, target, action)
	return err
}

func (s *Handlers) GetAdminOSMRegionUpdate(w http.ResponseWriter, r *http.Request, jobID generated.CompactUUID) {
	if _, ok := s.RequireSession(w, r, "administrator"); !ok {
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	id, err := uuid.Parse(jobID)
	if err != nil {
		apicore.WriteProblem(w, r, 400, "Bad Request", "invalid update ID")
		return
	}
	tx, err := s.DB.Begin(r.Context())
	if err != nil {
		apicore.WriteAdminUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	value, err := updateJSON(r.Context(), tx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		apicore.WriteProblem(w, r, 404, "Not Found", "update not found")
		return
	}
	if err != nil {
		apicore.WriteAdminUnavailable(w, r)
		return
	}
	rows, err := tx.Query(r.Context(), osm.RegionUpdateStepTimingSQL, id)
	if err != nil {
		apicore.WriteAdminUnavailable(w, r)
		return
	}
	value.Steps = []osm.RegionUpdateStep{}
	for rows.Next() {
		var step osm.RegionUpdateStep
		if err = rows.Scan(&step.Order, &step.Name, &step.Repeated, &step.State, &step.Batch, &step.Batches, &step.StartedAt, &step.FinishedAt, &step.ElapsedTotal); err != nil {
			rows.Close()
			apicore.WriteAdminUnavailable(w, r)
			return
		}
		value.Steps = append(value.Steps, step)
	}
	err = rows.Err()
	rows.Close()
	if err == nil {
		err = tx.Commit(r.Context())
	}
	if err != nil {
		apicore.WriteAdminUnavailable(w, r)
		return
	}
	apicore.WriteJSON(w, 200, value)
}

func (s *Handlers) CommandAdminOSMRegionUpdate(w http.ResponseWriter, r *http.Request, jobID generated.CompactUUID, params generated.CommandAdminOSMRegionUpdateParams) {
	session, ok := s.RequireSession(w, r, "administrator")
	if !ok || !apicore.RequireCSRF(w, r, session, params.XCSRFToken) {
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	if !s.Config.OSMUpdatesEnabled {
		apicore.WriteProblem(w, r, 503, "Service Unavailable", "region updates are not enabled")
		return
	}
	var command struct {
		Action string `json:"action"`
	}
	id, err := uuid.Parse(jobID)
	if err != nil || !apicore.DecodeOSMCommand(r, &command) || (command.Action != "pause" && command.Action != "resume" && command.Action != "cancel" && command.Action != "clear") {
		apicore.WriteProblem(w, r, 400, "Bad Request", "invalid update command")
		return
	}
	tx, err := s.DB.Begin(r.Context())
	if err != nil {
		apicore.WriteAdminUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	var state, intent, operation string
	var slot, resumable, promoted bool
	var generation *int64
	if err = apicore.FenceOSMAdministrator(r.Context(), tx, session.SessionID); err != nil {
		apicore.WriteProblem(w, r, 401, "Unauthorized", "administrator session is no longer active")
		return
	}
	if _, err = tx.Exec(r.Context(), `SELECT pg_advisory_xact_lock(hashtextextended('osm-region-update-command',0))`); err != nil {
		apicore.WriteAdminUnavailable(w, r)
		return
	}
	err = tx.QueryRow(r.Context(), `SELECT state,intent,slot_held,resumable,promoted,generation_id,operation FROM app.osm_region_updates WHERE id=$1 FOR UPDATE`, id).Scan(&state, &intent, &slot, &resumable, &promoted, &generation, &operation)
	if errors.Is(err, pgx.ErrNoRows) {
		apicore.WriteProblem(w, r, 404, "Not Found", "update not found")
		return
	}
	if err != nil {
		apicore.WriteAdminUnavailable(w, r)
		return
	}
	var cleared bool
	if err = tx.QueryRow(r.Context(), `SELECT `+osm.RegionUpdateClearedSQL+` FROM app.osm_region_updates WHERE id=$1`, id).Scan(&cleared); err != nil {
		apicore.WriteAdminUnavailable(w, r)
		return
	}
	if command.Action == "clear" {
		if slot || (state != "failed" && state != "canceled") {
			apicore.WriteProblem(w, r, 409, "Conflict", "only stopped failed or canceled updates can be cleared")
			return
		}
		if promoted && state == "failed" {
			apicore.WriteProblem(w, r, 409, "Conflict", "resume processing to finish region finalization before clearing its status")
			return
		}
		if !cleared {
			err = recordOSMUpdateAudit(r.Context(), tx, session.PrincipalID, id, "osm.region_update_clear", apicore.RequestIDFrom(r.Context()))
		}
		if err != nil {
			apicore.WriteAdminUnavailable(w, r)
			return
		}
		value, readErr := updateJSON(r.Context(), tx, id)
		if readErr != nil || tx.Commit(r.Context()) != nil {
			apicore.WriteAdminUnavailable(w, r)
			return
		}
		apicore.WriteJSON(w, 202, value)
		return
	}
	if cleared {
		apicore.WriteProblem(w, r, 409, "Conflict", "the update status has been cleared; start a new region update")
		return
	}
	var superseded bool
	if err = tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM app.osm_region_updates newer JOIN app.osm_region_updates target ON target.id=$1 WHERE newer.region_id=target.region_id AND (newer.created_at,newer.id)>(target.created_at,target.id))`, id).Scan(&superseded); err != nil {
		apicore.WriteAdminUnavailable(w, r)
		return
	}
	if superseded {
		apicore.WriteProblem(w, r, 409, "Conflict", "a newer region operation supersedes this job")
		return
	}
	if operation == "delete" {
		apicore.WriteProblem(w, r, 409, "Conflict", "region deletion cannot be paused or canceled")
		return
	}
	next, newIntent := state, intent
	switch command.Action {
	case "resume":
		if slot || (state != "paused" && state != "failed") {
			apicore.WriteProblem(w, r, 409, "Conflict", "update cannot be resumed")
			return
		}
		next, newIntent = "waiting", "run"
		if !resumable && !promoted {
			_, err = tx.Exec(r.Context(), `UPDATE app.osm_region_update_steps SET state='pending',batch_index=0,batch_total=0,started_at=NULL,finished_at=NULL WHERE update_id=$1`, id)
		}
	case "pause":
		if promoted || !(state == "waiting" || state == "downloading" || state == "processing" || state == "pausing") {
			apicore.WriteProblem(w, r, 409, "Conflict", "update cannot be paused")
			return
		}
		next, newIntent = "pausing", "pause"
		if !slot {
			next = "paused"
		}
	case "cancel":
		if promoted || state == "succeeded" || state == "canceled" {
			apicore.WriteProblem(w, r, 409, "Conflict", "update cannot be canceled")
			return
		}
		next, newIntent = "canceling", "cancel"
		if !slot && generation == nil {
			next = "canceled"
		}
	}
	if err == nil {
		_, err = tx.Exec(r.Context(), `UPDATE app.osm_region_updates SET state=$2,intent=$3,
        enqueued_at=CASE WHEN $4='resume' OR ($2='canceling' AND NOT slot_held) THEN clock_timestamp() ELSE enqueued_at END,
        finished_at=CASE WHEN $2 IN('canceled','paused') THEN clock_timestamp() ELSE NULL END,
        error_summary=CASE $2 WHEN 'canceled' THEN 'This update was canceled.' WHEN 'paused' THEN 'This update is paused.' ELSE NULL END WHERE id=$1`, id, next, newIntent, command.Action)
	}
	if err == nil && (next != state || newIntent != intent) {
		err = recordOSMUpdateAudit(r.Context(), tx, session.PrincipalID, id, "osm.region_update_"+command.Action, apicore.RequestIDFrom(r.Context()))
	}
	if err != nil {
		apicore.WriteAdminUnavailable(w, r)
		return
	}
	value, err := updateJSON(r.Context(), tx, id)
	if err == nil {
		err = tx.Commit(r.Context())
	}
	if err != nil {
		apicore.WriteAdminUnavailable(w, r)
		return
	}
	apicore.WriteJSON(w, 202, value)
}
