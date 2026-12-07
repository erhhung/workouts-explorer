package sync_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/erhhung/workouts-explorer/api/generated"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	syncapi "github.com/erhhung/workouts-explorer/api/internal/user/sync"
	"github.com/jackc/pgx/v5/pgconn"
)

func TestCoverageRetryConflictsAreSafeAndTyped(t *testing.T) {
	for _, test := range []struct{ code, message, reason string }{
		{"55000", "coverage retry requires a terminal parent", "not-terminal"},
		{"55000", "only the latest coverage attempt may be retried", "not-latest"},
		{"55000", "coverage retry target is busy; retry the latest attempt", "busy"},
		{"54001", "coverage retry limit reached", "retry-limit"},
		{"55000", "private-sql-canary /secret/path", "unavailable"},
		{"54001", "private-sql-canary /secret/path", "unavailable"},
		{"54001", "coverage retry requires a terminal parent", "unavailable"},
		{"55000", "coverage retry limit reached", "unavailable"},
		{"55000", "only the latest coverage attempt may be retried private-sql-canary", "unavailable"},
	} {
		reason := syncapi.CoverageRetryErrorReason(&pgconn.PgError{Code: test.code, Message: test.message})
		if reason != test.reason {
			t.Fatalf("%q mapped to %q, want %q", test.message, reason, test.reason)
		}
		response := httptest.NewRecorder()
		syncapi.WriteCoverageRetryConflict(response, httptest.NewRequest(http.MethodPost, "/api/jobs/test/retry", nil), reason)
		var problem generated.Problem
		if err := json.Unmarshal(response.Body.Bytes(), &problem); err != nil {
			t.Fatal(err)
		}
		if response.Code != http.StatusConflict || response.Header().Get("Content-Type") != "application/problem+json" ||
			problem.Type != "https://workouts-explorer.invalid/problems/coverage-retry/"+test.reason ||
			strings.Contains(response.Body.String(), "private-sql-canary") {
			t.Fatalf("unsafe conflict: %s", response.Body.String())
		}
	}
}

func TestCoverageParentPresentationStatus(t *testing.T) {
	if generated.JobStatus("superseded").Valid() || !generated.JobDisplayStatusSuperseded.Valid() {
		t.Fatal("superseded must remain display-only, not an execution status")
	}
	for _, test := range []struct {
		status  string
		running int
		want    string
	}{{"running", 0, "queued"}, {"running", 1, "running"}, {"running", 2, "running"}, {"queued", 0, "queued"}, {"failed", 0, "failed"}} {
		if got := syncapi.CoverageParentPresentationStatus(test.status, test.running); got != test.want {
			t.Errorf("coverageParentPresentationStatus(%q, %d) = %q, want %q", test.status, test.running, got, test.want)
		}
	}
}

func TestJobRequestsAreValidatedByActualRouter(t *testing.T) {
	handler := apitestutil.TestHandler(t)
	jobID := "018F8E7D7A4C7C03A1C23D4E5F607182"
	tests := []struct {
		method, path, body, contentType string
		want                            int
	}{
		{http.MethodGet, "/api/jobs", "", "", http.StatusUnauthorized},
		{http.MethodGet, "/api/jobs?status=superseded", "", "", http.StatusUnauthorized},
		{http.MethodGet, "/api/jobs?page=0", "", "", http.StatusBadRequest},
		{http.MethodGet, "/api/jobs?pageSize=1000", "", "", http.StatusUnauthorized},
		{http.MethodGet, "/api/jobs?pageSize=1001", "", "", http.StatusBadRequest},
		{http.MethodGet, "/api/jobs?status=invented", "", "", http.StatusBadRequest},
		{http.MethodGet, "/api/jobs?operation=invented", "", "", http.StatusBadRequest},
		{http.MethodGet, "/api/jobs/" + jobID, "", "", http.StatusUnauthorized},
		{http.MethodPost, "/api/jobs/" + jobID + "/cancellation", `{}`, "application/json", http.StatusUnauthorized},
		{http.MethodPost, "/api/jobs/" + jobID + "/cancellation", `{"reason":"raw"}`, "application/json", http.StatusBadRequest},
		{http.MethodPost, "/api/jobs/" + jobID + "/retry", `{}`, "application/json", http.StatusUnauthorized},
		{http.MethodPost, "/api/jobs/" + jobID + "/retry", `{"path":"/private/leak"}`, "application/json", http.StatusBadRequest},
		{http.MethodGet, "/api/jobs/" + jobID + "/files?pageSize=101", "", "", http.StatusBadRequest},
		{http.MethodGet, "/api/jobs/" + jobID + "/events", "", "", http.StatusUnauthorized},
		{http.MethodGet, "/api/jobs/" + jobID + "/logs", "", "", http.StatusUnauthorized},
		{http.MethodGet, "/api/data-sync", "", "", http.StatusUnauthorized},
		{http.MethodGet, "/api/notifications?state=unresolved", "", "", http.StatusUnauthorized},
		{http.MethodPost, "/api/notifications/" + jobID + "/dismissal", `{"raw":"hostile"}`, "application/json", http.StatusBadRequest},
	}
	for _, test := range tests {
		request := httptest.NewRequest(test.method, test.path, strings.NewReader(test.body))
		if test.contentType != "" {
			request.Header.Set("Content-Type", test.contentType)
		}
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		if response.Code != test.want {
			t.Fatalf("%s %s status=%d want=%d body=%s", test.method, test.path, response.Code, test.want, response.Body.String())
		}
		apitestutil.ValidateRecordedResponse(t, test.method, strings.Split(test.path, "?")[0], response)
	}
}

func TestRetryParametersAndFailureRedaction(t *testing.T) {
	rangeValue, err := syncapi.DecodeRetryIngestRange([]byte(`{"sourceId":"018F8E7D7A4C7C03A1C23D4E5F607182","generation":4,"mode":"bounded","startDate":"2026-01-01","endDate":"2026-01-02"}`))
	if err != nil || rangeValue.Mode != "bounded" || rangeValue.StartDate == nil || *rangeValue.StartDate != "2026-01-01" || !rangeValue.ReprocessAllFiles {
		t.Fatalf("range=%#v err=%v", rangeValue, err)
	}
	if _, err := syncapi.DecodeRetryIngestRange([]byte(`{"sourceId":"018F8E7D7A4C7C03A1C23D4E5F607182","generation":4,"mode":"incremental","path":"/private/leak"}`)); err == nil {
		t.Fatal("hostile unknown retry parameter was accepted")
	}
	hostile := "/private/leak"
	code, summary := syncapi.SafeJobFailure(&hostile)
	if code == nil || summary == nil || strings.Contains(*code+*summary, hostile) {
		t.Fatalf("hostile failure was not redacted: %v %v", code, summary)
	}
}

func TestRetryIngestReprocessingCompatibility(t *testing.T) {
	const source = `"sourceId":"018F8E7D7A4C7C03A1C23D4E5F607182","generation":4,`
	const bounded = source + `"mode":"bounded","startDate":"2026-01-01","endDate":"2026-01-02"`
	for _, test := range []struct {
		name, fields string
		valid, force bool
	}{
		{"legacy bounded", bounded, true, true},
		{"explicit false", bounded + `,"reprocessAllFiles":false`, true, false},
		{"explicit true", bounded + `,"reprocessAllFiles":true`, true, true},
		{"null", bounded + `,"reprocessAllFiles":null`, false, false},
		{"string", bounded + `,"reprocessAllFiles":"false"`, false, false},
		{"number", bounded + `,"reprocessAllFiles":1`, false, false},
		{"unknown", bounded + `,"unexpected":false`, false, false},
		{"unsupported schema 6", bounded + `,"legacySchema6":true`, false, false},
		{"schema 6 with false", bounded + `,"legacySchema6":true,"reprocessAllFiles":false`, false, false},
		{"schema 6 with true", bounded + `,"legacySchema6":true,"reprocessAllFiles":true`, false, false},
		{"incremental unchanged", source + `"mode":"incremental"`, true, false},
		{"incremental false", source + `"mode":"incremental","reprocessAllFiles":false`, false, false},
		{"incremental true", source + `"mode":"incremental","reprocessAllFiles":true`, false, false},
		{"incremental null", source + `"mode":"incremental","reprocessAllFiles":null`, false, false},
		{"missing end", source + `"mode":"bounded","startDate":"2026-01-01","reprocessAllFiles":false`, false, false},
		{"missing start", source + `"mode":"bounded","endDate":"2026-01-02","reprocessAllFiles":false`, false, false},
		{"zero generation", `"generation":0,"mode":"incremental"`, false, false},
		{"schema 5", source + `"legacySchema6":true`, false, false},
		{"bad date", source + `"mode":"bounded","startDate":"2026-02-30","endDate":"2026-03-01"`, false, false},
		{"reversed", source + `"mode":"bounded","startDate":"2026-01-02","endDate":"2026-01-01"`, false, false},
	} {
		t.Run(test.name, func(t *testing.T) {
			value, err := syncapi.DecodeRetryIngestRange([]byte(`{` + test.fields + `}`))
			if (err == nil) != test.valid || value.ReprocessAllFiles != test.force {
				t.Fatalf("range=%+v err=%v", value, err)
			}
		})
	}
	if _, err := syncapi.DecodeRetryIngestRange([]byte(`{` + bounded + `} {}`)); err == nil {
		t.Fatal("trailing JSON accepted")
	}
}

func TestCoverageFailureRedaction(t *testing.T) {
	for _, value := range []string{"coverage-route-invalid", "coverage-route-read-failed", "coverage-route-timeout",
		"coverage-route-too-large", "coverage-osm-unavailable", "coverage-persist-failed", "coverage-transient-failed"} {
		code, summary := syncapi.SafeJobFailure(&value)
		if code == nil || *code != value || summary == nil || *summary == "" {
			t.Fatalf("coverage failure %q mapped to %v/%v", value, code, summary)
		}
	}
	for value, want := range map[string]string{
		"coverage-osm-unavailable":  "Coverage map data could not be processed.",
		"coverage-transient-failed": "Coverage processing was interrupted by a transient database failure.",
	} {
		_, summary := syncapi.SafeJobFailure(&value)
		if summary == nil || *summary != want {
			t.Fatalf("coverage failure %q summary=%v want=%q", value, summary, want)
		}
	}
}

func TestICloudFailureReauthenticationGuidance(t *testing.T) {
	expired := "source-auth-expired"
	_, summary := syncapi.SafeJobFailure(&expired)
	if summary == nil || *summary != "iCloud access expired. Run `rclone config reconnect remote:`, then update source credentials." {
		t.Fatal("expired iCloud guidance lacks the reconnect command")
	}
	for _, value := range []string{"source-auth-failed", "source-adp-approval-required"} {
		code, summary := syncapi.SafeJobFailure(&value)
		if code == nil || *code != value || summary == nil || !strings.Contains(*summary, "externally") ||
			!strings.Contains(*summary, "update this source's credentials") {
			t.Fatalf("iCloud failure %q did not provide safe recovery guidance", value)
		}
	}
}
