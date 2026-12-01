package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"unicode/utf8"

	"github.com/erhhung/workouts-explorer/api/generated"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	openapi_types "github.com/oapi-codegen/runtime/types"
)

func adminProfile(session authenticatedSession) generated.AdminProfile {
	username, email, avatar := generated.AdminProfileUsername(session.username), openapi_types.Email(session.email), generated.AdminProfileAvatarUrl("/api/admin/me/avatar")
	return generated.AdminProfile{Id: compactUUID(session.principalID), Username: &username,
		Email: &email, FullName: session.fullName, AvatarUrl: &avatar}
}

func (s *Server) GetAdminMe(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireSession(w, r, "administrator")
	if !ok {
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	writeJSON(w, http.StatusOK, adminProfile(session))
}

func (s *Server) UpdateAdminMe(w http.ResponseWriter, r *http.Request, params generated.UpdateAdminMeParams) {
	session, ok := s.requireSession(w, r, "administrator")
	if !ok || !requireCSRF(w, r, session, params.XCSRFToken) {
		return
	}
	var input generated.ProfilePatch
	if !decodeJSON(w, r, &input) {
		return
	}
	if input.FullName == nil {
		writeFieldError(w, r, "fullName", "required", "full name is required")
		return
	}
	name := trimUnicode15Whitespace(*input.FullName)
	if name == "" || !utf8.ValidString(name) || utf8.RuneCountInString(name) > 200 {
		writeFieldError(w, r, "fullName", "invalid", "full name is invalid")
		return
	}
	var updated bool
	if err := s.db.QueryRow(r.Context(), `SELECT app.update_admin_console_profile($1,$2,$3)`, session.sessionID, name, requestIDFrom(r.Context())).Scan(&updated); err != nil {
		writeAdminPreferencesError(w, r, err)
		return
	}
	session.fullName = name
	w.Header().Set("Cache-Control", "private, no-store")
	writeJSON(w, http.StatusOK, adminProfile(session))
}

func scanAdminPreferences(row pgx.Row) (generated.AdminPreferences, error) {
	var value generated.AdminPreferences
	err := row.Scan(&value.Theme, &value.Units, &value.Timezone, &value.ClockFormat, &value.DateFormat, &value.PageSize, &value.Initialized)
	return value, err
}

func (s *Server) GetAdminPreferences(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireSession(w, r, "administrator")
	if !ok {
		return
	}
	value, err := scanAdminPreferences(s.db.QueryRow(r.Context(), `SELECT * FROM app.read_admin_console_preferences($1)`, session.sessionID))
	if err != nil {
		writeAdminPreferencesError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	writeJSON(w, http.StatusOK, value)
}

func (s *Server) UpdateAdminPreferences(w http.ResponseWriter, r *http.Request, params generated.UpdateAdminPreferencesParams) {
	session, ok := s.requireSession(w, r, "administrator")
	if !ok || !requireCSRF(w, r, session, params.XCSRFToken) {
		return
	}
	var patch generated.AdminPreferencesPatch
	if !decodeJSON(w, r, &patch) {
		return
	}
	value, err := scanAdminPreferences(s.db.QueryRow(r.Context(), `SELECT * FROM app.read_admin_console_preferences($1)`, session.sessionID))
	if err != nil {
		writeAdminPreferencesError(w, r, err)
		return
	}
	if patch.Theme != nil {
		value.Theme = generated.AdminPreferencesTheme(*patch.Theme)
	}
	if patch.Units != nil {
		value.Units = generated.AdminPreferencesUnits(*patch.Units)
	}
	if patch.Timezone != nil {
		value.Timezone = *patch.Timezone
	}
	if patch.ClockFormat != nil {
		value.ClockFormat = generated.AdminPreferencesClockFormat(*patch.ClockFormat)
	}
	if patch.DateFormat != nil {
		value.DateFormat = generated.AdminPreferencesDateFormat(*patch.DateFormat)
	}
	if patch.PageSize != nil {
		value.PageSize = generated.AdminPreferencesPageSize(*patch.PageSize)
	}
	maximum := s.config.PageSizeMaximum
	if maximum == 0 {
		maximum = 100
	}
	switch {
	case value.Theme != "dark" && value.Theme != "light":
		writeFieldError(w, r, "theme", "invalid", "theme is unsupported")
		return
	case value.Units != "imperial" && value.Units != "metric":
		writeFieldError(w, r, "units", "invalid", "units are unsupported")
		return
	case value.ClockFormat != "12h" && value.ClockFormat != "24h":
		writeFieldError(w, r, "clockFormat", "invalid", "clock format is unsupported")
		return
	case !slices.Contains([]string{"mm/dd/yyyy", "dd/mm/yyyy", "yyyy/mm/dd"}, string(value.DateFormat)):
		writeFieldError(w, r, "dateFormat", "invalid", "date format is unsupported")
		return
	case !validPreferenceTimezone(value.Timezone):
		writeFieldError(w, r, "timezone", "invalid", "time zone must be an IANA time zone name")
		return
	case !slices.Contains([]int{25, 50, 75, 100}, int(value.PageSize)) || int(value.PageSize) > maximum:
		writeFieldError(w, r, "pageSize", "invalid", "page size is unsupported")
		return
	}
	raw, err := json.Marshal(patch)
	if err != nil {
		writeAdminPreferencesError(w, r, err)
		return
	}
	initializeOnly := params.InitializeOnly != nil && *params.InitializeOnly
	value, err = scanAdminPreferences(s.db.QueryRow(r.Context(), `SELECT * FROM app.update_admin_console_preferences($1,$2::jsonb,$3,$4)`, session.sessionID, raw, initializeOnly, requestIDFrom(r.Context())))
	if err != nil {
		writeAdminPreferencesError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	writeJSON(w, http.StatusOK, value)
}

func (s *Server) GetAdminAvatar(w http.ResponseWriter, r *http.Request, params generated.GetAdminAvatarParams) {
	session, ok := s.requireSession(w, r, "administrator")
	if !ok {
		return
	}
	s.writeAuthenticatedAvatar(w, r, session, params.Fallback != nil && *params.Fallback, params.ImageOnly != nil && *params.ImageOnly)
}

func writeAdminPreferencesError(w http.ResponseWriter, r *http.Request, err error) {
	var pg *pgconn.PgError
	if errors.Is(err, pgx.ErrNoRows) || (errors.As(err, &pg) && pg.Code == "42501") {
		writeProblem(w, r, http.StatusUnauthorized, "Unauthorized", "administrator session required")
		return
	}
	writeAdminUnavailable(w, r)
}

func (s *Server) ResetAdminPassword(w http.ResponseWriter, r *http.Request, params generated.ResetAdminPasswordParams) {
	s.resetAuthenticatedPassword(w, r, "administrator", params.XCSRFToken)
}
