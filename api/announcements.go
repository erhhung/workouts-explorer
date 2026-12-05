package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/erhhung/workouts-explorer/api/generated"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

func writeAnnouncementError(w http.ResponseWriter, r *http.Request, err error) {
	var databaseError *pgconn.PgError
	if errors.As(err, &databaseError) {
		switch databaseError.Message {
		case "invalid_announcement_message":
			writeFieldError(w, r, "message", "invalid", "Enter an announcement message of at most 8,000 characters.")
			return
		case "invalid_announcement_subject":
			writeFieldError(w, r, "subject", "invalid", "Enter an e-mail subject.")
			return
		case "invalid_announcement_audience":
			writeFieldError(w, r, "audience", "invalid", "Select at least one active user.")
			return
		case "invalid_announcement_expiration":
			writeFieldError(w, r, "expiresAt", "invalid", "Expiration must be at least 10 minutes from now.")
			return
		case "announcement_not_found":
			writeProblem(w, r, 404, "Not Found", "Announcement not found.")
			return
		case "announcement_conflict":
			writeProblem(w, r, 409, "Conflict", "The announcement changed. Reopen it before saving.")
			return
		case "announcement_not_rescindable":
			writeProblem(w, r, 409, "Conflict", "Only a posted, unexpired banner can be rescinded.")
			return
		case "announcement_immutable_email":
			writeProblem(w, r, 409, "Conflict", "This e-mail is sending or has reached a recipient. Copy it to change its content.")
			return
		case "announcement_immutable_delivery":
			writeProblem(w, r, 409, "Conflict", "Delivery cannot be changed for an existing announcement. Copy it to use a different delivery method.")
			return
		case "invalid_announcement":
			writeProblem(w, r, 400, "Bad Request", "Announcement fields are invalid.")
			return
		}
	}
	writeProblem(w, r, 503, "Service Unavailable", "Announcements are temporarily unavailable. Please try again.")
}

func (s *Server) ListAdminAnnouncements(w http.ResponseWriter, r *http.Request, p generated.ListAdminAnnouncementsParams) {
	session, ok := s.requireSession(w, r, "administrator")
	if !ok {
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	page, size := 1, 25
	if p.Page != nil {
		page = *p.Page
	}
	if p.PageSize != nil {
		size = *p.PageSize
	}
	maximum := s.config.PageSizeMaximum
	if maximum == 0 {
		maximum = 100
	}
	if page < 1 || page > 1000000 || size < 1 || size > maximum {
		writeProblem(w, r, 400, "Bad Request", "Pagination is invalid.")
		return
	}
	search, sort, direction := "", "createdAt", "desc"
	if p.Search != nil {
		search = strings.TrimSpace(*p.Search)
	}
	if p.Sort != nil {
		sort = string(*p.Sort)
	}
	if p.Direction != nil {
		direction = string(*p.Direction)
	}
	expression := map[string]string{
		"createdAt": "(value->>'createdAt')::timestamptz",
		"audience":  "CASE WHEN value->>'audience'='all' THEN 'All users' ELSE array_to_string(ARRAY(SELECT '@'||name FROM jsonb_array_elements_text(value->'audienceUsernames') name),', ') END",
		"delivery":  "value->>'delivery'", "frequency": "value->>'frequency'", "expiresAt": "(value->>'expiresAt')::timestamptz", "status": "value->>'status",
	}[sort]
	if expression == "" || (direction != "asc" && direction != "desc") {
		writeProblem(w, r, 400, "Bad Request", "Sort is invalid.")
		return
	}
	order := expression + " " + direction + " NULLS LAST,value->>'id' " + direction
	query := fmt.Sprintf(`WITH records AS MATERIALIZED(SELECT value FROM app.read_admin_announcements($1,NULL) AS records(value)),
        items AS MATERIALIZED(SELECT a.value||jsonb_build_object('audienceUsers',COALESCE((
            SELECT jsonb_agg(jsonb_build_object('id',upper(replace(p.id::text,'-','')),'username',p.username,'fullName',p.full_name) ORDER BY selected.ordinal)
            FROM jsonb_array_elements_text(a.value->'audienceIds') WITH ORDINALITY AS selected(id,ordinal)
            JOIN app.authentication_principals p ON p.id=selected.id::uuid WHERE p.role='user'
        ),'[]'::jsonb)) AS value FROM records a),
        filtered AS(SELECT value FROM items WHERE $2='' OR strpos(lower(value::text||CASE WHEN value->>'audience'='all' THEN ' All users' ELSE '' END||CASE WHEN value->>'delivery'='email' THEN ' E-mail' ELSE '' END),lower($2))>0),
        page AS(SELECT value,row_number() OVER(ORDER BY %s) AS ordinal FROM filtered ORDER BY %s LIMIT $3 OFFSET $4)
        SELECT COALESCE(jsonb_agg(value ORDER BY ordinal),'[]'::jsonb),(SELECT count(*) FROM filtered) FROM page`, order, order)
	var items json.RawMessage
	var total int64
	if err := s.db.QueryRow(r.Context(), query, session.sessionID, search, size, (page-1)*size).Scan(&items, &total); err != nil {
		writeAnnouncementError(w, r, err)
		return
	}
	writeJSON(w, 200, struct {
		Items      json.RawMessage      `json:"items"`
		Pagination generated.Pagination `json:"pagination"`
	}{items, generated.Pagination{Page: page, PageSize: size, TotalItems: total, TotalPages: (total + int64(size) - 1) / int64(size)}})
}

func (s *Server) ListAnnouncementAudience(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireSession(w, r, "administrator")
	if !ok {
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	var items json.RawMessage
	if err := s.db.QueryRow(r.Context(), `SELECT app.announcement_audience_options($1)`, session.sessionID).Scan(&items); err != nil {
		writeAnnouncementError(w, r, err)
		return
	}
	writeJSON(w, 200, struct {
		Items json.RawMessage `json:"items"`
	}{items})
}
func (s *Server) GetAdminAnnouncement(w http.ResponseWriter, r *http.Request, id generated.CompactUUID) {
	session, ok := s.requireSession(w, r, "administrator")
	if !ok {
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	target, err := uuid.Parse(id)
	if err != nil {
		writeProblem(w, r, 400, "Bad Request", "Announcement ID is invalid.")
		return
	}
	var raw json.RawMessage
	err = s.db.QueryRow(r.Context(), `SELECT * FROM app.read_admin_announcements($1,$2)`, session.sessionID, target).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		writeProblem(w, r, 404, "Not Found", "Announcement not found.")
		return
	}
	if err != nil {
		writeAnnouncementError(w, r, err)
		return
	}
	writeJSON(w, 200, raw)
}
func (s *Server) PutAdminAnnouncement(w http.ResponseWriter, r *http.Request, id generated.CompactUUID, p generated.PutAdminAnnouncementParams) {
	session, ok := s.requireSession(w, r, "administrator")
	if !ok || !requireCSRF(w, r, session, p.XCSRFToken) {
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	target, err := uuid.Parse(id)
	if err != nil {
		writeProblem(w, r, 400, "Bad Request", "Announcement ID is invalid.")
		return
	}
	var input generated.AnnouncementInput
	if !decodeJSON(w, r, &input) {
		return
	}
	if strings.ContainsRune(input.Message, 0) || strings.ContainsAny(input.Subject, "\r\n\x00") {
		writeProblem(w, r, 400, "Bad Request", "Announcement text is invalid.")
		return
	}
	if string(input.Action) == "publish" && (strings.TrimSpace(input.Message) == "" || string(input.Delivery) == "email" && strings.TrimSpace(input.Subject) == "") {
		writeProblem(w, r, 400, "Bad Request", "Enter the required announcement text.")
		return
	}
	body, err := json.Marshal(input)
	if err != nil {
		writeAnnouncementError(w, r, err)
		return
	}
	var raw json.RawMessage
	err = s.db.QueryRow(r.Context(), `SELECT app.save_announcement($1,$2,$3,$4::jsonb,$5)`, session.sessionID, target, input.Revision, body, requestIDFrom(r.Context())).Scan(&raw)
	if err != nil {
		writeAnnouncementError(w, r, err)
		return
	}
	writeJSON(w, 200, raw)
}
func (s *Server) CommandAdminAnnouncement(w http.ResponseWriter, r *http.Request, id generated.CompactUUID, p generated.CommandAdminAnnouncementParams) {
	session, ok := s.requireSession(w, r, "administrator")
	if !ok || !requireCSRF(w, r, session, p.XCSRFToken) {
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	target, err := uuid.Parse(id)
	if err != nil {
		writeProblem(w, r, 400, "Bad Request", "Announcement ID is invalid.")
		return
	}
	var input struct {
		Action   string `json:"action"`
		Revision int64  `json:"revision"`
	}
	if !decodeJSON(w, r, &input) {
		return
	}
	var raw json.RawMessage
	err = s.db.QueryRow(r.Context(), `SELECT app.command_announcement($1,$2,$3,$4,$5)`, session.sessionID, target, input.Revision, input.Action, requestIDFrom(r.Context())).Scan(&raw)
	if err != nil {
		writeAnnouncementError(w, r, err)
		return
	}
	writeJSON(w, 200, raw)
}
func (s *Server) DeleteAdminAnnouncement(w http.ResponseWriter, r *http.Request, id generated.CompactUUID, p generated.DeleteAdminAnnouncementParams) {
	session, ok := s.requireSession(w, r, "administrator")
	if !ok || !requireCSRF(w, r, session, p.XCSRFToken) {
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	target, err := uuid.Parse(id)
	if err != nil {
		writeProblem(w, r, 400, "Bad Request", "Announcement ID is invalid.")
		return
	}
	var raw json.RawMessage
	err = s.db.QueryRow(r.Context(), `SELECT app.command_announcement($1,$2,$3,'delete',$4)`, session.sessionID, target, p.Revision, requestIDFrom(r.Context())).Scan(&raw)
	if err != nil {
		writeAnnouncementError(w, r, err)
		return
	}
	w.WriteHeader(204)
}
func (s *Server) GetOwnerAnnouncements(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireSession(w, r, "user")
	if !ok {
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	var items json.RawMessage
	if err := s.db.QueryRow(r.Context(), `SELECT app.read_announcement_banners($1)`, session.sessionID).Scan(&items); err != nil {
		writeAnnouncementError(w, r, err)
		return
	}
	writeJSON(w, 200, struct {
		Items json.RawMessage `json:"items"`
	}{items})
}
