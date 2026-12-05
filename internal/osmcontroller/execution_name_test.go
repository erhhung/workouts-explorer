package osmcontroller

import (
	"math"
	"regexp"
	"strings"
	"testing"
)

func TestExecutionNamesAreRegionReadableAndBounded(t *testing.T) {
	build := int64(121)
	maximum := int64(math.MaxInt64)
	for _, fixture := range []struct {
		kind, region, prefix string
		build                *int64
	}{
		{"cleanup", "geofabrik:norcal", "osm-cleanup-norcal-121-", &build},
		{"process", "geofabrik:us/new-york", "osm-process-us-new-york-121-", &build},
		{"process", "geofabrik:us/new-york", "osm-process-us-new-york-new-", nil},
		{"process", "provider:abcdefghijklmnopqrstuvwxyz", "osm-process-abcdefghijklmnopqrst-9223372036854775807-", &maximum},
		{"cleanup", "provider:abcdefghijklmnopqrs/long-region", "osm-cleanup-abcdefghijklmnopqrs-121-", &build},
		{"cleanup", "provider:--US / New_York!!", "osm-cleanup-us-new-york-121-", &build},
		{"cleanup", "provider:!!!", "osm-cleanup-region-121-", &build},
		{"cleanup", "geofabrik:norcal", "osm-cleanup-norcal-new-", nil},
	} {
		t.Run(fixture.region+fixture.kind, func(t *testing.T) {
			first := executionName(fixture.kind, fixture.region, fixture.build)
			second := executionName(fixture.kind, fixture.region, fixture.build)
			if !strings.HasPrefix(first, fixture.prefix) || !regexp.MustCompile(`^[a-z0-9][a-z0-9-]*[a-z0-9]$`).MatchString(first) || len(first) > 63 {
				t.Fatalf("invalid Job name: %s", first)
			}
			if len(strings.TrimPrefix(first, fixture.prefix)) != 8 || first == second {
				t.Fatal("retry execution identity was lost", first, second)
			}
		})
	}
}
