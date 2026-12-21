package sync

import (
	"testing"

	"github.com/erhhung/workouts-explorer/api/generated"
)

func TestProcessingProgress(t *testing.T) {
	four, zero := int64(4), int64(0)
	for _, test := range []struct {
		name           string
		status         generated.JobStatus
		progress       generated.JobProgress
		planned        *int64
		found          bool
		current, total int64
		known          bool
	}{
		{"frozen skips not walked yet", "running", generated.JobProgress{Total: 1709, FilesDiscovered: 1709}, &four, true, 0, 4, true},
		{"parsed unchanged still counts", "succeeded", generated.JobProgress{Current: 1709, Total: 1709, FilesSkipped: 1705, FilesSucceeded: 4, WorkoutsUnchanged: 2}, &four, true, 4, 4, true},
		{"failure counted once", "running", generated.JobProgress{Current: 1708, Total: 1709, FilesSkipped: 1705, FilesSucceeded: 2, FilesFailed: 1}, &four, true, 3, 4, true},
		{"discovery incomplete", "running", generated.JobProgress{Total: 1709, FilesSucceeded: 2}, nil, true, 2, 0, false},
		{"known empty scope", "running", generated.JobProgress{Total: 1709, FilesSkipped: 1705}, &zero, true, 0, 0, true},
		{"retained history", "succeeded", generated.JobProgress{Current: 1709, Total: 1709, FilesSkipped: 1705, FilesSucceeded: 4}, nil, false, 4, 4, true},
		{"canceled keeps scope", "canceled", generated.JobProgress{Current: 1707, Total: 1709, FilesSkipped: 1705, FilesSucceeded: 2}, &four, true, 2, 4, true},
	} {
		t.Run(test.name, func(t *testing.T) {
			got := processingProgress(test.progress, test.status, test.planned, test.found)
			if got.Current != test.current || got.Total != test.total || got.TotalKnown == nil || *got.TotalKnown != test.known {
				t.Fatalf("progress=%+v", got)
			}
			if got.FilesSkipped != test.progress.FilesSkipped || got.FilesSucceeded != test.progress.FilesSucceeded || got.FilesFailed != test.progress.FilesFailed {
				t.Fatal("raw file outcomes were modified")
			}
		})
	}
}
