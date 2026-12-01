package api

import (
	"errors"
	"net/http"
	"time"

	"github.com/erhhung/workouts-explorer/api/generated"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

func (s *Server) ResolvePasswordReset(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	var input generated.ResolvePasswordResetJSONRequestBody
	if !decodeJSON(w, r, &input) {
		return
	}
	verifier, valid := tokenVerifier(input.Token)
	if !valid {
		writeProblem(w, r, http.StatusNotFound, "Not Found", "reset link is invalid or expired")
		return
	}
	allowed, retry, err := s.consumeLimits(r.Context(), r, "password_reset", string(verifier))
	if err != nil || !allowed {
		writeLimitResult(w, r, err, retry)
		return
	}
	var username string
	err = s.db.QueryRow(r.Context(), `SELECT username FROM app.read_password_reset_identity($1)`, verifier).Scan(&username)
	if errors.Is(err, pgx.ErrNoRows) {
		writeProblem(w, r, http.StatusNotFound, "Not Found", "reset link is invalid or expired")
		return
	}
	if err != nil {
		writeProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "reset link could not be checked")
		return
	}
	writeJSON(w, http.StatusOK, generated.PasswordResetIdentity{Username: username})
}

func (s *Server) ResetUserPassword(w http.ResponseWriter, r *http.Request, params generated.ResetUserPasswordParams) {
	s.resetAuthenticatedPassword(w, r, "user", params.XCSRFToken)
}

func (s *Server) resetAuthenticatedPassword(w http.ResponseWriter, r *http.Request, role string, csrf *string) {
	session, ok := s.requireSession(w, r, role)
	if !ok || !requireCSRF(w, r, session, csrf) {
		return
	}
	var input generated.PasswordChange
	if !decodeJSON(w, r, &input) || input.Password == nil || input.PasswordConfirmation == nil || !s.validateResetPassword(w, r, *input.Password, *input.PasswordConfirmation) {
		return
	}
	allowed, retry, err := s.consumeLimits(r.Context(), r, "password_reset", session.principalID.String())
	if err != nil || !allowed {
		writeLimitResult(w, r, err, retry)
		return
	}
	hash, err := s.passwords.hash(r.Context(), *input.Password)
	if err != nil {
		writeProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "password could not be reset")
		return
	}
	s.replacePasswordSession(w, r, session.kind, func(tx pgx.Tx) (authenticatedSession, error) {
		query := `SELECT app.reset_user_console_password($1,$2,$3,$4)`
		if role == "administrator" {
			query = `SELECT app.reset_admin_console_password($1,$2,$3,$4)`
		}
		var reset bool
		err := tx.QueryRow(r.Context(), query, session.sessionID, hash, uuid.Must(uuid.NewV7()), requestIDFrom(r.Context())).Scan(&reset)
		if err == nil && !reset {
			err = errUnauthenticated
		}
		return session, err
	})
}

func (s *Server) validateResetPassword(w http.ResponseWriter, r *http.Request, password, confirmation string) bool {
	if password != confirmation {
		writeFieldError(w, r, "passwordConfirmation", "mismatch", "password confirmation does not match")
		return false
	}
	if err := s.passwords.validate(password); err != nil {
		writeFieldError(w, r, "password", "policy", "password does not meet policy")
		return false
	}
	return true
}

// Password replacement, revocation and replacement-session insertion commit together.
func (s *Server) replacePasswordSession(w http.ResponseWriter, r *http.Request, kind string, reset func(pgx.Tx) (authenticatedSession, error)) {
	credential, verifier, err := randomToken()
	if err != nil {
		writeProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "password could not be reset")
		return
	}
	var csrf *string
	if kind == "cookie" {
		value, _, tokenErr := randomToken()
		if tokenErr != nil {
			writeProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "password could not be reset")
			return
		}
		csrf = &value
	}
	id := uuid.Must(uuid.NewV7())
	lifetime := s.config.SessionLifetime
	if lifetime == 0 {
		lifetime = 6 * time.Hour
	}
	expires := time.Now().UTC().Add(lifetime)
	tx, err := s.db.Begin(r.Context())
	if err != nil {
		writeProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "password could not be reset")
		return
	}
	defer tx.Rollback(r.Context())
	principal, err := reset(tx)
	if errors.Is(err, errUnauthenticated) {
		writeFieldError(w, r, "token", "invalid", "reset token is invalid or expired")
		return
	}
	if err != nil {
		var pg *pgconn.PgError
		if errors.Is(err, pgx.ErrNoRows) || (errors.As(err, &pg) && pg.Code == "42501") {
			writeProblem(w, r, http.StatusUnauthorized, "Unauthorized", "session is no longer active")
		} else {
			writeProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "password could not be reset")
		}
		return
	}
	_, err = tx.Exec(r.Context(), `INSERT INTO app.sessions(id,principal_id,credential_kind,credential_verifier,csrf_token,expires_at) VALUES($1,$2,$3,$4,$5,$6)`, id, principal.principalID, kind, verifier, csrf, expires)
	if err == nil {
		err = tx.Commit(r.Context())
	}
	if err != nil {
		writeProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "password could not be reset")
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	metadata := sessionMetadata(id, principal, expires)
	if kind == "cookie" {
		http.SetCookie(w, &http.Cookie{Name: sessionCookieForRole(principal.role), Value: credential, Path: "/", HttpOnly: true, Secure: s.secureCookie(), SameSite: http.SameSiteLaxMode, Expires: expires})
		writeJSON(w, http.StatusOK, generated.BrowserSession{Id: metadata.Id, Identity: metadata.Identity, ExpiresAt: expires, CsrfToken: *csrf})
		return
	}
	writeJSON(w, http.StatusOK, generated.TokenSession{Id: metadata.Id, Identity: metadata.Identity, ExpiresAt: expires, AccessToken: credential, TokenType: generated.Bearer})
}
