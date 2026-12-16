package preferences

import (
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"unicode/utf8"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	openapi_types "github.com/oapi-codegen/runtime/types"
)

func adminProfile(session apicore.AuthenticatedSession) generated.AdminProfile {
	username, email, avatar := generated.AdminProfileUsername(session.Username), openapi_types.Email(session.Email), generated.AdminProfileAvatarUrl("/api/admin/me/avatar")
	return generated.AdminProfile{Id: apicore.CompactUUID(session.PrincipalID), Username: &username,
		Email: &email, FullName: session.FullName, AvatarUrl: &avatar}
}

func (s *Handlers) GetAdminMe(w http.ResponseWriter, r *http.Request) {
	session, ok := s.RequireSession(w, r, "administrator")
	if !ok {
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	apicore.WriteJSON(w, http.StatusOK, adminProfile(session))
}

func (s *Handlers) UpdateAdminMe(w http.ResponseWriter, r *http.Request, params generated.UpdateAdminMeParams) {
	session, ok := s.RequireSession(w, r, "administrator")
	if !ok || !apicore.RequireCSRF(w, r, session, params.XCSRFToken) {
		return
	}
	var input generated.ProfilePatch
	if !apicore.DecodeJSON(w, r, &input) {
		return
	}
	if input.FullName == nil {
		apicore.WriteFieldError(w, r, "fullName", "required", "full name is required")
		return
	}
	name := apicore.TrimUnicode15Whitespace(*input.FullName)
	if name == "" || !utf8.ValidString(name) || utf8.RuneCountInString(name) > 200 {
		apicore.WriteFieldError(w, r, "fullName", "invalid", "full name is invalid")
		return
	}
	var updated bool
	if err := s.DB.QueryRow(r.Context(), `SELECT app.update_admin_console_profile($1,$2,$3)`, session.SessionID, name, apicore.RequestIDFrom(r.Context())).Scan(&updated); err != nil {
		writeAdminPreferencesError(w, r, err)
		return
	}
	session.FullName = name
	w.Header().Set("Cache-Control", "private, no-store")
	apicore.WriteJSON(w, http.StatusOK, adminProfile(session))
}

func scanAdminPreferences(row pgx.Row) (generated.AdminPreferences, error) {
	var value generated.AdminPreferences
	err := row.Scan(&value.Theme, &value.Units, &value.Timezone, &value.ClockFormat, &value.DateFormat, &value.PageSize, &value.Initialized)
	return value, err
}

func (s *Handlers) GetAdminPreferences(w http.ResponseWriter, r *http.Request) {
	session, ok := s.RequireSession(w, r, "administrator")
	if !ok {
		return
	}
	value, err := scanAdminPreferences(s.DB.QueryRow(r.Context(), `SELECT * FROM app.read_admin_console_preferences($1)`, session.SessionID))
	if err != nil {
		writeAdminPreferencesError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	apicore.WriteJSON(w, http.StatusOK, value)
}

func (s *Handlers) UpdateAdminPreferences(w http.ResponseWriter, r *http.Request, params generated.UpdateAdminPreferencesParams) {
	session, ok := s.RequireSession(w, r, "administrator")
	if !ok || !apicore.RequireCSRF(w, r, session, params.XCSRFToken) {
		return
	}
	var patch generated.AdminPreferencesPatch
	if !apicore.DecodeJSON(w, r, &patch) {
		return
	}
	value, err := scanAdminPreferences(s.DB.QueryRow(r.Context(), `SELECT * FROM app.read_admin_console_preferences($1)`, session.SessionID))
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
	maximum := s.Config.PageSizeMaximum
	if maximum == 0 {
		maximum = 100
	}
	switch {
	case value.Theme != "dark" && value.Theme != "light":
		apicore.WriteFieldError(w, r, "theme", "invalid", "theme is unsupported")
		return
	case value.Units != "imperial" && value.Units != "metric":
		apicore.WriteFieldError(w, r, "units", "invalid", "units are unsupported")
		return
	case value.ClockFormat != "12h" && value.ClockFormat != "24h":
		apicore.WriteFieldError(w, r, "clockFormat", "invalid", "clock format is unsupported")
		return
	case !slices.Contains([]string{"mm/dd/yyyy", "dd/mm/yyyy", "yyyy/mm/dd"}, string(value.DateFormat)):
		apicore.WriteFieldError(w, r, "dateFormat", "invalid", "date format is unsupported")
		return
	case !apicore.ValidPreferenceTimezone(value.Timezone):
		apicore.WriteFieldError(w, r, "timezone", "invalid", "time zone must be an IANA time zone name")
		return
	case !slices.Contains([]int{10, 25, 50, 75, 100}, int(value.PageSize)) || int(value.PageSize) > maximum:
		apicore.WriteFieldError(w, r, "pageSize", "invalid", "page size is unsupported")
		return
	}
	raw, err := json.Marshal(patch)
	if err != nil {
		writeAdminPreferencesError(w, r, err)
		return
	}
	initializeOnly := params.InitializeOnly != nil && *params.InitializeOnly
	value, err = scanAdminPreferences(s.DB.QueryRow(r.Context(), `SELECT * FROM app.update_admin_console_preferences($1,$2::jsonb,$3,$4)`, session.SessionID, raw, initializeOnly, apicore.RequestIDFrom(r.Context())))
	if err != nil {
		writeAdminPreferencesError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	apicore.WriteJSON(w, http.StatusOK, value)
}

func (s *Handlers) GetAdminAvatar(w http.ResponseWriter, r *http.Request, params generated.GetAdminAvatarParams) {
	session, ok := s.RequireSession(w, r, "administrator")
	if !ok {
		return
	}
	s.WriteAuthenticatedAvatar(w, r, session, params.Fallback != nil && *params.Fallback, params.ImageOnly != nil && *params.ImageOnly)
}

func writeAdminPreferencesError(w http.ResponseWriter, r *http.Request, err error) {
	var pg *pgconn.PgError
	if errors.Is(err, pgx.ErrNoRows) || (errors.As(err, &pg) && pg.Code == "42501") {
		apicore.WriteProblem(w, r, http.StatusUnauthorized, "Unauthorized", "administrator session required")
		return
	}
	apicore.WriteAdminUnavailable(w, r)
}

func (s *Handlers) ResetAdminPassword(w http.ResponseWriter, r *http.Request, params generated.ResetAdminPasswordParams) {
	s.ResetAuthenticatedPassword(w, r, "administrator", params.XCSRFToken)
}
