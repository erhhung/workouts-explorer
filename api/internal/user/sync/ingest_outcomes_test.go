package sync_test

import (
	"context"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	syncapi "github.com/erhhung/workouts-explorer/api/internal/user/sync"
	"github.com/google/uuid"
)

func TestIngestPresentationStatus(t *testing.T) {
	for _, kind := range []string{"manual-ingest", "scheduled-ingest", "manual-ingest-source", "scheduled-ingest-source", "coverage-update", "coverage-update-route", "workout-deletion", "source_check", "unknown"} {
		for _, status := range []string{"queued", "running", "succeeded", "partially-succeeded", "failed", "canceled"} {
			for _, test := range apitestutil.IngestOutcomeProgressCases {
				t.Run(kind+"/"+status+"/"+test.Name, func(t *testing.T) {
					want := status
					ingest := kind == "manual-ingest" || kind == "scheduled-ingest" || kind == "manual-ingest-source" || kind == "scheduled-ingest-source"
					if ingest && (status == "failed" || status == "partially-succeeded") {
						want = "failed"
						if test.Imported {
							want = "partially-succeeded"
						}
					}
					if got := syncapi.IngestPresentationStatus(kind, status, test.Progress); got != want {
						t.Fatalf("status=%s want=%s progress=%+v", got, want, test.Progress)
					}
					if !ingest {
						return
					}
					row := make(apitestutil.ActivityDisplayRow, 60)
					id := uuid.New()
					row[0], row[2], row[3] = id, kind, status
					row[15], row[16], row[17], row[18] = test.Progress.FilesDiscovered, test.Progress.FilesSkipped, test.Progress.FilesSucceeded, test.Progress.FilesFailed
					row[19] = test.Progress.UploadsFailed
					row[20], row[21], row[22], row[23] = test.Progress.WorkoutsCreated, test.Progress.WorkoutsUpdated, test.Progress.WorkoutsUnchanged, test.Progress.WorkoutsRejected
					failure := "source-file-invalid"
					row[10] = &failure
					detail, gotKind, err := syncapi.ScanJobDetail(row)
					if err != nil || gotKind != kind || string(detail.Status) != status || detail.Progress != test.Progress || detail.FailureCode == nil || *detail.FailureCode != failure {
						t.Fatalf("scan changed execution evidence: %+v kind=%s err=%v", detail, gotKind, err)
					}
					assertDisplay := func(display *generated.JobDisplayStatus) {
						t.Helper()
						if want == status {
							if display != nil {
								t.Fatalf("redundant displayStatus=%s", *display)
							}
						} else if display == nil || string(*display) != want {
							t.Fatalf("displayStatus=%v want=%s", display, want)
						}
					}
					assertDisplay(detail.DisplayStatus)
					if kind == "manual-ingest-source" || kind == "scheduled-ingest-source" {
						return
					}
					syncRow := make(apitestutil.ActivityDisplayRow, 19)
					syncRow[0], syncRow[1], syncRow[2] = id, kind, generated.JobStatus(status)
					copy(syncRow[9:13], row[15:19])
					copy(syncRow[13:], row[20:26])
					item, err := syncapi.ReadDataSyncJob(context.Background(), apitestutil.ActivityDisplayTx{Total: syncRow}, status == "queued" || status == "running")
					if err != nil || string(item.Status) != status || item.Progress != test.Progress {
						t.Fatalf("snapshot changed execution evidence: %+v err=%v", item, err)
					}
					assertDisplay(item.DisplayStatus)
				})
			}
		}
	}
}

func TestIngestNotificationProjectionPreservesEvidence(t *testing.T) {
	const genericPartial = "Data sync partially completed. One or more sources could not finish. Successfully imported data has been kept. You can retry this sync."
	const filePartial = "Data sync partially completed. Some source files could not be processed. Successfully imported data has been kept. You can retry this sync."
	const failed = "Data sync could not be completed. Check the source details, then retry this sync."
	for _, test := range []struct {
		name, notificationType, kind, status string
		created, updated                     int64
		fileOnly                             bool
		severity, title, message             string
	}{
		{"historical file failure", "ingest-terminal", "manual-ingest", "failed", 516, 0, true, "warning", "Data sync partially completed", filePartial},
		{"historical source failure", "ingest-terminal", "scheduled-ingest", "failed", 0, 33, false, "warning", "Data sync partially completed", genericPartial},
		{"historical empty partial", "ingest-terminal", "manual-ingest", "partially-succeeded", 0, 0, true, "error", "Data sync failed", failed},
		{"current partial", "ingest-terminal", "manual-ingest", "partially-succeeded", 1, 0, true, "info", "Stored title", "Stored message"},
		{"current failed", "ingest-terminal", "manual-ingest", "failed", 0, 0, true, "info", "Stored title", "Stored message"},
		{"successful empty", "ingest-terminal", "manual-ingest", "succeeded", 0, 0, false, "info", "Stored title", "Stored message"},
		{"canceled with imports", "ingest-terminal", "manual-ingest", "canceled", 1, 0, true, "info", "Stored title", "Stored message"},
		{"source connection failure", "source-connection-failed", "manual-ingest", "failed", 1, 0, true, "info", "Stored title", "Stored message"},
		{"deletion", "workout-deletion-terminal", "workout-deletion", "partially-succeeded", 0, 0, true, "info", "Stored title", "Stored message"},
		{"coverage", "ingest-terminal", "coverage-update", "failed", 1, 0, true, "info", "Stored title", "Stored message"},
		{"missing job", "ingest-terminal", "", "", 0, 0, false, "info", "Stored title", "Stored message"},
	} {
		for _, state := range []generated.NotificationState{generated.Unresolved, generated.Remind, generated.Dismissed, generated.Resolved} {
			t.Run(test.name+"/"+string(state), func(t *testing.T) {
				id, job, source := uuid.New(), uuid.New(), uuid.New()
				created := time.Date(2024, 1, 1, 0, 0, 0, 0, time.UTC)
				updated, resolved, remind := created.Add(time.Hour), created.Add(2*time.Hour), created.Add(3*time.Hour)
				row := apitestutil.ActivityDisplayRow{id, test.notificationType, generated.NotificationSeverityInfo, state, generated.NotificationSubjectTypeJob,
					&job, &job, &source, "Stored title", "Stored message", created, updated, &resolved, &remind,
					test.kind, test.status, test.created, test.updated, test.fileOnly}
				want := generated.Notification{Id: apicore.CompactUUID(id), Type: test.notificationType, Severity: generated.NotificationSeverity(test.severity), State: state,
					SubjectType: generated.NotificationSubjectTypeJob, SubjectId: apicore.StringPointer(apicore.CompactUUID(job)), JobId: apicore.StringPointer(apicore.CompactUUID(job)), SourceId: apicore.StringPointer(apicore.CompactUUID(source)),
					Title: test.title, Message: test.message, CreatedAt: created, UpdatedAt: updated, ResolvedAt: &resolved, RemindAt: &remind}
				item, err := syncapi.ScanNotification(row)
				if err != nil || !reflect.DeepEqual(item, want) {
					t.Fatalf("notification=%+v want=%+v err=%v", item, want, err)
				}
				var queries []string
				tx := apitestutil.ActivityDisplayTx{Rows: []apitestutil.ActivityDisplayRow{row, row}, Total: row, Queries: &queries}
				items, err := syncapi.ReadNotifications(context.Background(), tx, "active", 2, 1)
				if err != nil || len(items) != 2 || !reflect.DeepEqual(items[0], want) || !reflect.DeepEqual(items[1], want) || len(queries) != 1 {
					t.Fatalf("bounded notification reader=%+v queries=%d err=%v", items, len(queries), err)
				}
				if strings.Contains(queries[0], "SELECT *") || !strings.Contains(queries[0], "LIMIT $3 OFFSET $4)") || !strings.Contains(queries[0], "j.account_id=n.account_id") || !strings.Contains(queries[0], "file.account_id=child.account_id") {
					t.Fatal("notification projection must be page-bounded and account-scoped")
				}
				item, err = syncapi.ReadNotificationByID(context.Background(), tx, id)
				if err != nil || !reflect.DeepEqual(item, want) || len(queries) != 2 {
					t.Fatalf("notification by ID=%+v queries=%d err=%v", item, len(queries), err)
				}
			})
		}
	}
}
