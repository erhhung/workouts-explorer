package accounts

import (
	"errors"
	"net/http"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/jackc/pgx/v5"
)

func (s *Handlers) ResolvePasswordReset(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	var input generated.ResolvePasswordResetJSONRequestBody
	if !apicore.DecodeJSON(w, r, &input) {
		return
	}
	verifier, valid := apicore.TokenVerifier(input.Token)
	if !valid {
		apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "reset link is invalid or expired")
		return
	}
	allowed, retry, err := s.ConsumeLimits(r.Context(), r, "password_reset", string(verifier))
	if err != nil || !allowed {
		apicore.WriteLimitResult(w, r, err, retry)
		return
	}
	var username string
	err = s.DB.QueryRow(r.Context(), `SELECT username FROM app.read_password_reset_identity($1)`, verifier).Scan(&username)
	if errors.Is(err, pgx.ErrNoRows) {
		apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "reset link is invalid or expired")
		return
	}
	if err != nil {
		apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "reset link could not be checked")
		return
	}
	apicore.WriteJSON(w, http.StatusOK, generated.PasswordResetIdentity{Username: username})
}

func (s *Handlers) ResetUserPassword(w http.ResponseWriter, r *http.Request, params generated.ResetUserPasswordParams) {
	s.ResetAuthenticatedPassword(w, r, "user", params.XCSRFToken)
}
