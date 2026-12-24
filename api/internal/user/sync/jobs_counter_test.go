package sync_test

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/erhhung/workouts-explorer/api/generated"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	syncapi "github.com/erhhung/workouts-explorer/api/internal/user/sync"
	"github.com/google/uuid"
)

func TestJobRouteCounterSerialization(t *testing.T) {
	for _, kind := range []string{"manual-ingest", "scheduled-ingest", "manual-ingest-source", "scheduled-ingest-source"} {
		for _, known := range []bool{true, false} {
			t.Run(kind+"/known="+map[bool]string{true: "true", false: "false"}[known], func(t *testing.T) {
				row := make(apitestutil.ActivityDisplayRow, 60)
				row[0], row[2], row[3] = uuid.New(), kind, "running"
				row[20], row[21] = int64(516), int64(33)
				if known {
					created, updated := int64(491), int64(0)
					row[24], row[25] = &created, &updated
				}
				detail, _, err := syncapi.ScanJobDetail(row)
				if err != nil {
					t.Fatal(err)
				}
				encoded, err := json.Marshal(detail)
				if err != nil {
					t.Fatal(err)
				}
				if detail.Progress.WorkoutsCreated != 516 || detail.Progress.WorkoutsUpdated != 33 {
					t.Fatalf("totals lost: %s", encoded)
				}
				for _, field := range []string{`"workoutsCreatedWithRoute":491`, `"workoutsUpdatedWithRoute":0`} {
					count := strings.Count(string(encoded), field)
					if (known && count != 2) || (!known && count != 0) {
						t.Fatalf("nullable counter %s appears %d times: %s", field, count, encoded)
					}
				}
			})
		}
	}
}

func TestDataSyncRouteCounterScan(t *testing.T) {
	for _, active := range []bool{true, false} {
		for _, known := range []bool{true, false} {
			row := make(apitestutil.ActivityDisplayRow, 19)
			row[0], row[1], row[2] = uuid.New(), "scheduled-ingest", generated.JobStatus("running")
			row[13], row[14] = int64(516), int64(33)
			if known {
				created, updated := int64(491), int64(0)
				row[17], row[18] = &created, &updated
			}
			item, err := syncapi.ReadDataSyncJob(context.Background(), apitestutil.ActivityDisplayTx{Total: row}, active)
			if err != nil {
				t.Fatal(err)
			}
			if (item.Progress.WorkoutsCreatedWithRoute != nil) != known || (item.Progress.WorkoutsUpdatedWithRoute != nil) != known {
				t.Fatalf("nullable snapshot counters: %+v", item.Progress)
			}
		}
	}
}

func TestAbandonedUploadKeepsCanceledExecutionEvidence(t *testing.T) {
	row := make(apitestutil.ActivityDisplayRow, 60)
	row[0], row[2], row[3] = uuid.New(), "manual-upload", "canceled"
	abandoned := generated.JobDisplayStatusAbandoned
	row[50] = &abandoned
	detail, _, err := syncapi.ScanJobDetail(row)
	if err != nil || detail.Status != "canceled" || detail.DisplayStatus == nil || *detail.DisplayStatus != abandoned {
		t.Fatalf("abandonment projection changed execution evidence: %+v %v", detail, err)
	}
}
