package workoutuploads

import (
	"errors"
	"github.com/google/uuid"
	"testing"
	"time"
)

func TestFilenameRecognitionAndWholeSelection(t *testing.T) {
	for _, name := range []string{"HealthAutoExport-2026-12-17.json", "HealthAutoExport-2024-02-29.json"} {
		format, err := RecognizeFilename(name)
		if err != nil || format.ID != HealthAutoExportJSON {
			t.Fatal(name, format, err)
		}
	}
	for _, name := range []string{"HealthAutoExport-2026-02-30.json", "HealthAutoExport-2025-02-29.json", "HealthAutoExport-2026-12-17.JSON", "../HealthAutoExport-2026-12-17.json", "HealthAutoExport-2026-12-17.csv", "other.json"} {
		if _, err := RecognizeFilename(name); !errors.Is(err, ErrUnrecognizedFilename) {
			t.Fatal("invalid filename accepted", name, err)
		}
	}
	if plan, err := PlanSelection(nil); err != nil || len(plan) != 0 {
		t.Fatal("empty selection created work", plan, err)
	}
	plan, err := PlanSelection([]Selection{{Name: "HealthAutoExport-2026-12-17.json"}, {Name: "other.json"}})
	if plan != nil || !errors.Is(err, ErrUnrecognizedFilename) {
		t.Fatal("partial selection accepted", plan, err)
	}
	plan, err = PlanSelection([]Selection{{Name: "HealthAutoExport-2026-12-17.json"}, {Name: "HealthAutoExport-2026-01-01.json"}})
	if err != nil || len(plan) != 1 || plan[0].Files[0].Ordinal != 1 || plan[0].Files[1].Name != "HealthAutoExport-2026-01-01.json" {
		t.Fatal(plan, err)
	}
}

func TestCleanupUsesLastCompletedUploadNotBatchCreation(t *testing.T) {
	now := time.Now()
	batch := CleanupBatch{State: "abandoned", CreatedAt: now.Add(-72 * time.Hour), StartedAt: now.Add(-70 * time.Hour), LastUploadedAt: now.Add(-time.Hour)}
	if CleanupEligible(batch, now, 24*time.Hour) {
		t.Fatal("long-running batch purged from creation age")
	}
	batch.LastUploadedAt = now.Add(-24 * time.Hour)
	if !CleanupEligible(batch, now, 24*time.Hour) {
		t.Fatal("expired abandoned batch retained")
	}
	for _, state := range []string{"pending", "receiving", "sealed"} {
		batch.State = state
		if CleanupEligible(batch, now, 24*time.Hour) {
			t.Fatal("active batch purged", state)
		}
	}
	batch.State = "canceled"
	batch.HasActiveProcessor = true
	if CleanupEligible(batch, now, 24*time.Hour) {
		t.Fatal("processor input purged")
	}
	batch.HasActiveProcessor = false
	batch.HasActiveReceiver = true
	if CleanupEligible(batch, now, 24*time.Hour) {
		t.Fatal("writer input purged")
	}
	batch.HasActiveReceiver = false
	if !CleanupEligible(batch, now, 24*time.Hour) {
		t.Fatal("canceled leftovers not reclaimable")
	}
}

func TestScratchPathsCannotEscapeBatchRoot(t *testing.T) {
	id := uuid.MustParse("11111111-1111-1111-1111-111111111111")
	path, err := ScratchBatchPath("/scratch", "demo.user", id)
	if err != nil || path != "/scratch/uploads/demo.user/11111111111111111111111111111111" {
		t.Fatal(path, err)
	}
	for _, name := range []string{"", "..", "../other", "other/name", "other\\name", "\x00"} {
		if _, err := ScratchBatchPath("/scratch", name, id); err == nil {
			t.Fatal("unsafe username accepted", name)
		}
	}
}
