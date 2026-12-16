package common

import (
	"fmt"
	"net/url"
	"strings"
	"time"
)

type AccountEmailPreferences struct {
	Timezone    string
	ClockFormat string
	DateFormat  string
}

func accountEmailExpiry(expiresAt time.Time, preferences AccountEmailPreferences) (string, error) {
	location, err := time.LoadLocation(preferences.Timezone)
	if err != nil {
		return "", err
	}
	dateLayout := "Jan 2, 2006"
	switch preferences.DateFormat {
	case "dd/mm/yyyy":
		dateLayout = "2 Jan 2006"
	case "yyyy/mm/dd":
		dateLayout = "2006 Jan 2"
	}
	timeLayout := "3:04 PM MST"
	if preferences.ClockFormat == "24h" {
		timeLayout = "15:04 MST"
	}
	return expiresAt.In(location).Format(dateLayout + ", " + timeLayout), nil
}

func accountLinkEmail(introduction, publicURL, path, token string, expiresAt time.Time, preferences AccountEmailPreferences) (string, error) {
	expiry, err := accountEmailExpiry(expiresAt, preferences)
	if err != nil {
		return "", err
	}
	link := strings.TrimRight(publicURL, "/") + path + "?token=" + url.QueryEscape(token)
	return fmt.Sprintf("%s\n\n%s\n\nNote that this link will expire at %s.", introduction, link, expiry), nil
}

func InvitationEmailBody(publicURL, token string, expiresAt time.Time, preferences AccountEmailPreferences) (string, error) {
	return accountLinkEmail("You have been invited to try out Workouts Explorer. Please follow this registration link to get started:", publicURL, "/register", token, expiresAt, preferences)
}

func PasswordResetEmailBody(publicURL, token string, expiresAt time.Time, preferences AccountEmailPreferences) (string, error) {
	return accountLinkEmail("If you recently submitted a request to reset your Workouts Explorer password, follow this reset link to continue:", publicURL, "/reset-password", token, expiresAt, preferences)
}
