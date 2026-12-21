package worker

import (
	"reflect"
	"testing"
)

func TestDiscoverySummary(t *testing.T) {
	files := make([]sourceFile, 1709)
	for i := range files {
		files[i].action = "process"
		if i < 1705 {
			files[i].action = "skip"
		}
	}
	for _, test := range []struct {
		results    ingestResults
		processing int
	}{
		{ingestResults{}, 4},
		{ingestResults{filesSucceeded: 1, filesFailed: 1}, 2},
	} {
		got := discoverySummary(files, test.results)
		want := map[string]any{"scanned": 1709, "skipped": 1705, "processing": test.processing}
		if !reflect.DeepEqual(got, want) {
			t.Fatalf("summary=%v, want=%v", got, want)
		}
	}
}
