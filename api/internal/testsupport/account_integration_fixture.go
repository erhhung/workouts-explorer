package testsupport

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/mail"
	"os"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	apiapp "github.com/erhhung/workouts-explorer/api"
	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/erhhung/workouts-explorer/internal/config"
	"github.com/erhhung/workouts-explorer/internal/sourcecrypto"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

type RecordingSender struct {
	Mu         sync.Mutex     `json:"-"`
	Messages   []string       `json:"-"`
	Recipients []mail.Address `json:"-"`
	Err        error          `json:"-"`
}

func (s *RecordingSender) Send(_ context.Context, recipient mail.Address, _ string, body string) error {
	s.Mu.Lock()
	defer s.Mu.Unlock()
	s.Messages = append(s.Messages, body)
	s.Recipients = append(s.Recipients, recipient)
	return s.Err
}

func (s *RecordingSender) Last() string {
	s.Mu.Lock()
	defer s.Mu.Unlock()
	if len(s.Messages) == 0 {
		return ""
	}
	return s.Messages[len(s.Messages)-1]
}

func (s *RecordingSender) Count() int {
	s.Mu.Lock()
	defer s.Mu.Unlock()
	return len(s.Messages)
}

func (s *RecordingSender) Snapshot() []string {
	s.Mu.Lock()
	defer s.Mu.Unlock()
	return append([]string(nil), s.Messages...)
}
func (s *RecordingSender) RecipientSnapshot() []mail.Address {
	s.Mu.Lock()
	defer s.Mu.Unlock()
	return append([]mail.Address(nil), s.Recipients...)
}

func IntegrationServer(t *testing.T, db *pgxpool.Pool, sender apicore.MailSender) *apiapp.Server {
	t.Helper()
	delivery := apicore.NewDeliveryService(sender)
	t.Cleanup(delivery.Close)
	keyringFile := t.TempDir() + "/source-keyring.json"
	if err := os.WriteFile(keyringFile, []byte(`{"activeKeyId":"test","keys":{"test":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	keyring, err := sourcecrypto.LoadKeyring(keyringFile)
	if err != nil {
		t.Fatal(err)
	}
	return apiapp.NewServer(&apicore.Server{Config: config.API{Common: config.Common{SourceKeyringFile: keyringFile, LocalSourceRoots: []string{"/data/workouts"}}, PublicURL: "https://workouts.example.test", PasswordMinimum: 12, PageSizeMaximum: 100, SessionLifetime: 2 * time.Hour, RateLimitKey: []byte("0123456789abcdef0123456789abcdef")}, DB: db, Passwords: apicore.NewPasswordHasher(12), Delivery: delivery, Avatars: apicore.NewAvatarService(), SourceKeys: keyring})
}

func InsertTestSession(t *testing.T, db *pgxpool.Pool, principalID uuid.UUID, kind, csrf string) string {
	t.Helper()
	token, verifier, err := apicore.RandomToken()
	if err != nil {
		t.Fatal(err)
	}
	var csrfValue any
	if kind == "cookie" {
		csrfValue = csrf
	}
	if _, err := db.Exec(context.Background(), `INSERT INTO app.sessions(id,principal_id,credential_kind,credential_verifier,csrf_token,expires_at) VALUES($1,$2,$3,$4,$5,transaction_timestamp()+interval '2 hours')`, uuid.Must(uuid.NewV7()), principalID, kind, verifier, csrfValue); err != nil {
		t.Fatal(err)
	}
	return token
}

type EndpointCall struct {
	Request  *http.Request              `json:"-"`
	Recorder *httptest.ResponseRecorder `json:"-"`
}

func CallEndpoint(method, path, body, bearer, csrf string) EndpointCall {
	request := httptest.NewRequest(method, path, strings.NewReader(body))
	request.RemoteAddr = "198.51.100.8:1234"
	if body != "" {
		request.Header.Set("Content-Type", "application/json")
	}
	if bearer != "" {
		request.Header.Set("Authorization", "Bearer "+bearer)
	}
	if csrf != "" {
		request.Header.Set("X-CSRF-Token", csrf)
	}
	return EndpointCall{Request: request, Recorder: httptest.NewRecorder()}
}

func CallCookieEndpoint(method, path, body, cookie string) EndpointCall {
	call := CallEndpoint(method, path, body, "", "")
	call.Request.AddCookie(&http.Cookie{Name: apicore.SessionCookieName, Value: cookie})
	return call
}

func ConcurrentPreferencePatches(t *testing.T, server *apiapp.Server, db *pgxpool.Pool, accountID uuid.UUID, token string, bodies ...string) []EndpointCall {
	t.Helper()
	blocker := IntegrationAccountTransaction(t, db, accountID)
	defer blocker.Rollback(context.Background())
	if _, err := blocker.Exec(context.Background(), `SELECT true FROM app.preferences WHERE account_id=$1 FOR UPDATE`, accountID); err != nil {
		t.Fatal(err)
	}
	baseline := lockWaiterCount(t, db)

	responses := make([]EndpointCall, len(bodies))
	done := make(chan int, len(bodies))
	for index, body := range bodies {
		responses[index] = CallEndpoint(http.MethodPatch, "/api/me/preferences", body, token, "")
		go func(index int) {
			server.UpdateMyPreferences(responses[index].Recorder, responses[index].Request, generated.UpdateMyPreferencesParams{})
			done <- index
		}(index)
		waitForLockWaiters(t, db, baseline+index+1)
	}
	if err := blocker.Commit(context.Background()); err != nil {
		t.Fatal(err)
	}
	for range bodies {
		select {
		case <-done:
		case <-time.After(5 * time.Second):
			t.Fatal("concurrent preference patch did not complete")
		}
	}
	return responses
}

func waitForLockWaiters(t *testing.T, db *pgxpool.Pool, minimum int) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		if lockWaiterCount(t, db) >= minimum {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("timed out waiting for %d blocked preference patches", minimum)
}

func lockWaiterCount(t *testing.T, db *pgxpool.Pool) int {
	t.Helper()
	var count int
	if err := db.QueryRow(context.Background(), `SELECT count(DISTINCT pid) FROM pg_locks WHERE NOT granted`).Scan(&count); err != nil {
		t.Fatal(err)
	}
	return count
}

func GetPreferences(t *testing.T, server *apiapp.Server, token string) generated.Preferences {
	t.Helper()
	response := CallEndpoint(http.MethodGet, "/api/me/preferences", "", token, "")
	server.GetMyPreferences(response.Recorder, response.Request)
	if response.Recorder.Code != http.StatusOK {
		t.Fatalf("get preferences: %d %s", response.Recorder.Code, response.Recorder.Body.String())
	}
	ValidateRecordedResponse(t, http.MethodGet, "/api/me/preferences", response.Recorder)
	var preferences generated.Preferences
	if err := json.Unmarshal(response.Recorder.Body.Bytes(), &preferences); err != nil {
		t.Fatal(err)
	}
	return preferences
}

func MessageToken(t *testing.T, body string) string {
	t.Helper()
	match := regexp.MustCompile(`token=([A-Za-z0-9_-]{43})`).FindStringSubmatch(body)
	if len(match) != 2 {
		t.Fatal("email did not contain the expected link token")
	}
	return match[1]
}
