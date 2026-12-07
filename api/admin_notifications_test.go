package api_test

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	apiapp "github.com/erhhung/workouts-explorer/api"
)

func TestAdministratorNotificationMessages(t *testing.T) {
	issued := time.Date(2026, 11, 16, 20, 0, 0, 0, time.UTC)
	elapsedSuccess := float64((19*3600 + 31*60 + 35) * 1000)
	elapsedFailure := float64((3600 + 10*60 + 22) * 1000)
	generation := int64(19)
	bytes := int64(52 * (1 << 30) / 10)
	cases := []struct {
		kind     string
		value    apiapp.AdministratorNotification
		expected string
	}{
		{"registration", apiapp.AdministratorNotification{FullName: "Full Name", Email: "invited.user@example.com", InvitationIssuedAt: &issued, Timezone: "America/Los_Angeles", DateFormat: "mm/dd/yyyy"}, "Full Name <invited.user@example.com> has registered an account using the invitation link sent on Nov 16, 2026."},
		{"osm", apiapp.AdministratorNotification{RegionName: "Northern California", RegionID: "geofabrik:norcal", State: "succeeded", Generation: &generation, DatabaseBytes: &bytes, ElapsedMilliseconds: &elapsedSuccess}, "Processing of Northern California (geofabrik:norcal) region completed successfully after 19h 31m 35s.\nThe region has been promoted to generation 19, and is using 5.2 GiB of database storage."},
		{"osm", apiapp.AdministratorNotification{RegionName: "Taiwan", RegionID: "geofabrik:taiwan", State: "failed", ElapsedMilliseconds: &elapsedFailure, Step: 20, Steps: 58, Error: "Application database heartbeat failed: connection reset by peer"}, "Processing of Taiwan (geofabrik:taiwan) region has failed at step 20 of 58 after 1h 10m 22s.\nThe error reported was: Application database heartbeat failed: connection reset by peer"},
	}
	for _, test := range cases {
		raw, _ := json.Marshal(test.value)
		subject, body, err := apiapp.FormatAdministratorNotification(test.kind, raw)
		if err != nil || subject == "" || body != test.expected {
			t.Fatalf("kind=%s body=%q err=%v", test.kind, body, err)
		}
	}
	if got := apiapp.NotificationDate(issued, "America/Los_Angeles", "dd/mm/yyyy"); got != "16 Nov 2026" {
		t.Fatal(got)
	}
	if got := apiapp.NotificationText("A\r\nB\x00C"); strings.ContainsAny(got, "\r\n\x00") {
		t.Fatal("notification text kept controls")
	}
}

func TestAdministratorNotificationDurationRetainsZeroMinutes(t *testing.T) {
	for _, test := range []struct {
		seconds int
		want    string
	}{
		{0, "0s"}, {35, "35s"}, {3599, "59m 59s"}, {3600, "1h 0m 0s"},
		{3635, "1h 0m 35s"}, {7200, "2h 0m 0s"}, {10835, "3h 0m 35s"}, {86400, "24h 0m 0s"},
	} {
		milliseconds := float64(test.seconds * 1000)
		raw, err := json.Marshal(apiapp.AdministratorNotification{
			RegionName: "Fixture", RegionID: "geofabrik:fixture", State: "failed", Step: 1, Steps: 2,
			ElapsedMilliseconds: &milliseconds, Error: "Fixture failure",
		})
		if err != nil {
			t.Fatal(err)
		}
		_, body, err := apiapp.FormatAdministratorNotification("osm", raw)
		if err != nil || !strings.Contains(body, "after "+test.want+".") {
			t.Fatalf("seconds=%d body=%q err=%v", test.seconds, body, err)
		}
	}
}
