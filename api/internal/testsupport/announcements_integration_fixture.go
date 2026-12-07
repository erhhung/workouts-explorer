package testsupport

import (
	"context"
	netmail "net/mail"

	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
)

type AnnouncementTestMail struct {
	Sent       []string          `json:"-"`
	Recipients []netmail.Address `json:"-"`
	Subjects   []string          `json:"-"`
	Bodies     []string          `json:"-"`
	Important  []bool            `json:"-"`
	Fail       bool              `json:"-"`
}

func (m *AnnouncementTestMail) Send(ctx context.Context, to netmail.Address, subject, body string) error {
	if m.Fail {
		m.Fail = false
		return context.DeadlineExceeded
	}
	m.Sent = append(m.Sent, to.Address)
	m.Recipients = append(m.Recipients, to)
	m.Subjects = append(m.Subjects, subject)
	m.Bodies = append(m.Bodies, body)
	important, _ := ctx.Value(apicore.MailHighImportance{}).(bool)
	m.Important = append(m.Important, important)
	return nil
}
