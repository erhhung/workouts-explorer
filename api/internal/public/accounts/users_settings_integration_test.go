package accounts_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/erhhung/workouts-explorer/internal/config"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestConfiguredUserDefaultsAndInvitationExpirationPostgreSQL(t *testing.T) {
	if os.Getenv("M10_ADMIN_TEST_DISPOSABLE") != "1" {
		t.Skip("owned user-settings fixture required")
	}
	ctx := context.Background()
	connect := func(key string) *pgxpool.Pool {
		t.Helper()
		cfg, err := pgxpool.ParseConfig(os.Getenv(key))
		if err != nil || cfg.ConnConfig.Host != "127.0.0.1" || !strings.HasPrefix(cfg.ConnConfig.Database, "workouts_admin_test_") {
			t.Fatal("requires owned loopback user-settings database")
		}
		pool, err := pgxpool.NewWithConfig(ctx, cfg)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(pool.Close)
		return pool
	}
	db, owner := connect("API_DATABASE_URL"), connect("MIGRATION_DATABASE_URL")
	sender := &apitestutil.RecordingSender{}
	server := apitestutil.IntegrationServer(t, db, sender)
	settings := config.DefaultUsers()
	settings.Invitations.ExpirationDays = 1
	settings.DefaultPreferences = config.UserDefaultPreferences{Theme: "light", Units: "metric", ClockFormat: "24h", DateFormat: "dd/mm/yyyy", FirstWeekday: "sunday", CustomDateRanges: 2, TableRowsPerPage: 75, WorkoutColumns: []string{"date", "pace", "heart-rate", "elevation-gain"}}
	settings.DefaultPreferences.PreferEnglishMapLabels = true
	server.Config.Users = &settings
	admin := apitestutil.InsertIngestTestAdministrator(t, owner)
	adminToken := apitestutil.InsertTestSession(t, db, admin, "bearer", "")
	email := "settings-" + uuid.NewString()[:8] + "@example.test"
	invite := apitestutil.CallEndpoint(http.MethodPost, "/api/admin/invitations", `{"email":"`+email+`"}`, adminToken, "")
	server.CreateInvitation(invite.Recorder, invite.Request, generated.CreateInvitationParams{})
	if invite.Recorder.Code != http.StatusCreated {
		t.Fatalf("invitation: %d %s", invite.Recorder.Code, invite.Recorder.Body.String())
	}
	var initial generated.Invitation
	if err := json.Unmarshal(invite.Recorder.Body.Bytes(), &initial); err != nil || initial.ExpiresAt.Sub(initial.IssuedAt) != 24*time.Hour {
		t.Fatal("one-day invitation lifetime was not honored", err)
	}
	oldVerifier, _ := apicore.TokenVerifier(apitestutil.MessageToken(t, sender.Last()))
	settings.Invitations.ExpirationDays = 30
	resend := apitestutil.CallEndpoint(http.MethodPost, "/api/admin/invitations/"+initial.Id+"/resend", `{}`, adminToken, "")
	server.ResendAdminInvitation(resend.Recorder, resend.Request, initial.Id, generated.ResendAdminInvitationParams{})
	var renewed generated.Invitation
	if resend.Recorder.Code != http.StatusOK {
		t.Fatalf("resend: %d %s", resend.Recorder.Code, resend.Recorder.Body.String())
	}
	if err := json.Unmarshal(resend.Recorder.Body.Bytes(), &renewed); err != nil || renewed.ExpiresAt.Sub(renewed.IssuedAt) != 30*24*time.Hour {
		t.Fatal("thirty-day resend lifetime was not honored", err)
	}
	var unchanged bool
	if err := owner.QueryRow(ctx, `SELECT expires_at=issued_at+interval '24 hours' FROM app.invitation_tokens WHERE verifier=$1`, oldVerifier).Scan(&unchanged); err != nil || !unchanged {
		t.Fatal("changing the invitation policy modified an existing token", err)
	}
	token := apitestutil.MessageToken(t, sender.Last())
	username := "settings" + uuid.NewString()[:8]
	body := func(zone string) string {
		return fmt.Sprintf(`{"token":%q,"username":%q,"fullName":"Settings Fixture","password":"configured preferences password","passwordConfirmation":"configured preferences password","timezone":%q}`, token, username, zone)
	}
	invalid := apitestutil.CallEndpoint(http.MethodPost, "/api/registrations", body("../UTC"), "", "")
	server.CreateRegistration(invalid.Recorder, invalid.Request)
	if invalid.Recorder.Code != http.StatusBadRequest {
		t.Fatal("invalid browser time zone accepted")
	}
	registration := apitestutil.CallEndpoint(http.MethodPost, "/api/registrations", body("America/Denver"), "", "")
	server.CreateRegistration(registration.Recorder, registration.Request)
	if registration.Recorder.Code != http.StatusCreated {
		t.Fatalf("registration: %d %s", registration.Recorder.Code, registration.Recorder.Body.String())
	}
	var profile generated.Profile
	if err := json.Unmarshal(registration.Recorder.Body.Bytes(), &profile); err != nil {
		t.Fatal(err)
	}
	user := apitestutil.InsertTestSession(t, db, uuid.MustParse(profile.Id), "bearer", "")
	p := apitestutil.GetPreferences(t, server, user)
	columns := make([]string, len(p.WorkoutColumns))
	for i, column := range p.WorkoutColumns {
		columns[i] = string(column)
	}
	if !p.Initialized || !p.PreferEnglishMapLabels || p.Timezone != "America/Denver" || p.Theme != "light" || p.Units != "metric" || p.ClockFormat != "24h" || p.DateFormat != "dd/mm/yyyy" || p.FirstWeekday != "sunday" || p.CustomDateRangeLimit != 2 || p.PageSize != 75 || !reflect.DeepEqual(columns, settings.DefaultPreferences.WorkoutColumns) {
		t.Fatalf("configured registration defaults were not persisted: %+v", p)
	}
	defaults := config.DefaultUsers()
	server.Config.Users = &defaults
	if got := apitestutil.GetPreferences(t, server, user); !reflect.DeepEqual(got, p) {
		t.Fatal("deployment defaults overwrote an existing user's saved preferences")
	}
	verifier, _ := apicore.TokenVerifier(token)
	for _, invalid := range []string{"36 hours", "31 days"} {
		if _, err := owner.Exec(ctx, `UPDATE app.invitation_tokens SET expires_at=issued_at+$2::interval WHERE verifier=$1`, verifier, invalid); err == nil {
			t.Fatal("database accepted an invalid invitation duration", invalid)
		}
	}
}
