package accounts_test

import (
	apiapp "github.com/erhhung/workouts-explorer/api"
	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	publicaccounts "github.com/erhhung/workouts-explorer/api/internal/public/accounts"
	"testing"
)

func TestUploadConcurrencyValidationAndPatch(t *testing.T) {
	server := apiapp.NewServer(&apicore.Server{})
	for _, count := range []int{-1, 0, 1, 2, 3, 4, 5, 6} {
		value := generated.Preferences{Theme: "dark", Units: "metric", Timezone: "UTC", FirstWeekday: "monday", ClockFormat: "24h", DateFormat: "mm/dd/yyyy", PageSize: 25, CustomDateRangeLimit: 3, MaxConcurrentUploads: count}
		field, _ := server.ValidatePreferences(value)
		if count >= 1 && count <= 5 && field != "" {
			t.Fatalf("valid count %d rejected: %s", count, field)
		}
		if (count < 1 || count > 5) && field != "maxConcurrentUploads" {
			t.Fatalf("invalid count %d: %s", count, field)
		}
	}
	value := generated.Preferences{MaxConcurrentUploads: 4}
	publicaccounts.ApplyPreferencesPatch(&value, generated.PreferencesPatch{})
	if value.MaxConcurrentUploads != 4 {
		t.Fatal("unrelated patch discarded saved concurrency")
	}
	count := 1
	publicaccounts.ApplyPreferencesPatch(&value, generated.PreferencesPatch{MaxConcurrentUploads: &count})
	if value.MaxConcurrentUploads != 1 {
		t.Fatal("upload concurrency patch ignored")
	}
}
