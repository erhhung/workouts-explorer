package sources

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/erhhung/workouts-explorer/internal/sourceconfig"
	"github.com/erhhung/workouts-explorer/internal/sourcecrypto"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"golang.org/x/text/cases"
	"golang.org/x/text/unicode/norm"
)

const SourceConnectionCheckScope = "source-connection-check"

func (s *Handlers) ListSources(w http.ResponseWriter, r *http.Request) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok {
		return
	}
	tx, err := s.AccountTransaction(r.Context(), *session.AccountID)
	if err != nil {
		writeSourceUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	rows, err := tx.Query(r.Context(), apicore.SourceSelect+` ORDER BY canonical_display_name,id`)
	if err != nil {
		writeSourceUnavailable(w, r)
		return
	}
	defer rows.Close()
	result := generated.SourceList{Items: []generated.Source{}}
	for rows.Next() {
		record, scanErr := apicore.ScanSource(rows)
		if scanErr != nil {
			writeSourceUnavailable(w, r)
			return
		}
		item, decodeErr := s.SourceResponse(*session.AccountID, record)
		if decodeErr != nil {
			writeSourceUnavailable(w, r)
			return
		}
		result.Items = append(result.Items, item)
	}
	if rows.Err() != nil {
		writeSourceUnavailable(w, r)
		return
	}
	apicore.WriteJSON(w, http.StatusOK, result)
}

func (s *Handlers) CreateSource(w http.ResponseWriter, r *http.Request, params generated.CreateSourceParams) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok || !apicore.RequireCSRF(w, r, session, params.XCSRFToken) {
		return
	}
	// Keep adapter JSON intact so strict decoding sees duplicate, unknown, and null fields.
	var input struct {
		DisplayName     string          `json:"displayName"`
		Type            string          `json:"type"`
		AutoSyncEnabled bool            `json:"autoSyncEnabled"`
		AutoSyncTime    *string         `json:"autoSyncTime"`
		Config          json.RawMessage `json:"config"`
	}
	if !apicore.DecodeJSON(w, r, &input) {
		return
	}
	if !validSourceSyncTime(input.AutoSyncTime) {
		apicore.WriteFieldError(w, r, "autoSyncTime", "invalid", "time of day must use HH:mm")
		return
	}
	if input.Type != sourceconfig.LocalType && input.Type != sourceconfig.ICloudType {
		apicore.WriteFieldError(w, r, "type", "invalid", "source type is invalid")
		return
	}
	display, canonical, valid := CanonicalSourceDisplayName(input.DisplayName)
	if !valid {
		apicore.WriteFieldError(w, r, "displayName", "invalid", "display name is invalid")
		return
	}
	configJSON, err := sourceconfig.Canonicalize(input.Type, input.Config, s.Config.LocalSourceRoots)
	if err != nil {
		apicore.WriteFieldError(w, r, "config", "invalid", "source configuration is invalid")
		return
	}
	sourceID, jobID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	sourceEnvelope, err := s.SourceKeys.Encrypt(sourcecrypto.Context{Purpose: sourcecrypto.SourceConfig, AccountID: *session.AccountID, RecordID: sourceID}, configJSON)
	if err != nil {
		writeSourceUnavailable(w, r)
		return
	}
	snapshotEnvelope, err := s.SourceKeys.Encrypt(sourcecrypto.Context{Purpose: sourcecrypto.JobConfigSnapshot, AccountID: *session.AccountID, RecordID: jobID}, configJSON)
	if err != nil {
		writeSourceUnavailable(w, r)
		return
	}
	tx, err := s.AccountTransaction(r.Context(), *session.AccountID)
	var createdAt, updatedAt time.Time
	var autoSyncTime string
	if err == nil {
		defer tx.Rollback(r.Context())
		err = tx.QueryRow(r.Context(), `INSERT INTO app.sources(id,account_id,display_name,canonical_display_name,type,auto_sync_enabled,status,generation,config_envelope) VALUES($1,$2,$3,$4,$5,$6,'checking-connection',1,$7) RETURNING created_at,updated_at`, sourceID, *session.AccountID, display, canonical, input.Type, input.AutoSyncEnabled, sourceEnvelope).Scan(&createdAt, &updatedAt)
		if err == nil && input.AutoSyncTime != nil {
			err = setSourceSyncTime(r.Context(), tx, sourceID, *input.AutoSyncTime)
		}
		if err == nil {
			err = tx.QueryRow(r.Context(), `SELECT app.read_owned_source_sync_time($1)`, sourceID).Scan(&autoSyncTime)
		}
		if err == nil {
			err = enqueueSourceConnectionCheck(r.Context(), tx, *session.AccountID, sourceID, 1, jobID, snapshotEnvelope, apicore.RequestIDFrom(r.Context()))
		}
		if err == nil {
			err = tx.Commit(r.Context())
		}
	}
	if err != nil {
		if isSourceNameConflict(err) {
			writeSourceNameConflict(w, r)
		} else {
			writeSourceUnavailable(w, r)
		}
		return
	}
	w.Header().Set("Location", "/api/sources/"+apicore.CompactUUID(sourceID))
	response, err := s.SourceResponse(*session.AccountID, apicore.SourceRecord{ID: sourceID, DisplayName: display, TypeName: input.Type, AutoSyncEnabled: input.AutoSyncEnabled, AutoSyncTime: autoSyncTime, Status: "checking-connection", Generation: 1, ConfigEnvelope: sourceEnvelope, CreatedAt: createdAt, UpdatedAt: updatedAt})
	if err != nil {
		writeSourceUnavailable(w, r)
		return
	}
	apicore.WriteJSON(w, http.StatusCreated, response)
}

func (s *Handlers) GetSource(w http.ResponseWriter, r *http.Request, sourceID generated.SourceID) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok {
		return
	}
	id, valid := apicore.ParseCompactUUID(sourceID)
	if !valid {
		apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "source ID is invalid")
		return
	}
	record, err := s.ReadSource(r.Context(), *session.AccountID, id, false)
	if errors.Is(err, pgx.ErrNoRows) {
		writeSourceNotFound(w, r)
		return
	}
	if err != nil {
		writeSourceUnavailable(w, r)
		return
	}
	response, err := s.SourceResponse(*session.AccountID, record)
	if err != nil {
		writeSourceUnavailable(w, r)
		return
	}
	apicore.WriteJSON(w, http.StatusOK, response)
}

func (s *Handlers) UpdateSource(w http.ResponseWriter, r *http.Request, sourceID generated.SourceID, params generated.UpdateSourceParams) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok || !apicore.RequireCSRF(w, r, session, params.XCSRFToken) {
		return
	}
	id, valid := apicore.ParseCompactUUID(sourceID)
	if !valid {
		apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "source ID is invalid")
		return
	}
	var patch struct {
		DisplayName     *string         `json:"displayName"`
		AutoSyncEnabled *bool           `json:"autoSyncEnabled"`
		AutoSyncTime    *string         `json:"autoSyncTime"`
		Config          json.RawMessage `json:"config"`
	}
	if !apicore.DecodeJSON(w, r, &patch) {
		return
	}
	if !validSourceSyncTime(patch.AutoSyncTime) {
		apicore.WriteFieldError(w, r, "autoSyncTime", "invalid", "time of day must use HH:mm")
		return
	}
	tx, err := s.AccountTransaction(r.Context(), *session.AccountID)
	if err != nil {
		writeSourceUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	record, err := querySource(r.Context(), tx, id, true)
	if errors.Is(err, pgx.ErrNoRows) {
		writeSourceNotFound(w, r)
		return
	}
	if err != nil {
		writeSourceUnavailable(w, r)
		return
	}
	display, canonical := record.DisplayName, ""
	if patch.DisplayName != nil {
		var nameOK bool
		display, canonical, nameOK = CanonicalSourceDisplayName(*patch.DisplayName)
		if !nameOK {
			apicore.WriteFieldError(w, r, "displayName", "invalid", "display name is invalid")
			return
		}
	} else if err = tx.QueryRow(r.Context(), `SELECT canonical_display_name FROM app.sources WHERE id=$1`, id).Scan(&canonical); err != nil {
		writeSourceUnavailable(w, r)
		return
	}
	autoSync := record.AutoSyncEnabled
	if patch.AutoSyncEnabled != nil {
		autoSync = *patch.AutoSyncEnabled
	}
	plaintext, err := s.SourceKeys.Decrypt(sourcecrypto.Context{Purpose: sourcecrypto.SourceConfig, AccountID: *session.AccountID, RecordID: id}, record.ConfigEnvelope)
	if err != nil {
		writeSourceUnavailable(w, r)
		return
	}
	currentJSON, err := sourceconfig.Canonicalize(record.TypeName, plaintext, s.Config.LocalSourceRoots)
	if err != nil {
		writeSourceUnavailable(w, r)
		return
	}
	configJSON := currentJSON
	if patch.Config != nil {
		if record.TypeName == sourceconfig.ICloudType {
			var current sourceconfig.ICloud
			current, _, err = sourceconfig.DecodeICloud(currentJSON)
			if err == nil {
				_, configJSON, err = sourceconfig.MergeICloud(current, patch.Config)
			}
		} else {
			configJSON, err = sourceconfig.Canonicalize(record.TypeName, patch.Config, s.Config.LocalSourceRoots)
		}
		if err != nil {
			apicore.WriteFieldError(w, r, "config", "invalid", "source configuration is invalid")
			return
		}
	}
	configChanged := !bytes.Equal(currentJSON, configJSON)
	generation := record.Generation
	status, statusCode, statusSummary, checkedAt := record.Status, record.StatusCode, record.StatusSummary, record.CheckedAt
	envelope := record.ConfigEnvelope
	var jobID uuid.UUID
	var snapshotEnvelope []byte
	if configChanged || (params.CheckConnection != nil && *params.CheckConnection) {
		if generation == int64(^uint64(0)>>1) {
			writeSourceUnavailable(w, r)
			return
		}
		generation++
		status, statusCode, statusSummary, checkedAt = "checking-connection", nil, nil, nil
		envelope, err = s.SourceKeys.Encrypt(sourcecrypto.Context{Purpose: sourcecrypto.SourceConfig, AccountID: *session.AccountID, RecordID: id}, configJSON)
		if err == nil {
			jobID = uuid.Must(uuid.NewV7())
			snapshotEnvelope, err = s.SourceKeys.Encrypt(sourcecrypto.Context{Purpose: sourcecrypto.JobConfigSnapshot, AccountID: *session.AccountID, RecordID: jobID}, configJSON)
		}
		if err != nil {
			writeSourceUnavailable(w, r)
			return
		}
	}
	err = tx.QueryRow(r.Context(), `UPDATE app.sources SET display_name=$1,canonical_display_name=$2,auto_sync_enabled=$3,status=$4,generation=$5,config_envelope=$6,status_code=$7,status_summary=$8,checked_at=$9 WHERE id=$10 RETURNING updated_at`, display, canonical, autoSync, status, generation, envelope, statusCode, statusSummary, checkedAt, id).Scan(&record.UpdatedAt)
	if err == nil && patch.AutoSyncTime != nil {
		err = setSourceSyncTime(r.Context(), tx, id, *patch.AutoSyncTime)
		record.AutoSyncTime = *patch.AutoSyncTime
	}
	if err == nil && jobID != uuid.Nil {
		err = enqueueSourceConnectionCheck(r.Context(), tx, *session.AccountID, id, generation, jobID, snapshotEnvelope, apicore.RequestIDFrom(r.Context()))
	}
	if err == nil {
		err = tx.Commit(r.Context())
	}
	if err != nil {
		if isSourceNameConflict(err) {
			writeSourceNameConflict(w, r)
		} else {
			writeSourceUnavailable(w, r)
		}
		return
	}
	record.DisplayName, record.AutoSyncEnabled, record.Status, record.Generation = display, autoSync, status, generation
	record.ConfigEnvelope, record.StatusCode, record.StatusSummary, record.CheckedAt = envelope, statusCode, statusSummary, checkedAt
	response, err := s.SourceResponse(*session.AccountID, record)
	if err != nil {
		writeSourceUnavailable(w, r)
		return
	}
	apicore.WriteJSON(w, http.StatusOK, response)
}

func (s *Handlers) DeleteSource(w http.ResponseWriter, r *http.Request, sourceID generated.SourceID, params generated.DeleteSourceParams) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok || !apicore.RequireCSRF(w, r, session, params.XCSRFToken) {
		return
	}
	id, valid := apicore.ParseCompactUUID(sourceID)
	if !valid {
		apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "source ID is invalid")
		return
	}
	tx, err := s.AccountTransaction(r.Context(), *session.AccountID)
	if err != nil {
		writeSourceUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	var deleted bool
	err = tx.QueryRow(r.Context(), `SELECT app.delete_source($1,$2)`, id, session.PrincipalID).Scan(&deleted)
	if err == nil && !deleted {
		writeSourceNotFound(w, r)
		return
	}
	if err == nil {
		err = tx.Commit(r.Context())
	}
	if err != nil {
		writeSourceUnavailable(w, r)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func validSourceSyncTime(value *string) bool {
	if value == nil {
		return true
	}
	parsed, err := time.Parse("15:04", *value)
	return err == nil && parsed.Format("15:04") == *value
}

func setSourceSyncTime(ctx context.Context, tx pgx.Tx, sourceID uuid.UUID, value string) error {
	var saved bool
	if err := tx.QueryRow(ctx, `SELECT app.set_owned_source_sync_time($1,$2)`, sourceID, value).Scan(&saved); err != nil {
		return err
	}
	if !saved {
		return pgx.ErrNoRows
	}
	return nil
}

func (s *Handlers) ReadSource(ctx context.Context, accountID, id uuid.UUID, lock bool) (apicore.SourceRecord, error) {
	tx, err := s.AccountTransaction(ctx, accountID)
	if err != nil {
		return apicore.SourceRecord{}, err
	}
	defer tx.Rollback(ctx)
	return querySource(ctx, tx, id, lock)
}

type sourceQuerier interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

func querySource(ctx context.Context, query sourceQuerier, id uuid.UUID, lock bool) (apicore.SourceRecord, error) {
	suffix := ` WHERE id=$1`
	if lock {
		suffix += ` FOR UPDATE`
	}
	return apicore.ScanSource(query.QueryRow(ctx, apicore.SourceSelect+suffix, id))
}

func (s *Handlers) SourceResponse(accountID uuid.UUID, record apicore.SourceRecord) (generated.Source, error) {
	plaintext, err := s.SourceKeys.Decrypt(sourcecrypto.Context{Purpose: sourcecrypto.SourceConfig, AccountID: accountID, RecordID: record.ID}, record.ConfigEnvelope)
	if err != nil {
		return generated.Source{}, err
	}
	var public generated.SourcePublicConfig
	switch record.TypeName {
	case sourceconfig.LocalType:
		local, _, decodeErr := sourceconfig.DecodeLocal(plaintext, s.Config.LocalSourceRoots)
		if decodeErr != nil {
			return generated.Source{}, decodeErr
		}
		public = generated.SourcePublicConfig{Version: generated.SourcePublicConfigVersion(local.Version), Path: local.Path}
	case sourceconfig.ICloudType:
		icloud, _, decodeErr := sourceconfig.DecodeICloud(plaintext)
		if decodeErr != nil {
			return generated.Source{}, decodeErr
		}
		public = generated.SourcePublicConfig{Version: generated.SourcePublicConfigVersion(icloud.Version), Path: icloud.Path}
		if icloud.ClientID != "" {
			public.ClientId = &icloud.ClientID
		}
	default:
		return generated.Source{}, errors.New("unsupported source type")
	}
	response := generated.Source{Id: apicore.CompactUUID(record.ID), DisplayName: record.DisplayName, Type: generated.SourceType(record.TypeName), AutoSyncEnabled: record.AutoSyncEnabled, Status: generated.SourceStatus(record.Status), Generation: record.Generation, Config: public, StatusCode: record.StatusCode, StatusSummary: record.StatusSummary, CheckedAt: record.CheckedAt, CreatedAt: record.CreatedAt, UpdatedAt: record.UpdatedAt}
	if record.AutoSyncTime != "" {
		response.AutoSyncTime = &record.AutoSyncTime
	}
	if record.TypeName == sourceconfig.ICloudType {
		err = response.FromHealthAutoExportICloudSourcePublic(generated.HealthAutoExportICloudSourcePublic{Config: public})
	} else {
		err = response.FromHealthAutoExportLocalSourcePublic(generated.HealthAutoExportLocalSourcePublic{Config: generated.HealthAutoExportLocalConfig{Version: generated.HealthAutoExportLocalConfigVersion(public.Version), Path: public.Path}})
	}
	return response, err
}

func enqueueSourceConnectionCheck(ctx context.Context, tx pgx.Tx, accountID, sourceID uuid.UUID, generation int64, jobID uuid.UUID, envelope []byte, requestID string) error {
	parameters, err := json.Marshal(struct {
		SourceID   string `json:"sourceId"`
		Generation int64  `json:"generation"`
	}{apicore.CompactUUID(sourceID), generation})
	if err != nil {
		return err
	}
	key := SourceConnectionCheckKey(sourceID, generation)
	_, err = tx.Exec(ctx, `INSERT INTO app.jobs(id,account_id,kind,priority,parameters,coalescing_version,coalescing_scope,coalescing_key,originating_request_id) VALUES($1,$2,'source_connection_check',100,$3,1,$4,$5,$6)`, jobID, accountID, parameters, SourceConnectionCheckScope, key[:], requestID)
	if err == nil {
		_, err = tx.Exec(ctx, `INSERT INTO app.job_config_snapshots(job_id,account_id,source_id,source_generation,config_envelope) VALUES($1,$2,$3,$4,$5)`, jobID, accountID, sourceID, generation, envelope)
	}
	return err
}

func SourceConnectionCheckKey(sourceID uuid.UUID, generation int64) [32]byte {
	return sha256.Sum256([]byte("workouts-explorer/source-connection-check/v1\n" + sourceID.String() + "\n" + strconv.FormatInt(generation, 10)))
}

func CanonicalSourceDisplayName(raw string) (display, canonical string, ok bool) {
	if !utf8.ValidString(raw) {
		return "", "", false
	}
	display = apicore.TrimUnicode15Whitespace(raw)
	if display == "" || !apicore.Unicode15String(display) || utf8.RuneCountInString(display) > 200 {
		return "", "", false
	}
	for _, r := range display {
		if unicode.IsControl(r) || unicode.Is(unicode.Cf, r) ||
			unicode.Is(unicode.Other_Default_Ignorable_Code_Point, r) ||
			unicode.Is(unicode.Variation_Selector, r) || r == unicode.ReplacementChar {
			return "", "", false
		}
	}
	canonical = norm.NFKC.String(cases.Fold().String(norm.NFKC.String(display)))
	if canonical == "" || utf8.RuneCountInString(canonical) > 200 {
		return "", "", false
	}
	return display, canonical, true
}

func writeSourceNameConflict(w http.ResponseWriter, r *http.Request) {
	message := "display name is already in use"
	apicore.WriteValidationProblem(w, r, http.StatusConflict, "source conflicts with an existing record", generated.ValidationError{Field: "displayName", Code: "unique", Message: &message})
}

func isSourceNameConflict(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505" && pgErr.ConstraintName == "sources_active_canonical_display_name_idx"
}

func writeSourceNotFound(w http.ResponseWriter, r *http.Request) {
	apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "source is unavailable")
}

func writeSourceUnavailable(w http.ResponseWriter, r *http.Request) {
	apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "source service is temporarily unavailable")
}
