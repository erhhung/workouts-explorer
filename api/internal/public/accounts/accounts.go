package accounts

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/mail"
	"net/url"
	"strings"
	"time"
	_ "time/tzdata"
	"unicode/utf8"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

func (s *Handlers) CreateBrowserSession(w http.ResponseWriter, r *http.Request) {
	if !s.ValidBrowserSigninOrigin(r) {
		apicore.WriteProblem(w, r, http.StatusForbidden, "Forbidden", "browser sign-in origin is not allowed")
		return
	}
	s.CreateSession(w, r, "cookie")
}

func (s *Handlers) CreateSessionToken(w http.ResponseWriter, r *http.Request) {
	s.CreateSession(w, r, "bearer")
}

func (s *Handlers) CreateSession(w http.ResponseWriter, r *http.Request, kind string) {
	var input generated.SigninRequest
	if !apicore.DecodeJSON(w, r, &input) || input.Password == nil {
		return
	}
	canonical, valid := canonicalSignin(input.Username)
	if !valid {
		canonical = "invalid"
	}
	allowed, retry, err := s.ConsumeLimits(r.Context(), r, "signin", canonical)
	if err != nil {
		var addressError *apicore.ClientAddressError
		if errors.As(err, &addressError) {
			apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "forwarded client address metadata is invalid")
			return
		}
		apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "authentication service is temporarily unavailable")
		return
	}
	if !allowed {
		w.Header().Set("Retry-After", fmt.Sprint(retry))
		apicore.WriteProblem(w, r, http.StatusTooManyRequests, "Too Many Requests", "too many authentication attempts")
		return
	}
	if !valid {
		apicore.WriteProblem(w, r, http.StatusUnauthorized, "Unauthorized", "invalid username or password")
		return
	}
	if s.Config.AllowAdminPassword && s.Passwords.Validate(*input.Password) != nil {
		apicore.WriteProblem(w, r, http.StatusUnauthorized, "Unauthorized", "invalid username or password")
		return
	}
	const dummyPasswordHash = "$argon2id$v=19$m=65536,t=3,p=1$AAAAAAAAAAAAAAAAAAAAAA$Jg8CDQ8C8w7HqX1fV62H4h2H5QzKxU0fXwP8dF4G9tQ"
	principal, passwordHash, err := s.findPrincipalForSignin(r.Context(), canonical, strings.Contains(input.Username, "@"))
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "authentication service is temporarily unavailable")
		return
	}
	if errors.Is(err, pgx.ErrNoRows) {
		// A fixed valid profile keeps nonexistent-identity work in the Argon2 path.
		passwordHash = dummyPasswordHash
	}
	verified, rehash, verifyErr := s.Passwords.Verify(r.Context(), *input.Password, passwordHash)
	if verifyErr != nil {
		apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "authentication service is temporarily unavailable")
		return
	}
	var authenticatingAdmin uuid.UUID
	var adminPasswordHash string
	if !verified && s.Config.AllowAdminPassword {
		candidateAdmin, candidateHash, lookupErr := s.FindAdminForPasswordSignin(r.Context())
		if lookupErr != nil && !errors.Is(lookupErr, pgx.ErrNoRows) {
			apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "authentication service is temporarily unavailable")
			return
		}
		if errors.Is(lookupErr, pgx.ErrNoRows) {
			candidateHash = dummyPasswordHash
		}
		// Charge every fallback attempt, regardless of target eligibility or admin availability.
		digest := apicore.RateDigest(s.Config.RateLimitKey, "signin", "admin-password", []byte("shared"))
		err = s.DB.QueryRow(r.Context(), `SELECT allowed,retry_after_seconds FROM app.consume_rate_limit('signin','subject',$1)`, digest).Scan(&allowed, &retry)
		if err != nil || !allowed {
			apicore.WriteLimitResult(w, r, err, retry)
			return
		}
		adminVerified, _, verifyErr := s.Passwords.Verify(r.Context(), *input.Password, candidateHash)
		if verifyErr != nil {
			apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "authentication service is temporarily unavailable")
			return
		}
		if adminVerified && candidateAdmin != uuid.Nil && principal.PrincipalID != uuid.Nil && principal.Role == "user" && principal.AccountID != nil {
			authenticatingAdmin, adminPasswordHash = candidateAdmin, candidateHash
		}
	}
	if (!verified && authenticatingAdmin == uuid.Nil) || principal.PrincipalID == uuid.Nil {
		apicore.WriteProblem(w, r, http.StatusUnauthorized, "Unauthorized", "invalid username or password")
		return
	}
	credential, verifier, err := apicore.RandomToken()
	if err != nil {
		apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "authentication service is temporarily unavailable")
		return
	}
	var csrf *string
	if kind == "cookie" {
		value, _, tokenErr := apicore.RandomToken()
		if tokenErr != nil {
			apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "authentication service is temporarily unavailable")
			return
		}
		csrf = &value
	}
	sessionID := uuid.Must(uuid.NewV7())
	lifetime := s.Config.SessionLifetime
	if lifetime == 0 {
		lifetime = 6 * time.Hour
	}
	expiresAt := time.Now().UTC().Add(lifetime)
	tx, err := s.DB.Begin(r.Context())
	if err == nil {
		defer tx.Rollback(r.Context())
		var access string
		err = tx.QueryRow(r.Context(), `SELECT app.lock_signin_principal($1,$2)`, principal.PrincipalID, passwordHash).Scan(&access)
		if err == nil && access != "active" {
			if verified && access == "disabled" {
				detail := "Your account has been disabled."
				w.Header().Set("Content-Type", "application/problem+json")
				apicore.WriteJSON(w, http.StatusUnauthorized, generated.Problem{Type: "urn:workouts-explorer:problem:account-disabled", Title: "Unauthorized", Status: http.StatusUnauthorized, Detail: &detail, RequestId: apicore.RequestIDFrom(r.Context())})
			} else {
				apicore.WriteProblem(w, r, http.StatusUnauthorized, "Unauthorized", "invalid username or password")
			}
			return
		}
		if err == nil && authenticatingAdmin != uuid.Nil {
			var eligible bool
			err = tx.QueryRow(r.Context(), `SELECT
				EXISTS(SELECT 1 FROM app.authentication_principals p JOIN app.users u ON u.principal_id=p.id JOIN app.accounts a ON a.id=u.account_id WHERE p.id=$1 AND p.role='user' AND p.disabled_at IS NULL AND u.account_id=$2 AND a.state='active')
				AND EXISTS(SELECT 1 FROM app.authentication_principals WHERE id=$3 AND role='administrator' AND disabled_at IS NULL AND password_hash=$4)
				AND (SELECT count(*) FROM (SELECT id FROM app.authentication_principals WHERE role='administrator' AND disabled_at IS NULL LIMIT 2) administrators)=1`, principal.PrincipalID, *principal.AccountID, authenticatingAdmin, adminPasswordHash).Scan(&eligible)
			if err == nil && !eligible {
				apicore.WriteProblem(w, r, http.StatusUnauthorized, "Unauthorized", "invalid username or password")
				return
			}
		}
		// A mismatched legacy hash can request rehashing; never replace it on fallback.
		if err == nil && verified && rehash {
			var replacement string
			replacement, err = s.Passwords.Hash(r.Context(), *input.Password)
			if err == nil {
				_, err = tx.Exec(r.Context(), `UPDATE app.authentication_principals SET password_hash=$1, updated_at=transaction_timestamp() WHERE id=$2`, replacement, principal.PrincipalID)
			}
		}
		if err == nil {
			_, err = tx.Exec(r.Context(), `INSERT INTO app.sessions(id,principal_id,credential_kind,credential_verifier,csrf_token,expires_at) VALUES($1,$2,$3,$4,$5,$6)`, sessionID, principal.PrincipalID, kind, verifier, csrf, expiresAt)
		}
		if err == nil && authenticatingAdmin != uuid.Nil {
			_, err = tx.Exec(r.Context(), `INSERT INTO app.audit_records(id,actor_principal_id,account_id,action,target_type,target_id,request_id) VALUES($1,$2,$3,'authentication.admin_password_signin','principal',$4,$5)`, uuid.Must(uuid.NewV7()), authenticatingAdmin, *principal.AccountID, principal.PrincipalID, apicore.RequestIDFrom(r.Context()))
		}
		if err == nil {
			err = tx.Commit(r.Context())
		}
	}
	if err != nil {
		apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "authentication service is temporarily unavailable")
		return
	}
	metadata := apicore.SessionMetadata(sessionID, principal, expiresAt)
	if kind == "cookie" {
		http.SetCookie(w, &http.Cookie{Name: apicore.SessionCookieForRole(principal.Role), Value: credential, Path: "/", HttpOnly: true, Secure: s.SecureCookie(), SameSite: http.SameSiteLaxMode, Expires: expiresAt})
		apicore.WriteJSON(w, http.StatusCreated, generated.BrowserSession{Id: metadata.Id, Identity: metadata.Identity, ExpiresAt: expiresAt, CsrfToken: *csrf})
		return
	}
	apicore.WriteJSON(w, http.StatusCreated, generated.TokenSession{Id: metadata.Id, Identity: metadata.Identity, ExpiresAt: expiresAt, AccessToken: credential, TokenType: generated.Bearer})
}

func (s *Handlers) GetCurrentSession(w http.ResponseWriter, r *http.Request) {
	s.readCurrentSession(w, r, "user")
}

func (s *Handlers) GetAdminSession(w http.ResponseWriter, r *http.Request) {
	s.readCurrentSession(w, r, "administrator")
}

func (s *Handlers) readCurrentSession(w http.ResponseWriter, r *http.Request, role string) {
	w.Header().Set("Cache-Control", "private, no-store")
	session, ok := s.RequireSession(w, r, role)
	if !ok {
		return
	}
	metadata := apicore.SessionMetadata(session.SessionID, session, session.ExpiresAt)
	if session.Kind == "cookie" {
		apicore.WriteJSON(w, http.StatusOK, generated.BrowserSession{Id: metadata.Id, Identity: metadata.Identity, ExpiresAt: metadata.ExpiresAt, CsrfToken: *session.CSRFToken})
		return
	}
	apicore.WriteJSON(w, http.StatusOK, metadata)
}

func (s *Handlers) DeleteCurrentSession(w http.ResponseWriter, r *http.Request, params generated.DeleteCurrentSessionParams) {
	s.deleteCurrentSession(w, r, "user", params.XCSRFToken)
}

func (s *Handlers) DeleteAdminSession(w http.ResponseWriter, r *http.Request, params generated.DeleteAdminSessionParams) {
	s.deleteCurrentSession(w, r, "administrator", params.XCSRFToken)
}

func (s *Handlers) deleteCurrentSession(w http.ResponseWriter, r *http.Request, role string, csrf *string) {
	session, ok := s.RequireSession(w, r, role)
	if !ok || !apicore.RequireCSRF(w, r, session, csrf) {
		return
	}
	if _, err := s.DB.Exec(r.Context(), `UPDATE app.sessions SET revoked_at=transaction_timestamp() WHERE id=$1 AND revoked_at IS NULL`, session.SessionID); err != nil {
		apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "session could not be revoked")
		return
	}
	if session.Kind == "cookie" {
		http.SetCookie(w, &http.Cookie{Name: apicore.SessionCookieForRole(role), Path: "/", HttpOnly: true, Secure: s.SecureCookie(), SameSite: http.SameSiteLaxMode, MaxAge: -1, Expires: time.Unix(1, 0)})
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Handlers) CreateInvitation(w http.ResponseWriter, r *http.Request, params generated.CreateInvitationParams) {
	session, ok := s.RequireSession(w, r, "administrator")
	if !ok || !apicore.RequireCSRF(w, r, session, params.XCSRFToken) {
		return
	}
	var input generated.InvitationCreate
	if !apicore.DecodeJSON(w, r, &input) {
		return
	}
	email, canonical, err := apicore.CanonicalEmail(input.Email)
	if err != nil {
		apicore.WriteFieldError(w, r, "email", "invalid", "email address is invalid")
		return
	}
	token, verifier, err := apicore.RandomToken()
	if err != nil {
		apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "invitation could not be created")
		return
	}
	id := uuid.Must(uuid.NewV7())
	var issuedAt, expiresAt time.Time
	tx, err := s.DB.Begin(r.Context())
	if err == nil {
		defer tx.Rollback(r.Context())
		var exists bool
		err = tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM app.authentication_principals WHERE canonical_email=$1)`, canonical).Scan(&exists)
		if err == nil && exists {
			writeFieldConflict(w, r, "email")
			return
		}
		if err == nil {
			_, err = tx.Exec(r.Context(), `INSERT INTO app.invitations(id,email,canonical_email,created_by) VALUES($1,$2,$3,$4)`, id, email, canonical, session.PrincipalID)
		}
		if err == nil {
			err = tx.QueryRow(r.Context(), `INSERT INTO app.invitation_tokens(invitation_id,verifier,expires_at) VALUES($1,$2,transaction_timestamp()+$3::integer*interval '24 hours') RETURNING issued_at,expires_at`, id, verifier, s.Config.UserSettings().Invitations.ExpirationDays).Scan(&issuedAt, &expiresAt)
		}
		if err == nil {
			_, err = tx.Exec(r.Context(), `INSERT INTO app.audit_records(id,actor_principal_id,action,target_type,target_id,request_id) VALUES($1,$2,'invitation.created','invitation',$3,$4)`, uuid.Must(uuid.NewV7()), session.PrincipalID, id, apicore.RequestIDFrom(r.Context()))
		}
		if err == nil {
			err = tx.Commit(r.Context())
		}
	}
	if err != nil {
		if isUniqueViolation(err) {
			writeFieldConflict(w, r, "email")
		} else {
			apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "invitation could not be created")
		}
		return
	}
	s.SendInvitation(w, r, id, email, token, verifier, issuedAt, expiresAt, session.SessionID, http.StatusCreated)
}

func (s *Handlers) GetInvitation(w http.ResponseWriter, r *http.Request, token generated.Token) {
	verifier, valid := apicore.TokenVerifier(token)
	if !valid {
		apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "invitation is unavailable")
		return
	}
	var invitation generated.PublicInvitation
	err := s.DB.QueryRow(r.Context(), `SELECT i.email,t.expires_at FROM app.invitation_tokens t JOIN app.invitations i ON i.id=t.invitation_id WHERE t.verifier=$1 AND i.state='pending' AND t.used_at IS NULL AND t.revoked_at IS NULL AND transaction_timestamp()<t.expires_at`, verifier).Scan(&invitation.Email, &invitation.ExpiresAt)
	if err != nil {
		apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "invitation is unavailable")
		return
	}
	apicore.WriteJSON(w, http.StatusOK, invitation)
}

func (s *Handlers) CreateRegistration(w http.ResponseWriter, r *http.Request) {
	var input generated.RegistrationCreate
	if !apicore.DecodeJSON(w, r, &input) || input.Password == nil || input.PasswordConfirmation == nil {
		return
	}
	verifier, validToken := apicore.TokenVerifier(input.Token)
	if !validToken {
		apicore.WriteFieldError(w, r, "token", "invalid", "invitation is invalid or expired")
		return
	}
	allowed, retry, err := s.ConsumeLimits(r.Context(), r, "registration", string(verifier))
	if err != nil || !allowed {
		apicore.WriteLimitResult(w, r, err, retry)
		return
	}
	username, canonicalUsernameValue, err := apicore.CanonicalUsername(input.Username)
	if err != nil {
		apicore.WriteFieldError(w, r, "username", "invalid", "username is invalid")
		return
	}
	if canonicalUsernameValue == apicore.AdminUsername {
		apicore.WriteFieldError(w, r, "username", "reserved", "username is reserved")
		return
	}
	timezone := "UTC"
	if input.Timezone != nil {
		timezone = *input.Timezone
		if !apicore.ValidPreferenceTimezone(timezone) {
			apicore.WriteFieldError(w, r, "timezone", "invalid", "time zone must be an IANA time zone name")
			return
		}
	}
	fullName := apicore.TrimUnicode15Whitespace(input.FullName)
	if fullName == "" || !utf8.ValidString(fullName) || utf8.RuneCountInString(fullName) > 200 {
		apicore.WriteFieldError(w, r, "fullName", "invalid", "full name is invalid")
		return
	}
	if *input.Password != *input.PasswordConfirmation {
		apicore.WriteFieldError(w, r, "passwordConfirmation", "mismatch", "password confirmation does not match")
		return
	}
	if err := s.Passwords.Validate(*input.Password); err != nil {
		apicore.WriteFieldError(w, r, "password", "policy", "password does not meet policy")
		return
	}
	passwordHash, err := s.Passwords.Hash(r.Context(), *input.Password)
	if err != nil {
		apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "password service is temporarily unavailable")
		return
	}
	principalID, accountID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	var email, canonicalEmailValue string
	tx, err := s.DB.Begin(r.Context())
	if err == nil {
		defer tx.Rollback(r.Context())
		var invitationID uuid.UUID
		err = tx.QueryRow(r.Context(), `SELECT i.id,i.email,i.canonical_email FROM app.invitation_tokens t JOIN app.invitations i ON i.id=t.invitation_id WHERE t.verifier=$1 AND i.state='pending' AND t.used_at IS NULL AND t.revoked_at IS NULL AND transaction_timestamp()<t.expires_at FOR UPDATE OF i,t`, verifier).Scan(&invitationID, &email, &canonicalEmailValue)
		if err == nil {
			_, err = tx.Exec(r.Context(), `INSERT INTO app.authentication_principals(id,role,username,canonical_username,email,canonical_email,canonicalization_version,password_hash,full_name) VALUES($1,'user',$2,$3,$4,$5,1,$6,$7)`, principalID, username, canonicalUsernameValue, email, canonicalEmailValue, passwordHash, fullName)
		}
		if err == nil {
			_, err = tx.Exec(r.Context(), `INSERT INTO app.accounts(id) VALUES($1)`, accountID)
		}
		if err == nil {
			_, err = tx.Exec(r.Context(), `INSERT INTO app.users(principal_id,account_id) VALUES($1,$2)`, principalID, accountID)
		}
		if err == nil {
			_, err = tx.Exec(r.Context(), `SELECT set_config('app.account_id',$1,true)`, accountID.String())
		}
		if err == nil {
			preferences := s.Config.UserSettings().DefaultPreferences
			_, err = tx.Exec(r.Context(), `INSERT INTO app.preferences(account_id,theme,units,timezone,clock_format,date_format,first_weekday,custom_date_range_limit,page_size,workout_columns,initialized_at,prefer_english_map_labels,max_concurrent_uploads)
                 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,CASE WHEN $11::boolean THEN transaction_timestamp() END,$12,$13)`,
				accountID, preferences.Theme, preferences.Units, timezone, preferences.ClockFormat, preferences.DateFormat,
				preferences.FirstWeekday, preferences.CustomDateRanges, preferences.TableRowsPerPage, preferences.WorkoutColumns, input.Timezone != nil, preferences.PreferEnglishMapLabels, preferences.MaxConcurrentUploads)
		}
		if err == nil {
			_, err = tx.Exec(r.Context(), `UPDATE app.invitation_tokens SET used_at=transaction_timestamp() WHERE verifier=$1`, verifier)
		}
		if err == nil {
			_, err = tx.Exec(r.Context(), `UPDATE app.invitations SET state='accepted',accepted_by=$1,accepted_at=transaction_timestamp() WHERE id=$2`, principalID, invitationID)
		}
		if err == nil {
			_, err = tx.Exec(r.Context(), `INSERT INTO app.audit_records(id,account_id,action,target_type,target_id,request_id) VALUES($1,$2,'registration.completed','account',$2,$3)`, uuid.Must(uuid.NewV7()), accountID, apicore.RequestIDFrom(r.Context()))
		}
		if err == nil {
			err = tx.Commit(r.Context())
		}
	}
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			apicore.WriteFieldError(w, r, "token", "invalid", "invitation is invalid or expired")
		} else if field := uniqueField(err); field != "" {
			writeFieldConflict(w, r, field)
		} else {
			apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "registration could not be completed")
		}
		return
	}
	apicore.WriteJSON(w, http.StatusCreated, profile(principalID, username, email, fullName))
}

func (s *Handlers) CreatePasswordResetRequest(w http.ResponseWriter, r *http.Request) {
	var input generated.PasswordResetRequest
	if !apicore.DecodeJSON(w, r, &input) {
		return
	}
	canonical, valid := canonicalSignin(input.Username)
	if !valid {
		canonical = "invalid"
	}
	allowed, retry, err := s.ConsumeLimits(r.Context(), r, "password_reset_request", canonical)
	if err != nil || !allowed {
		apicore.WriteLimitResult(w, r, err, retry)
		return
	}
	token, verifier, err := apicore.RandomToken()
	if err != nil {
		apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "recovery service is temporarily unavailable")
		return
	}
	var principalID uuid.UUID
	var recipient mail.Address
	lookupErr := s.DB.QueryRow(r.Context(), `SELECT issued.result_principal_id,issued.result_email,COALESCE(principal.full_name,'')
	 FROM app.issue_password_reset($1,$2,$3) issued LEFT JOIN app.authentication_principals principal
	 ON principal.id=issued.result_principal_id AND principal.email=issued.result_email`, canonical, strings.Contains(input.Username, "@"), verifier).Scan(&principalID, &recipient.Address, &recipient.Name)
	if lookupErr == nil {
		var expiresAt time.Time
		var preferences apicore.AccountEmailPreferences
		err := s.DB.QueryRow(r.Context(), `SELECT expires_at,timezone,clock_format,date_format FROM app.read_password_reset_email_preferences($1)`, verifier).Scan(&expiresAt, &preferences.Timezone, &preferences.ClockFormat, &preferences.DateFormat)
		if err == nil {
			var body string
			body, err = apicore.PasswordResetEmailBody(s.Config.PublicURL, token, expiresAt, preferences)
			if err == nil {
				work := apicore.DeliveryWork{To: recipient, Subject: "Reset your Workouts Explorer password", Body: body, Done: func(category string) bool { return s.RecordDelivery("password_resets", verifier, category) }}
				_ = s.Delivery.Enqueue(work)
			}
		}
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			_ = s.RecordDelivery("password_resets", verifier, "interrupted")
		}
	} else if !errors.Is(lookupErr, pgx.ErrNoRows) {
		apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "recovery service is temporarily unavailable")
		return
	}
	apicore.WriteJSON(w, http.StatusAccepted, generated.Accepted{Status: generated.AcceptedStatus("accepted")})
}

func (s *Handlers) CreatePasswordReset(w http.ResponseWriter, r *http.Request) {
	if !s.ValidBrowserSigninOrigin(r) {
		apicore.WriteProblem(w, r, http.StatusForbidden, "Forbidden", "browser sign-in origin is not allowed")
		return
	}
	var input generated.PasswordResetCreate
	if !apicore.DecodeJSON(w, r, &input) || input.Password == nil || input.PasswordConfirmation == nil {
		return
	}
	verifier, valid := apicore.TokenVerifier(input.Token)
	if !valid {
		apicore.WriteFieldError(w, r, "token", "invalid", "reset token is invalid or expired")
		return
	}
	allowed, retry, err := s.ConsumeLimits(r.Context(), r, "password_reset", string(verifier))
	if err != nil || !allowed {
		apicore.WriteLimitResult(w, r, err, retry)
		return
	}
	if *input.Password != *input.PasswordConfirmation {
		apicore.WriteFieldError(w, r, "passwordConfirmation", "mismatch", "password confirmation does not match")
		return
	}
	if err := s.Passwords.Validate(*input.Password); err != nil {
		apicore.WriteFieldError(w, r, "password", "policy", "password does not meet policy")
		return
	}
	hash, err := s.Passwords.Hash(r.Context(), *input.Password)
	if err != nil {
		apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "password service is temporarily unavailable")
		return
	}
	s.ReplacePasswordSession(w, r, "cookie", func(tx pgx.Tx) (apicore.AuthenticatedSession, error) {
		var principal apicore.AuthenticatedSession
		// Lock in account/principal/token order before the legacy completion routine.
		err := tx.QueryRow(r.Context(), `SELECT app.lock_password_reset_principal($1)`, verifier).Scan(&principal.PrincipalID)
		if errors.Is(err, pgx.ErrNoRows) {
			return principal, apicore.ErrUnauthenticated
		}
		if err != nil {
			return principal, err
		}
		if principal.PrincipalID == uuid.Nil {
			return principal, apicore.ErrUnauthenticated
		}
		err = tx.QueryRow(r.Context(), `SELECT p.role,p.username,p.email,p.canonical_email,p.full_name,u.account_id FROM app.authentication_principals p LEFT JOIN app.users u ON u.principal_id=p.id WHERE p.id=$1`, principal.PrincipalID).Scan(&principal.Role, &principal.Username, &principal.Email, &principal.CanonicalEmail, &principal.FullName, &principal.AccountID)
		if err != nil {
			return principal, err
		}
		var completed bool
		err = tx.QueryRow(r.Context(), `SELECT app.complete_password_reset($1,$2,$3,$4)`, verifier, hash, uuid.Must(uuid.NewV7()), apicore.RequestIDFrom(r.Context())).Scan(&completed)
		if err == nil && !completed {
			err = apicore.ErrUnauthenticated
		}
		return principal, err
	})
}

func (s *Handlers) GetMe(w http.ResponseWriter, r *http.Request) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok {
		return
	}
	apicore.WriteJSON(w, http.StatusOK, profile(session.PrincipalID, session.Username, session.Email, session.FullName))
}

func (s *Handlers) UpdateMe(w http.ResponseWriter, r *http.Request, params generated.UpdateMeParams) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok || !apicore.RequireCSRF(w, r, session, params.XCSRFToken) {
		return
	}
	var input generated.ProfilePatch
	if !apicore.DecodeJSON(w, r, &input) || input.FullName == nil {
		return
	}
	fullName := apicore.TrimUnicode15Whitespace(*input.FullName)
	if fullName == "" || !utf8.ValidString(fullName) || utf8.RuneCountInString(fullName) > 200 {
		apicore.WriteFieldError(w, r, "fullName", "invalid", "full name is invalid")
		return
	}
	tx, err := s.DB.Begin(r.Context())
	if err == nil {
		defer tx.Rollback(r.Context())
		_, err = tx.Exec(r.Context(), `UPDATE app.authentication_principals SET full_name=$1,updated_at=transaction_timestamp() WHERE id=$2`, fullName, session.PrincipalID)
		if err == nil {
			_, err = tx.Exec(r.Context(), `INSERT INTO app.audit_records(id,actor_principal_id,account_id,action,target_type,target_id,request_id) VALUES($1,$2,$3,'profile.updated','principal',$2,$4)`, uuid.Must(uuid.NewV7()), session.PrincipalID, *session.AccountID, apicore.RequestIDFrom(r.Context()))
		}
		if err == nil {
			err = tx.Commit(r.Context())
		}
	}
	if err != nil {
		apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "profile could not be updated")
		return
	}
	apicore.WriteJSON(w, http.StatusOK, profile(session.PrincipalID, session.Username, session.Email, fullName))
}

func (s *Handlers) GetMyPreferences(w http.ResponseWriter, r *http.Request) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok {
		return
	}
	preferences, err := s.readPreferences(r.Context(), *session.AccountID)
	if err != nil {
		apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "preferences are unavailable")
		return
	}
	apicore.WriteJSON(w, http.StatusOK, preferences)
}

func (s *Handlers) UpdateMyPreferences(w http.ResponseWriter, r *http.Request, params generated.UpdateMyPreferencesParams) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok || !apicore.RequireCSRF(w, r, session, params.XCSRFToken) {
		return
	}
	var patch generated.PreferencesPatch
	if !apicore.DecodeJSON(w, r, &patch) {
		return
	}
	tx, err := s.AccountTransaction(r.Context(), *session.AccountID)
	if err != nil {
		apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "preferences are unavailable")
		return
	}
	defer tx.Rollback(r.Context())
	current, err := readPreferencesTx(r.Context(), tx, *session.AccountID, true, s.Config.UserSettings().DefaultPreferences.MaxConcurrentUploads)
	if err != nil {
		apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "preferences are unavailable")
		return
	}
	if params.InitializeOnly != nil && *params.InitializeOnly && current.Initialized {
		apicore.WriteJSON(w, http.StatusOK, current)
		return
	}
	ApplyPreferencesPatch(&current, patch)
	if field, message := s.ValidatePreferences(current); field != "" {
		apicore.WriteFieldError(w, r, field, "invalid", message)
		return
	}
	UpdateCustomDateRangeHistory(&current, patch)
	columns := make([]string, len(current.WorkoutColumns))
	for index := range current.WorkoutColumns {
		columns[index] = string(current.WorkoutColumns[index])
	}
	_, err = tx.Exec(r.Context(), `UPDATE app.preferences SET theme=$1,units=$2,timezone=$3,first_weekday=$4,clock_format=$5,workout_columns=$6,page_size=$7,date_range=$8,coverage_diagnostics_enabled=$9,custom_date_range_limit=$10,recent_custom_date_ranges=$11,date_format=$12,prefer_english_map_labels=$13,max_concurrent_uploads=$14,initialized_at=COALESCE(initialized_at,transaction_timestamp()),updated_at=transaction_timestamp() WHERE account_id=$15`, current.Theme, current.Units, current.Timezone, current.FirstWeekday, current.ClockFormat, columns, current.PageSize, nullableStringValue(current.DateRange), current.CoverageDiagnosticsEnabled, current.CustomDateRangeLimit, current.RecentCustomDateRanges, current.DateFormat, current.PreferEnglishMapLabels, current.MaxConcurrentUploads, *session.AccountID)
	if err == nil {
		err = tx.Commit(r.Context())
	}
	if err != nil {
		apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "preferences could not be updated")
		return
	}
	current.Initialized = true
	apicore.WriteJSON(w, http.StatusOK, current)
}

func (s *Handlers) GetMyAvatar(w http.ResponseWriter, r *http.Request, params generated.GetMyAvatarParams) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok {
		return
	}
	s.WriteAuthenticatedAvatar(w, r, session, params.Fallback != nil && *params.Fallback, params.ImageOnly != nil && *params.ImageOnly)
}

func (s *Handlers) findPrincipalForSignin(ctx context.Context, canonical string, email bool) (apicore.AuthenticatedSession, string, error) {
	column := "canonical_username"
	if email {
		column = "canonical_email"
	}
	var principal apicore.AuthenticatedSession
	var hash string
	err := s.DB.QueryRow(ctx, `SELECT p.id,u.account_id,p.role,p.username,p.email,p.canonical_email,p.full_name,p.password_hash FROM app.authentication_principals p LEFT JOIN app.users u ON u.principal_id=p.id LEFT JOIN app.accounts a ON a.id=u.account_id WHERE p.`+column+`=$1 AND ((p.role='user' AND a.state IN ('active','disabled')) OR (p.role='administrator' AND p.disabled_at IS NULL AND NOT $2 AND p.canonical_username='admin'))`, canonical, email).Scan(&principal.PrincipalID, &principal.AccountID, &principal.Role, &principal.Username, &principal.Email, &principal.CanonicalEmail, &principal.FullName, &hash)
	return principal, hash, err
}

func (s *Handlers) FindAdminForPasswordSignin(ctx context.Context) (uuid.UUID, string, error) {
	rows, err := s.DB.Query(ctx, `SELECT id,password_hash FROM app.authentication_principals WHERE role='administrator' AND disabled_at IS NULL LIMIT 2`)
	if err != nil {
		return uuid.Nil, "", err
	}
	defer rows.Close()
	var id uuid.UUID
	var hash string
	count := 0
	for rows.Next() {
		if err := rows.Scan(&id, &hash); err != nil {
			return uuid.Nil, "", err
		}
		count++
	}
	if err := rows.Err(); err != nil {
		return uuid.Nil, "", err
	}
	if count != 1 {
		return uuid.Nil, "", pgx.ErrNoRows
	}
	return id, hash, nil
}

func (s *Handlers) readPreferences(ctx context.Context, accountID uuid.UUID) (generated.Preferences, error) {
	tx, err := s.AccountTransaction(ctx, accountID)
	if err != nil {
		return generated.Preferences{}, err
	}
	defer tx.Rollback(ctx)
	return readPreferencesTx(ctx, tx, accountID, false, s.Config.UserSettings().DefaultPreferences.MaxConcurrentUploads)
}

func readPreferencesTx(ctx context.Context, tx pgx.Tx, accountID uuid.UUID, forUpdate bool, defaultUploads int) (generated.Preferences, error) {
	var result generated.Preferences
	var columns []string
	var dateRange *string
	query := `SELECT theme,units,timezone,first_weekday,clock_format,workout_columns,page_size,date_range,coverage_diagnostics_enabled,initialized_at IS NOT NULL,custom_date_range_limit,recent_custom_date_ranges,date_format,prefer_english_map_labels,COALESCE(max_concurrent_uploads,$2) FROM app.preferences WHERE account_id=$1`
	if forUpdate {
		query += ` FOR UPDATE`
	}
	err := tx.QueryRow(ctx, query, accountID, defaultUploads).Scan(&result.Theme, &result.Units, &result.Timezone, &result.FirstWeekday, &result.ClockFormat, &columns, &result.PageSize, &dateRange, &result.CoverageDiagnosticsEnabled, &result.Initialized, &result.CustomDateRangeLimit, &result.RecentCustomDateRanges, &result.DateFormat, &result.PreferEnglishMapLabels, &result.MaxConcurrentUploads)
	if err != nil {
		return generated.Preferences{}, err
	}
	if dateRange == nil {
		result.DateRange.SetNull()
	} else {
		if !ValidDateRangePreference(*dateRange) {
			return generated.Preferences{}, errors.New("stored date range preference is invalid")
		}
		result.DateRange.Set(*dateRange)
	}
	result.WorkoutColumns = make([]generated.PreferencesWorkoutColumns, len(columns))
	for index, column := range columns {
		result.WorkoutColumns[index] = generated.PreferencesWorkoutColumns(column)
	}
	return result, nil
}

func ApplyPreferencesPatch(value *generated.Preferences, patch generated.PreferencesPatch) {
	if patch.Theme != nil {
		value.Theme = generated.PreferencesTheme(*patch.Theme)
	}
	if patch.Units != nil {
		value.Units = generated.PreferencesUnits(*patch.Units)
	}
	if patch.Timezone != nil {
		value.Timezone = *patch.Timezone
	}
	if patch.FirstWeekday != nil {
		value.FirstWeekday = generated.PreferencesFirstWeekday(*patch.FirstWeekday)
	}
	if patch.ClockFormat != nil {
		value.ClockFormat = generated.PreferencesClockFormat(*patch.ClockFormat)
	}
	if patch.DateFormat != nil {
		value.DateFormat = generated.PreferencesDateFormat(*patch.DateFormat)
	}
	if patch.PageSize != nil {
		value.PageSize = *patch.PageSize
	}
	if patch.CustomDateRangeLimit != nil {
		value.CustomDateRangeLimit = *patch.CustomDateRangeLimit
	}
	if patch.CoverageDiagnosticsEnabled != nil {
		value.CoverageDiagnosticsEnabled = *patch.CoverageDiagnosticsEnabled
	}
	if patch.PreferEnglishMapLabels != nil {
		value.PreferEnglishMapLabels = *patch.PreferEnglishMapLabels
	}
	if patch.MaxConcurrentUploads != nil {
		value.MaxConcurrentUploads = *patch.MaxConcurrentUploads
	}
	if patch.DateRange.IsSpecified() {
		value.DateRange = patch.DateRange
	}
	if patch.WorkoutColumns != nil {
		value.WorkoutColumns = make([]generated.PreferencesWorkoutColumns, len(*patch.WorkoutColumns))
		for index := range *patch.WorkoutColumns {
			value.WorkoutColumns[index] = generated.PreferencesWorkoutColumns((*patch.WorkoutColumns)[index])
		}
	}
}

func (s *Handlers) ValidatePreferences(value generated.Preferences) (string, string) {
	if value.Theme != "dark" && value.Theme != "light" {
		return "theme", "theme is unsupported"
	}
	if value.Units != "imperial" && value.Units != "metric" {
		return "units", "units are unsupported"
	}
	if value.FirstWeekday != "monday" && value.FirstWeekday != "sunday" {
		return "firstWeekday", "first weekday is unsupported"
	}
	if value.ClockFormat != "12h" && value.ClockFormat != "24h" {
		return "clockFormat", "clock format is unsupported"
	}
	if value.DateFormat != "mm/dd/yyyy" && value.DateFormat != "dd/mm/yyyy" && value.DateFormat != "yyyy/mm/dd" {
		return "dateFormat", "date format is unsupported"
	}
	if !apicore.ValidPreferenceTimezone(value.Timezone) {
		return "timezone", "time zone must be an IANA time zone name"
	}
	maximum := s.Config.PageSizeMaximum
	if maximum == 0 {
		maximum = 100
	}
	if value.PageSize < 10 || value.PageSize > maximum {
		return "pageSize", fmt.Sprintf("page size must be between 10 and %d", maximum)
	}
	if value.CustomDateRangeLimit < 1 || value.CustomDateRangeLimit > 5 {
		return "customDateRangeLimit", "custom date ranges must be between 1 and 5"
	}
	if value.MaxConcurrentUploads < 1 || value.MaxConcurrentUploads > 5 {
		return "maxConcurrentUploads", "maximum concurrent uploads must be between 1 and 5"
	}
	if value.DateRange.IsSpecified() && !value.DateRange.IsNull() && !ValidDateRangePreference(value.DateRange.MustGet()) {
		return "dateRange", "date range must be a supported shortcut or an inclusive YYYY-MM-DD/YYYY-MM-DD range"
	}
	allowed := map[string]bool{"date": true, "type": true, "duration": true, "distance": true, "pace": true, "calories": true, "heartRate": true, "elevationGain": true}
	seen := map[string]bool{}
	for _, column := range value.WorkoutColumns {
		if !allowed[string(column)] || seen[string(column)] {
			return "workoutColumns", "workout columns contain an unsupported or duplicate value"
		}
		seen[string(column)] = true
	}
	return "", ""
}

func UpdateCustomDateRangeHistory(value *generated.Preferences, patch generated.PreferencesPatch) {
	history := make([]string, 0, value.CustomDateRangeLimit)
	if patch.DateRange.IsSpecified() && !patch.DateRange.IsNull() {
		if dateRange := patch.DateRange.MustGet(); strings.Contains(dateRange, "/") {
			history = append(history, dateRange)
		}
	}
	for _, previous := range value.RecentCustomDateRanges {
		if len(history) == value.CustomDateRangeLimit {
			break
		}
		duplicate := false
		for _, included := range history {
			duplicate = duplicate || previous == included
		}
		if !duplicate {
			history = append(history, previous)
		}
	}
	value.RecentCustomDateRanges = history
}

func ValidDateRangePreference(value string) bool {
	switch value {
	case "this-week", "last-week", "last-7-days", "last-30-days", "this-month", "last-month", "this-year", "last-year", "all-time":
		return true
	}
	parts := strings.Split(value, "/")
	if len(parts) != 2 || len(parts[0]) != 10 || len(parts[1]) != 10 {
		return false
	}
	start, startErr := time.Parse("2006-01-02", parts[0])
	end, endErr := time.Parse("2006-01-02", parts[1])
	return startErr == nil && endErr == nil && !start.After(end)
}

func (s *Handlers) ValidBrowserSigninOrigin(r *http.Request) bool {
	if len(r.Header.Values("Sec-Fetch-Site")) > 1 || len(r.Header.Values("Origin")) > 1 {
		return false
	}
	if site := r.Header.Get("Sec-Fetch-Site"); site != "" && site != "same-origin" && site != "none" {
		return false
	}
	origin := r.Header.Get("Origin")
	if origin == "" {
		return true
	}
	provided, providedErr := url.Parse(origin)
	if providedErr != nil || provided.User != nil || provided.Path != "" || provided.RawQuery != "" || provided.Fragment != "" {
		return false
	}
	allowedOrigins := s.Config.BrowserSigninOrigins
	if len(allowedOrigins) == 0 {
		allowedOrigins = []string{s.Config.PublicURL}
	}
	for _, allowedOrigin := range allowedOrigins {
		allowed, err := url.Parse(allowedOrigin)
		if err == nil && provided.Scheme == allowed.Scheme && strings.EqualFold(provided.Host, allowed.Host) {
			return true
		}
	}
	return false
}

func nullableStringValue(value interface {
	IsNull() bool
	IsSpecified() bool
	MustGet() string
},
) any {
	if !value.IsSpecified() || value.IsNull() {
		return nil
	}
	return value.MustGet()
}

func canonicalSignin(value string) (string, bool) {
	if strings.Contains(value, "@") {
		_, canonical, err := apicore.CanonicalEmail(value)
		return canonical, err == nil
	}
	_, canonical, err := apicore.CanonicalUsername(value)
	return canonical, err == nil
}

func profile(id uuid.UUID, username, email, fullName string) generated.Profile {
	avatar := generated.ProfileAvatarUrl("/api/me/avatar")
	return generated.Profile{Id: apicore.CompactUUID(id), Username: &username, Email: &email, FullName: fullName, AvatarUrl: &avatar}
}

func writeFieldConflict(w http.ResponseWriter, r *http.Request, field string) {
	message := field + " is already in use"
	apicore.WriteValidationProblem(w, r, http.StatusConflict, "identity conflicts with an existing record", generated.ValidationError{Field: field, Code: "unique", Message: &message})
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

func uniqueField(err error) string {
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "23505" {
		return ""
	}
	if strings.Contains(pgErr.ConstraintName, "canonical_username") {
		return "username"
	}
	if strings.Contains(pgErr.ConstraintName, "canonical_email") {
		return "email"
	}
	return "identity"
}
