package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"net/mail"
	"strings"
	"sync"
	"time"
	"unicode"

	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/erhhung/workouts-explorer/internal/config"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type AdministratorNotification struct {
	FullName            string     `json:"fullName"`
	Email               string     `json:"email"`
	InvitationIssuedAt  *time.Time `json:"invitationIssuedAt"`
	Timezone            string     `json:"timezone"`
	DateFormat          string     `json:"dateFormat"`
	RegionID            string     `json:"regionId"`
	RegionName          string     `json:"regionName"`
	State               string     `json:"state"`
	Generation          *int64     `json:"generation"`
	DatabaseBytes       *int64     `json:"databaseBytes"`
	ElapsedMilliseconds *float64   `json:"elapsedMilliseconds"`
	Step                int        `json:"step"`
	Steps               int        `json:"steps"`
	Error               string     `json:"error"`
}

func NotificationText(value string) string {
	return strings.Join(strings.Fields(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return ' '
		}
		return r
	}, value)), " ")
}
func notificationDuration(milliseconds *float64) string {
	seconds := int64(0)
	if milliseconds != nil && !math.IsNaN(*milliseconds) && !math.IsInf(*milliseconds, 0) && *milliseconds > 0 {
		seconds = int64(*milliseconds / 1000)
	}
	hours, minutes := seconds/3600, (seconds%3600)/60
	parts := []string{}
	if hours > 0 {
		parts = append(parts, fmt.Sprintf("%dh", hours))
	}
	if hours > 0 || minutes > 0 {
		parts = append(parts, fmt.Sprintf("%dm", minutes))
	}
	parts = append(parts, fmt.Sprintf("%ds", seconds%60))
	return strings.Join(parts, " ")
}
func NotificationDate(value time.Time, zone, order string) string {
	location, err := time.LoadLocation(zone)
	if err != nil {
		location = time.UTC
	}
	value = value.In(location)
	switch order {
	case "dd/mm/yyyy":
		return value.Format("2 Jan 2006")
	case "yyyy/mm/dd":
		return value.Format("2006 Jan 2")
	default:
		return value.Format("Jan 2, 2006")
	}
}
func FormatAdministratorNotification(kind string, raw []byte) (string, string, error) {
	var message AdministratorNotification
	if err := json.Unmarshal(raw, &message); err != nil {
		return "", "", err
	}
	switch kind {
	case "registration":
		if message.InvitationIssuedAt == nil || NotificationText(message.FullName) == "" {
			return "", "", errors.New("registration notification is incomplete")
		}
		email, _, err := apicore.CanonicalEmail(message.Email)
		if err != nil {
			return "", "", errors.New("registration notification email is invalid")
		}
		return "Workouts Explorer: new account registered", fmt.Sprintf("%s <%s> has registered an account using the invitation link sent on %s.", NotificationText(message.FullName), email, NotificationDate(*message.InvitationIssuedAt, message.Timezone, message.DateFormat)), nil
	case "osm":
		region := NotificationText(message.RegionName)
		if parts := strings.Split(region, "/"); len(parts) > 0 {
			region = strings.TrimSpace(parts[len(parts)-1])
		}
		if region == "" {
			region = message.RegionID
		}
		if message.RegionID == "" {
			return "", "", errors.New("region notification is incomplete")
		}
		if message.State == "succeeded" {
			body := fmt.Sprintf("Processing of %s (%s) region completed successfully after %s.", region, message.RegionID, notificationDuration(message.ElapsedMilliseconds))
			if message.Generation != nil && message.DatabaseBytes != nil {
				size := fmt.Sprintf("%.1f GiB", float64(*message.DatabaseBytes)/(1<<30))
				if *message.DatabaseBytes < 1<<30 {
					size = fmt.Sprintf("%.1f MiB", float64(*message.DatabaseBytes)/(1<<20))
				}
				body += fmt.Sprintf("\nThe region has been promoted to generation %d, and is using %s of database storage.", *message.Generation, size)
			} else {
				body += "\nThe promoted generation or its database storage measurement was not available."
			}
			return "Workouts Explorer: region processing completed", body, nil
		}
		if message.State == "failed" {
			step := "before processing started"
			if message.Step > 0 {
				step = fmt.Sprintf("at step %d of %d", message.Step, message.Steps)
			}
			detail := NotificationText(message.Error)
			if detail == "" {
				detail = "No additional error details were recorded."
			}
			return "Workouts Explorer: region processing failed", fmt.Sprintf("Processing of %s (%s) region has failed %s after %s.\nThe error reported was: %s", region, message.RegionID, step, notificationDuration(message.ElapsedMilliseconds), detail), nil
		}
	}
	return "", "", errors.New("unsupported administrator notification")
}

func DeliverAdministratorNotification(ctx context.Context, db *pgxpool.Pool, sender apicore.MailSender, logger *slog.Logger) (bool, error) {
	claim := uuid.New()
	var id uuid.UUID
	var kind string
	var recipient mail.Address
	var payload []byte
	err := db.QueryRow(ctx, `SELECT work.id,work.kind,work.recipient,COALESCE(principal.full_name,''),work.payload
	 FROM app.claim_administrator_notification($1) work LEFT JOIN app.authentication_principals principal
	 ON principal.email=work.recipient AND principal.role='administrator' AND principal.canonical_username='admin'`, claim).Scan(&id, &kind, &recipient.Address, &recipient.Name, &payload)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	subject, body, formatErr := FormatAdministratorNotification(kind, payload)
	category := "invalid"
	if formatErr == nil {
		category = ""
		if err = sender.Send(context.WithValue(ctx, apicore.NotificationMessageID{}, id), recipient, subject, body); err != nil {
			category = apicore.SmtpCategory(err)
		}
	}
	ack, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	var recorded bool
	for attempt := 0; attempt < 3; attempt++ {
		err = db.QueryRow(ack, `SELECT app.finish_administrator_notification($1,$2,$3)`, id, claim, category).Scan(&recorded)
		if err == nil && recorded {
			break
		}
		if ack.Err() != nil {
			break
		}
	}
	if err != nil || !recorded {
		return true, errors.New("administrator notification outcome could not be recorded")
	}
	if category != "" {
		logger.WarnContext(ctx, "Administrator email delivery deferred", "notification_id", id, "kind", kind, "category", category)
	}
	return true, nil
}

func StartAdministratorNotifications(ctx context.Context, cfg config.API, db *pgxpool.Pool, logger *slog.Logger) (func(), error) {
	sender, err := apicore.NewSMTPSender(cfg.SMTP)
	if err != nil {
		return nil, err
	}
	background, cancel := context.WithCancel(ctx)
	var wait sync.WaitGroup
	wait.Add(1)
	go func() {
		defer wait.Done()
		ticker := time.NewTicker(5 * time.Second)
		defer ticker.Stop()
		lastError := time.Time{}
		for {
			select {
			case <-background.Done():
				return
			case <-ticker.C:
				for range 10 {
					worked, err := DeliverAdministratorNotification(background, db, sender, logger)
					if err == nil {
						announcementWorked, announcementErr := apicore.DeliverAnnouncementEmail(background, db, sender, logger)
						worked = worked || announcementWorked
						err = announcementErr
					}
					if err != nil {
						if time.Since(lastError) > 30*time.Second {
							logger.WarnContext(background, "Administrator email queue temporarily unavailable")
							lastError = time.Now()
						}
						break
					}
					if !worked {
						break
					}
				}
			}
		}
	}()
	return func() { cancel(); wait.Wait() }, nil
}
