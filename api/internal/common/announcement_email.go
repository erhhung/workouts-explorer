package common

import (
	"context"
	"errors"
	"log/slog"
	"net/mail"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type MailHighImportance struct{}

func DeliverAnnouncementEmail(ctx context.Context, db *pgxpool.Pool, sender MailSender, logger *slog.Logger) (bool, error) {
	claim := uuid.New()
	var id uuid.UUID
	var recipient mail.Address
	var subject, message, importance string
	err := db.QueryRow(ctx, `SELECT work.id,work.recipient,COALESCE(principal.full_name,''),work.subject,work.message,work.importance
	 FROM app.claim_announcement_email($1) work LEFT JOIN app.authentication_principals principal ON principal.email=work.recipient AND principal.role='user'`, claim).Scan(&id, &recipient.Address, &recipient.Name, &subject, &message, &importance)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	mailctx := context.WithValue(ctx, NotificationMessageID{}, id)
	mailctx = context.WithValue(mailctx, MailHighImportance{}, importance == "attention")
	category := ""
	if err = sender.Send(mailctx, recipient, subject, message); err != nil {
		category = SmtpCategory(err)
	}
	var recorded bool
	ack, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	for attempt := 0; attempt < 3; attempt++ {
		err = db.QueryRow(ack, `SELECT app.finish_announcement_email($1,$2,$3)`, id, claim, category).Scan(&recorded)
		if err == nil && recorded || ack.Err() != nil {
			break
		}
	}
	if err != nil || !recorded {
		return true, errors.New("announcement delivery outcome could not be recorded")
	}
	if category != "" {
		logger.WarnContext(ctx, "Announcement e-mail delivery deferred", "delivery_id", id, "category", category)
	}
	return true, nil
}
