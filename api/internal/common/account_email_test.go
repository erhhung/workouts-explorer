package common

import (
	"strings"
	"testing"
	"time"
)

func TestAccountEmailExpiryPreferences(t *testing.T) {
	winter := time.Date(2026, 12, 15, 0, 20, 59, 0, time.UTC)
	for _, test := range []struct{ date, clock, want string }{
		{"mm/dd/yyyy", "12h", "Dec 14, 2026, 4:20 PM PST"},
		{"dd/mm/yyyy", "12h", "14 Dec 2026, 4:20 PM PST"},
		{"yyyy/mm/dd", "12h", "2026 Dec 14, 4:20 PM PST"},
		{"mm/dd/yyyy", "24h", "Dec 14, 2026, 16:20 PST"},
		{"dd/mm/yyyy", "24h", "14 Dec 2026, 16:20 PST"},
		{"yyyy/mm/dd", "24h", "2026 Dec 14, 16:20 PST"},
	} {
		t.Run(test.date+"/"+test.clock, func(t *testing.T) {
			got, err := accountEmailExpiry(winter, AccountEmailPreferences{Timezone: "America/Los_Angeles", DateFormat: test.date, ClockFormat: test.clock})
			if err != nil || got != test.want {
				t.Fatalf("expiry=%q, err=%v; want %q", got, err, test.want)
			}
		})
	}
	for _, test := range []struct{ instant, zone, want string }{
		{"2026-07-15T00:20:59Z", "America/Los_Angeles", "Jul 14, 2026, 5:20 PM PDT"},
		{"2026-12-15T00:20:59Z", "UTC", "Dec 15, 2026, 12:20 AM UTC"},
		{"2026-12-15T00:20:59Z", "America/New_York", "Dec 14, 2026, 7:20 PM EST"},
	} {
		instant, _ := time.Parse(time.RFC3339, test.instant)
		got, err := accountEmailExpiry(instant, AccountEmailPreferences{Timezone: test.zone, DateFormat: "mm/dd/yyyy", ClockFormat: "12h"})
		if err != nil || got != test.want {
			t.Fatalf("zone %s expiry=%q err=%v; want %q", test.zone, got, err, test.want)
		}
	}
	if _, err := accountEmailExpiry(winter, AccountEmailPreferences{Timezone: "Invalid/Zone"}); err == nil {
		t.Fatal("invalid stored time zone must not produce a misleading expiration")
	}
}

func TestAccountLinkEmailsHaveThreeParagraphs(t *testing.T) {
	prefs := AccountEmailPreferences{Timezone: "America/Los_Angeles", DateFormat: "mm/dd/yyyy", ClockFormat: "12h"}
	expires := time.Date(2026, 12, 15, 0, 20, 59, 0, time.UTC)
	for _, test := range []struct {
		name, introduction, path string
		body                     func(string, string, time.Time, AccountEmailPreferences) (string, error)
	}{
		{"invitation", "You have been invited to try out Workouts Explorer. Please follow this registration link to get started:", "/register", InvitationEmailBody},
		{"reset", "If you recently submitted a request to reset your Workouts Explorer password, follow this reset link to continue:", "/reset-password", PasswordResetEmailBody},
	} {
		t.Run(test.name, func(t *testing.T) {
			body, err := test.body("https://example.test/", "synthetic+token&value", expires, prefs)
			if err != nil {
				t.Fatal(err)
			}
			paragraphs := strings.Split(body, "\n\n")
			if len(paragraphs) != 3 || paragraphs[0] != test.introduction || paragraphs[1] != "https://example.test"+test.path+"?token=synthetic%2Btoken%26value" || paragraphs[2] != "Note that this link will expire at Dec 14, 2026, 4:20 PM PST." {
				t.Fatalf("unexpected body: %q", body)
			}
			for _, paragraph := range paragraphs {
				if strings.ContainsAny(paragraph, "\r\n") {
					t.Fatal("a paragraph contains extra lines")
				}
			}
		})
	}
}
