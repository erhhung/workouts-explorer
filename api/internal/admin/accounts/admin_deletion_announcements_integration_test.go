package accounts_test

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func seedDeletionScopes(t *testing.T, owner *pgxpool.Pool, account, source uuid.UUID) {
	t.Helper()
	ctx := context.Background()
	var inventoryCurrent bool
	if err := owner.QueryRow(ctx, `WITH actual AS (
		SELECT array_agg(c.relname::text ORDER BY c.relname) AS names FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid
		WHERE c.relnamespace='app'::regnamespace AND c.relkind IN('r','p') AND a.attname='account_id' AND NOT a.attisdropped),
		expected AS (SELECT array_agg(name ORDER BY name) AS names FROM unnest(app.account_purge_tables()||ARRAY['audit_records','users'])name WHERE name<>'coverage_retry_attempts')
		SELECT actual.names IS NOT DISTINCT FROM expected.names FROM actual,expected`).Scan(&inventoryCurrent); err != nil || !inventoryCurrent {
		t.Fatalf("purge inventory does not cover the current schema: %v", err)
	}
	tx := apitestutil.IntegrationAccountTransaction(t, owner, account)
	defer tx.Rollback(ctx)
	contextID, entityID := uuid.New(), uuid.New()
	for _, item := range []struct {
		query string
		args  []any
	}{
		{`INSERT INTO app.source_sync_schedules(source_id,account_id,local_time,timezone,next_run_at) VALUES($1,$2,'06:30','UTC',clock_timestamp()+interval '1 day') ON CONFLICT(source_id) DO UPDATE SET local_time=EXCLUDED.local_time,timezone=EXCLUDED.timezone,next_run_at=EXCLUDED.next_run_at`, []any{source, account}},
		{`INSERT INTO app.coverage_display_contexts(account_id,id,generation,revision,start_date,end_date) VALUES($1,$2,1,1,'2026-01-01','2026-12-31')`, []any{account, contextID}},
		{`INSERT INTO app.coverage_display_entities(account_id,context_id,canonical_id,entity_kind,broad_class,range_workout_count,all_time_workout_count) VALUES($1,$2,$3,'path','road',0,0)`, []any{account, contextID, entityID}},
		{`INSERT INTO app.coverage_language_contexts(account_id,context_id) VALUES($1,$2)`, []any{account, contextID}},
		{`INSERT INTO app.coverage_language_entities(account_id,context_id,entity_id,english_name) VALUES($1,$2,$3,'Private fixture street')`, []any{account, contextID, entityID}},
	} {
		if _, err := tx.Exec(ctx, item.query, item.args...); err != nil {
			t.Fatal(err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
}

func prepareDeletionAnnouncements(t *testing.T, owner, db *pgxpool.Pool, handler http.Handler, admin, deleted, survivor uuid.UUID) func(bool) {
	t.Helper()
	ctx := context.Background()
	token := apitestutil.InsertTestSession(t, db, admin, "bearer", "")
	request := func(method, path string, input any) *httptest.ResponseRecorder {
		t.Helper()
		var body string
		if input != nil {
			encoded, err := json.Marshal(input)
			if err != nil {
				t.Fatal(err)
			}
			body = string(encoded)
		}
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		r.Header.Set("Authorization", "Bearer "+token)
		if input != nil {
			r.Header.Set("Content-Type", "application/json")
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}
	type announcement struct {
		id       uuid.UUID
		status   string
		audience string
		shared   bool
	}
	var records []announcement
	create := func(status, delivery, audience string, shared bool) {
		t.Helper()
		id := uuid.New()
		ids := []string{apicore.CompactUUID(deleted)}
		if shared {
			ids = append(ids, apicore.CompactUUID(survivor))
		}
		if audience == "all" {
			ids = []string{}
		}
		action := "publish"
		if status == "draft" {
			action = "draft"
		}
		input := map[string]any{"revision": 0, "action": action, "delivery": delivery, "audience": audience, "audienceIds": ids,
			"importance": "informational", "subject": "Deletion fixture", "message": "Retained announcement", "frequency": nil, "expiresAt": nil}
		if delivery == "banner" {
			input["frequency"], input["expiresAt"] = "now-every-signin", time.Now().Add(time.Hour).UTC().Format(time.RFC3339)
			if status == "posted" && audience == "specific" && !shared {
				input["frequency"] = "next-signin"
			}
		}
		path := "/api/admin/announcements/" + apicore.CompactUUID(id)
		w := request("PUT", path, input)
		if w.Code != 200 {
			t.Fatalf("create %s: %d %s", status, w.Code, w.Body.String())
		}
		apitestutil.ValidateRecordedResponse(t, "PUT", path, w)
		if status == "expired" {
			if _, err := owner.Exec(ctx, `UPDATE app.announcements SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1`, id); err != nil {
				t.Fatal(err)
			}
		} else if status == "rescinded" {
			w := request("POST", path+"/commands", map[string]any{"revision": 1, "action": "rescind"})
			if w.Code != 200 {
				t.Fatal("rescind fixture", w.Code, w.Body.String())
			}
		}
		if status == "queued" {
			status = "draft"
		}
		records = append(records, announcement{id, status, audience, shared})
	}
	for _, status := range []string{"posted", "expired", "draft", "rescinded"} {
		create(status, "banner", "specific", false)
	}
	create("posted", "banner", "specific", true)
	create("posted", "banner", "all", false)
	create("sent", "email", "specific", false)
	create("sent", "email", "specific", true)
	sender := &apitestutil.RecordingSender{}
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	for i := 0; i < 3; i++ {
		worked, err := apicore.DeliverAnnouncementEmail(ctx, db, sender, logger)
		if err != nil || !worked {
			t.Fatalf("deliver synthetic announcement: %t %v", worked, err)
		}
	}
	create("draft", "email", "specific", false)
	create("queued", "email", "specific", false)
	deletedSession := apitestutil.InsertTestSession(t, db, deleted, "bearer", "")
	deletedRequest := httptest.NewRequest("GET", "/api/announcements", nil)
	deletedRequest.Header.Set("Authorization", "Bearer "+deletedSession)
	deletedResponse := httptest.NewRecorder()
	handler.ServeHTTP(deletedResponse, deletedRequest)
	if deletedResponse.Code != 200 {
		t.Fatalf("record banner receipt before deletion: %d %s", deletedResponse.Code, deletedResponse.Body.String())
	}
	survivorToken := apitestutil.InsertTestSession(t, db, survivor, "bearer", "")
	checkedEmptyActions := false
	return func(removed bool) {
		t.Helper()
		for _, record := range records {
			path := "/api/admin/announcements/" + apicore.CompactUUID(record.id)
			w := request("GET", path, nil)
			if w.Code != 200 {
				t.Fatalf("read retained announcement: %d %s", w.Code, w.Body.String())
			}
			apitestutil.ValidateRecordedResponse(t, "GET", path, w)
			var result struct {
				Status, Audience string
				AudienceIDs      []string `json:"audienceIds"`
			}
			if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
				t.Fatal(err)
			}
			if result.Status != record.status || result.Audience != record.audience {
				t.Fatalf("announcement changed after principal removal: %+v", result)
			}
			count := 0
			if record.audience == "specific" {
				if !removed {
					count++
				}
				if record.shared {
					count++
				}
			}
			if len(result.AudienceIDs) != count || removed && strings.Contains(w.Body.String(), apicore.CompactUUID(deleted)) {
				t.Fatalf("deleted identity remained or audience broadened: %s", w.Body.String())
			}
		}
		for _, sort := range []string{"audience", "status", "created-at", "expires-at"} {
			path := fmt.Sprintf("/api/admin/announcements?page=1&pageSize=25&sort=%s&direction=asc", sort)
			w := request("GET", path, nil)
			if w.Code != 200 {
				t.Fatalf("list after audience change: %d %s", w.Code, w.Body.String())
			}
			apitestutil.ValidateRecordedResponse(t, "GET", path, w)
		}
		ownerRequest := httptest.NewRequest("GET", "/api/announcements", nil)
		ownerRequest.Header.Set("Authorization", "Bearer "+survivorToken)
		ownerResponse := httptest.NewRecorder()
		handler.ServeHTTP(ownerResponse, ownerRequest)
		if ownerResponse.Code != 200 {
			t.Fatalf("surviving audience cannot read banners: %d %s", ownerResponse.Code, ownerResponse.Body.String())
		}
		apitestutil.ValidateRecordedResponse(t, "GET", "/api/announcements", ownerResponse)
		var banners struct{ Items []struct{ ID string } }
		if err := json.Unmarshal(ownerResponse.Body.Bytes(), &banners); err != nil || len(banners.Items) != 2 {
			t.Fatalf("empty specific audience leaked or survivor lost banners: %s %v", ownerResponse.Body.String(), err)
		}
		if removed {
			var retained int
			if err := owner.QueryRow(ctx, `SELECT (SELECT count(*) FROM app.announcement_audiences WHERE principal_id=$1)
				+(SELECT count(*) FROM app.announcement_banner_deliveries WHERE principal_id=$1)
				+(SELECT count(*) FROM app.announcement_email_deliveries WHERE principal_id=$1)`, deleted).Scan(&retained); err != nil || retained != 0 {
				t.Fatalf("private announcement receipts retained: %d %v", retained, err)
			}
			if worked, err := apicore.DeliverAnnouncementEmail(ctx, db, sender, logger); err != nil || worked {
				t.Fatalf("deleted recipient retained e-mail work: %t %v", worked, err)
			}
			if !checkedEmptyActions {
				path := "/api/admin/announcements/" + apicore.CompactUUID(records[0].id)
				input := map[string]any{"revision": 1, "action": "publish", "delivery": "banner", "audience": "specific",
					"audienceIds": []string{apicore.CompactUUID(deleted)}, "importance": "informational", "frequency": "next-signin",
					"expiresAt": time.Now().Add(time.Hour).UTC().Format(time.RFC3339), "subject": "Deletion fixture", "message": "Retained announcement"}
				w := request("PUT", path, input)
				if w.Code != 400 {
					t.Fatalf("stale recipient should be a field error, not an API failure: %d %s", w.Code, w.Body.String())
				}
				apitestutil.ValidateRecordedResponse(t, "PUT", path, w)
				input["action"], input["audienceIds"] = "draft", []string{}
				w = request("PUT", path, input)
				if w.Code != 200 {
					t.Fatalf("empty audience could not be saved as draft: %d %s", w.Code, w.Body.String())
				}
				apitestutil.ValidateRecordedResponse(t, "PUT", path, w)
				records[0].status = "draft"
				checkedEmptyActions = true
			}
		}
	}
}
