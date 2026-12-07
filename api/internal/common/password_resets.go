package common

import (
	"errors"
	"net/http"
	"time"

	"github.com/erhhung/workouts-explorer/api/generated"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

func (s *Server) ResetAuthenticatedPassword(w http.ResponseWriter, r *http.Request, role string, csrf *string) {
	session, ok := s.RequireSession(w, r, role)
	if !ok || !RequireCSRF(w, r, session, csrf) {
		return
	}
	var input generated.PasswordChange
	if !DecodeJSON(w, r, &input) || input.Password == nil || input.PasswordConfirmation == nil || !s.ValidateResetPassword(w, r, *input.Password, *input.PasswordConfirmation) {
		return
	}
	allowed, retry, err := s.ConsumeLimits(r.Context(), r, "password_reset", session.PrincipalID.String())
	if err != nil || !allowed {
		WriteLimitResult(w, r, err, retry)
		return
	}
	hash, err := s.Passwords.Hash(r.Context(), *input.Password)
	if err != nil {
		WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "password could not be reset")
		return
	}
	s.ReplacePasswordSession(w, r, session.Kind, func(tx pgx.Tx) (AuthenticatedSession, error) {
		query := `SELECT app.reset_user_console_password($1,$2,$3,$4)`
		if role == "administrator" {
			query = `SELECT app.reset_admin_console_password($1,$2,$3,$4)`
		}
		var reset bool
		err := tx.QueryRow(r.Context(), query, session.SessionID, hash, uuid.Must(uuid.NewV7()), RequestIDFrom(r.Context())).Scan(&reset)
		if err == nil && !reset {
			err = ErrUnauthenticated
		}
		return session, err
	})
}

func (s *Server) ValidateResetPassword(w http.ResponseWriter, r *http.Request, password, confirmation string) bool {
	if password != confirmation {
		WriteFieldError(w, r, "passwordConfirmation", "mismatch", "password confirmation does not match")
		return false
	}
	if err := s.Passwords.Validate(password); err != nil {
		WriteFieldError(w, r, "password", "policy", "password does not meet policy")
		return false
	}
	return true
}

// Password replacement, revocation and replacement-session insertion commit together.
func (s *Server) ReplacePasswordSession(w http.ResponseWriter, r *http.Request, kind string, reset func(pgx.Tx) (AuthenticatedSession, error)) {
	credential, verifier, err := RandomToken()
	if err != nil {
		WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "password could not be reset")
		return
	}
	var csrf *string
	if kind == "cookie" {
		value, _, tokenErr := RandomToken()
		if tokenErr != nil {
			WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "password could not be reset")
			return
		}
		csrf = &value
	}
	id := uuid.Must(uuid.NewV7())
	lifetime := s.Config.SessionLifetime
	if lifetime == 0 {
		lifetime = 6 * time.Hour
	}
	expires := time.Now().UTC().Add(lifetime)
	tx, err := s.DB.Begin(r.Context())
	if err != nil {
		WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "password could not be reset")
		return
	}
	defer tx.Rollback(r.Context())
	principal, err := reset(tx)
	if errors.Is(err, ErrUnauthenticated) {
		WriteFieldError(w, r, "token", "invalid", "reset token is invalid or expired")
		return
	}
	if err != nil {
		var pg *pgconn.PgError
		if errors.Is(err, pgx.ErrNoRows) || (errors.As(err, &pg) && pg.Code == "42501") {
			WriteProblem(w, r, http.StatusUnauthorized, "Unauthorized", "session is no longer active")
		} else {
			WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "password could not be reset")
		}
		return
	}
	_, err = tx.Exec(r.Context(), `INSERT INTO app.sessions(id,principal_id,credential_kind,credential_verifier,csrf_token,expires_at) VALUES($1,$2,$3,$4,$5,$6)`, id, principal.PrincipalID, kind, verifier, csrf, expires)
	if err == nil {
		err = tx.Commit(r.Context())
	}
	if err != nil {
		WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "password could not be reset")
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	metadata := SessionMetadata(id, principal, expires)
	if kind == "cookie" {
		http.SetCookie(w, &http.Cookie{Name: SessionCookieForRole(principal.Role), Value: credential, Path: "/", HttpOnly: true, Secure: s.SecureCookie(), SameSite: http.SameSiteLaxMode, Expires: expires})
		WriteJSON(w, http.StatusOK, generated.BrowserSession{Id: metadata.Id, Identity: metadata.Identity, ExpiresAt: expires, CsrfToken: *csrf})
		return
	}
	WriteJSON(w, http.StatusOK, generated.TokenSession{Id: metadata.Id, Identity: metadata.Identity, ExpiresAt: expires, AccessToken: credential, TokenType: generated.Bearer})
}
