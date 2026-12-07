package testsupport

import (
	"math"

	"github.com/erhhung/workouts-explorer/api/generated"
)

var IngestOutcomeProgressCases = []struct {
	Name     string                `json:"-"`
	Progress generated.JobProgress `json:"-"`
	Imported bool                  `json:"-"`
}{
	{"empty", generated.JobProgress{}, false},
	{"created only", generated.JobProgress{WorkoutsCreated: 1}, true},
	{"updated only", generated.JobProgress{WorkoutsUpdated: 1}, true},
	{"created and updated", generated.JobProgress{WorkoutsCreated: 516, WorkoutsUpdated: 33}, true},
	{"successful files only", generated.JobProgress{FilesDiscovered: 2, FilesSucceeded: 1, FilesFailed: 1}, false},
	{"skips only", generated.JobProgress{FilesDiscovered: 1, FilesSkipped: 1}, false},
	{"unchanged only", generated.JobProgress{WorkoutsUnchanged: 10}, false},
	{"rejected only", generated.JobProgress{WorkoutsRejected: 10}, false},
	{"all without writes", generated.JobProgress{FilesDiscovered: 3, FilesSucceeded: 1, FilesSkipped: 1, FilesFailed: 1, WorkoutsUnchanged: 10, WorkoutsRejected: 2}, false},
	{"large counters without sum overflow", generated.JobProgress{WorkoutsCreated: math.MaxInt64, WorkoutsUpdated: math.MaxInt64}, true},
}
