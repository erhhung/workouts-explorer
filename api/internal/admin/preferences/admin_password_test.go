package preferences_test

import (
	"bytes"
	"context"
	"net/http"
	"strings"
	"testing"

	apiapp "github.com/erhhung/workouts-explorer/api"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/erhhung/workouts-explorer/internal/config"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestAdminPasswordLegacyMismatchRequestsRehash(t *testing.T) {
	hasher := apicore.NewPasswordHasher(12)
	hash := apitestutil.AdminPasswordLegacyHash("target own password")
	for _, password := range []string{"target own password", "administrator password"} {
		verified, rehash, err := hasher.Verify(context.Background(), password, hash)
		if err != nil || verified != (password == "target own password") || !rehash {
			t.Fatalf("legacy verification: verified=%t rehash=%t err=%v", verified, rehash, err)
		}
	}
}

func TestAdminPasswordSharedDigestNamespace(t *testing.T) {
	key := []byte("synthetic-rate-limit-key")
	shared := apicore.RateDigest(key, "signin", "admin-password", []byte("shared"))
	for _, kind := range []string{"subject", "network"} {
		for _, value := range []string{"shared", "admin-password", "admin-password:shared", "198.51.100.0/24"} {
			if bytes.Equal(shared, apicore.RateDigest(key, "signin", kind, []byte(value))) {
				t.Fatal("shared admin-password bucket collides with an ordinary bucket")
			}
		}
	}
}

func TestAdminPasswordPolicyAndArgonGate(t *testing.T) {
	hasher := apicore.NewPasswordHasher(20)
	for _, password := range []string{"short", strings.Repeat("x", 19), strings.Repeat("x", 129), "long password with\x00nul"} {
		if hasher.Validate(password) == nil {
			t.Fatal("password outside configured policy was accepted")
		}
	}
	if cap(hasher.Gate) != 2 {
		t.Fatal("password verification must retain the two-slot Argon2 gate")
	}
	hasher.Gate <- struct{}{}
	hasher.Gate <- struct{}{}
	defer func() { <-hasher.Gate; <-hasher.Gate }()
	if _, _, err := hasher.Verify(context.Background(), "administrator password", apitestutil.AdminPasswordLegacyHash("administrator password")); err == nil {
		t.Fatal("admin password verification bypassed the occupied Argon2 gate")
	}
}

func TestAdminPasswordLimitsPrecedePolicyAndSanitizeErrors(t *testing.T) {
	pool, err := pgxpool.New(context.Background(), "postgresql://unused@127.0.0.1:1/unused?sslmode=disable&pool_min_conns=0&pool_min_idle_conns=0")
	if err != nil {
		t.Fatal(err)
	}
	pool.Close()
	for _, enabled := range []bool{false, true} {
		for _, kind := range []string{"cookie", "bearer"} {
			server := apiapp.NewServer(&apicore.Server{DB: pool, Config: config.API{AllowAdminPassword: enabled}, Passwords: apicore.NewPasswordHasher(12)})
			call := apitestutil.CallEndpoint(http.MethodPost, "/api/session-tokens", `{"username":"private-target","password":"short"}`, "", "")
			server.CreateSession(call.Recorder, call.Request, kind)
			if call.Recorder.Code != http.StatusServiceUnavailable || call.Recorder.Header().Get("Set-Cookie") != "" {
				t.Fatalf("enabled=%t kind=%s limits must run before policy: status=%d", enabled, kind, call.Recorder.Code)
			}
			if strings.Contains(call.Recorder.Body.String(), "short") || strings.Contains(call.Recorder.Body.String(), "private-target") || strings.Contains(call.Recorder.Body.String(), "closed") {
				t.Fatal("authentication error exposes private input or database details")
			}
		}
	}
}

func TestAdminPasswordBrowserOriginStillRequired(t *testing.T) {
	server := apiapp.NewServer(&apicore.Server{Config: config.API{AllowAdminPassword: true, PublicURL: "https://workouts.example.test"}})
	call := apitestutil.CallEndpoint(http.MethodPost, "/api/session", `{"username":"target","password":"administrator password"}`, "", "")
	call.Request.Header.Set("Origin", "https://untrusted.example.test")
	server.CreateBrowserSession(call.Recorder, call.Request)
	if call.Recorder.Code != http.StatusForbidden {
		t.Fatalf("cross-origin browser fallback status=%d", call.Recorder.Code)
	}
}
