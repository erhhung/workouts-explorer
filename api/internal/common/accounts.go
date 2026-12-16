package common

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/mail"
	"net/url"
	"strings"
	"time"
	_ "time/tzdata"

	"github.com/erhhung/workouts-explorer/api/generated"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

const (
	SessionCookieName      = "workouts_session"
	AdminSessionCookieName = "workouts_admin_session"
	AdminUsername          = "admin"
)

func SessionCookieForRole(role string) string {
	if role == "administrator" {
		return AdminSessionCookieName
	}
	return SessionCookieName
}

var ErrUnauthenticated = errors.New("authentication is required")

type AuthenticatedSession struct {
	SessionID      uuid.UUID  `json:"-"`
	PrincipalID    uuid.UUID  `json:"-"`
	AccountID      *uuid.UUID `json:"-"`
	Role           string     `json:"-"`
	Username       string     `json:"-"`
	Email          string     `json:"-"`
	CanonicalEmail string     `json:"-"`
	FullName       string     `json:"-"`
	ExpiresAt      time.Time  `json:"-"`
	CSRFToken      *string    `json:"-"`
	Kind           string     `json:"-"`
}

func (s *Server) SendInvitation(w http.ResponseWriter, r *http.Request, id uuid.UUID, email, token string, verifier []byte, issuedAt, expiresAt time.Time, inviterSession uuid.UUID, status int) {
	var preferences AccountEmailPreferences
	err := s.DB.QueryRow(r.Context(), `SELECT timezone,clock_format,date_format FROM app.read_admin_console_preferences($1)`, inviterSession).Scan(&preferences.Timezone, &preferences.ClockFormat, &preferences.DateFormat)
	body := ""
	if err == nil {
		body, err = InvitationEmailBody(s.Config.PublicURL, token, expiresAt, preferences)
	}
	if err != nil {
		_ = s.RecordDelivery("invitation_tokens", verifier, "interrupted")
		WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "invitation remains retryable because email delivery is unavailable")
		return
	}
	result := make(chan string, 1)
	work := DeliveryWork{
		To: mail.Address{Address: email}, Subject: "Your Workouts Explorer invitation", Body: body, Result: result,
		Done: func(category string) bool { return s.RecordDelivery("invitation_tokens", verifier, category) },
	}
	if !s.Delivery.Enqueue(work) {
		WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "invitation remains retryable because email delivery is unavailable")
		return
	}
	select {
	case category := <-result:
		if category != "" {
			WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "invitation remains retryable because email delivery is unavailable")
			return
		}
	case <-r.Context().Done():
		WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "invitation remains retryable because email delivery is unavailable")
		return
	}
	WriteJSON(w, status, generated.Invitation{Id: CompactUUID(id), Email: email, State: generated.InvitationState("pending"), DeliveryState: generated.InvitationDeliveryState("delivered"), IssuedAt: issuedAt, ExpiresAt: expiresAt})
}

func (s *Server) WriteAuthenticatedAvatar(w http.ResponseWriter, r *http.Request, session AuthenticatedSession, fallback, imageOnly bool) {
	var entry avatarEntry
	if fallback {
		entry = FallbackAvatar(session.FullName)
		entry.CacheControl = "private, no-store"
	} else {
		entry = s.Avatars.Get(r.Context(), session.CanonicalEmail, session.FullName)
	}
	w.Header().Set("Cache-Control", entry.CacheControl)
	if imageOnly && entry.ContentType == "image/svg+xml" && !fallback {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	w.Header().Set("ETag", entry.Etag)
	w.Header().Set("Content-Type", entry.ContentType)
	w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
	if r.Header.Get("If-None-Match") == entry.Etag {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(entry.Body)
}

func (s *Server) Authenticate(ctx context.Context, r *http.Request) (AuthenticatedSession, error) {
	credential := ""
	kind := ""
	cookieName := SessionCookieName
	if strings.HasPrefix(r.URL.Path, "/api/admin/") {
		cookieName = AdminSessionCookieName
	}
	if values, present := r.Header["Authorization"]; present {
		if len(values) != 1 || !strings.HasPrefix(values[0], "Bearer ") || strings.Contains(strings.TrimPrefix(values[0], "Bearer "), " ") {
			return AuthenticatedSession{}, ErrUnauthenticated
		}
		kind, credential = "bearer", strings.TrimPrefix(values[0], "Bearer ")
	} else if cookie, err := r.Cookie(cookieName); err == nil {
		kind, credential = "cookie", cookie.Value
	} else {
		return AuthenticatedSession{}, ErrUnauthenticated
	}
	verifier, valid := TokenVerifier(credential)
	if !valid {
		return AuthenticatedSession{}, ErrUnauthenticated
	}
	if err := ctx.Err(); err != nil {
		return AuthenticatedSession{}, err
	}
	var result AuthenticatedSession
	var accountID *uuid.UUID
	err := s.DB.QueryRow(ctx, `SELECT s.id,p.id,u.account_id,p.role,p.username,p.email,p.canonical_email,p.full_name,s.expires_at,s.csrf_token,s.credential_kind FROM app.sessions s JOIN app.authentication_principals p ON p.id=s.principal_id LEFT JOIN app.users u ON u.principal_id=p.id LEFT JOIN app.accounts a ON a.id=u.account_id WHERE s.credential_verifier=$1 AND s.credential_kind=$2 AND s.revoked_at IS NULL AND transaction_timestamp()<s.expires_at AND p.disabled_at IS NULL AND (p.role='administrator' OR a.state='active')`, verifier, kind).Scan(&result.SessionID, &result.PrincipalID, &accountID, &result.Role, &result.Username, &result.Email, &result.CanonicalEmail, &result.FullName, &result.ExpiresAt, &result.CSRFToken, &result.Kind)
	// Cancellation is infrastructure failure, even if the query returned no rows.
	if contextErr := ctx.Err(); contextErr != nil {
		return AuthenticatedSession{}, contextErr
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return AuthenticatedSession{}, ErrUnauthenticated
	}
	if err != nil {
		return AuthenticatedSession{}, err
	}
	result.AccountID = accountID
	return result, nil
}

func (s *Server) RequireSession(w http.ResponseWriter, r *http.Request, role string) (AuthenticatedSession, bool) {
	session, err := s.Authenticate(r.Context(), r)
	if err != nil {
		WriteSessionError(w, r, err)
		return AuthenticatedSession{}, false
	}
	if role != "" && session.Role != role {
		WriteProblem(w, r, http.StatusForbidden, "Forbidden", "this identity cannot access the resource")
		return AuthenticatedSession{}, false
	}
	return session, true
}

func WriteSessionError(w http.ResponseWriter, r *http.Request, err error) {
	if errors.Is(err, ErrUnauthenticated) {
		WriteProblem(w, r, http.StatusUnauthorized, "Unauthorized", "authentication is required")
		return
	}
	class := "database"
	if errors.Is(r.Context().Err(), context.Canceled) || errors.Is(err, context.Canceled) {
		class = "canceled"
	} else if errors.Is(r.Context().Err(), context.DeadlineExceeded) || errors.Is(err, context.DeadlineExceeded) {
		class = "deadline"
	}
	attributes := []any{"error_class", class}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && len(pgErr.Code) == 5 && strings.Trim(pgErr.Code, "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ") == "" {
		attributes = append(attributes, "sqlstate", pgErr.Code)
	}
	slog.WarnContext(r.Context(), "session authentication unavailable", attributes...)
	WriteProblem( // Write the denial even when the client is gone, so access logs do not record 200.
		w, r, http.StatusServiceUnavailable, "Service Unavailable", "authentication service is temporarily unavailable")
}

func RequireCSRF(w http.ResponseWriter, r *http.Request, session AuthenticatedSession, provided *string) bool {
	if session.Kind != "cookie" {
		return true
	}
	if provided == nil || session.CSRFToken == nil || len(*provided) != len(*session.CSRFToken) || subtle.ConstantTimeCompare([]byte(*provided), []byte(*session.CSRFToken)) != 1 {
		WriteProblem(w, r, http.StatusForbidden, "Forbidden", "a valid CSRF token is required")
		return false
	}
	return true
}

func (s *Server) ConsumeLimits(ctx context.Context, r *http.Request, operation, subject string) (bool, int, error) {
	ip, err := ClientIP(r, s.Config.TrustedProxyCIDRs)
	if err != nil {
		return false, 0, err
	}
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return false, 0, err
	}
	defer tx.Rollback(ctx)
	allowed := true
	retry := 1
	for _, counter := range []struct {
		kind, value string
	}{{"network", NetworkPrefix(ip)}, {"subject", subject}} {
		digest := RateDigest(s.Config.RateLimitKey, operation, counter.kind, []byte(counter.value))
		var thisAllowed bool
		var thisRetry int
		if err = tx.QueryRow(ctx, `SELECT allowed,retry_after_seconds FROM app.consume_rate_limit($1,$2,$3)`, operation, counter.kind, digest).Scan(&thisAllowed, &thisRetry); err != nil {
			return false, 0, err
		}
		allowed = allowed && thisAllowed
		if thisRetry > retry {
			retry = thisRetry
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return false, 0, err
	}
	return allowed, retry, nil
}

type ClientAddressError struct {
	Reason string `json:"-"`
}

func (e *ClientAddressError) Error() string { return e.Reason }

func ClientIP(r *http.Request, trusted []*net.IPNet) (net.IP, error) {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	peer := net.ParseIP(host)
	if peer == nil {
		return nil, &ClientAddressError{Reason: "invalid peer address"}
	}
	peerTrusted := false
	for _, network := range trusted {
		if network.Contains(peer) {
			peerTrusted = true
			break
		}
	}
	if !peerTrusted {
		return peer, nil
	}
	values := r.Header.Values("X-Forwarded-For")
	if len(values) == 0 {
		return peer, nil
	}
	if len(values) != 1 {
		return nil, &ClientAddressError{Reason: "multiple forwarding headers"}
	}
	header := values[0]
	if len(header) > 1024 {
		return nil, &ClientAddressError{Reason: "forwarding header too long"}
	}
	parts := strings.Split(header, ",")
	if header == "" || len(parts) > 20 {
		return nil, &ClientAddressError{Reason: "invalid forwarding header"}
	}
	addresses := make([]net.IP, 0, len(parts)+1)
	for _, part := range parts {
		if strings.TrimSpace(part) != part {
			part = strings.TrimSpace(part)
		}
		ip := net.ParseIP(part)
		if ip == nil {
			return nil, &ClientAddressError{Reason: "invalid forwarding address"}
		}
		addresses = append(addresses, ip)
	}
	addresses = append(addresses, peer)
	for index := len(addresses) - 1; index >= 0; index-- {
		isTrusted := false
		for _, network := range trusted {
			if network.Contains(addresses[index]) {
				isTrusted = true
				break
			}
		}
		if !isTrusted {
			return addresses[index], nil
		}
	}
	return addresses[0], nil
}

func (s *Server) AccountTransaction(ctx context.Context, accountID uuid.UUID) (pgx.Tx, error) {
	return s.AccountTransactionWithOptions(ctx, accountID, pgx.TxOptions{})
}

func (s *Server) AccountTransactionWithOptions(ctx context.Context, accountID uuid.UUID, options pgx.TxOptions) (pgx.Tx, error) {
	tx, err := s.DB.BeginTx(ctx, options)
	if err != nil {
		return nil, err
	}
	if _, err = tx.Exec(ctx, `SELECT set_config('app.account_id',$1,true)`, accountID.String()); err != nil {
		_ = tx.Rollback(ctx)
		return nil, err
	}
	return tx, nil
}

func (s *Server) SessionAccountTransactionWithOptions(ctx context.Context, session AuthenticatedSession, options pgx.TxOptions) (pgx.Tx, error) {
	tx, err := s.AccountTransactionWithOptions(ctx, *session.AccountID, options)
	if err != nil {
		return nil, err
	}
	if _, err = tx.Exec(ctx, `SELECT set_config('app.session_id',$1,true)`, session.SessionID.String()); err != nil {
		_ = tx.Rollback(ctx)
		return nil, err
	}
	return tx, nil
}

func ValidPreferenceTimezone(value string) bool {
	if value == "" || len(value) > 64 || value == "Local" || strings.HasPrefix(value, "/") || strings.Contains(value, "..") {
		return false
	}
	_, err := time.LoadLocation(value)
	return err == nil
}

func (s *Server) SecureCookie() bool {
	public, err := url.Parse(s.Config.PublicURL)
	if err == nil && public.Scheme == "https" {
		return true
	}
	host := ""
	if err == nil {
		host = strings.ToLower(strings.TrimSuffix(public.Hostname(), "."))
	}
	ip := net.ParseIP(host)
	loopback := host == "localhost" || strings.HasSuffix(host, ".localhost") || ip != nil && ip.IsLoopback()
	return !(s.Config.LocalDevelopment && public.Scheme == "http" && loopback)
}

func (s *Server) RecordDelivery(table string, verifier []byte, category string) bool {
	state := "delivered"
	var categoryValue any
	if category != "" {
		state, categoryValue = "failed", category
	}
	if table != "invitation_tokens" && table != "password_resets" {
		return false
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	command, err := s.DB.Exec(ctx, `UPDATE app.`+table+` SET delivery_state=$1,delivery_category=$2 WHERE verifier=$3`, state, categoryValue, verifier)
	return err == nil && command.RowsAffected() == 1
}

func DecodeJSON(w http.ResponseWriter, r *http.Request, destination any) bool {
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(destination); err != nil {
		WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "request body is invalid")
		return false
	}
	if err := decoder.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "request body must contain one JSON value")
		return false
	}
	return true
}

func SessionMetadata(id uuid.UUID, principal AuthenticatedSession, expires time.Time) generated.SessionMetadata {
	return generated.SessionMetadata{Id: CompactUUID(id), ExpiresAt: expires, Identity: generated.IdentitySummary{Id: CompactUUID(principal.PrincipalID), Username: principal.Username, FullName: principal.FullName, Role: generated.IdentitySummaryRole(principal.Role)}}
}

func CompactUUID(id uuid.UUID) string {
	return strings.ToUpper(strings.ReplaceAll(id.String(), "-", ""))
}

func WriteFieldError(w http.ResponseWriter, r *http.Request, field, code, message string) {
	WriteValidationProblem(w, r, http.StatusBadRequest, "one or more fields are invalid", generated.ValidationError{Field: field, Code: code, Message: &message})
}

func WriteLimitResult(w http.ResponseWriter, r *http.Request, err error, retry int) {
	if err != nil {
		var addressError *ClientAddressError
		if errors.As(err, &addressError) {
			WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "forwarded client address metadata is invalid")
			return
		}
		WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "authentication service is temporarily unavailable")
		return
	}
	w.Header().Set("Retry-After", fmt.Sprint(retry))
	WriteProblem(w, r, http.StatusTooManyRequests, "Too Many Requests", "too many authentication attempts")
}
