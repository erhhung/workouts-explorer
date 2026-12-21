package uploads_test

import (
	"context"
	"encoding/json"
	"fmt"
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
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/erhhung/workouts-explorer/internal/config"
	"github.com/erhhung/workouts-explorer/internal/workoutuploads"
	workerapp "github.com/erhhung/workouts-explorer/worker"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestDurableUploadIntakeIntegration(t *testing.T) {
	apiURL, migrationURL := os.Getenv("API_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL")
	if apiURL == "" || migrationURL == "" {
		t.Skip("dedicated API_DATABASE_URL and MIGRATION_DATABASE_URL are required")
	}
	ctx := context.Background()
	apiDB, err := pgxpool.New(ctx, apiURL)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(apiDB.Close)
	adminDB, err := pgxpool.New(ctx, migrationURL)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(adminDB.Close)
	principal, account := apitestutil.InsertSourceTestUser(t, adminDB)
	foreignPrincipal, _ := apitestutil.InsertSourceTestUser(t, adminDB)
	token := apitestutil.InsertTestSession(t, apiDB, principal, "bearer", "")
	foreign := apitestutil.InsertTestSession(t, apiDB, foreignPrincipal, "bearer", "")
	cookie := apitestutil.InsertTestSession(t, apiDB, principal, "cookie", "upload-csrf")
	server := apitestutil.IntegrationServer(t, apiDB, &apitestutil.RecordingSender{})
	server.Config.ScratchStorageEnabled = true
	server.Config.ScratchStorageRoot = t.TempDir()
	lifetime, cancel := context.WithCancel(ctx)
	t.Cleanup(cancel)
	handler, err := apiapp.NewHandlerContext(lifetime, server.Config, apiDB, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	call := func(method, path, body, credential, contentType string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		r.Header.Set("Authorization", "Bearer "+credential)
		if contentType != "" {
			r.Header.Set("Content-Type", contentType)
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}
	manifest := func(requestID string, names []string, sizes []int64) string {
		files := []map[string]any{}
		for i, name := range names {
			files = append(files, map[string]any{"name": name, "bytes": sizes[i]})
		}
		raw, _ := json.Marshal(map[string]any{"requestId": requestID, "files": files})
		return string(raw)
	}
	decode := func(w *httptest.ResponseRecorder, status int) generated.WorkoutUploadSession {
		t.Helper()
		if w.Code != status {
			t.Fatalf("status=%d want=%d body=%s", w.Code, status, w.Body.String())
		}
		var session generated.WorkoutUploadSession
		if err := json.Unmarshal(w.Body.Bytes(), &session); err != nil {
			t.Fatal(err)
		}
		return session
	}
	const create = "/api/uploads"
	invalid := call("POST", create, manifest(apicore.CompactUUID(uuid.New()), []string{"HealthAutoExport-2026-12-17.json", "other.json"}, []int64{2, 2}), token, "application/json")
	if invalid.Code != 400 || !strings.Contains(invalid.Body.String(), workoutuploads.ErrUnrecognizedFilename.Error()) {
		t.Fatal(invalid.Code, invalid.Body.String())
	}
	var count int
	if err := adminDB.QueryRow(ctx, `SELECT count(*) FROM app.workout_upload_sessions WHERE account_id=$1`, account).Scan(&count); err != nil || count != 0 {
		t.Fatal("invalid selection created inventory", count, err)
	}
	requestID := apicore.CompactUUID(uuid.New())
	body := manifest(requestID, []string{"HealthAutoExport-2026-12-17.json", "HealthAutoExport-2026-12-16.json", "HealthAutoExport-2026-12-15.json"}, []int64{2, 2, 2})
	session := decode(call("POST", create, body, token, "application/json"), 201)
	if len(session.Files) != 3 || session.MaxConcurrentUploads != 2 {
		t.Fatal(session)
	}
	base := create + "/" + session.Id
	if session.AbandonedTTLSeconds == nil || *session.AbandonedTTLSeconds != 1800 || session.ServerTime == nil || session.ExpiresAt == nil || session.ExpiresAt.Sub(*session.ServerTime) < 29*time.Minute {
		t.Fatal("session recovery timing missing", session)
	}
	t.Run("single file receipt is private bounded read-only feedback", func(t *testing.T) {
		path := base + "/files/" + session.Files[0].Id
		tx := apitestutil.IntegrationAccountTransaction(t, adminDB, account)
		var activity time.Time
		if err := tx.QueryRow(ctx, `SELECT last_activity_at FROM app.workout_upload_sessions WHERE id=$1`, mustUUID(t, session.Id)).Scan(&activity); err != nil {
			t.Fatal(err)
		}
		_ = tx.Rollback(ctx)
		response := call("GET", path, "", token, "")
		var receipt generated.WorkoutUploadFile
		if response.Code != 200 || json.Unmarshal(response.Body.Bytes(), &receipt) != nil || receipt.Id != session.Files[0].Id || receipt.TransferState != "pending" || response.Body.Len() > 1024 || strings.Contains(response.Body.String(), `"files"`) || strings.Contains(response.Body.String(), `"attempts"`) {
			t.Fatal("single file receipt", response.Code, response.Body.String())
		}
		apitestutil.ValidateRecordedResponse(t, "GET", path, response)
		if response := call("GET", path, "", foreign, ""); response.Code != 404 {
			t.Fatal("foreign single file receipt", response.Code)
		}
		if response := call("GET", create+"/"+apicore.CompactUUID(uuid.New())+"/files/"+session.Files[0].Id, "", token, ""); response.Code != 404 {
			t.Fatal("mismatched session receipt", response.Code)
		}
		tx = apitestutil.IntegrationAccountTransaction(t, adminDB, account)
		defer tx.Rollback(ctx)
		var untouched bool
		if err := tx.QueryRow(ctx, `SELECT session.last_activity_at=$2 AND file.receive_attempt=0 FROM app.workout_upload_sessions session JOIN app.workout_upload_files file ON file.session_id=session.id WHERE file.id=$1`, mustUUID(t, session.Files[0].Id), activity).Scan(&untouched); err != nil || !untouched {
			t.Fatal("receipt read changed liveness or attempts", untouched, err)
		}
	})
	prior := decode(call("POST", create, body, token, "application/json"), 201)
	if prior.Id != session.Id || prior.Files[0].Id != session.Files[0].Id {
		t.Fatal("idempotent manifest changed identities")
	}
	changed := call("POST", create, strings.Replace(body, `"bytes":2`, `"bytes":3`, 1), token, "application/json")
	if changed.Code != 409 {
		t.Fatal(changed.Code, changed.Body.String())
	}
	if response := call("GET", base, "", foreign, ""); response.Code != 404 {
		t.Fatal("foreign inventory exposed", response.Code, response.Body.String())
	}
	path := base + "/files/" + session.Files[0].Id
	accepted := call("PUT", path, "{}", token, "application/octet-stream")
	if accepted.Code != 200 {
		t.Fatal(accepted.Code, accepted.Body.String())
	}
	var file generated.WorkoutUploadFile
	if err = json.Unmarshal(accepted.Body.Bytes(), &file); err != nil || file.TransferState != "accepted" || file.ReceivedBytes != 2 {
		t.Fatal(file, err)
	}
	var username string
	if err = adminDB.QueryRow(ctx, `SELECT username_snapshot FROM app.workout_upload_sessions WHERE id=$1`, mustUUID(t, session.Id)).Scan(&username); err != nil {
		t.Fatal(err)
	}
	batchPath, _ := workoutuploads.ScratchBatchPath(server.Config.ScratchStorageRoot, username, mustUUID(t, file.BatchId))
	bytes, err := os.ReadFile(filepath.Join(batchPath, file.Name))
	if err != nil || string(bytes) != "{}" {
		t.Fatal(string(bytes), err)
	}
	if replay := call("PUT", path, "different", token, "application/octet-stream"); replay.Code != 200 {
		t.Fatal("accepted replay failed", replay.Code, replay.Body.String())
	}
	bytes, _ = os.ReadFile(filepath.Join(batchPath, file.Name))
	if string(bytes) != "{}" {
		t.Fatal("accepted input overwritten")
	}
	short := call("PUT", base+"/files/"+session.Files[1].Id, "x", token, "application/octet-stream")
	if short.Code != 422 {
		t.Fatal("short body accepted", short.Code, short.Body.String())
	}
	if _, err = os.Stat(filepath.Join(batchPath, session.Files[1].Name)); !os.IsNotExist(err) {
		t.Fatal("partial path retained", err)
	}
	csrfRequest := httptest.NewRequest("POST", base+"/cancellation", strings.NewReader("{}"))
	csrfRequest.Header.Set("Content-Type", "application/json")
	csrfRequest.AddCookie(&http.Cookie{Name: apicore.SessionCookieName, Value: cookie})
	csrfResponse := httptest.NewRecorder()
	handler.ServeHTTP(csrfResponse, csrfRequest)
	if csrfResponse.Code != 403 {
		t.Fatal("cookie mutation omitted CSRF", csrfResponse.Code)
	}
	canceled := decode(call("POST", base+"/cancellation", "{}", token, "application/json"), 200)
	if canceled.State != "canceled" || canceled.Files[0].ProcessingState != "canceled" || canceled.Files[2].TransferState != "canceled" {
		t.Fatal(canceled)
	}
	decode(call("POST", base+"/cancellation", "{}", token, "application/json"), 200)
	if late := call("PUT", base+"/files/"+session.Files[2].Id, "{}", token, "application/octet-stream"); late.Code != 409 {
		t.Fatal("canceled input published", late.Code, late.Body.String())
	}

	oversize := decode(call("POST", create, manifest(apicore.CompactUUID(uuid.New()), []string{"HealthAutoExport-2026-12-14.json"}, []int64{workoutuploads.MaxHealthAutoExportBytes + 1}), token, "application/json"), 201)
	if result := call("PUT", create+"/"+oversize.Id+"/files/"+oversize.Files[0].Id, "x", token, "application/octet-stream"); result.Code != 413 {
		t.Fatal("oversized declaration accepted", result.Code, result.Body.String())
	}

	race := decode(call("POST", create, manifest(apicore.CompactUUID(uuid.New()), []string{"HealthAutoExport-2026-12-13.json"}, []int64{2}), token, "application/json"), 201)
	gate := make(chan struct{})
	started := make(chan struct{})
	r := httptest.NewRequest("PUT", create+"/"+race.Id+"/files/"+race.Files[0].Id, &gatedBody{started: started, gate: gate})
	r.Header.Set("Authorization", "Bearer "+token)
	r.Header.Set("Content-Type", "application/octet-stream")
	done := make(chan *httptest.ResponseRecorder, 1)
	go func() { w := httptest.NewRecorder(); handler.ServeHTTP(w, r); done <- w }()
	select {
	case <-started:
	case <-time.After(5 * time.Second):
		t.Fatal("receiver did not start")
	}
	decode(call("POST", create+"/"+race.Id+"/cancellation", "{}", token, "application/json"), 200)
	close(gate)
	select {
	case result := <-done:
		if result.Code != 409 {
			t.Fatal("late complete body accepted after cancel", result.Code, result.Body.String())
		}
	case <-time.After(5 * time.Second):
		t.Fatal("receiver did not drain")
	}
	final := decode(call("GET", create+"/"+race.Id, "", token, ""), 200)
	if final.Files[0].TransferState != "canceled" {
		t.Fatal(final)
	}
	expired := decode(call("POST", create, manifest(apicore.CompactUUID(uuid.New()), []string{"HealthAutoExport-2026-12-12.json"}, []int64{2}), token, "application/json"), 201)
	if _, err = adminDB.Exec(ctx, `UPDATE app.workout_upload_sessions SET created_at=clock_timestamp()-interval '2 hours',last_activity_at=clock_timestamp()-interval '31 minutes',expires_at=clock_timestamp()-interval '1 minute' WHERE id=$1`, mustUUID(t, expired.Id)); err != nil {
		t.Fatal(err)
	}
	if response := call("POST", create+"/"+expired.Id+"/heartbeat", "{}", token, "application/json"); response.Code != 409 {
		t.Fatal("expired session resumed", response.Code, response.Body.String())
	}
	expired = decode(call("GET", create+"/"+expired.Id, "", token, ""), 200)
	if expired.State != "abandoned" || expired.Files[0].TransferState != "canceled" {
		t.Fatal(expired)
	}
	limited := decode(call("POST", create, manifest(apicore.CompactUUID(uuid.New()), []string{"HealthAutoExport-2026-12-11.json", "HealthAutoExport-2026-12-10.json", "HealthAutoExport-2026-12-09.json"}, []int64{2, 2, 2}), token, "application/json"), 201)
	limitGate := make(chan struct{})
	limitDone := make(chan *httptest.ResponseRecorder, 2)
	for i := 0; i < 2; i++ {
		begun := make(chan struct{})
		request := httptest.NewRequest("PUT", create+"/"+limited.Id+"/files/"+limited.Files[i].Id, &gatedBody{started: begun, gate: limitGate})
		request.Header.Set("Authorization", "Bearer "+token)
		request.Header.Set("Content-Type", "application/octet-stream")
		go func() {
			response := httptest.NewRecorder()
			handler.ServeHTTP(response, request)
			limitDone <- response
		}()
		select {
		case <-begun:
		case <-time.After(5 * time.Second):
			close(limitGate)
			t.Fatal("concurrent receiver did not start")
		}
	}
	if response := call("PUT", create+"/"+limited.Id+"/files/"+limited.Files[2].Id, "{}", token, "application/octet-stream"); response.Code != 429 || response.Header().Get("Retry-After") == "" {
		t.Fatal("concurrency limit bypassed", response.Code, response.Body.String())
	}
	otherAPI, err := pgxpool.New(ctx, apiURL)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(otherAPI.Close)
	replica, err := apiapp.NewHandlerContext(lifetime, server.Config, otherAPI, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	replicaRequest := httptest.NewRequest("PUT", create+"/"+limited.Id+"/files/"+limited.Files[2].Id, strings.NewReader("{}"))
	replicaRequest.Header.Set("Authorization", "Bearer "+token)
	replicaRequest.Header.Set("Content-Type", "application/octet-stream")
	replicaResponse := httptest.NewRecorder()
	replica.ServeHTTP(replicaResponse, replicaRequest)
	if replicaResponse.Code != 429 {
		t.Fatal("independent API replica bypassed shared receiver admission", replicaResponse.Code, replicaResponse.Body.String())
	}
	capacityTx := apitestutil.IntegrationAccountTransaction(t, adminDB, account)
	var blockedAttempts int
	if err := capacityTx.QueryRow(ctx, `SELECT receive_attempt FROM app.workout_upload_files WHERE id=$1`, mustUUID(t, limited.Files[2].Id)).Scan(&blockedAttempts); err != nil || blockedAttempts != 0 {
		t.Fatal("capacity rejections consumed an attempt", blockedAttempts, err)
	}
	_ = capacityTx.Rollback(ctx)
	decode(call("POST", create+"/"+limited.Id+"/cancellation", "{}", token, "application/json"), 200)
	close(limitGate)
	for i := 0; i < 2; i++ {
		select {
		case response := <-limitDone:
			if response.Code != 409 {
				t.Fatal("concurrent canceled receiver accepted", response.Code, response.Body.String())
			}
		case <-time.After(5 * time.Second):
			t.Fatal("concurrent receiver did not drain")
		}
	}
	t.Run("reconciles interrupted attempts without replacing accepted receipts", func(t *testing.T) {
		selected := decode(call("POST", create, manifest(apicore.CompactUUID(uuid.New()), []string{"HealthAutoExport-2026-11-01.json", "HealthAutoExport-2026-11-02.json", "HealthAutoExport-2026-11-03.json"}, []int64{2, 2, 2}), token, "application/json"), 201)
		tx := apitestutil.IntegrationAccountTransaction(t, adminDB, account)
		defer tx.Rollback(ctx)
		var grace float64
		if err := tx.QueryRow(ctx, `SELECT extract(epoch FROM(expires_at-created_at))FROM app.workout_upload_sessions WHERE id=$1`, mustUUID(t, selected.Id)).Scan(&grace); err != nil || grace < 1799 || grace > 1801 {
			t.Fatal("transient outage grace", grace, err)
		}
		_ = tx.Rollback(ctx)
		accepted := call("PUT", create+"/"+selected.Id+"/files/"+selected.Files[0].Id, "{}", token, "application/octet-stream")
		if accepted.Code != 200 {
			t.Fatal(accepted.Code, accepted.Body.String())
		}
		for _, index := range []int{0, 1} {
			path := create + "/" + selected.Id + "/files/" + selected.Files[index].Id + "/interruption"
			if result := call("POST", path, "{}", foreign, "application/json"); result.Code != 404 {
				t.Fatal("interruption ownership", result.Code)
			}
			for attempt := 0; attempt < 2; attempt++ {
				result := call("POST", path, "{}", token, "application/json")
				var file generated.WorkoutUploadFile
				want := "failed"
				if index == 0 {
					want = "accepted"
				}
				if err := json.Unmarshal(result.Body.Bytes(), &file); result.Code != 200 || err != nil || string(file.TransferState) != want {
					t.Fatal("interruption receipt", result.Code, result.Body.String(), err)
				}
				if index == 1 && (file.Failure == nil || *file.Failure != "Connection was lost during file transfer. Upload it again to retry.") {
					t.Fatal("connection-loss detail", result.Body.String())
				}
			}
		}
		late := call("PUT", create+"/"+selected.Id+"/files/"+selected.Files[1].Id, "{}", token, "application/octet-stream")
		if late.Code != 409 {
			t.Fatal("late interrupted request was allowed to reopen its slot", late.Code, late.Body.String())
		}
		tx = apitestutil.IntegrationAccountTransaction(t, adminDB, account)
		defer tx.Rollback(ctx)
		if _, err := tx.Exec(ctx, `UPDATE app.workout_upload_files SET transfer_state='receiving',receive_token=$2,receive_lease_expires_at=clock_timestamp()+interval '15 minutes'WHERE id=$1`, mustUUID(t, selected.Files[2].Id), uuid.New()); err != nil {
			t.Fatal(err)
		}
		if err := tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
		result := call("POST", create+"/"+selected.Id+"/files/"+selected.Files[2].Id+"/interruption", "{}", token, "application/json")
		var receiving generated.WorkoutUploadFile
		if err := json.Unmarshal(result.Body.Bytes(), &receiving); result.Code != 200 || err != nil || receiving.TransferState != "receiving" {
			t.Fatal("live receiver was prematurely retired", result.Code, result.Body.String(), err)
		}
		tx = apitestutil.IntegrationAccountTransaction(t, adminDB, account)
		defer tx.Rollback(ctx)
		if _, err := tx.Exec(ctx, `UPDATE app.workout_upload_files SET transfer_state='pending',receive_token=NULL,receive_lease_expires_at=NULL WHERE id=$1`, mustUUID(t, selected.Files[2].Id)); err != nil {
			t.Fatal(err)
		}
		if err := tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
		last := call("PUT", create+"/"+selected.Id+"/files/"+selected.Files[2].Id, "{}", token, "application/octet-stream")
		if last.Code != 200 {
			t.Fatal("remaining file did not continue", last.Code, last.Body.String())
		}
		decode(call("POST", create+"/"+selected.Id+"/cancellation", "{}", token, "application/json"), 200)
	})
	t.Run("configured transfer activity extends the deadline but heartbeats do not", func(t *testing.T) {
		cfg := server.Config
		cfg.FileUpload = &config.FileUpload{MaxRetriesPerFile: 1, AbandonedTTL: 2 * time.Second}
		custom, err := apiapp.NewHandlerContext(lifetime, cfg, apiDB, slog.New(slog.NewTextHandler(io.Discard, nil)))
		if err != nil {
			t.Fatal(err)
		}
		send := func(method, path string, body io.Reader) *httptest.ResponseRecorder {
			request := httptest.NewRequest(method, path, body)
			request.Header.Set("Authorization", "Bearer "+token)
			contentType := "application/json"
			if method == "PUT" {
				contentType = "application/octet-stream"
			}
			request.Header.Set("Content-Type", contentType)
			result := httptest.NewRecorder()
			custom.ServeHTTP(result, request)
			return result
		}
		selected := decode(send("POST", create, strings.NewReader(manifest(apicore.CompactUUID(uuid.New()), []string{"HealthAutoExport-2026-07-11.json", "HealthAutoExport-2026-07-12.json"}, []int64{8, 2}))), 201)
		if selected.AbandonedTTLSeconds == nil || *selected.AbandonedTTLSeconds != 2 {
			t.Fatal("configured policy was not reported to the client", selected)
		}
		base := create + "/" + selected.Id
		started := make(chan struct{})
		done := make(chan *httptest.ResponseRecorder, 1)
		go func() {
			done <- send("PUT", base+"/files/"+selected.Files[0].Id, &pacedUploadBody{body: strings.NewReader("{}      "), delay: 350 * time.Millisecond, started: started})
		}()
		select {
		case <-started:
		case <-time.After(5 * time.Second):
			t.Fatal("paced receiver did not start")
		}
		time.Sleep(2200 * time.Millisecond)
		decode(send("POST", base+"/heartbeat", strings.NewReader("{}")), 200)
		select {
		case result := <-done:
			if result.Code != 200 {
				t.Fatal("advancing bytes did not keep transfer active", result.Code, result.Body.String())
			}
		case <-time.After(5 * time.Second):
			t.Fatal("paced transfer did not finish")
		}
		tx := apitestutil.IntegrationAccountTransaction(t, adminDB, account)
		var activity, expiry time.Time
		if err := tx.QueryRow(ctx, `SELECT last_activity_at,expires_at FROM app.workout_upload_sessions WHERE id=$1`, mustUUID(t, selected.Id)).Scan(&activity, &expiry); err != nil {
			t.Fatal(err)
		}
		_ = tx.Rollback(ctx)
		decode(send("POST", base+"/heartbeat", strings.NewReader("{}")), 200)
		tx = apitestutil.IntegrationAccountTransaction(t, adminDB, account)
		var unchanged bool
		if err := tx.QueryRow(ctx, `SELECT last_activity_at=$2 AND expires_at=$3 FROM app.workout_upload_sessions WHERE id=$1`, mustUUID(t, selected.Id), activity, expiry).Scan(&unchanged); err != nil || !unchanged {
			t.Fatal("heartbeat changed transfer deadline", unchanged, err)
		}
		_ = tx.Rollback(ctx)
		decode(send("POST", base+"/cancellation", strings.NewReader("{}")), 200)
	})
	t.Run("thirty minute grace preserves accepted input and permits long outage recovery", func(t *testing.T) {
		workerURL := os.Getenv("WORKER_DATABASE_URL")
		if workerURL == "" {
			t.Skip("dedicated WORKER_DATABASE_URL required")
		}
		maintenance, err := pgxpool.New(ctx, workerURL)
		if err != nil {
			t.Fatal(err)
		}
		defer maintenance.Close()
		for _, age := range []int{10, 29, 31} {
			t.Run(fmt.Sprintf("idle %d minutes", age), func(t *testing.T) {
				selected := decode(call("POST", create, manifest(apicore.CompactUUID(uuid.New()), []string{"HealthAutoExport-2026-08-01.json", "HealthAutoExport-2026-08-02.json"}, []int64{2, 2}), token, "application/json"), 201)
				base := create + "/" + selected.Id
				if result := call("PUT", base+"/files/"+selected.Files[0].Id, "{}", token, "application/octet-stream"); result.Code != 200 {
					t.Fatal(result.Code, result.Body.String())
				}
				ageSession := func() {
					tx := apitestutil.IntegrationAccountTransaction(t, adminDB, account)
					defer tx.Rollback(ctx)
					if _, err := tx.Exec(ctx, `UPDATE app.workout_upload_sessions SET created_at=clock_timestamp()-interval '2 hours',last_activity_at=clock_timestamp()-$2::interval,expires_at=clock_timestamp()-$2::interval+interval '30 minutes'WHERE id=$1`, mustUUID(t, selected.Id), fmt.Sprintf("%d minutes", age)); err != nil {
						t.Fatal(err)
					}
					if err := tx.Commit(ctx); err != nil {
						t.Fatal(err)
					}
				}
				assertDeadlineWindow := func() {
					tx := apitestutil.IntegrationAccountTransaction(t, adminDB, account)
					defer tx.Rollback(ctx)
					var remaining float64
					if err := tx.QueryRow(ctx, `SELECT extract(epoch FROM(expires_at-last_activity_at))FROM app.workout_upload_sessions WHERE id=$1`, mustUUID(t, selected.Id)).Scan(&remaining); err != nil || remaining < 1799 || remaining > 1801 {
						t.Fatal("renewed session window", remaining, err)
					}
				}
				assertDeadlineWindow()
				ageSession()
				var changed int
				if err := maintenance.QueryRow(ctx, `SELECT app.reconcile_workout_upload_sessions(34,interval '30 minutes')`).Scan(&changed); err != nil {
					t.Fatal(err)
				}
				state := decode(call("GET", base, "", token, ""), 200)
				path, _ := workoutuploads.ScratchBatchPath(server.Config.ScratchStorageRoot, username, mustUUID(t, selected.Files[0].BatchId))
				if _, err := os.Stat(filepath.Join(path, selected.Files[0].Name)); err != nil {
					t.Fatal("accepted input removed during inactivity", err)
				}
				if age > 30 {
					if state.State != "abandoned" || state.Files[0].TransferState != "accepted" || state.Files[0].ProcessingState != "canceled" {
						t.Fatal("expired input not fenced", state)
					}
					if result := call("POST", base+"/heartbeat", "{}", token, "application/json"); result.Code != 409 {
						t.Fatal("expired session revived", result.Code)
					}
					return
				}
				if state.State != "receiving" || state.Files[0].ProcessingState != "pending" {
					t.Fatal("accepted input canceled within recovery window", state)
				}
				tx := apitestutil.IntegrationAccountTransaction(t, adminDB, account)
				var status string
				var canceled bool
				if err := tx.QueryRow(ctx, `SELECT job.status,job.cancel_requested_at IS NOT NULL FROM app.workout_upload_batches batch JOIN app.jobs job ON job.id=batch.job_id WHERE batch.session_id=$1`, mustUUID(t, selected.Id)).Scan(&status, &canceled); err != nil || status != "running" || canceled {
					t.Fatal("waiting upload root was stopped", status, canceled, err)
				}
				_ = tx.Rollback(ctx)
				decode(call("POST", base+"/heartbeat", "{}", token, "application/json"), 200)
				tx = apitestutil.IntegrationAccountTransaction(t, adminDB, account)
				var observedOnly bool
				if err := tx.QueryRow(ctx, `SELECT last_activity_at<clock_timestamp()-interval '9 minutes' FROM app.workout_upload_sessions WHERE id=$1`, mustUUID(t, selected.Id)).Scan(&observedOnly); err != nil || !observedOnly {
					t.Fatal("heartbeat renewed transfer activity", observedOnly, err)
				}
				_ = tx.Rollback(ctx)
				assertDeadlineWindow()
				ageSession()
				interruption := call("POST", base+"/files/"+selected.Files[1].Id+"/interruption", `{"allowRetry":true}`, token, "application/json")
				if interruption.Code != 200 {
					t.Fatal(interruption.Code, interruption.Body.String())
				}
				retryID := apicore.CompactUUID(uuid.New())
				if result := call("POST", base+"/files/"+selected.Files[1].Id+"/retry", `{"requestId":"`+retryID+`"}`, token, "application/json"); result.Code != 200 {
					t.Fatal(result.Code, result.Body.String())
				}
				request := httptest.NewRequest("PUT", base+"/files/"+selected.Files[1].Id, strings.NewReader("{}"))
				request.Header.Set("Authorization", "Bearer "+token)
				request.Header.Set("Content-Type", "application/octet-stream")
				request.Header.Set("X-Upload-Retry-ID", retryID)
				result := httptest.NewRecorder()
				handler.ServeHTTP(result, request)
				if result.Code != 200 {
					t.Fatal("outage retry did not succeed", result.Code, result.Body.String())
				}
				assertDeadlineWindow()
				decode(call("POST", base+"/cancellation", "{}", token, "application/json"), 200)
			})
		}
	})
	t.Run("bounded network retries preserve receipts, count attempts privately and fence stale requests", func(t *testing.T) {
		for _, scenario := range []struct {
			name                 string
			limit                int
			failRetry, unclaimed bool
		}{
			{"successful retry", 1, false, false}, {"exhausted retry", 1, true, false},
			{"configured second retry", 2, true, false},
			{"never admitted network requests", 1, true, true}, {"retries disabled", 0, false, false},
		} {
			t.Run(scenario.name, func(t *testing.T) {
				selected := decode(call("POST", create, manifest(apicore.CompactUUID(uuid.New()), []string{"HealthAutoExport-2026-07-01.json"}, []int64{2}), token, "application/json"), 201)
				filePath := create + "/" + selected.Id + "/files/" + selected.Files[0].Id
				tx := apitestutil.IntegrationAccountTransaction(t, adminDB, account)
				if _, err := tx.Exec(ctx, `UPDATE app.workout_upload_sessions SET max_retries_per_file=$2 WHERE id=$1`, mustUUID(t, selected.Id), scenario.limit); err != nil {
					t.Fatal(err)
				}
				if err := tx.Commit(ctx); err != nil {
					t.Fatal(err)
				}
				put := func(retry string, broken bool) *httptest.ResponseRecorder {
					var body io.Reader = strings.NewReader("{}")
					if broken {
						gate := make(chan struct{})
						close(gate)
						body = &partialFailureBody{started: make(chan struct{}), gate: gate}
					}
					request := httptest.NewRequest("PUT", filePath, body)
					request.Header.Set("Authorization", "Bearer "+token)
					request.Header.Set("Content-Type", "application/octet-stream")
					if retry != "" {
						request.Header.Set("X-Upload-Retry-ID", retry)
					}
					result := httptest.NewRecorder()
					handler.ServeHTTP(result, request)
					return result
				}
				if !scenario.unclaimed {
					if result := put("", true); result.Code != 503 {
						t.Fatal("broken receiver", result.Code, result.Body.String())
					}
				}
				result := call("POST", filePath+"/interruption", `{"allowRetry":true}`, token, "application/json")
				var receipt generated.WorkoutUploadFile
				if err := json.Unmarshal(result.Body.Bytes(), &receipt); result.Code != 200 || err != nil {
					t.Fatal(result.Code, result.Body.String(), err)
				}
				if strings.Contains(result.Body.String(), "attempts") || strings.Contains(result.Body.String(), "retryCount") {
					t.Fatal("private counters exposed", result.Body.String())
				}
				retryID := apicore.CompactUUID(uuid.New())
				retryBody := `{"requestId":"` + retryID + `"}`
				if scenario.limit == 0 {
					if receipt.TransferState != "failed" {
						t.Fatal(receipt)
					}
					if result := call("POST", filePath+"/retry", retryBody, token, "application/json"); result.Code != 409 {
						t.Fatal("disabled retry", result.Code, result.Body.String())
					}
				} else {
					if receipt.TransferState != "pending" || receipt.RetryAvailable == nil || !*receipt.RetryAvailable {
						t.Fatal("retry not available", receipt)
					}
					if result := put("", false); result.Code != 409 {
						t.Fatal("delayed original request not fenced", result.Code, result.Body.String())
					}
					if result := call("POST", filePath+"/retry", retryBody, foreign, "application/json"); result.Code != 404 {
						t.Fatal("retry owner isolation", result.Code)
					}
					for i := 0; i < 2; i++ {
						if result := call("POST", filePath+"/retry", retryBody, token, "application/json"); result.Code != 200 {
							t.Fatal("idempotent reservation", result.Code, result.Body.String())
						}
					}
					if result := put("", false); result.Code != 409 {
						t.Fatal("old attempt reopened reserved retry", result.Code, result.Body.String())
					}
					if !scenario.unclaimed {
						result := put(retryID, scenario.failRetry)
						want := 200
						if scenario.failRetry {
							want = 503
						}
						if result.Code != want {
							t.Fatal("replacement transfer", result.Code, result.Body.String())
						}
					}
					if scenario.limit == 2 {
						result := call("POST", filePath+"/interruption", `{"allowRetry":true}`, token, "application/json")
						if err := json.Unmarshal(result.Body.Bytes(), &receipt); result.Code != 200 || err != nil || receipt.TransferState != "pending" || receipt.RetryAvailable == nil || !*receipt.RetryAvailable {
							t.Fatal("configured retry unavailable", result.Code, result.Body.String(), err)
						}
						nextID := apicore.CompactUUID(uuid.New())
						if result := call("POST", filePath+"/retry", `{"requestId":"`+nextID+`"}`, token, "application/json"); result.Code != 200 {
							t.Fatal("configured retry", result.Code, result.Body.String())
						}
						if result := call("POST", filePath+"/retry", retryBody, token, "application/json"); result.Code != 409 {
							t.Fatal("old reservation replay consumed budget", result.Code)
						}
						if result := put(retryID, false); result.Code != 409 {
							t.Fatal("older PUT not fenced", result.Code)
						}
						retryID = nextID
						if result := put(retryID, false); result.Code != 200 {
							t.Fatal("configured retry did not succeed", result.Code, result.Body.String())
						}
					}
					result := call("POST", filePath+"/interruption", `{"allowRetry":true}`, token, "application/json")
					if err := json.Unmarshal(result.Body.Bytes(), &receipt); result.Code != 200 || err != nil {
						t.Fatal(result.Code, result.Body.String(), err)
					}
					if scenario.failRetry && scenario.limit != 2 {
						if receipt.TransferState != "failed" {
							t.Fatal("retry did not exhaust", receipt)
						}
						if result := call("POST", filePath+"/retry", `{"requestId":"`+apicore.CompactUUID(uuid.New())+`"}`, token, "application/json"); result.Code != 409 {
							t.Fatal("second retry admitted", result.Code)
						}
						if result := put(retryID, false); result.Code != 409 {
							t.Fatal("failed attempt reopened", result.Code)
						}
					} else {
						if receipt.TransferState != "accepted" {
							t.Fatal(receipt)
						}
						if result := put(retryID, false); result.Code != 200 {
							t.Fatal("accepted replay", result.Code)
						}
					}
				}
				tx = apitestutil.IntegrationAccountTransaction(t, adminDB, account)
				var attempts, retries int
				if err := tx.QueryRow(ctx, `SELECT receive_attempt,network_retry_count FROM app.workout_upload_files WHERE id=$1`, mustUUID(t, selected.Files[0].Id)).Scan(&attempts, &retries); err != nil {
					t.Fatal(err)
				}
				_ = tx.Rollback(ctx)
				want := scenario.limit + 1
				if scenario.limit == 0 {
					want = 1
				}
				if attempts != want || retries != scenario.limit {
					t.Fatal("durable attempt accounting", attempts, retries, "want", want, scenario.limit)
				}
				batch, _ := workoutuploads.ScratchBatchPath(server.Config.ScratchStorageRoot, username, mustUUID(t, selected.Files[0].BatchId))
				if scenario.failRetry && scenario.limit != 2 || scenario.limit == 0 {
					if _, err := os.Stat(filepath.Join(batch, selected.Files[0].Name)); !os.IsNotExist(err) {
						t.Fatal("partial retry bytes retained", err)
					}
				}
				decode(call("POST", create+"/"+selected.Id+"/cancellation", "{}", token, "application/json"), 200)
			})
		}
	})
	t.Run("both interrupted streams remove partial scratch files before recovery continues", func(t *testing.T) {
		selected := decode(call("POST", create, manifest(apicore.CompactUUID(uuid.New()), []string{"HealthAutoExport-2026-09-01.json", "HealthAutoExport-2026-09-02.json", "HealthAutoExport-2026-09-03.json"}, []int64{2, 2, 2}), token, "application/json"), 201)
		gate := make(chan struct{})
		released := false
		defer func() {
			if !released {
				close(gate)
			}
		}()
		responses := make(chan *httptest.ResponseRecorder, 2)
		for i := 0; i < 2; i++ {
			started := make(chan struct{})
			request := httptest.NewRequest("PUT", create+"/"+selected.Id+"/files/"+selected.Files[i].Id, &partialFailureBody{started: started, gate: gate})
			request.Header.Set("Authorization", "Bearer "+token)
			request.Header.Set("Content-Type", "application/octet-stream")
			go func() { result := httptest.NewRecorder(); handler.ServeHTTP(result, request); responses <- result }()
			select {
			case <-started:
			case <-time.After(5 * time.Second):
				t.Fatal("partial receiver did not start")
			}
		}
		batch, _ := workoutuploads.ScratchBatchPath(server.Config.ScratchStorageRoot, username, mustUUID(t, selected.Files[0].BatchId))
		for i := 0; i < 2; i++ {
			if info, err := os.Stat(filepath.Join(batch, selected.Files[i].Name)); err != nil || info.Size() != 1 {
				t.Fatal("partial input was not actually written", info, err)
			}
		}
		close(gate)
		released = true
		for i := 0; i < 2; i++ {
			select {
			case result := <-responses:
				if result.Code == 200 {
					t.Fatal("broken stream was accepted")
				}
			case <-time.After(5 * time.Second):
				t.Fatal("broken stream did not retire")
			}
		}
		for i := 0; i < 2; i++ {
			if _, err := os.Stat(filepath.Join(batch, selected.Files[i].Name)); !os.IsNotExist(err) {
				t.Fatal("interrupted scratch path remains", err)
			}
			result := call("POST", create+"/"+selected.Id+"/files/"+selected.Files[i].Id+"/interruption", "{}", token, "application/json")
			var failed generated.WorkoutUploadFile
			if err := json.Unmarshal(result.Body.Bytes(), &failed); result.Code != 200 || err != nil || failed.TransferState != "failed" {
				t.Fatal("failure receipt missing", result.Body.String(), err)
			}
		}
		tx := apitestutil.IntegrationAccountTransaction(t, adminDB, account)
		defer tx.Rollback(ctx)
		var claims int
		if err := tx.QueryRow(ctx, `SELECT count(*)FROM app.workout_upload_files WHERE session_id=$1 AND(receive_token IS NOT NULL OR receive_lease_expires_at IS NOT NULL)`, mustUUID(t, selected.Id)).Scan(&claims); err != nil || claims != 0 {
			t.Fatal("receive claims retained", claims, err)
		}
		_ = tx.Rollback(ctx)
		result := call("PUT", create+"/"+selected.Id+"/files/"+selected.Files[2].Id, "{}", token, "application/octet-stream")
		if result.Code != 200 {
			t.Fatal("remaining transfer could not continue", result.Code, result.Body.String())
		}
		decode(call("POST", create+"/"+selected.Id+"/cancellation", "{}", token, "application/json"), 200)
	})
	if workerURL := os.Getenv("WORKER_DATABASE_URL"); workerURL != "" {
		workerDB, err := pgxpool.New(ctx, workerURL)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(workerDB.Close)
		if _, err = adminDB.Exec(ctx, `INSERT INTO app.auto_sync_policy(singleton,cadence,stale_days)VALUES(true,interval '24 hours',3)ON CONFLICT DO NOTHING; INSERT INTO app.coverage_batch_policy(singleton)VALUES(true)ON CONFLICT DO NOTHING`); err != nil {
			t.Fatal(err)
		}
		if err = workerapp.ConfigureFileSlotLimits(ctx, workerDB, 2, 4); err != nil {
			t.Fatal(err)
		}
		logger := slog.New(slog.NewTextHandler(io.Discard, nil))
		dispatch := workerapp.NewUploadIngestDispatcher(workerDB, server.Config.ScratchStorageRoot, server.SourceKeys, logger)
		runner := workerapp.NewRunnerWithOptions(workerDB, logger, server.SourceKeys, nil, workerapp.RunnerOptions{UploadRoot: server.Config.ScratchStorageRoot, FileConcurrency: 1})
		payload := `{"data":{"workouts":[]}}`
		ready := decode(call("POST", create, manifest(apicore.CompactUUID(uuid.New()), []string{"HealthAutoExport-2026-12-08.json"}, []int64{int64(len(payload))}), token, "application/json"), 201)
		if result := call("PUT", create+"/"+ready.Id+"/files/"+ready.Files[0].Id, payload, token, "application/octet-stream"); result.Code != 200 {
			t.Fatal(result.Code, result.Body.String())
		}
		if worked, err := dispatch.RunOnce(ctx); err != nil || !worked {
			t.Fatal("HTTP upload dispatch", worked, err)
		}
		if worked, err := runner.RunOnce(ctx); err != nil || !worked {
			t.Fatal("HTTP upload ingest", worked, err)
		}
		settler := workerapp.NewUploadMaintenanceRunner(workerDB, server.Config.ScratchStorageRoot, 24*time.Hour, logger)
		if _, err := settler.RunOnce(ctx); err != nil {
			t.Fatal("asynchronous input settlement", err)
		}
		historyResponse := call("GET", "/api/jobs?operation=manual_upload", "", token, "")
		if historyResponse.Code != 200 {
			t.Fatal(historyResponse.Code, historyResponse.Body.String())
		}
		var history generated.JobList
		if err = json.Unmarshal(historyResponse.Body.Bytes(), &history); err != nil || len(history.Items) < 1 || history.Items[0].Operation == nil || string(*history.Items[0].Operation) != "manual_upload" || history.Items[0].Status != "succeeded" {
			t.Fatal("upload history missing", historyResponse.Body.String(), err)
		}
		jobID := history.Items[0].Id
		detailResponse := call("GET", "/api/jobs/"+jobID, "", token, "")
		var detail generated.JobDetail
		if err = json.Unmarshal(detailResponse.Body.Bytes(), &detail); detailResponse.Code != 200 || err != nil || detail.Operation == nil || string(*detail.Operation) != "manual_upload" {
			t.Fatal("upload detail missing", detailResponse.Body.String(), err)
		}
		if result := call("POST", "/api/jobs/"+jobID+"/retry", "{}", token, "application/json"); result.Code != 409 {
			t.Fatal("upload retried as configured-source sync", result.Code, result.Body.String())
		}
		normal := call("GET", "/api/jobs?operation=manual_sync", "", token, "")
		var plain generated.JobList
		if err = json.Unmarshal(normal.Body.Bytes(), &plain); normal.Code != 200 || err != nil || len(plain.Items) != 0 {
			t.Fatal("upload leaked into manual sync filter", normal.Body.String(), err)
		}
		var cleanupTargets []uuid.UUID
		t.Run("last accepted receipt does not synchronously seal the batch or session", func(t *testing.T) {
			selected := decode(call("POST", create, manifest(apicore.CompactUUID(uuid.New()), []string{"HealthAutoExport-2026-08-01.json", "HealthAutoExport-2026-08-02.json"}, []int64{2, 2}), token, "application/json"), 201)
			for _, file := range selected.Files {
				result := call("PUT", create+"/"+selected.Id+"/files/"+file.Id, "{}", token, "application/octet-stream")
				if result.Code != 200 {
					t.Fatal(result.Code, result.Body.String())
				}
			}
			tx := apitestutil.IntegrationAccountTransaction(t, adminDB, account)
			defer tx.Rollback(ctx)
			var batch uuid.UUID
			var sessionState, inputState string
			if err := tx.QueryRow(ctx, `SELECT batch.id,session.state,batch.input_state FROM app.workout_upload_sessions session JOIN app.workout_upload_batches batch ON batch.session_id=session.id WHERE session.id=$1`, mustUUID(t, selected.Id)).Scan(&batch, &sessionState, &inputState); err != nil || sessionState != "receiving" || inputState != "receiving" {
				t.Fatal("HTTP acceptance performed input sealing", sessionState, inputState, err)
			}
			// Even delayed maintenance must recognize that all input resolved,
			// rather than abandon a completed upload because heartbeats stopped.
			if _, err := tx.Exec(ctx, `UPDATE app.workout_upload_sessions SET created_at=clock_timestamp()-interval '2 hours',last_activity_at=clock_timestamp()-interval '31 minutes',expires_at=clock_timestamp()-interval '1 minute'WHERE id=$1`, mustUUID(t, selected.Id)); err != nil {
				t.Fatal(err)
			}
			if err := tx.Commit(ctx); err != nil {
				t.Fatal(err)
			}
			maintenance := workerapp.NewUploadMaintenanceRunner(workerDB, server.Config.ScratchStorageRoot, 30*time.Minute, logger)
			if _, err := maintenance.RunOnce(ctx); err != nil {
				t.Fatal(err)
			}
			tx = apitestutil.IntegrationAccountTransaction(t, adminDB, account)
			defer tx.Rollback(ctx)
			if err := tx.QueryRow(ctx, `SELECT session.state,batch.input_state FROM app.workout_upload_sessions session JOIN app.workout_upload_batches batch ON batch.session_id=session.id WHERE session.id=$1`, mustUUID(t, selected.Id)).Scan(&sessionState, &inputState); err != nil || sessionState != "finished" || inputState != "sealed" {
				t.Fatal("settled upload was not finished asynchronously", sessionState, inputState, err)
			}
			_ = tx.Rollback(ctx)
			cleanupTargets = append(cleanupTargets, batch)
			decode(call("POST", create+"/"+selected.Id+"/cancellation", "{}", token, "application/json"), 200)
		})
		t.Run("ingest capability does not hold upload acceptance and heartbeat locks", func(t *testing.T) {
			body := `{"data":{"workouts":[{"id":"lock-coupling-fixture","name":"Outdoor Walk","start":"2026-08-01 12:00:00 +0000","end":"2026-08-01 12:02:00 +0000","duration":120,"route":[]}]}}`
			selected := decode(call("POST", create, manifest(apicore.CompactUUID(uuid.New()), []string{"HealthAutoExport-2026-10-01.json", "HealthAutoExport-2026-10-02.json", "HealthAutoExport-2026-10-03.json"}, []int64{int64(len(body)), 2, 2}), token, "application/json"), 201)
			if result := call("PUT", create+"/"+selected.Id+"/files/"+selected.Files[0].Id, body, token, "application/octet-stream"); result.Code != 200 {
				t.Fatal(result.Code, result.Body.String())
			}
			if worked, err := dispatch.RunOnce(ctx); err != nil || !worked {
				t.Fatal(worked, err)
			}
			setup := apitestutil.IntegrationAccountTransaction(t, adminDB, account)
			defer setup.Rollback(ctx)
			var child, batch uuid.UUID
			if err := setup.QueryRow(ctx, `SELECT context.job_id,file.batch_id FROM app.job_source_contexts context JOIN app.workout_upload_files file ON file.id=context.upload_file_id WHERE file.id=$1`, mustUUID(t, selected.Files[0].Id)).Scan(&child, &batch); err != nil {
				t.Fatal(err)
			}
			cleanupTargets = append(cleanupTargets, batch)
			lease := uuid.New()
			var claimed bool
			if err := setup.QueryRow(ctx, `SELECT app.claim_job($1,'acceptance-lock-test',$2,interval '2 minutes')`, child, lease).Scan(&claimed); err != nil || !claimed {
				t.Fatal(claimed, err)
			}
			if err := setup.Commit(ctx); err != nil {
				t.Fatal(err)
			}
			held := apitestutil.IntegrationAccountTransaction(t, workerDB, account)
			defer held.Rollback(ctx)
			var source uuid.UUID
			if err := held.QueryRow(ctx, `SELECT source_id FROM app.fence_ingest_job($1,'acceptance-lock-test',$2,34)`, child, lease).Scan(&source); err != nil {
				t.Fatal(err)
			}
			response := make(chan *httptest.ResponseRecorder, 1)
			go func() {
				response <- call("PUT", create+"/"+selected.Id+"/files/"+selected.Files[1].Id, "{}", token, "application/octet-stream")
			}()
			select {
			case result := <-response:
				if result.Code != 200 {
					t.Fatal(result.Code, result.Body.String())
				}
			case <-time.After(3 * time.Second):
				_ = held.Rollback(ctx)
				<-response
				t.Fatal("acceptance waited for ingest capability transaction")
			}
			go func() { response <- call("POST", create+"/"+selected.Id+"/heartbeat", "{}", token, "application/json") }()
			select {
			case result := <-response:
				if result.Code != 200 {
					t.Fatal(result.Code, result.Body.String())
				}
			case <-time.After(3 * time.Second):
				_ = held.Rollback(ctx)
				<-response
				t.Fatal("heartbeat waited for ingest capability transaction")
			}
			_ = held.Rollback(ctx)
			decode(call("POST", create+"/"+selected.Id+"/cancellation", "{}", token, "application/json"), 200)
			setup = apitestutil.IntegrationAccountTransaction(t, adminDB, account)
			defer setup.Rollback(ctx)
			var finished bool
			if err := setup.QueryRow(ctx, `SELECT app.finish_job($1,'acceptance-lock-test',$2,'canceled')`, child, lease).Scan(&finished); err != nil || !finished {
				t.Fatal(finished, err)
			}
			if err := setup.Commit(ctx); err != nil {
				t.Fatal(err)
			}
		})
		t.Run("exposes transfer failures separately from processing failures", func(t *testing.T) {
			selected := decode(call("POST", create, manifest(apicore.CompactUUID(uuid.New()), []string{"HealthAutoExport-2026-12-01.json", "HealthAutoExport-2026-12-02.json", "HealthAutoExport-2026-12-03.json", "HealthAutoExport-2026-12-04.json", "HealthAutoExport-2026-12-05.json", "HealthAutoExport-2026-12-06.json"}, []int64{2, 2, 2, 2, 2, 2}), token, "application/json"), 201)
			tx := apitestutil.IntegrationAccountTransaction(t, adminDB, account)
			defer tx.Rollback(ctx)
			var batch uuid.UUID
			if err := tx.QueryRow(ctx, `SELECT id FROM app.workout_upload_batches WHERE session_id=$1`, mustUUID(t, selected.Id)).Scan(&batch); err != nil {
				t.Fatal(err)
			}
			cleanupTargets = append(cleanupTargets, batch)
			root := uuid.New()
			if _, err := tx.Exec(ctx, `INSERT INTO app.jobs(id,account_id,kind,priority,parameters,progress_total)VALUES($1,$2,'manual_ingest',80,jsonb_build_object('uploadBatchId',upper(replace($3::uuid::text,'-',''))),6)`, root, account, batch); err != nil {
				t.Fatal(err)
			}
			if _, err := tx.Exec(ctx, `INSERT INTO app.job_progress(job_id,account_id)VALUES($1,$2)`, root, account); err != nil {
				t.Fatal(err)
			}
			if _, err := tx.Exec(ctx, `UPDATE app.workout_upload_files SET transfer_state=CASE WHEN ordinal<=2 THEN 'failed' ELSE 'accepted' END,received_bytes=CASE WHEN ordinal<=2 THEN 0 ELSE 2 END,accepted_at=CASE WHEN ordinal<=2 THEN NULL ELSE clock_timestamp() END,checksum_sha256=CASE WHEN ordinal<=2 THEN NULL ELSE decode(repeat('00',32),'hex') END,processing_state=CASE WHEN ordinal IN(3,4)THEN 'succeeded' WHEN ordinal=5 THEN 'failed' ELSE 'pending' END WHERE session_id=$1`, mustUUID(t, selected.Id)); err != nil {
				t.Fatal(err)
			}
			if _, err := tx.Exec(ctx, `UPDATE app.workout_upload_batches SET job_id=$2,input_state='sealed' WHERE id=$1`, batch, root); err != nil {
				t.Fatal(err)
			}
			if _, err := tx.Exec(ctx, `SELECT app.refresh_workout_upload_job($1)`, batch); err != nil {
				t.Fatal(err)
			}
			if err := tx.Commit(ctx); err != nil {
				t.Fatal(err)
			}
			result := call("GET", "/api/jobs/"+apicore.CompactUUID(root), "", token, "")
			var run generated.JobDetail
			if err := json.Unmarshal(result.Body.Bytes(), &run); result.Code != 200 || err != nil || run.Progress.UploadsFailed == nil || *run.Progress.UploadsFailed != 2 || run.Progress.FilesSucceeded != 2 || run.Progress.FilesFailed != 3 || run.Progress.Current != 5 {
				t.Fatal("failure stages were conflated", result.Body.String(), err)
			}
			result = call("GET", "/api/jobs?page=1&pageSize=25&operation=manual_upload", "", token, "")
			var history generated.JobList
			if err := json.Unmarshal(result.Body.Bytes(), &history); result.Code != 200 || err != nil {
				t.Fatal(result.Code, result.Body.String(), err)
			}
			found := false
			for _, item := range history.Items {
				if item.Id == run.Id {
					found = item.Progress.UploadsFailed != nil && *item.Progress.UploadsFailed == 2
				}
			}
			if !found {
				t.Fatal("history omitted upload failure stages")
			}
			if result := call("POST", create+"/"+selected.Id+"/cancellation", "{}", token, "application/json"); result.Code != 200 {
				t.Fatal(result.Code, result.Body.String())
			}
			maintenance := workerapp.NewUploadMaintenanceRunner(workerDB, server.Config.ScratchStorageRoot, 24*time.Hour, logger)
			if _, err := maintenance.RunOnce(ctx); err != nil {
				t.Fatal(err)
			}
		})
		for _, command := range []string{"session", "job"} {
			t.Run("acknowledge "+command+" cancellation without waiting for ingest locks", func(t *testing.T) {
				pending := decode(call("POST", create, manifest(apicore.CompactUUID(uuid.New()), []string{"HealthAutoExport-2026-12-07.json", "HealthAutoExport-2026-12-06.json"}, []int64{int64(len(payload)), int64(len(payload))}), token, "application/json"), 201)
				if result := call("PUT", create+"/"+pending.Id+"/files/"+pending.Files[0].Id, payload, token, "application/octet-stream"); result.Code != 200 {
					t.Fatal(result.Code, result.Body.String())
				}
				if worked, err := dispatch.RunOnce(ctx); err != nil || !worked {
					t.Fatal("dispatch", worked, err)
				}
				held := apitestutil.IntegrationAccountTransaction(t, adminDB, account)
				defer held.Rollback(ctx)
				var root, batch uuid.UUID
				if err := held.QueryRow(ctx, `SELECT job_id,id FROM app.workout_upload_batches WHERE session_id=$1`, mustUUID(t, pending.Id)).Scan(&root, &batch); err != nil {
					t.Fatal(err)
				}
				cleanupTargets = append(cleanupTargets, batch)
				if _, err := held.Exec(ctx, `SELECT id FROM app.jobs WHERE id=$1 FOR UPDATE`, root); err != nil {
					t.Fatal(err)
				}
				if _, err := held.Exec(ctx, `SELECT id FROM app.workout_upload_sessions WHERE id=$1 FOR SHARE`, mustUUID(t, pending.Id)); err != nil {
					t.Fatal(err)
				}
				path := create + "/" + pending.Id + "/cancellation"
				if command == "job" {
					path = "/api/jobs/" + apicore.CompactUUID(root) + "/cancellation"
				}
				response := make(chan *httptest.ResponseRecorder, 1)
				go func() { response <- call("POST", path, "{}", token, "application/json") }()
				select {
				case result := <-response:
					if result.Code != 200 {
						t.Fatal(result.Code, result.Body.String())
					}
					if command == "session" {
						if receipt := decode(result, 200); receipt.State != "canceled" {
							t.Fatal(receipt.State)
						}
					}
				case <-time.After(3 * time.Second):
					_ = held.Rollback(ctx)
					<-response
					t.Fatal("cancellation acknowledgement waited for ingest transaction locks")
				}
				var rawState string
				if err := held.QueryRow(ctx, `SELECT state FROM app.workout_upload_sessions WHERE id=$1`, mustUUID(t, pending.Id)).Scan(&rawState); err != nil || rawState != "receiving" {
					t.Fatal("physical cancellation should remain asynchronous", rawState, err)
				}
				result := call("GET", "/api/jobs/"+apicore.CompactUUID(root), "", token, "")
				var canceling generated.JobDetail
				if err := json.Unmarshal(result.Body.Bytes(), &canceling); result.Code != 200 || err != nil || !canceling.CancelRequested || canceling.Status != "running" {
					t.Fatal("acknowledged intent not presented as Canceling", result.Body.String(), err)
				}
				_ = held.Rollback(ctx)
				maintenance := workerapp.NewUploadMaintenanceRunner(workerDB, server.Config.ScratchStorageRoot, 24*time.Hour, logger)
				if _, err := maintenance.RunOnce(ctx); err != nil {
					t.Fatal(err)
				}
				result = call("GET", "/api/jobs/"+apicore.CompactUUID(root), "", token, "")
				if err := json.Unmarshal(result.Body.Bytes(), &canceling); result.Code != 200 || err != nil || canceling.Status != "canceled" {
					t.Fatal("background cancellation did not settle", result.Body.String(), err)
				}
			})
		}
		maintenance := workerapp.NewUploadMaintenanceRunner(workerDB, server.Config.ScratchStorageRoot, 24*time.Hour, logger)
		for i := 0; i < 64; i++ {
			tx := apitestutil.IntegrationAccountTransaction(t, adminDB, account)
			var pending int
			err := tx.QueryRow(ctx, `SELECT count(*) FROM app.workout_upload_batches WHERE id=ANY($1) AND cleanup_state<>'complete'`, cleanupTargets).Scan(&pending)
			_ = tx.Rollback(ctx)
			if err != nil {
				t.Fatal(err)
			}
			if pending == 0 {
				break
			}
			if i == 63 {
				t.Fatal("synthetic canceled upload cleanup did not finish")
			}
			if _, err := maintenance.RunOnce(ctx); err != nil {
				t.Fatal(err)
			}
		}
	}
}

func mustUUID(t *testing.T, value string) uuid.UUID {
	t.Helper()
	id, valid := apicore.ParseCompactUUID(value)
	if !valid {
		t.Fatal(value)
	}
	return id
}

type pacedUploadBody struct {
	body    *strings.Reader
	delay   time.Duration
	started chan struct{}
}

func (body *pacedUploadBody) Read(buffer []byte) (int, error) {
	if body.started != nil {
		close(body.started)
		body.started = nil
	}
	if body.body.Len() == 0 {
		return 0, io.EOF
	}
	if len(buffer) == 0 {
		return 0, nil
	}
	time.Sleep(body.delay)
	return body.body.Read(buffer[:1])
}

type partialFailureBody struct {
	started chan struct{}
	gate    chan struct{}
	sent    bool
}

func (body *partialFailureBody) Read(buffer []byte) (int, error) {
	if !body.sent {
		body.sent = true
		buffer[0] = 'x'
		return 1, nil
	}
	close(body.started)
	<-body.gate
	return 0, io.ErrUnexpectedEOF
}

type gatedBody struct {
	started chan struct{}
	gate    chan struct{}
	reader  *strings.Reader
}

func (b *gatedBody) Read(buffer []byte) (int, error) {
	if b.reader == nil {
		close(b.started)
		<-b.gate
		b.reader = strings.NewReader("{}")
	}
	return b.reader.Read(buffer)
}
