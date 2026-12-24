package workouts_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	publicaccounts "github.com/erhhung/workouts-explorer/api/internal/public/accounts"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	mapsapi "github.com/erhhung/workouts-explorer/api/internal/user/maps"
	"github.com/google/uuid"
)

func TestAllTimeRangeIsUnfiltered(t *testing.T) {
	shortcut := generated.AllTimeRange
	zone := "Pacific/Kiritimati"
	rangeValue, field, err := apicore.ResolveRange(apicore.RangeInput{Shortcut: &shortcut, Timezone: &zone}, apicore.ReadPreferences{Timezone: "UTC"}, time.Date(2026, 12, 31, 11, 0, 0, 0, time.UTC))
	if err != nil || field != "" || !rangeValue.AllTime || rangeValue.Start.Format(time.DateOnly) != "2027-01-01" {
		t.Fatalf("All time resolution=%+v field=%s error=%v", rangeValue, field, err)
	}
	filter, arguments := rangeValue.Filter("w.local_start_date", 1)
	if filter != "" || len(arguments) != 0 {
		t.Fatalf("unfiltered mode emitted date bounds: %q %v", filter, arguments)
	}
	if !publicaccounts.ValidDateRangePreference("all-time") {
		t.Fatal("All time preference rejected")
	}
}

func TestAllTimeSelectionDoesNotFilterOrTruncateRoutes(t *testing.T) {
	for _, explicit := range []bool{false, true} {
		t.Run(map[bool]string{false: "complete", true: "checked subset"}[explicit], func(t *testing.T) {
			tx := &apitestutil.AllTimeSelectionTx{}
			count, err := mapsapi.InsertMapSelectionWorkouts(context.Background(), tx, uuid.New(), uuid.New(), apicore.ResolvedRange{AllTime: true}, []uuid.UUID{uuid.New()}, explicit)
			if err != nil || count != 5003 || strings.Contains(tx.QueryValue, "local_start_date") || strings.Contains(tx.QueryValue, "LIMIT") {
				t.Fatalf("All time selection filtered or truncated: count=%d error=%v SQL=%s", count, err, tx.QueryValue)
			}
			wantArgs := 2
			if explicit {
				wantArgs++
				if !strings.Contains(tx.QueryValue, "workout.id=ANY($3::uuid[])") {
					t.Fatal("checked membership filter missing or incorrectly parameterized")
				}
			}
			if len(tx.Args) != wantArgs {
				t.Fatal("unused date arguments remain in unfiltered route query")
			}
		})
	}
}
