package workouttimezone

import (
	"context"
	"github.com/jackc/pgx/v5"
	"testing"
	"time"
)

type boundaryFixture struct {
	zone    string
	missing bool
}
type boundaryRow struct {
	zone    string
	missing bool
}

func (f boundaryFixture) QueryRow(context.Context, string, ...any) pgx.Row { return boundaryRow(f) }
func (r boundaryRow) Scan(values ...any) error {
	if r.missing {
		return pgx.ErrNoRows
	}
	*(values[0].(*string)) = r.zone
	*(values[1].(*string)) = "fixture"
	return nil
}

func TestGPSZoneIsAuthoritativeAndDSTUsesWorkoutInstant(t *testing.T) {
	zone, err := resolveCoordinate(context.Background(), boundaryFixture{zone: "America/New_York"}, -74, 40.7)
	if err != nil || zone.Name == nil || *zone.Name != "America/New_York" || zone.Source == nil || *zone.Source != RouteBoundarySource {
		t.Fatal("GPS resolution lost authority", err)
	}
	location, err := time.LoadLocation(*zone.Name)
	if err != nil {
		t.Fatal(err)
	}
	for _, fixture := range []struct {
		instant, abbreviation string
		offset                int
	}{
		{"2024-05-12T14:40:09Z", "EDT", -4 * 3600}, {"2024-01-12T14:40:09Z", "EST", -5 * 3600},
	} {
		instant, _ := time.Parse(time.RFC3339, fixture.instant)
		name, offset := instant.In(location).Zone()
		if name != fixture.abbreviation || offset != fixture.offset {
			t.Fatal("incorrect historical DST", name, offset)
		}
	}
	if missing, err := resolveCoordinate(context.Background(), boundaryFixture{missing: true}, 0, 0); err != nil || missing.Name != nil {
		t.Fatal("missing GPS boundary should remain unresolved")
	}
	if invalid, err := resolveCoordinate(context.Background(), boundaryFixture{zone: "Invalid/Timezone"}, 0, 0); err != nil || invalid.Name != nil {
		t.Fatal("invalid IANA boundary should remain unresolved")
	}
}

func TestMatchesRecordedOffset(t *testing.T) {
	summer := time.Date(2025, time.July, 1, 18, 0, 0, 0, time.UTC)
	winter := time.Date(2025, time.January, 1, 18, 0, 0, 0, time.UTC)
	minusSix, minusSeven := -360, -420
	if !MatchesRecordedOffset("America/Denver", summer, &minusSix) {
		t.Fatal("expected Denver summer offset to match")
	}
	if !MatchesRecordedOffset("America/Denver", winter, &minusSeven) {
		t.Fatal("expected Denver winter offset to match")
	}
	if MatchesRecordedOffset("America/Denver", summer, &minusSeven) {
		t.Fatal("accepted a conflicting recorded offset")
	}
	if MatchesRecordedOffset("Not/A_Zone", summer, nil) {
		t.Fatal("accepted an invalid timezone")
	}
}
