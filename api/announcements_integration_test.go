package api

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	netmail "net/mail"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

type announcementTestMail struct {
	sent       []string
	recipients []netmail.Address
	subjects   []string
	bodies     []string
	important  []bool
	fail       bool
}

func (m *announcementTestMail) Send(ctx context.Context, to netmail.Address, subject, body string) error {
	if m.fail {
		m.fail = false
		return context.DeadlineExceeded
	}
	m.sent = append(m.sent, to.Address)
	m.recipients = append(m.recipients, to)
	m.subjects = append(m.subjects, subject)
	m.bodies = append(m.bodies, body)
	important, _ := ctx.Value(mailHighImportance{}).(bool)
	m.important = append(m.important, important)
	return nil
}

func TestAnnouncementsPostgreSQL(t *testing.T) {
	raw := os.Getenv("MIGRATION_DATABASE_URL")
	if !strings.Contains(raw, "workouts_admin_test_announcements") {
		t.Skip("isolated announcement fixture required")
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	owner, err := pgxpool.New(ctx, raw)
	if err != nil {
		t.Fatal(err)
	}
	defer owner.Close()
	config, err := pgxpool.ParseConfig(raw)
	if err != nil {
		t.Fatal(err)
	}
	config.ConnConfig.User = "workouts_api"
	db, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var admin uuid.UUID
	if err := owner.QueryRow(ctx, `SELECT principal_id FROM app.administrators LIMIT 1`).Scan(&admin); err != nil {
		t.Fatal(err)
	}
	if _, err := owner.Exec(ctx, `DELETE FROM app.announcements`); err != nil {
		t.Fatal(err)
	}
	adminToken := insertTestSession(t, db, admin, "bearer", "")
	user := func(name string) uuid.UUID {
		t.Helper()
		p, a := uuid.New(), uuid.New()
		tx, err := owner.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer tx.Rollback(ctx)
		for _, item := range []struct {
			sql  string
			args []any
		}{
			{`INSERT INTO app.accounts(id) VALUES($1)`, []any{a}},
			{`INSERT INTO app.authentication_principals(id,role,username,canonical_username,email,canonical_email,canonicalization_version,password_hash,full_name) VALUES($1,'user',$2,$2,$3,$3,1,'test-only', $2)`, []any{p, name, name + "@example.test"}},
			{`INSERT INTO app.users(principal_id,account_id) VALUES($1,$2)`, []any{p, a}},
		} {
			if _, err := tx.Exec(ctx, item.sql, item.args...); err != nil {
				t.Fatal(err)
			}
		}
		if err := tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
		return p
	}
	suffix := uuid.NewString()[:8]
	first, second, inactive := user("first-"+suffix), user("second-"+suffix), user("inactive-"+suffix)
	fullName := "Avery Fullname " + suffix
	if _, err := owner.Exec(ctx, `UPDATE app.authentication_principals SET full_name=$2 WHERE id=$1`, first, fullName); err != nil {
		t.Fatal(err)
	}
	if _, err := owner.Exec(ctx, `UPDATE app.authentication_principals SET disabled_at=clock_timestamp() WHERE id=$1`, inactive); err != nil {
		t.Fatal(err)
	}
	oldA, oldB := insertTestSession(t, db, first, "bearer", ""), insertTestSession(t, db, second, "bearer", "")
	server := integrationServer(t, db, &recordingSender{})
	handler, err := NewHandlerContext(ctx, server.config, db, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	call := func(token, method, path string, body any) *httptest.ResponseRecorder {
		t.Helper()
		var text string
		if body != nil {
			encoded, _ := json.Marshal(body)
			text = string(encoded)
		}
		request := httptest.NewRequest(method, path, strings.NewReader(text))
		if token != "" {
			request.Header.Set("Authorization", "Bearer "+token)
		}
		if body != nil {
			request.Header.Set("Content-Type", "application/json")
		}
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		return response
	}
	save := func(id uuid.UUID, revision int64, frequency, audience, message, action string, recipients []uuid.UUID, delivery string) map[string]any {
		t.Helper()
		ids := []string{}
		for _, p := range recipients {
			ids = append(ids, compactUUID(p))
		}
		var expires any = time.Now().Add(time.Hour).UTC().Format(time.RFC3339)
		var freq any = frequency
		if delivery == "email" {
			expires = nil
			freq = nil
		}
		response := call(adminToken, "PUT", "/api/admin/announcements/"+compactUUID(id), map[string]any{"revision": revision, "action": action, "delivery": delivery, "audience": audience, "audienceIds": ids, "importance": "attention", "frequency": freq, "expiresAt": expires, "subject": "Announcement test", "message": message})
		if response.Code != 200 {
			t.Fatalf("save %s: %d %s", delivery, response.Code, response.Body.String())
		}
		var value map[string]any
		if err := json.Unmarshal(response.Body.Bytes(), &value); err != nil {
			t.Fatal(err)
		}
		return value
	}
	banners := func(token string) []map[string]any {
		t.Helper()
		response := call(token, "GET", "/api/announcements", nil)
		if response.Code != 200 {
			t.Fatalf("banners: %d %s", response.Code, response.Body.String())
		}
		var body struct {
			Items []map[string]any `json:"items"`
		}
		if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		return body.Items
	}
	contains := func(items []map[string]any, message string) bool {
		for _, item := range items {
			if item["message"] == message {
				return true
			}
		}
		return false
	}
	every := uuid.New()
	save(every, 0, "every_signin", "all", "Every", "publish", nil, "banner")
	if contains(banners(oldA), "Every") {
		t.Fatal("old session received sign-in-only banner")
	}
	newA := insertTestSession(t, db, first, "bearer", "")
	if !contains(banners(newA), "Every") {
		t.Fatal("new sign-in did not receive banner")
	}
	next := uuid.New()
	save(next, 0, "next_signin", "specific", "Next", "publish", []uuid.UUID{first}, "banner")
	one := insertTestSession(t, db, first, "bearer", "")
	two := insertTestSession(t, db, first, "bearer", "")
	if !contains(banners(one), "Next") || !contains(banners(one), "Next") || contains(banners(two), "Next") || contains(banners(oldB), "Next") {
		t.Fatal("next-sign-in receipt or audience fence failed")
	}
	drafted := save(next, 1, "next_signin", "specific", "Next", "draft", []uuid.UUID{first}, "banner")
	if drafted["status"] != "draft" || contains(banners(one), "Next") {
		t.Fatal("saving posted banner as draft did not withdraw it")
	}
	reposted := save(next, 2, "next_signin", "specific", "Next again", "publish", []uuid.UUID{first}, "banner")
	if reposted["status"] != "posted" || contains(banners(one), "Next again") {
		t.Fatal("reposted sign-in banner leaked into existing session")
	}
	if !contains(banners(insertTestSession(t, db, first, "bearer", "")), "Next again") {
		t.Fatal("reposting did not reset next-sign-in eligibility")
	}
	now := uuid.New()
	value := save(now, 0, "now_every_signin", "all", "Now\nSecond line", "publish", nil, "banner")
	if !contains(banners(oldA), "Now\nSecond line") {
		t.Fatal("existing session missed immediate banner")
	}
	response := call(adminToken, "POST", "/api/admin/announcements/"+compactUUID(now)+"/commands", map[string]any{"action": "rescind", "revision": int(value["revision"].(float64))})
	if response.Code != 200 || contains(banners(oldA), "Now\nSecond line") {
		t.Fatal("rescind did not hide banner", response.Code, response.Body.String())
	}
	if _, err := owner.Exec(ctx, `UPDATE app.announcements SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1`, every); err != nil {
		t.Fatal(err)
	}
	if contains(banners(newA), "Every") {
		t.Fatal("expired banner visible")
	}
	draft := uuid.New()
	v := save(draft, 0, "every_signin", "specific", "", "draft", nil, "banner")
	if v["status"] != "draft" {
		t.Fatal(v)
	}
	emailDraft := uuid.New()
	save(emailDraft, 0, "", "all", "Unsent rescind guard", "draft", nil, "email")
	for _, item := range []struct {
		id       uuid.UUID
		revision int
	}{{now, 2}, {every, 1}, {draft, 1}, {emailDraft, 1}} {
		var beforeAudit, afterAudit int
		if err := owner.QueryRow(ctx, `SELECT count(*) FROM app.audit_records WHERE action='announcement.rescind' AND target_id=$1`, item.id).Scan(&beforeAudit); err != nil {
			t.Fatal(err)
		}
		blocked := call(adminToken, "POST", "/api/admin/announcements/"+compactUUID(item.id)+"/commands", map[string]any{"action": "rescind", "revision": item.revision})
		if blocked.Code != 409 || !strings.Contains(blocked.Body.String(), "Only a posted, unexpired banner") {
			t.Fatal("ineligible rescind was accepted", blocked.Code, blocked.Body.String())
		}
		var revision int
		if err := owner.QueryRow(ctx, `SELECT revision FROM app.announcements WHERE id=$1`, item.id).Scan(&revision); err != nil || revision != item.revision {
			t.Fatal("rejected rescind changed revision", err, revision)
		}
		if err := owner.QueryRow(ctx, `SELECT count(*) FROM app.audit_records WHERE action='announcement.rescind' AND target_id=$1`, item.id).Scan(&afterAudit); err != nil || afterAudit != beforeAudit {
			t.Fatal("rejected rescind wrote audit work", err, beforeAudit, afterAudit)
		}
	}
	list := call(adminToken, "GET", "/api/admin/announcements?page=1&pageSize=25&sort=createdAt&direction=desc", nil)
	if list.Code != 200 {
		t.Fatal(list.Code, list.Body.String())
	}
	audience := call(adminToken, "GET", "/api/admin/announcements/audience", nil)
	if audience.Code != 200 || strings.Contains(audience.Body.String(), compactUUID(inactive)) {
		t.Fatal("inactive audience listed", audience.Code, audience.Body.String())
	}
	for _, test := range []struct {
		token, path string
		want        int
	}{{"", "/api/admin/announcements", 401}, {oldA, "/api/admin/announcements", 403}, {adminToken, "/api/announcements", 403}} {
		if r := call(test.token, "GET", test.path, nil); r.Code != test.want {
			t.Fatal("authorization", test.path, r.Code)
		}
	}
	if _, err := db.Exec(ctx, `SELECT * FROM app.announcements`); err == nil {
		t.Fatal("API role directly read private announcement table")
	}
	email := uuid.New()
	mail := save(email, 0, "", "specific", "E-mail body", "publish", []uuid.UUID{first, second}, "email")
	if mail["status"] != "draft" || mail["mailState"] != "pending" {
		t.Fatal("queue insertion reported Sent", mail)
	}
	sender := &announcementTestMail{fail: true}
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	if _, err := deliverAnnouncementEmail(ctx, db, sender, logger); err != nil {
		t.Fatal(err)
	}
	if _, err := deliverAnnouncementEmail(ctx, db, sender, logger); err != nil || len(sender.sent) != 1 {
		t.Fatal("second recipient did not succeed after the first recipient failed", err, sender)
	}
	partialResponse := call(adminToken, "GET", "/api/admin/announcements/"+compactUUID(email), nil)
	var partial map[string]any
	_ = json.Unmarshal(partialResponse.Body.Bytes(), &partial)
	if partialResponse.Code != 200 || partial["status"] != "sent" || partial["mailState"] != "sent" || partial["sentCount"] != float64(1) || partial["recipientCount"] != float64(2) || partial["mailError"] != true {
		t.Fatal("one success must complete Send despite another recipient's error", partialResponse.Body.String())
	}
	firstSent := partial["createdAt"]
	if _, err := owner.Exec(ctx, `UPDATE app.announcements SET state='draft',sent_at=NULL WHERE id=$1`, email); err != nil {
		t.Fatal(err)
	}
	legacyResponse := call(adminToken, "GET", "/api/admin/announcements/"+compactUUID(email), nil)
	var legacy map[string]any
	_ = json.Unmarshal(legacyResponse.Body.Bytes(), &legacy)
	if legacy["status"] != "sent" || legacy["createdAt"] != firstSent {
		t.Fatal("legacy partial success was not projected as Sent", legacyResponse.Body.String())
	}
	partialEdit := call(adminToken, "PUT", "/api/admin/announcements/"+compactUUID(email), map[string]any{"revision": 1, "action": "draft", "delivery": "email", "audience": "specific", "audienceIds": []string{compactUUID(second)}, "importance": "informational", "subject": "Do not change", "message": "Do not change"})
	if partialEdit.Code != 409 {
		t.Fatal("partially sent e-mail was editable", partialEdit.Code, partialEdit.Body.String())
	}
	if _, err := owner.Exec(ctx, `UPDATE app.announcement_email_deliveries SET available_at=clock_timestamp() WHERE announcement_id=$1`, email); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 5; i++ {
		worked, err := deliverAnnouncementEmail(ctx, db, sender, logger)
		if err != nil {
			t.Fatal(err)
		}
		if !worked {
			break
		}
	}
	if len(sender.sent) != 2 || !sender.important[0] || !sender.important[1] {
		t.Fatal("mail fan-out or importance", sender)
	}
	for _, recipient := range sender.recipients {
		want := strings.TrimSuffix(recipient.Address, "@example.test")
		if recipient.Address == "first-"+suffix+"@example.test" {
			want = fullName
		}
		if recipient.Name != want {
			t.Fatal("announcement recipient full name missing", recipient)
		}
	}
	sent := call(adminToken, "GET", "/api/admin/announcements/"+compactUUID(email), nil)
	var actual map[string]any
	_ = json.Unmarshal(sent.Body.Bytes(), &actual)
	if sent.Code != 200 || actual["status"] != "sent" || actual["createdAt"] == actual["storedAt"] || actual["createdAt"] != firstSent {
		t.Fatal("actual sent time not recorded", sent.Code, actual)
	}
	if _, err := deliverAnnouncementEmail(ctx, db, sender, logger); err != nil || len(sender.sent) != 2 {
		t.Fatal("acknowledged mail resent", err)
	}
	deleteResponse := call(adminToken, "DELETE", fmt.Sprintf("/api/admin/announcements/%s?revision=1", compactUUID(email)), nil)
	if deleteResponse.Code != 204 {
		t.Fatal(deleteResponse.Code, deleteResponse.Body.String())
	}
	queued := uuid.New()
	save(queued, 0, "", "specific", "Inactive recipient", "publish", []uuid.UUID{first}, "email")
	if _, err := owner.Exec(ctx, `UPDATE app.authentication_principals SET disabled_at=clock_timestamp() WHERE id=$1`, first); err != nil {
		t.Fatal(err)
	}
	if _, err := deliverAnnouncementEmail(ctx, db, sender, logger); err != nil {
		t.Fatal(err)
	}
	unavailable := call(adminToken, "GET", "/api/admin/announcements/"+compactUUID(queued), nil)
	var skipped map[string]any
	_ = json.Unmarshal(unavailable.Body.Bytes(), &skipped)
	if skipped["status"] != "draft" || skipped["mailState"] != "failed" || len(sender.sent) != 2 {
		t.Fatal("inactive recipient was sent or falsely completed", skipped)
	}
	seen := map[string]bool{}
	for page := 1; page <= 2; page++ {
		response := call(adminToken, "GET", fmt.Sprintf("/api/admin/announcements?page=%d&pageSize=1&search=%s", page, url.QueryEscape(strings.ToLower(fullName))), nil)
		var result struct {
			Items []struct {
				ID            string                                    `json:"id"`
				AudienceUsers []struct{ ID, Username, FullName string } `json:"audienceUsers"`
			} `json:"items"`
			Pagination struct{ TotalItems, TotalPages int } `json:"pagination"`
		}
		if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil || response.Code != 200 || result.Pagination.TotalItems != 2 || result.Pagination.TotalPages != 2 || len(result.Items) != 1 {
			t.Fatal("full-name filtering must precede pagination", response.Code, response.Body.String(), err)
		}
		item := result.Items[0]
		if seen[item.ID] || len(item.AudienceUsers) != 1 || item.AudienceUsers[0].ID != compactUUID(first) || item.AudienceUsers[0].FullName != fullName || item.AudienceUsers[0].Username != "first-"+suffix {
			t.Fatal("resolved identities must include inactive recipients without page duplication", response.Body.String())
		}
		seen[item.ID] = true
	}
	cookie := insertTestSession(t, db, admin, "cookie", "announcement-cookie-csrf")
	csrfRequest := httptest.NewRequest("DELETE", "/api/admin/announcements/"+compactUUID(queued)+"?revision=1", nil)
	csrfRequest.AddCookie(&http.Cookie{Name: adminSessionCookieName, Value: cookie})
	csrfResponse := httptest.NewRecorder()
	handler.ServeHTTP(csrfResponse, csrfRequest)
	if csrfResponse.Code != 403 {
		t.Fatal("announcement cookie mutation lacked CSRF protection", csrfResponse.Code)
	}
	failedEdit := call(adminToken, "PUT", "/api/admin/announcements/"+compactUUID(queued), map[string]any{"revision": 1, "action": "draft", "delivery": "email", "audience": "specific", "audienceIds": []string{compactUUID(second)}, "importance": "informational", "subject": "Recovered subject", "message": "Recovered body"})
	var recovered map[string]any
	_ = json.Unmarshal(failedEdit.Body.Bytes(), &recovered)
	if failedEdit.Code != 200 || recovered["revision"] != float64(2) || recovered["status"] != "draft" || recovered["mailState"] != "idle" || recovered["recipientCount"] != float64(0) {
		t.Fatal("zero-success failed send could not return to an editable draft", failedEdit.Code, failedEdit.Body.String())
	}
	mutable := uuid.New()
	created := save(mutable, 0, "", "all", "Unsent original", "draft", nil, "email")
	if created["mailState"] != "idle" {
		t.Fatal("draft unexpectedly entered delivery", created)
	}
	editedInput := map[string]any{"revision": 1, "action": "draft", "delivery": "email", "audience": "specific", "audienceIds": []string{compactUUID(second)}, "importance": "informational", "subject": "Edited subject", "message": "Edited body"}
	editResponse := call(adminToken, "PUT", "/api/admin/announcements/"+compactUUID(mutable), editedInput)
	var edited map[string]any
	_ = json.Unmarshal(editResponse.Body.Bytes(), &edited)
	if editResponse.Code != 200 || edited["id"] != compactUUID(mutable) || edited["revision"] != float64(2) || edited["subject"] != "Edited subject" || edited["message"] != "Edited body" || edited["mailState"] != "idle" || edited["recipientCount"] != float64(0) {
		t.Fatal("unsent e-mail draft was not editable", editResponse.Code, editResponse.Body.String())
	}
	duplicate := call(adminToken, "PUT", "/api/admin/announcements/"+compactUUID(mutable), editedInput)
	var repeated map[string]any
	_ = json.Unmarshal(duplicate.Body.Bytes(), &repeated)
	if duplicate.Code != 200 || repeated["revision"] != float64(2) {
		t.Fatal("draft update retry was not idempotent", duplicate.Code, duplicate.Body.String())
	}
	for _, test := range []struct {
		id       uuid.UUID
		revision int
		delivery string
	}{{mutable, 2, "banner"}, {draft, 1, "email"}} {
		change := call(adminToken, "PUT", "/api/admin/announcements/"+compactUUID(test.id), map[string]any{"revision": test.revision, "action": "draft", "delivery": test.delivery, "audience": "all", "audienceIds": []string{}, "importance": "informational", "frequency": "every_signin", "expiresAt": time.Now().Add(time.Hour).UTC().Format(time.RFC3339), "subject": "Changed delivery", "message": "Changed delivery"})
		if change.Code != 409 || !strings.Contains(change.Body.String(), "Delivery cannot be changed") {
			t.Fatal("existing delivery could be changed", change.Code, change.Body.String())
		}
	}
	finalInput := map[string]any{"revision": 2, "action": "publish", "delivery": "email", "audience": "specific", "audienceIds": []string{compactUUID(second)}, "importance": "informational", "subject": "Final subject", "message": "Final send"}
	queuedEdit := call(adminToken, "PUT", "/api/admin/announcements/"+compactUUID(mutable), finalInput)
	var queuedValue map[string]any
	_ = json.Unmarshal(queuedEdit.Body.Bytes(), &queuedValue)
	if queuedEdit.Code != 200 || queuedValue["revision"] != float64(3) || queuedValue["mailState"] != "pending" {
		t.Fatal("edited draft could not be sent", queuedEdit.Code, queuedEdit.Body.String())
	}
	editedInput["revision"] = 3
	blocked := call(adminToken, "PUT", "/api/admin/announcements/"+compactUUID(mutable), editedInput)
	if blocked.Code != 409 {
		t.Fatal("queued e-mail content changed", blocked.Code, blocked.Body.String())
	}
	newSender := &announcementTestMail{}
	if _, err := deliverAnnouncementEmail(ctx, db, newSender, logger); err != nil || len(newSender.sent) != 1 || newSender.subjects[0] != "Final subject" || !strings.Contains(newSender.bodies[0], "Final send") {
		t.Fatal("edited content was not delivered", err, newSender)
	}
	blocked = call(adminToken, "PUT", "/api/admin/announcements/"+compactUUID(mutable), editedInput)
	if blocked.Code != 409 {
		t.Fatal("sent e-mail content changed", blocked.Code, blocked.Body.String())
	}
	sentRescind := call(adminToken, "POST", "/api/admin/announcements/"+compactUUID(mutable)+"/commands", map[string]any{"action": "rescind", "revision": 3})
	if sentRescind.Code != 409 {
		t.Fatal("sent e-mail could be rescinded", sentRescind.Code, sentRescind.Body.String())
	}
	t.Log("banner session/audience/revision/expiry, private role and actual mail completion verified")
}
