package accounts_test

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	apiapp "github.com/erhhung/workouts-explorer/api"
	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestAccountLifecycleIntegration(t *testing.T) {
	databaseURL := os.Getenv("API_DATABASE_URL")
	migrationURL := os.Getenv("MIGRATION_DATABASE_URL")
	if databaseURL == "" || migrationURL == "" {
		t.Skip("API_DATABASE_URL and MIGRATION_DATABASE_URL are required")
	}
	db, err := pgxpool.New(context.Background(), databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	adminDB, err := pgxpool.New(context.Background(), migrationURL)
	if err != nil {
		t.Fatal(err)
	}
	defer adminDB.Close()
	sender := &apitestutil.RecordingSender{}
	server := apitestutil.IntegrationServer(t, db, sender)
	suffix := strings.ToLower(strings.ReplaceAll(uuid.NewString(), "-", ""))[:10]
	adminUsername, adminEmail := "admin", "admin"+suffix+"@example.test"
	passwordFile := t.TempDir() + "/password"
	if err := os.WriteFile(passwordFile, []byte("administrator password"), 0o600); err != nil {
		t.Fatal(err)
	}
	bootstrap := apiapp.BootstrapAdminOptions{Username: adminUsername, Email: adminEmail, PasswordFile: passwordFile, PasswordMin: 12}
	if err := apiapp.BootstrapAdmin(context.Background(), adminDB, bootstrap); err != nil {
		t.Fatal(err)
	}
	if err := apiapp.BootstrapAdmin(context.Background(), adminDB, bootstrap); err != nil {
		t.Fatalf("idempotent bootstrap: %v", err)
	}
	mismatch := bootstrap
	mismatch.Email = "mismatch" + suffix + "@example.test"
	if err := apiapp.BootstrapAdmin(context.Background(), adminDB, mismatch); err != nil {
		t.Fatal("ordinary bootstrap compared existing recovery email", err)
	}
	if err := os.WriteFile(passwordFile, []byte("rotated administrator password"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := apiapp.BootstrapAdmin(context.Background(), adminDB, bootstrap); err != nil {
		t.Fatal("ordinary bootstrap compared an outdated Secret password", err)
	}
	rotated := bootstrap
	rotated.RotateExistingPassword = true
	if err := apiapp.BootstrapAdmin(context.Background(), adminDB, rotated); err != nil {
		t.Fatalf("rotate bootstrap password: %v", err)
	}
	if err := apiapp.BootstrapAdmin(context.Background(), adminDB, bootstrap); err != nil {
		t.Fatalf("verify rotated bootstrap password: %v", err)
	}
	var adminID uuid.UUID
	if err := db.QueryRow(context.Background(), `SELECT id FROM app.authentication_principals WHERE canonical_email=$1`, adminEmail).Scan(&adminID); err != nil {
		t.Fatal(err)
	}
	adminToken := apitestutil.InsertTestSession(t, db, adminID, "bearer", "")
	if _, err := adminDB.Exec(context.Background(), `INSERT INTO app.administrator_preferences(principal_id,timezone,clock_format,date_format) VALUES($1,'America/Los_Angeles','24h','dd/mm/yyyy') ON CONFLICT(principal_id) DO UPDATE SET timezone=EXCLUDED.timezone,clock_format=EXCLUDED.clock_format,date_format=EXCLUDED.date_format`, adminID); err != nil {
		t.Fatal(err)
	}

	email := "owner" + suffix + "@example.test"
	response := apitestutil.CallEndpoint(http.MethodPost, "/api/admin/invitations", `{"email":"`+email+`"}`, adminToken, "")
	server.CreateInvitation(response.Recorder, response.Request, generated.CreateInvitationParams{})
	if response.Recorder.Code != http.StatusCreated {
		t.Fatalf("invitation: %d %s", response.Recorder.Code, response.Recorder.Body.String())
	}
	invitationToken := apitestutil.MessageToken(t, sender.Last())
	invitationVerifier, _ := apicore.TokenVerifier(invitationToken)
	var invitationExpiry time.Time
	if err := adminDB.QueryRow(context.Background(), `SELECT expires_at FROM app.invitation_tokens WHERE verifier=$1`, invitationVerifier).Scan(&invitationExpiry); err != nil {
		t.Fatal(err)
	}
	inviterZone, _ := time.LoadLocation("America/Los_Angeles")
	if body := sender.Last(); len(strings.Split(body, "\n\n")) != 3 || !strings.HasSuffix(body, "Note that this link will expire at "+invitationExpiry.In(inviterZone).Format("2 Jan 2006, 15:04 MST")+".") {
		t.Fatalf("invitation did not use inviter preferences and recorded expiry: %q", body)
	}
	if recipient := sender.RecipientSnapshot()[0]; recipient.Address != email || recipient.Name != "" {
		t.Fatal("invitation without a known name must retain the bare recipient address", recipient)
	}

	registrationBody := `{"token":"` + invitationToken + `","username":"owner` + suffix + `","fullName":"Owner Name","password":"registration password","passwordConfirmation":"registration password"}`
	registrations := make([]apitestutil.EndpointCall, 2)
	var registrationWait sync.WaitGroup
	for index := range registrations {
		registrations[index] = apitestutil.CallEndpoint(http.MethodPost, "/api/registrations", registrationBody, "", "")
		registrationWait.Add(1)
		go func(call apitestutil.EndpointCall) {
			defer registrationWait.Done()
			server.CreateRegistration(call.Recorder, call.Request)
		}(registrations[index])
	}
	registrationWait.Wait()
	created := 0
	for _, registration := range registrations {
		if registration.Recorder.Code == http.StatusCreated {
			created++
		}
		if registration.Recorder.Code != http.StatusCreated && registration.Recorder.Code != http.StatusBadRequest {
			t.Fatalf("concurrent registration: %d %s", registration.Recorder.Code, registration.Recorder.Body.String())
		}
	}
	if created != 1 {
		t.Fatalf("concurrent registration successes=%d", created)
	}
	replay := apitestutil.CallEndpoint(http.MethodPost, "/api/registrations", registrationBody, "", "")
	server.CreateRegistration(replay.Recorder, replay.Request)
	if replay.Recorder.Code != http.StatusBadRequest {
		t.Fatalf("registration replay: %d %s", replay.Recorder.Code, replay.Recorder.Body.String())
	}
	expiredEmail := "expired" + suffix + "@example.test"
	expiredInvite := apitestutil.CallEndpoint(http.MethodPost, "/api/admin/invitations", `{"email":"`+expiredEmail+`"}`, adminToken, "")
	server.CreateInvitation(expiredInvite.Recorder, expiredInvite.Request, generated.CreateInvitationParams{})
	if expiredInvite.Recorder.Code != http.StatusCreated {
		t.Fatalf("expiry fixture invitation: %d %s", expiredInvite.Recorder.Code, expiredInvite.Recorder.Body.String())
	}
	expiredToken := apitestutil.MessageToken(t, sender.Last())
	expiredVerifier, _ := apicore.TokenVerifier(expiredToken)
	if _, err := adminDB.Exec(context.Background(), `UPDATE app.invitation_tokens SET issued_at=issued_at-interval '8 days',expires_at=expires_at-interval '8 days' WHERE verifier=$1`, expiredVerifier); err != nil {
		t.Fatal(err)
	}
	expiredResponse := httptest.NewRecorder()
	server.GetInvitation(expiredResponse, httptest.NewRequest(http.MethodGet, "/api/invitations/"+expiredToken, nil), expiredToken)
	if expiredResponse.Code != http.StatusNotFound {
		t.Fatalf("expired invitation: %d", expiredResponse.Code)
	}

	var userID uuid.UUID
	if err := db.QueryRow(context.Background(), `SELECT id FROM app.authentication_principals WHERE canonical_email=$1`, email).Scan(&userID); err != nil {
		t.Fatal(err)
	}
	bearerSignin := apitestutil.CallEndpoint(http.MethodPost, "/api/session-tokens", `{"username":"`+email+`","password":"registration password"}`, "", "")
	server.CreateSessionToken(bearerSignin.Recorder, bearerSignin.Request)
	if bearerSignin.Recorder.Code != http.StatusCreated {
		t.Fatalf("bearer sign-in: %d %s", bearerSignin.Recorder.Code, bearerSignin.Recorder.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodPost, "/api/session-tokens", bearerSignin.Recorder)
	var bearerSession generated.TokenSession
	if err := json.Unmarshal(bearerSignin.Recorder.Body.Bytes(), &bearerSession); err != nil {
		t.Fatal(err)
	}
	userToken := bearerSession.AccessToken
	initialPreferences := apitestutil.GetPreferences(t, server, userToken)
	if initialPreferences.DateFormat != "mm/dd/yyyy" {
		t.Fatalf("unexpected date-ordering default: %s", initialPreferences.DateFormat)
	}
	if initialPreferences.CustomDateRangeLimit != 5 || len(initialPreferences.RecentCustomDateRanges) != 0 {
		t.Fatalf("custom date range defaults: %+v", initialPreferences)
	}
	if initialPreferences.Initialized || initialPreferences.CoverageDiagnosticsEnabled || initialPreferences.Theme != "dark" || initialPreferences.Units != "imperial" || initialPreferences.Timezone != "UTC" ||
		initialPreferences.FirstWeekday != "monday" || initialPreferences.ClockFormat != "12h" ||
		len(initialPreferences.WorkoutColumns) != 4 || initialPreferences.WorkoutColumns[0] != "date" || initialPreferences.WorkoutColumns[1] != "type" ||
		initialPreferences.WorkoutColumns[2] != "duration" || initialPreferences.WorkoutColumns[3] != "distance" {
		t.Fatalf("new account preferences are not uninitialized defaults: %+v", initialPreferences)
	}
	initializeOnly := true
	initialize := apitestutil.CallEndpoint(http.MethodPatch, "/api/me/preferences?initializeOnly=true", `{"theme":"dark","units":"imperial","timezone":"America/Denver","firstWeekday":"monday","clockFormat":"12h","workoutColumns":["date","type","duration","distance","calories"]}`, userToken, "")
	server.UpdateMyPreferences(initialize.Recorder, initialize.Request, generated.UpdateMyPreferencesParams{InitializeOnly: &initializeOnly})
	if initialize.Recorder.Code != http.StatusOK {
		t.Fatalf("preference initialization: %d %s", initialize.Recorder.Code, initialize.Recorder.Body.String())
	}
	initializedPreferences := apitestutil.GetPreferences(t, server, userToken)
	if !initializedPreferences.Initialized || initializedPreferences.Timezone != "America/Denver" || !initializedPreferences.DateRange.IsSpecified() || !initializedPreferences.DateRange.IsNull() {
		t.Fatalf("preference initialization was not persisted: %+v", initializedPreferences)
	}
	emptyColumns := apitestutil.CallEndpoint(http.MethodPatch, "/api/me/preferences", `{"workoutColumns":[]}`, userToken, "")
	server.UpdateMyPreferences(emptyColumns.Recorder, emptyColumns.Request, generated.UpdateMyPreferencesParams{})
	if emptyColumns.Recorder.Code != http.StatusOK || !strings.Contains(emptyColumns.Recorder.Body.String(), `"workoutColumns":[]`) {
		t.Fatal("empty workout-column PATCH was not serialized as an array")
	}
	readEmpty := apitestutil.CallEndpoint(http.MethodGet, "/api/me/preferences", "", userToken, "")
	server.GetMyPreferences(readEmpty.Recorder, readEmpty.Request)
	if readEmpty.Recorder.Code != http.StatusOK || !strings.Contains(readEmpty.Recorder.Body.String(), `"workoutColumns":[]`) {
		t.Fatal("empty stored workout columns were serialized as null")
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodGet, "/api/me/preferences", readEmpty.Recorder)
	restoreColumns := apitestutil.CallEndpoint(http.MethodPatch, "/api/me/preferences", `{"workoutColumns":["date","type","duration","distance","calories"]}`, userToken, "")
	server.UpdateMyPreferences(restoreColumns.Recorder, restoreColumns.Request, generated.UpdateMyPreferencesParams{})
	if restoreColumns.Recorder.Code != http.StatusOK {
		t.Fatal("restoring fixture column selection failed")
	}
	diagnosticsSet := apitestutil.CallEndpoint(http.MethodPatch, "/api/me/preferences", `{"coverageDiagnosticsEnabled":true}`, userToken, "")
	server.UpdateMyPreferences(diagnosticsSet.Recorder, diagnosticsSet.Request, generated.UpdateMyPreferencesParams{})
	if diagnosticsSet.Recorder.Code != http.StatusOK || !apitestutil.GetPreferences(t, server, userToken).CoverageDiagnosticsEnabled {
		t.Fatalf("coverage diagnostics preference was not persisted: %s", diagnosticsSet.Recorder.Body.String())
	}
	for _, choice := range []string{"true", "false"} {
		update := apitestutil.CallEndpoint(http.MethodPatch, "/api/me/preferences", `{"preferEnglishMapLabels":`+choice+`}`, userToken, "")
		server.UpdateMyPreferences(update.Recorder, update.Request, generated.UpdateMyPreferencesParams{})
		if update.Recorder.Code != http.StatusOK || apitestutil.GetPreferences(t, server, userToken).PreferEnglishMapLabels != (choice == "true") {
			t.Fatal("map label preference did not round-trip", update.Recorder.Body.String())
		}
	}
	secondInitialize := apitestutil.CallEndpoint(http.MethodPatch, "/api/me/preferences?initializeOnly=true", `{"timezone":"America/Los_Angeles"}`, userToken, "")
	server.UpdateMyPreferences(secondInitialize.Recorder, secondInitialize.Request, generated.UpdateMyPreferencesParams{InitializeOnly: &initializeOnly})
	if secondInitialize.Recorder.Code != http.StatusOK || !strings.Contains(secondInitialize.Recorder.Body.String(), `"timezone":"America/Denver"`) {
		t.Fatalf("preference initialization was overwritten: %d %s", secondInitialize.Recorder.Code, secondInitialize.Recorder.Body.String())
	}
	for _, order := range []string{"dd/mm/yyyy", "yyyy/mm/dd", "mm/dd/yyyy"} {
		change := apitestutil.CallEndpoint(http.MethodPatch, "/api/me/preferences", `{"dateFormat":"`+order+`"}`, userToken, "")
		server.UpdateMyPreferences(change.Recorder, change.Request, generated.UpdateMyPreferencesParams{})
		if change.Recorder.Code != http.StatusOK || string(apitestutil.GetPreferences(t, server, userToken).DateFormat) != order {
			t.Fatalf("date format not persisted: %d %s", change.Recorder.Code, change.Recorder.Body.String())
		}
	}
	badOrder := apitestutil.CallEndpoint(http.MethodPatch, "/api/me/preferences", `{"dateFormat":"fr-FR"}`, userToken, "")
	server.UpdateMyPreferences(badOrder.Recorder, badOrder.Request, generated.UpdateMyPreferencesParams{})
	if badOrder.Recorder.Code != http.StatusBadRequest || apitestutil.GetPreferences(t, server, userToken).DateFormat != "mm/dd/yyyy" {
		t.Fatalf("unsupported date ordering changed preferences: %d %s", badOrder.Recorder.Code, badOrder.Recorder.Body.String())
	}
	adminMe := apitestutil.CallEndpoint(http.MethodGet, "/api/me", "", adminToken, "")
	server.GetMe(adminMe.Recorder, adminMe.Request)
	if adminMe.Recorder.Code != http.StatusForbidden {
		t.Fatalf("administrator account access: %d", adminMe.Recorder.Code)
	}
	userInvitation := apitestutil.CallEndpoint(http.MethodPost, "/api/admin/invitations", `{"email":"other`+suffix+`@example.test"}`, userToken, "")
	server.CreateInvitation(userInvitation.Recorder, userInvitation.Request, generated.CreateInvitationParams{})
	if userInvitation.Recorder.Code != http.StatusForbidden {
		t.Fatalf("user admin access: %d", userInvitation.Recorder.Code)
	}

	browserSignin := apitestutil.CallEndpoint(http.MethodPost, "/api/session", `{"username":"owner`+suffix+`","password":"registration password"}`, "", "")
	server.CreateBrowserSession(browserSignin.Recorder, browserSignin.Request)
	if browserSignin.Recorder.Code != http.StatusCreated {
		t.Fatalf("browser sign-in: %d %s", browserSignin.Recorder.Code, browserSignin.Recorder.Body.String())
	}
	apitestutil.ValidateRecordedResponse(t, http.MethodPost, "/api/session", browserSignin.Recorder)
	var browserSession generated.BrowserSession
	if err := json.Unmarshal(browserSignin.Recorder.Body.Bytes(), &browserSession); err != nil {
		t.Fatal(err)
	}
	cookies := browserSignin.Recorder.Result().Cookies()
	if len(cookies) != 1 || cookies[0].Name != apicore.SessionCookieName || !cookies[0].HttpOnly || !cookies[0].Secure || cookies[0].SameSite != http.SameSiteLaxMode {
		t.Fatal("browser sign-in cookie attributes are invalid")
	}
	cookieToken := cookies[0].Value
	missingCSRF := apitestutil.CallCookieEndpoint(http.MethodPatch, "/api/me", `{"fullName":"Changed Name"}`, cookieToken)
	server.UpdateMe(missingCSRF.Recorder, missingCSRF.Request, generated.UpdateMeParams{})
	if missingCSRF.Recorder.Code != http.StatusForbidden {
		t.Fatalf("missing CSRF: %d", missingCSRF.Recorder.Code)
	}
	csrf := generated.CSRFToken(browserSession.CsrfToken)
	withCSRF := apitestutil.CallCookieEndpoint(http.MethodPatch, "/api/me", `{"fullName":"Changed Name"}`, cookieToken)
	server.UpdateMe(withCSRF.Recorder, withCSRF.Request, generated.UpdateMeParams{XCSRFToken: &csrf})
	if withCSRF.Recorder.Code != http.StatusOK {
		t.Fatalf("valid CSRF: %d %s", withCSRF.Recorder.Code, withCSRF.Recorder.Body.String())
	}
	invalidCSRF := generated.CSRFToken("malformed")
	mixed := apitestutil.CallCookieEndpoint(http.MethodPatch, "/api/me", `{"fullName":"Bearer Precedence"}`, cookieToken)
	mixed.Request.Header.Set("Authorization", "Bearer "+userToken)
	server.UpdateMe(mixed.Recorder, mixed.Request, generated.UpdateMeParams{XCSRFToken: &invalidCSRF})
	if mixed.Recorder.Code != http.StatusOK {
		t.Fatalf("bearer precedence status=%d", mixed.Recorder.Code)
	}
	invalidBearer := apitestutil.CallCookieEndpoint(http.MethodPatch, "/api/me", `{"fullName":"Must Not Change"}`, cookieToken)
	invalidBearer.Request.Header.Set("Authorization", "Bearer malformed")
	server.UpdateMe(invalidBearer.Recorder, invalidBearer.Request, generated.UpdateMeParams{XCSRFToken: &csrf})
	if invalidBearer.Recorder.Code != http.StatusUnauthorized {
		t.Fatalf("invalid bearer fallback status=%d", invalidBearer.Recorder.Code)
	}
	handlerContext, cancelHandler := context.WithCancel(context.Background())
	defer cancelHandler()
	handler, err := apiapp.NewHandlerContext(handlerContext, server.Config, db, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	contractCookie := apitestutil.CallCookieEndpoint(http.MethodPatch, "/api/me", `{"fullName":"Contract Cookie"}`, cookieToken)
	contractCookie.Request.Header.Set("Content-Type", "application/json")
	contractCookie.Request.Header.Set("X-CSRF-Token", "malformed")
	handler.ServeHTTP(contractCookie.Recorder, contractCookie.Request)
	if contractCookie.Recorder.Code != http.StatusForbidden {
		t.Fatalf("contract cookie malformed CSRF status=%d", contractCookie.Recorder.Code)
	}
	contractBearer := apitestutil.CallEndpoint(http.MethodPatch, "/api/me", `{"fullName":"Contract Bearer"}`, userToken, "malformed")
	handler.ServeHTTP(contractBearer.Recorder, contractBearer.Request)
	if contractBearer.Recorder.Code != http.StatusOK {
		t.Fatalf("contract bearer malformed CSRF status=%d body=%s", contractBearer.Recorder.Code, contractBearer.Recorder.Body.String())
	}

	columnsSet := apitestutil.CallEndpoint(http.MethodPatch, "/api/me/preferences", `{"workoutColumns":["date","heart-rate","elevation-gain"]}`, userToken, "")
	server.UpdateMyPreferences(columnsSet.Recorder, columnsSet.Request, generated.UpdateMyPreferencesParams{})
	if columnsSet.Recorder.Code != http.StatusOK {
		t.Fatalf("canonical workout columns: %d %s", columnsSet.Recorder.Code, columnsSet.Recorder.Body.String())
	}
	dateRangeSet := apitestutil.CallEndpoint(http.MethodPatch, "/api/me/preferences", `{"dateRange":"last-30-days"}`, userToken, "")
	server.UpdateMyPreferences(dateRangeSet.Recorder, dateRangeSet.Request, generated.UpdateMyPreferencesParams{})
	if dateRangeSet.Recorder.Code != http.StatusOK || !strings.Contains(dateRangeSet.Recorder.Body.String(), `"dateRange":"last-30-days"`) {
		t.Fatalf("date-range set: %d %s", dateRangeSet.Recorder.Code, dateRangeSet.Recorder.Body.String())
	}
	if !strings.Contains(dateRangeSet.Recorder.Body.String(), `"workoutColumns":["date","heart-rate","elevation-gain"]`) {
		t.Fatal("date-range patch changed canonical saved workout columns")
	}
	dateRangeClear := apitestutil.CallEndpoint(http.MethodPatch, "/api/me/preferences", `{"dateRange":null}`, userToken, "")
	server.UpdateMyPreferences(dateRangeClear.Recorder, dateRangeClear.Request, generated.UpdateMyPreferencesParams{})
	if dateRangeClear.Recorder.Code != http.StatusOK || !strings.Contains(dateRangeClear.Recorder.Body.String(), `"dateRange":null`) {
		t.Fatalf("date-range clear: %d %s", dateRangeClear.Recorder.Code, dateRangeClear.Recorder.Body.String())
	}
	dateRangeExplicit := apitestutil.CallEndpoint(http.MethodPatch, "/api/me/preferences", `{"dateRange":"2024-02-29/2024-03-03"}`, userToken, "")
	server.UpdateMyPreferences(dateRangeExplicit.Recorder, dateRangeExplicit.Request, generated.UpdateMyPreferencesParams{})
	if dateRangeExplicit.Recorder.Code != http.StatusOK || !strings.Contains(dateRangeExplicit.Recorder.Body.String(), `"dateRange":"2024-02-29/2024-03-03"`) {
		t.Fatalf("explicit date-range set: %d %s", dateRangeExplicit.Recorder.Code, dateRangeExplicit.Recorder.Body.String())
	}
	for _, dateRange := range []string{"2022-01-01/2026-11-01", "2026-01-01/2026-01-31", "2024-02-29/2024-03-03"} {
		request := apitestutil.CallEndpoint(http.MethodPatch, "/api/me/preferences", `{"dateRange":"`+dateRange+`"}`, userToken, "")
		server.UpdateMyPreferences(request.Recorder, request.Request, generated.UpdateMyPreferencesParams{})
		if request.Recorder.Code != http.StatusOK {
			t.Fatalf("custom range history patch: %d %s", request.Recorder.Code, request.Recorder.Body.String())
		}
		apitestutil.ValidateRecordedResponse(t, http.MethodPatch, "/api/me/preferences", request.Recorder)
	}
	recent := apitestutil.GetPreferences(t, server, userToken)
	if strings.Join(recent.RecentCustomDateRanges, ",") != "2024-02-29/2024-03-03,2026-01-01/2026-01-31,2022-01-01/2026-11-01" {
		t.Fatalf("persistent MRU order/uniqueness: %v", recent.RecentCustomDateRanges)
	}
	shrink := apitestutil.CallEndpoint(http.MethodPatch, "/api/me/preferences", `{"customDateRangeLimit":1}`, userToken, "")
	server.UpdateMyPreferences(shrink.Recorder, shrink.Request, generated.UpdateMyPreferencesParams{})
	recent = apitestutil.GetPreferences(t, server, userToken)
	if shrink.Recorder.Code != http.StatusOK || recent.CustomDateRangeLimit != 1 || len(recent.RecentCustomDateRanges) != 1 || recent.RecentCustomDateRanges[0] != "2024-02-29/2024-03-03" {
		t.Fatalf("persistent history limit: %d %+v", shrink.Recorder.Code, recent)
	}
	for _, limit := range []string{"0", "6", "1.5", "null"} {
		invalid := apitestutil.CallEndpoint(http.MethodPatch, "/api/me/preferences", `{"customDateRangeLimit":`+limit+`}`, userToken, "")
		handler.ServeHTTP(invalid.Recorder, invalid.Request)
		if invalid.Recorder.Code != http.StatusBadRequest {
			t.Fatalf("invalid history limit %s: %d", limit, invalid.Recorder.Code)
		}
	}
	for _, invalidRange := range []string{"last30Days", "2023-02-29/2023-03-01", "2026-03-02/2026-03-01"} {
		invalid := apitestutil.CallEndpoint(http.MethodPatch, "/api/me/preferences", `{"dateRange":"`+invalidRange+`"}`, userToken, "")
		server.UpdateMyPreferences(invalid.Recorder, invalid.Request, generated.UpdateMyPreferencesParams{})
		if invalid.Recorder.Code != http.StatusBadRequest {
			t.Fatalf("invalid date range %q: %d %s", invalidRange, invalid.Recorder.Code, invalid.Recorder.Body.String())
		}
	}
	var userAccountID uuid.UUID
	if err := db.QueryRow(context.Background(), `SELECT account_id FROM app.users u JOIN app.authentication_principals p ON p.id=u.principal_id WHERE p.canonical_email=$1`, email).Scan(&userAccountID); err != nil {
		t.Fatal(err)
	}
	grow := apitestutil.CallEndpoint(http.MethodPatch, "/api/me/preferences", `{"customDateRangeLimit":3}`, userToken, "")
	server.UpdateMyPreferences(grow.Recorder, grow.Request, generated.UpdateMyPreferencesParams{})
	if grow.Recorder.Code != http.StatusOK {
		t.Fatalf("history limit grow: %d", grow.Recorder.Code)
	}
	historyPatches := apitestutil.ConcurrentPreferencePatches(t, server, adminDB, userAccountID, userToken,
		`{"dateRange":"2022-01-01/2026-11-01"}`, `{"dateRange":"2026-01-01/2026-01-31"}`)
	for _, response := range historyPatches {
		if response.Recorder.Code != http.StatusOK {
			t.Fatalf("concurrent custom range: %d %s", response.Recorder.Code, response.Recorder.Body.String())
		}
	}
	if ranges := apitestutil.GetPreferences(t, server, userToken).RecentCustomDateRanges; strings.Join(ranges, ",") != "2026-01-01/2026-01-31,2022-01-01/2026-11-01,2024-02-29/2024-03-03" {
		t.Fatalf("concurrent custom ranges lost history or lock order: %v", ranges)
	}
	disjoint := apitestutil.ConcurrentPreferencePatches(t, server, adminDB, userAccountID, userToken,
		`{"dateRange":"last-7-days"}`,
		`{"theme":"light","workoutColumns":["date","duration"]}`,
	)
	for index, response := range disjoint {
		if response.Recorder.Code != http.StatusOK {
			t.Fatalf("concurrent disjoint preference patch %d: %d %s", index, response.Recorder.Code, response.Recorder.Body.String())
		}
	}
	preferences := apitestutil.GetPreferences(t, server, userToken)
	if preferences.DateRange.MustGet() != "last-7-days" || preferences.Theme != "light" || len(preferences.WorkoutColumns) != 2 || preferences.WorkoutColumns[0] != "date" || preferences.WorkoutColumns[1] != "duration" {
		t.Fatalf("concurrent disjoint preference patches did not compose: %+v", preferences)
	}
	sameField := apitestutil.ConcurrentPreferencePatches(t, server, adminDB, userAccountID, userToken,
		`{"theme":"dark"}`,
		`{"theme":"light"}`,
	)
	for index, response := range sameField {
		if response.Recorder.Code != http.StatusOK {
			t.Fatalf("concurrent same-field preference patch %d: %d %s", index, response.Recorder.Code, response.Recorder.Body.String())
		}
	}
	preferences = apitestutil.GetPreferences(t, server, userToken)
	if preferences.Theme != "light" {
		t.Fatalf("concurrent same-field preference patches did not preserve lock order: theme=%s", preferences.Theme)
	}
	corruptPreferences := apitestutil.IntegrationAccountTransaction(t, adminDB, userAccountID)
	defer corruptPreferences.Rollback(context.Background())
	if _, err := corruptPreferences.Exec(context.Background(), `UPDATE app.preferences SET date_range='legacy-range' WHERE account_id=$1`, userAccountID); err != nil {
		t.Fatal(err)
	}
	if err := corruptPreferences.Commit(context.Background()); err != nil {
		t.Fatal(err)
	}
	invalidRead := apitestutil.CallEndpoint(http.MethodGet, "/api/me/preferences", "", userToken, "")
	server.GetMyPreferences(invalidRead.Recorder, invalidRead.Request)
	if invalidRead.Recorder.Code != http.StatusServiceUnavailable {
		t.Fatalf("invalid stored date range read: %d %s", invalidRead.Recorder.Code, invalidRead.Recorder.Body.String())
	}
	repairPreferences := apitestutil.IntegrationAccountTransaction(t, adminDB, userAccountID)
	defer repairPreferences.Rollback(context.Background())
	if _, err := repairPreferences.Exec(context.Background(), `UPDATE app.preferences SET date_range=NULL WHERE account_id=$1`, userAccountID); err != nil {
		t.Fatal(err)
	}
	if err := repairPreferences.Commit(context.Background()); err != nil {
		t.Fatal(err)
	}

	emailPreferences := apitestutil.IntegrationAccountTransaction(t, adminDB, userAccountID)
	if _, err := emailPreferences.Exec(context.Background(), `UPDATE app.preferences SET timezone='Asia/Tokyo',clock_format='12h',date_format='yyyy/mm/dd' WHERE account_id=$1`, userAccountID); err != nil {
		t.Fatal(err)
	}
	if err := emailPreferences.Commit(context.Background()); err != nil {
		t.Fatal(err)
	}
	adminRecovery := apitestutil.CallEndpoint(http.MethodPost, "/api/password-reset-requests", `{"username":"admin"}`, "", "")
	beforeAdminMail := sender.Count()
	server.CreatePasswordResetRequest(adminRecovery.Recorder, adminRecovery.Request)
	if adminRecovery.Recorder.Code != http.StatusAccepted {
		t.Fatal("administrator recovery failed")
	}
	for deadline := time.Now().Add(2 * time.Second); sender.Count() == beforeAdminMail && time.Now().Before(deadline); {
		time.Sleep(time.Millisecond)
	}
	if sender.Count() == beforeAdminMail {
		t.Fatal("administrator recovery email was not delivered")
	}
	adminResetToken := apitestutil.MessageToken(t, sender.Last())
	adminResetVerifier, _ := apicore.TokenVerifier(adminResetToken)
	var adminResetExpiry time.Time
	if err := adminDB.QueryRow(context.Background(), `SELECT expires_at FROM app.password_resets WHERE verifier=$1`, adminResetVerifier).Scan(&adminResetExpiry); err != nil {
		t.Fatal(err)
	}
	if !strings.HasSuffix(sender.Last(), "Note that this link will expire at "+adminResetExpiry.In(inviterZone).Format("2 Jan 2006, 15:04 MST")+".") {
		t.Fatal("administrator reset did not use administrator preferences")
	}
	beforeMissing := sender.Count()
	missingRecovery := apitestutil.CallEndpoint(http.MethodPost, "/api/password-reset-requests", `{"username":"missing`+suffix+`@example.test"}`, "", "")
	server.CreatePasswordResetRequest(missingRecovery.Recorder, missingRecovery.Request)
	if missingRecovery.Recorder.Code != http.StatusAccepted || sender.Count() != beforeMissing {
		t.Fatalf("missing recovery status=%d deliveries=%d", missingRecovery.Recorder.Code, sender.Count()-beforeMissing)
	}
	recoveries := []apitestutil.EndpointCall{apitestutil.CallEndpoint(http.MethodPost, "/api/password-reset-requests", `{"username":"`+email+`"}`, "", ""), apitestutil.CallEndpoint(http.MethodPost, "/api/password-reset-requests", `{"username":"`+email+`"}`, "", "")}
	var recoveryWait sync.WaitGroup
	for _, recovery := range recoveries {
		recoveryWait.Add(1)
		go func(call apitestutil.EndpointCall) {
			defer recoveryWait.Done()
			server.CreatePasswordResetRequest(call.Recorder, call.Request)
		}(recovery)
	}
	recoveryWait.Wait()
	for _, recovery := range recoveries {
		if recovery.Recorder.Code != http.StatusAccepted {
			t.Fatalf("concurrent recovery: %d %s", recovery.Recorder.Code, recovery.Recorder.Body.String())
		}
	}
	deadline := time.Now().Add(2 * time.Second)
	for sender.Count() < beforeMissing+2 && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	messages := sender.Snapshot()
	if len(messages) < beforeMissing+2 {
		t.Fatal("concurrent recovery delivery did not complete")
	}
	var recoveryName string
	if err := adminDB.QueryRow(context.Background(), `SELECT full_name FROM app.authentication_principals WHERE canonical_email=$1`, email).Scan(&recoveryName); err != nil {
		t.Fatal(err)
	}
	for _, recipient := range sender.RecipientSnapshot()[beforeMissing : beforeMissing+2] {
		if recipient.Address != email || recipient.Name != recoveryName {
			t.Fatal("recovery recipient profile name missing", recipient, recoveryName)
		}
	}
	resetToken := ""
	for _, message := range messages[beforeMissing:] {
		candidate := apitestutil.MessageToken(t, message)
		candidateVerifier, _ := apicore.TokenVerifier(candidate)
		var resetExpiry time.Time
		if err := adminDB.QueryRow(context.Background(), `SELECT expires_at FROM app.password_resets WHERE verifier=$1`, candidateVerifier).Scan(&resetExpiry); err != nil {
			t.Fatal(err)
		}
		recipientZone, _ := time.LoadLocation("Asia/Tokyo")
		if len(strings.Split(message, "\n\n")) != 3 || !strings.HasSuffix(message, "Note that this link will expire at "+resetExpiry.In(recipientZone).Format("2006 Jan 2, 3:04 PM MST")+".") {
			t.Fatalf("reset did not use recipient preferences and recorded expiry: %q", message)
		}
		var live bool
		if err := db.QueryRow(context.Background(), `SELECT revoked_at IS NULL AND used_at IS NULL FROM app.password_resets WHERE verifier=$1`, candidateVerifier).Scan(&live); err != nil {
			t.Fatal(err)
		}
		if live {
			resetToken = candidate
		}
	}
	if resetToken == "" {
		t.Fatal("concurrent recovery left no live reset")
	}
	t.Run("reset email preferences remain verifier scoped and restore RLS context", func(t *testing.T) {
		tx, err := db.Begin(context.Background())
		if err != nil {
			t.Fatal(err)
		}
		defer tx.Rollback(context.Background())
		originalAccount := uuid.NewString()
		if _, err := tx.Exec(context.Background(), `SELECT set_config('app.account_id',$1,true)`, originalAccount); err != nil {
			t.Fatal(err)
		}
		verifier, _ := apicore.TokenVerifier(resetToken)
		var expires time.Time
		var zone, clock, date string
		if err := tx.QueryRow(context.Background(), `SELECT * FROM app.read_password_reset_email_preferences($1)`, verifier).Scan(&expires, &zone, &clock, &date); err != nil {
			t.Fatal(err)
		}
		if zone != "Asia/Tokyo" || clock != "12h" || date != "yyyy/mm/dd" {
			t.Fatal("wrong recipient preferences", zone, clock, date)
		}
		var restored string
		var visible, unknown int
		if err := tx.QueryRow(context.Background(), `SELECT current_setting('app.account_id'),(SELECT count(*) FROM app.preferences),(SELECT count(*) FROM app.read_password_reset_email_preferences($1))`, make([]byte, 32)).Scan(&restored, &visible, &unknown); err != nil {
			t.Fatal(err)
		}
		if restored != originalAccount || visible != 0 || unknown != 0 {
			t.Fatal("email metadata leaked tenant context or accepted an unknown verifier", restored, visible, unknown)
		}
		var workerCanRead bool
		if err := tx.QueryRow(context.Background(), `SELECT has_function_privilege('workouts_worker','app.read_password_reset_email_preferences(bytea)','EXECUTE')`).Scan(&workerCanRead); err != nil || workerCanRead {
			t.Fatal("worker can read reset preferences", err)
		}
	})
	reset := apitestutil.CallEndpoint(http.MethodPost, "/api/password-resets", `{"token":"`+resetToken+`","password":"replacement password","passwordConfirmation":"replacement password"}`, "", "")
	server.CreatePasswordReset(reset.Recorder, reset.Request)
	if reset.Recorder.Code != http.StatusOK {
		t.Fatalf("reset: %d %s", reset.Recorder.Code, reset.Recorder.Body.String())
	}
	oldSession := apitestutil.CallEndpoint(http.MethodGet, "/api/me", "", userToken, "")
	server.GetMe(oldSession.Recorder, oldSession.Request)
	if oldSession.Recorder.Code != http.StatusUnauthorized {
		t.Fatalf("old session after reset: %d", oldSession.Recorder.Code)
	}
	replayReset := apitestutil.CallEndpoint(http.MethodPost, "/api/password-resets", `{"token":"`+resetToken+`","password":"another replacement","passwordConfirmation":"another replacement"}`, "", "")
	server.CreatePasswordReset(replayReset.Recorder, replayReset.Request)
	if replayReset.Recorder.Code != http.StatusBadRequest {
		t.Fatalf("reset replay status=%d", replayReset.Recorder.Code)
	}

	beforeExpiry := sender.Count()
	expiryRecovery := apitestutil.CallEndpoint(http.MethodPost, "/api/password-reset-requests", `{"username":"`+email+`"}`, "", "")
	server.CreatePasswordResetRequest(expiryRecovery.Recorder, expiryRecovery.Request)
	if expiryRecovery.Recorder.Code != http.StatusAccepted {
		t.Fatalf("expiry recovery status=%d", expiryRecovery.Recorder.Code)
	}
	deadline = time.Now().Add(2 * time.Second)
	for sender.Count() == beforeExpiry && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	expiredResetToken := apitestutil.MessageToken(t, sender.Last())
	expiredResetVerifier, _ := apicore.TokenVerifier(expiredResetToken)
	if _, err := adminDB.Exec(context.Background(), `UPDATE app.password_resets SET issued_at=issued_at-interval '1 hour',expires_at=expires_at-interval '1 hour' WHERE verifier=$1`, expiredResetVerifier); err != nil {
		t.Fatal(err)
	}
	expiredReset := apitestutil.CallEndpoint(http.MethodPost, "/api/password-resets", `{"token":"`+expiredResetToken+`","password":"expired replacement","passwordConfirmation":"expired replacement"}`, "", "")
	server.CreatePasswordReset(expiredReset.Recorder, expiredReset.Request)
	if expiredReset.Recorder.Code != http.StatusBadRequest {
		t.Fatalf("expired reset status=%d", expiredReset.Recorder.Code)
	}

	throttleSubject := "throttle" + suffix + "@example.test"
	for attempt := 1; attempt <= 4; attempt++ {
		call := apitestutil.CallEndpoint(http.MethodPost, "/api/password-reset-requests", `{"username":"`+throttleSubject+`"}`, "", "")
		server.CreatePasswordResetRequest(call.Recorder, call.Request)
		want := http.StatusAccepted
		if attempt == 4 {
			want = http.StatusTooManyRequests
		}
		if call.Recorder.Code != want || (attempt == 4 && call.Recorder.Header().Get("Retry-After") == "") {
			t.Fatalf("recovery throttle attempt=%d status=%d retry=%q", attempt, call.Recorder.Code, call.Recorder.Header().Get("Retry-After"))
		}
	}
}

func TestRequireSessionCredentialStatesIntegration(t *testing.T) {
	databaseURL, migrationURL := os.Getenv("API_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL")
	if databaseURL == "" || migrationURL == "" {
		t.Skip("API_DATABASE_URL and MIGRATION_DATABASE_URL are required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	db, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	adminDB, err := pgxpool.New(ctx, migrationURL)
	if err != nil {
		t.Fatal(err)
	}
	defer adminDB.Close()
	server := apiapp.NewServer(&apicore.Server{DB: db})
	principalID, accountID := apitestutil.InsertSourceTestUser(t, adminDB)
	for _, kind := range []string{"bearer", "cookie"} {
		for _, state := range []string{"valid", "wrong role", "unknown", "expired", "revoked", "disabled principal", "deleting account", "deleted account", "wrong kind"} {
			t.Run(kind+"/"+state, func(t *testing.T) {
				token := apitestutil.InsertTestSession(t, db, principalID, kind, strings.Repeat("A", 43))
				verifier, _ := apicore.TokenVerifier(token)
				var query string
				var argument any = verifier
				switch state {
				case "unknown":
					token, _, err = apicore.RandomToken()
					if err != nil {
						t.Fatal(err)
					}
				case "expired":
					query = `UPDATE app.sessions SET created_at=transaction_timestamp()-interval '2 hours',expires_at=transaction_timestamp()-interval '1 hour' WHERE credential_verifier=$1`
				case "revoked":
					query = `UPDATE app.sessions SET revoked_at=transaction_timestamp() WHERE credential_verifier=$1`
				case "disabled principal":
					query, argument = `UPDATE app.authentication_principals SET disabled_at=transaction_timestamp() WHERE id=$1`, principalID
				case "deleting account":
					query, argument = `UPDATE app.accounts SET state='deleting' WHERE id=$1`, accountID
				case "deleted account":
					query, argument = `UPDATE app.accounts SET state='deleted' WHERE id=$1`, accountID
				case "wrong kind":
					if kind == "bearer" {
						query = `UPDATE app.sessions SET credential_kind='cookie',csrf_token='test-csrf' WHERE credential_verifier=$1`
					} else {
						query = `UPDATE app.sessions SET credential_kind='bearer',csrf_token=NULL WHERE credential_verifier=$1`
					}
				}
				if query != "" {
					if _, err := adminDB.Exec(ctx, query, argument); err != nil {
						t.Fatal(err)
					}
				}
				t.Cleanup(func() {
					if _, err := adminDB.Exec(ctx, `UPDATE app.authentication_principals SET disabled_at=NULL WHERE id=$1`, principalID); err != nil {
						t.Error(err)
					}
					if _, err := adminDB.Exec(ctx, `UPDATE app.accounts SET state='active' WHERE id=$1`, accountID); err != nil {
						t.Error(err)
					}
				})
				call := apitestutil.CallEndpoint(http.MethodGet, "/api/session", "", token, "")
				if kind == "cookie" {
					call = apitestutil.CallCookieEndpoint(http.MethodGet, "/api/session", "", token)
				}
				call.Request = call.Request.WithContext(ctx)
				role, want := "user", http.StatusUnauthorized
				if state == "valid" {
					want = http.StatusOK
				} else if state == "wrong role" {
					role, want = "administrator", http.StatusForbidden
				}
				if want == http.StatusUnauthorized {
					if _, err := server.Authenticate(ctx, call.Request); !errors.Is(err, apicore.ErrUnauthenticated) {
						t.Fatal("filtered credential did not return unauthenticated sentinel")
					}
				}
				session, ok := server.RequireSession(call.Recorder, call.Request, role)
				if want == http.StatusOK {
					if !ok || session.PrincipalID != principalID || session.AccountID == nil || *session.AccountID != accountID || session.Kind != kind {
						t.Fatal("valid credential was not authenticated")
					}
				} else if ok || session != (apicore.AuthenticatedSession{}) || call.Recorder.Code != want {
					t.Fatalf("credential state denial: granted=%t status=%d want=%d", ok, call.Recorder.Code, want)
				}
			})
		}
	}
}

func TestInvitationSMTPFailureIsRetryable(t *testing.T) {
	databaseURL := os.Getenv("API_DATABASE_URL")
	migrationURL := os.Getenv("MIGRATION_DATABASE_URL")
	if databaseURL == "" || migrationURL == "" {
		t.Skip("API_DATABASE_URL and MIGRATION_DATABASE_URL are required")
	}
	db, err := pgxpool.New(context.Background(), databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	adminDB, err := pgxpool.New(context.Background(), migrationURL)
	if err != nil {
		t.Fatal(err)
	}
	defer adminDB.Close()
	sender := &apitestutil.RecordingSender{Err: errors.New("provider detail must not persist")}
	server := apitestutil.IntegrationServer(t, db, sender)
	suffix := strings.ToLower(strings.ReplaceAll(uuid.NewString(), "-", ""))[:10]
	adminID := uuid.Must(uuid.NewV7())
	adminEmail := "fail" + suffix + "@example.test"
	hash, _ := server.Passwords.Hash(context.Background(), "administrator password")
	tx, err := adminDB.Begin(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	_, err = tx.Exec(context.Background(), `INSERT INTO app.authentication_principals(id,role,username,canonical_username,email,canonical_email,canonicalization_version,password_hash,full_name) VALUES($1,'administrator',$2,$2,$3,$3,1,$4,'Administrator')`, adminID, "fail"+suffix, adminEmail, hash)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(context.Background(), `INSERT INTO app.administrators(principal_id) VALUES($1)`, adminID); err != nil {
		t.Fatal(err)
	}
	if err = tx.Commit(context.Background()); err != nil {
		t.Fatal(err)
	}
	token := apitestutil.InsertTestSession(t, db, adminID, "bearer", "")
	email := "delivery" + suffix + "@example.test"
	request := apitestutil.CallEndpoint(http.MethodPost, "/api/admin/invitations", `{"email":"`+email+`"}`, token, "")
	server.CreateInvitation(request.Recorder, request.Request, generated.CreateInvitationParams{})
	if request.Recorder.Code != http.StatusServiceUnavailable || strings.Contains(request.Recorder.Body.String(), "provider detail") {
		t.Fatalf("SMTP failure: %d %s", request.Recorder.Code, request.Recorder.Body.String())
	}
	var state, category string
	if err := db.QueryRow(context.Background(), `SELECT t.delivery_state,t.delivery_category FROM app.invitation_tokens t JOIN app.invitations i ON i.id=t.invitation_id WHERE i.canonical_email=$1`, email).Scan(&state, &category); err != nil {
		t.Fatal(err)
	}
	if state != "failed" || category != "interrupted" {
		t.Fatalf("delivery state=%s category=%s", state, category)
	}
	recovery := apitestutil.CallEndpoint(http.MethodPost, "/api/password-reset-requests", `{"username":"`+adminEmail+`"}`, "", "")
	server.CreatePasswordResetRequest(recovery.Recorder, recovery.Request)
	if recovery.Recorder.Code != http.StatusAccepted || strings.Contains(recovery.Recorder.Body.String(), "provider detail") {
		t.Fatalf("generic failed recovery status=%d body=%s", recovery.Recorder.Code, recovery.Recorder.Body.String())
	}
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if err := db.QueryRow(context.Background(), `SELECT delivery_state,delivery_category FROM app.password_resets WHERE principal_id=$1 AND revoked_at IS NULL`, adminID).Scan(&state, &category); err == nil && state == "failed" {
			break
		}
		time.Sleep(time.Millisecond)
	}
	if state != "failed" || category != "interrupted" {
		t.Fatalf("failed recovery state=%s category=%s", state, category)
	}

	fullDelivery := &apicore.DeliveryService{Queue: make(chan apicore.DeliveryWork, 32)}
	for range 32 {
		fullDelivery.Queue <- apicore.DeliveryWork{}
	}
	server.Delivery = fullDelivery
	queueFull := apitestutil.CallEndpoint(http.MethodPost, "/api/password-reset-requests", `{"username":"`+adminEmail+`"}`, "", "")
	server.CreatePasswordResetRequest(queueFull.Recorder, queueFull.Request)
	if queueFull.Recorder.Code != http.StatusAccepted {
		t.Fatalf("queue-full recovery status=%d", queueFull.Recorder.Code)
	}
	if err := db.QueryRow(context.Background(), `SELECT delivery_state,delivery_category FROM app.password_resets WHERE principal_id=$1 AND revoked_at IS NULL`, adminID).Scan(&state, &category); err != nil {
		t.Fatal(err)
	}
	if state != "failed" || category != "queue-full" {
		t.Fatalf("queue-full recovery state=%s category=%s", state, category)
	}
}
