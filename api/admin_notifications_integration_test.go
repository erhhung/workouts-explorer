package api_test

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	apiapp "github.com/erhhung/workouts-explorer/api"
	"github.com/erhhung/workouts-explorer/api/generated"
	adminsettings "github.com/erhhung/workouts-explorer/api/internal/admin/settings"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/erhhung/workouts-explorer/internal/config"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestApplicationSettingsAndAdministratorEmailPostgreSQL(t *testing.T) {
	if os.Getenv("M10_ADMIN_TEST_DISPOSABLE") != "1" {
		t.Skip("owned notification fixture required")
	}
	ctx := context.Background()
	cfg, err := pgxpool.ParseConfig(os.Getenv("MIGRATION_DATABASE_URL"))
	if err != nil || cfg.ConnConfig.Host != "127.0.0.1" || !strings.HasPrefix(cfg.ConnConfig.Database, "workouts_admin_test_") {
		t.Fatal("refusing non-test notification database")
	}
	owner, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer owner.Close()
	if _, err = owner.Exec(ctx, `DELETE FROM app.administrator_notification_outbox; UPDATE app.application_settings SET notify_user_registration=false,notify_osm_completion=false,revision=1; UPDATE app.osm_processing_settings SET monitor_database_storage=true,revision=1;`); err != nil {
		t.Fatal(err)
	}
	db, err := pgxpool.New(ctx, os.Getenv("API_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	path := filepath.Join(t.TempDir(), "password")
	if err = os.WriteFile(path, []byte("synthetic application settings password"), 0600); err != nil {
		t.Fatal(err)
	}
	if err = apiapp.BootstrapAdmin(ctx, owner, apiapp.BootstrapAdminOptions{Username: "admin", Email: "notify-admin@example.test", PasswordFile: path, PasswordMin: 12}); err != nil {
		t.Fatal(err)
	}
	var administrator uuid.UUID
	if err = owner.QueryRow(ctx, `SELECT id FROM app.authentication_principals WHERE canonical_username='admin'`).Scan(&administrator); err != nil {
		t.Fatal(err)
	}
	if _, err = owner.Exec(ctx, `UPDATE app.authentication_principals SET full_name='Morgan Administrator' WHERE id=$1`, administrator); err != nil {
		t.Fatal(err)
	}
	cookie := apitestutil.InsertTestSession(t, db, administrator, "cookie", "notification-csrf")
	bearer := apitestutil.InsertTestSession(t, db, administrator, "bearer", "")
	recording := &apitestutil.RecordingSender{}
	server := apitestutil.IntegrationServer(t, db, recording)
	server.Config.OSMStorageMetricsEnabled = true
	handler, err := apiapp.NewHandlerContext(ctx, server.Config, db, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	call := func(method, url, body, csrf string) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest(method, url, strings.NewReader(body))
		r.AddCookie(&http.Cookie{Name: apicore.AdminSessionCookieName, Value: cookie})
		if body != "" {
			r.Header.Set("Content-Type", "application/json")
		}
		if csrf != "" {
			r.Header.Set("X-CSRF-Token", csrf)
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}
	read := func() adminsettings.ApplicationSettings {
		t.Helper()
		w := call("GET", "/api/admin/application-settings", "", "")
		if w.Code != 200 {
			t.Fatal(w.Code, w.Body.String())
		}
		apitestutil.ValidateRecordedResponse(t, "GET", "/api/admin/application-settings", w)
		var value adminsettings.ApplicationSettings
		_ = json.Unmarshal(w.Body.Bytes(), &value)
		return value
	}
	initial := read()
	if initial.NotifyOnUserRegistration || initial.NotifyOnOSMCompletion {
		t.Fatal("notification defaults enabled")
	}
	save := func(registration, completion bool) adminsettings.ApplicationSettings {
		t.Helper()
		before := read()
		raw, _ := json.Marshal(map[string]any{"notifyOnUserRegistration": registration, "notifyOnOSMCompletion": completion, "revision": before.Revision, "osmProcessingRevision": before.OSMProcessingRevision})
		w := call("PATCH", "/api/admin/application-settings", string(raw), "notification-csrf")
		if w.Code != 200 {
			t.Fatal(w.Code, w.Body.String())
		}
		apitestutil.ValidateRecordedResponse(t, "PATCH", "/api/admin/application-settings", w)
		var value adminsettings.ApplicationSettings
		_ = json.Unmarshal(w.Body.Bytes(), &value)
		return value
	}
	if w := call("PATCH", "/api/admin/application-settings", `{"notifyOnUserRegistration":true,"notifyOnOSMCompletion":true,"revision":1,"osmProcessingRevision":1}`, ""); w.Code != 403 {
		t.Fatal("settings accepted missing admin CSRF")
	}
	save(true, true)
	current := read()
	rawMonitor, _ := json.Marshal(map[string]any{"notifyOnUserRegistration": true, "notifyOnOSMCompletion": true, "monitorDatabaseStorage": false, "revision": current.Revision, "osmProcessingRevision": current.OSMProcessingRevision})
	monitorSave := call("PATCH", "/api/admin/application-settings", string(rawMonitor), "notification-csrf")
	if monitorSave.Code != 200 || !strings.Contains(monitorSave.Body.String(), `"monitorDatabaseStorage":false`) {
		t.Fatal("restyled monitoring setting did not update the existing policy", monitorSave.Code, monitorSave.Body.String())
	}
	legacyMonitor := call("GET", "/api/admin/osm/processing-settings", "", "")
	if legacyMonitor.Code != 200 || !strings.Contains(legacyMonitor.Body.String(), `"monitorDatabaseStorage":false`) {
		t.Fatal("new setting was disconnected from legacy storage policy")
	}
	stale := call("PATCH", "/api/admin/application-settings", `{"notifyOnUserRegistration":false,"notifyOnOSMCompletion":false,"revision":1,"osmProcessingRevision":1}`, "notification-csrf")
	if stale.Code != 409 {
		t.Fatal("stale settings update was accepted", stale.Code)
	}
	suffix := strings.ReplaceAll(uuid.NewString(), "-", "")[:8]
	invitedEmail := "invited.user+" + suffix + "@example.com"
	invite := apitestutil.CallEndpoint(http.MethodPost, "/api/admin/invitations", `{"email":"`+invitedEmail+`"}`, bearer, "")
	server.CreateInvitation(invite.Recorder, invite.Request, generated.CreateInvitationParams{})
	if invite.Recorder.Code != 201 {
		t.Fatal(invite.Recorder.Code)
	}
	token := apitestutil.MessageToken(t, recording.Last())
	verifier, _ := apicore.TokenVerifier(token)
	var sentAt time.Time
	if err = owner.QueryRow(ctx, `UPDATE app.invitation_tokens SET issued_at=transaction_timestamp()-interval '1 day',expires_at=transaction_timestamp()+interval '29 days' WHERE verifier=$1 RETURNING issued_at`, verifier).Scan(&sentAt); err != nil {
		t.Fatal(err)
	}
	registration := apitestutil.CallEndpoint("POST", "/api/registrations", `{"token":"`+token+`","username":"notifynative`+suffix+`","fullName":"Full Name","password":"synthetic registration notification password","passwordConfirmation":"synthetic registration notification password"}`, "", "")
	server.CreateRegistration(registration.Recorder, registration.Request)
	if registration.Recorder.Code != 201 {
		t.Fatal(registration.Recorder.Code, registration.Recorder.Body.String())
	}
	var count int
	if err = owner.QueryRow(ctx, `SELECT count(*) FROM app.administrator_notification_outbox WHERE kind='registration' AND NOT(payload ? 'fullName') AND NOT(payload ? 'email')`).Scan(&count); err != nil || count != 1 {
		t.Fatal("registration not durably queued with minimal opaque evidence", count, err)
	}
	deliver := func(expected string) {
		t.Helper()
		address, transcript := apitestutil.StartPlainSMTPServer(t)
		sender, err := apicore.NewSMTPSender(config.SMTP{Address: address, FromAddress: "workouts@example.test", AllowInsecureLocal: true})
		if err != nil {
			t.Fatal(err)
		}
		worked, err := apiapp.DeliverAdministratorNotification(ctx, db, sender, slog.New(slog.NewTextHandler(io.Discard, nil)))
		if err != nil || !worked {
			t.Fatal("notification was not delivered", err)
		}
		wire := transcript()
		if !strings.Contains(wire, expected) || !strings.Contains(wire, "RCPT TO:<notify-admin@example.test>") || !strings.Contains(wire, "Message-ID: <") {
			t.Fatalf("unexpected SMTP notification: %s", wire)
		}
		if !strings.Contains(wire, "To: \"Morgan Administrator\" <notify-admin@example.test>\r\n") {
			t.Fatal("notification To must name the administrator recipient, not the registered user", wire)
		}
	}
	deliver("Full Name <" + invitedEmail + "> has registered an account using the invitation link sent on " + sentAt.UTC().Format("Jan 2, 2006") + ".")
	seedRegion := func(region, name, state string, elapsed int64, step int, promoted bool) uuid.UUID {
		t.Helper()
		id := uuid.New()
		tx, err := owner.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer tx.Rollback(ctx)
		if _, err = tx.Exec(ctx, `INSERT INTO app.osm_region_catalog(id,provider,payload) VALUES($1,'geofabrik',jsonb_build_object('id',$1::text,'name',$2::text,'buildId',82,'generation',19,'databaseBytes',5583457485::bigint)) ON CONFLICT(id) DO UPDATE SET payload=EXCLUDED.payload`, region, name); err != nil {
			t.Fatal(err)
		}
		if _, err = tx.Exec(ctx, `INSERT INTO app.osm_region_updates(id,administrator_id,region_id,operation) VALUES($1,$2,$3,'download')`, id, administrator, region); err != nil {
			t.Fatal(err)
		}
		if _, err = tx.Exec(ctx, `INSERT INTO app.osm_region_update_steps(update_id,task_order,name,repeated) SELECT $1,n,'step-'||n,false FROM generate_series(1,58)n`, id); err != nil {
			t.Fatal(err)
		}
		if _, err = tx.Exec(ctx, `UPDATE app.osm_region_updates SET state=$2,generation_id=82,promoted=$3,current_order=$4,started_at=clock_timestamp()-interval '1 day',finished_at=clock_timestamp(),error_summary=CASE WHEN $2='failed' THEN 'Application database heartbeat failed: connection reset by peer' END WHERE id=$1`, id, state, promoted, step); err != nil {
			t.Fatal(err)
		}
		if _, err = tx.Exec(ctx, `UPDATE app.osm_region_updates SET elapsed_total_ms=$2 WHERE id=$1`, id, elapsed); err != nil {
			t.Fatal(err)
		}
		var queued int
		if err = tx.QueryRow(ctx, `SELECT count(*) FROM app.administrator_notification_outbox WHERE event_key LIKE $1`, "osm:"+id.String()+":%").Scan(&queued); err != nil || queued != 0 {
			t.Fatal("region notification was queued before final transaction completion", err)
		}
		if err = tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
		return id
	}
	ready := seedRegion("geofabrik:norcal", "Northern California", "succeeded", (19*3600+31*60+35)*1000, 58, true)
	deliver("The region has been promoted to generation 19, and is using 5.2 GiB of database storage.")
	seedRegion("geofabrik:taiwan", "Taiwan", "failed", (3600+10*60+22)*1000, 20, false)
	deliver("Processing of Taiwan (geofabrik:taiwan) region has failed at step 20 of 58 after 1h 10m 22s.")
	if _, err = owner.Exec(ctx, `UPDATE app.osm_region_updates SET state='succeeded' WHERE id=$1`, ready); err != nil {
		t.Fatal(err)
	}
	if err = owner.QueryRow(ctx, `SELECT count(*) FROM app.administrator_notification_outbox WHERE state='sent'`).Scan(&count); err != nil || count != 3 {
		t.Fatal("delivery not recorded or terminal update duplicated notification", count, err)
	}
	save(false, false)
	seedRegion("geofabrik:disabled-notification", "No notification", "failed", 1000, 1, false)
	if err = owner.QueryRow(ctx, `SELECT count(*) FROM app.administrator_notification_outbox`).Scan(&count); err != nil || count != 3 {
		t.Fatal("disabled setting queued an email", count, err)
	}
	save(false, true)
	seedRegion("geofabrik:retry-notification", "Retry fixture", "failed", 2000, 2, false)
	worked, err := apiapp.DeliverAdministratorNotification(ctx, db, apicore.UnavailableMailSender{}, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil || !worked {
		t.Fatal("SMTP failure was not retained for retry", err)
	}
	var pending int
	if err = owner.QueryRow(ctx, `SELECT count(*) FROM app.administrator_notification_outbox WHERE state='pending' AND attempts=1 AND failure_category='interrupted' AND available_at>clock_timestamp()`).Scan(&pending); err != nil || pending != 1 {
		t.Fatal("SMTP failure lost its bounded durable retry", pending, err)
	}
	if _, err = owner.Exec(ctx, `UPDATE app.administrator_notification_outbox SET available_at=clock_timestamp()-interval '1 second' WHERE state='pending'`); err != nil {
		t.Fatal(err)
	}
	deliver("Processing of Retry fixture (geofabrik:retry-notification) region has failed at step 2 of 58 after 2s.")
	save(false, false)
	if _, err = db.Exec(ctx, `SELECT * FROM app.administrator_notification_outbox`); err == nil {
		t.Fatal("API can read raw notification payloads")
	}
}
