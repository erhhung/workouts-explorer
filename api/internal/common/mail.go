package common

import (
	"context"
	"crypto/tls"
	"errors"
	"log/slog"
	"mime"
	"net"
	"net/mail"
	"net/smtp"
	"net/textproto"
	"strings"
	"sync"
	"time"

	"github.com/erhhung/workouts-explorer/internal/config"
	"github.com/google/uuid"
)

type MailSender interface {
	Send(context.Context, mail.Address, string, string) error
}

type SmtpSender struct {
	Config   config.SMTP `json:"-"`
	Password string      `json:"-"`
}

func NewSMTPSender(cfg config.SMTP) (MailSender, error) {
	if cfg.Address == "" {
		return UnavailableMailSender{}, nil
	}
	password := ""
	if cfg.PasswordFile != "" {
		value, err := ReadPrivateRegularFile(cfg.PasswordFile, 4096)
		if err != nil || len(value) == 0 || len(value) > 4096 || strings.ContainsRune(string(value), 0) {
			return nil, errors.New("SMTP password file is invalid")
		}
		password = string(value)
	}
	return &SmtpSender{Config: cfg, Password: password}, nil
}

func (s *SmtpSender) Send(ctx context.Context, recipient mail.Address, subject, body string) error {
	if strings.ContainsAny(recipient.Address, "\r\n") || strings.ContainsAny(recipient.Name, "\r\n") || strings.ContainsAny(subject, "\r\n") || strings.ContainsAny(s.Config.FromAddress, "\r\n") {
		return errors.New("SMTP message headers are invalid")
	}
	address, err := mail.ParseAddress(recipient.Address)
	if err != nil || address.Name != "" || address.Address != recipient.Address {
		return errors.New("SMTP message headers are invalid")
	}
	recipient.Name = strings.TrimSpace(recipient.Name)
	to := recipient.Address
	if recipient.Name != "" {
		to = recipient.String()
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	host, _, _ := net.SplitHostPort(s.Config.Address)
	dialer := net.Dialer{}
	connection, err := dialer.DialContext(ctx, "tcp", s.Config.Address)
	if err != nil {
		return err
	}
	defer connection.Close()
	deadline, _ := ctx.Deadline()
	_ = connection.SetDeadline(deadline)
	client, err := smtp.NewClient(connection, host)
	if err != nil {
		return err
	}
	defer client.Close()
	if !s.Config.AllowInsecureLocal {
		if ok, _ := client.Extension("STARTTLS"); !ok {
			return errors.New("SMTP STARTTLS unavailable")
		}
		if err := client.StartTLS(&tls.Config{MinVersion: tls.VersionTLS12, ServerName: host}); err != nil {
			return err
		}
		if err := client.Auth(smtp.PlainAuth("", s.Config.Username, s.Password, host)); err != nil {
			return err
		}
	}
	if err := client.Mail(s.Config.FromAddress); err != nil {
		return err
	}
	if err := client.Rcpt(recipient.Address); err != nil {
		return err
	}
	writer, err := client.Data()
	if err != nil {
		return err
	}
	from := mail.Address{Name: "Workouts Explorer", Address: s.Config.FromAddress}
	message := "From: " + from.String() + "\r\nTo: " + to + "\r\nSubject: " + mime.QEncoding.Encode("UTF-8", subject) +
		"\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n" + body
	if important, _ := ctx.Value(MailHighImportance{}).(bool); important {
		message = "Importance: high\r\nX-Priority: 1 (Highest)\r\n" + message
	}
	if id, ok := ctx.Value(NotificationMessageID{}).(uuid.UUID); ok {
		domain := "workouts-explorer.invalid"
		if from, err := mail.ParseAddress(s.Config.FromAddress); err == nil {
			if _, value, found := strings.Cut(from.Address, "@"); found {
				domain = value
			}
		}
		message = "Message-ID: <" + id.String() + "@" + domain + ">\r\n" + message
	}
	if _, err := writer.Write([]byte(message)); err != nil {
		return err
	}
	if err := writer.Close(); err != nil {
		return err
	}
	// DATA has been acknowledged: a failed QUIT cannot un-send the message.
	_ = client.Quit()
	return nil
}

type UnavailableMailSender struct{}

func (UnavailableMailSender) Send(context.Context, mail.Address, string, string) error {
	return errors.New("mail service unavailable")
}

type DeliveryWork struct {
	Created time.Time         `json:"-"`
	To      mail.Address      `json:"-"`
	Subject string            `json:"-"`
	Body    string            `json:"-"`
	Done    func(string) bool `json:"-"`
	Result  chan string       `json:"-"`
}

type DeliveryService struct {
	Ctx    context.Context    `json:"-"`
	Cancel context.CancelFunc `json:"-"`
	Sender MailSender         `json:"-"`
	Queue  chan DeliveryWork  `json:"-"`
	Wg     sync.WaitGroup     `json:"-"`
}

func NewDeliveryService(sender MailSender) *DeliveryService {
	ctx, cancel := context.WithCancel(context.Background())
	service := &DeliveryService{Ctx: ctx, Cancel: cancel, Sender: sender, Queue: make(chan DeliveryWork, 32)}
	for range 2 {
		service.Wg.Add(1)
		go service.worker()
	}
	return service
}

func (s *DeliveryService) Close() {
	s.Cancel()
	s.Wg.Wait()
	for {
		select {
		case work := <-s.Queue:
			if work.Done != nil {
				work.Done("interrupted")
			}
			if work.Result != nil {
				work.Result <- "interrupted"
			}
		default:
			return
		}
	}
}

func (s *DeliveryService) Enqueue(work DeliveryWork) bool {
	work.Created = time.Now()
	select {
	case s.Queue <- work:
		return true
	default:
		if work.Done != nil {
			_ = work.Done("queue_full")
		}
		return false
	}
}

func (s *DeliveryService) worker() {
	defer s.Wg.Done()
	for {
		select {
		case <-s.Ctx.Done():
			return
		case work := <-s.Queue:
			category := ""
			if time.Since(work.Created) > 30*time.Second {
				category = "interrupted"
			} else if err := s.Sender.Send(s.Ctx, work.To, work.Subject, work.Body); err != nil {
				category = SmtpCategory(err)
			}
			if work.Done != nil {
				if !work.Done(category) && category == "" {
					slog.Error("SMTP accepted email but delivery-state recording failed")
				}
			}
			if work.Result != nil {
				work.Result <- category
			}
		}
	}
}

func SmtpCategory(err error) string {
	var networkError net.Error
	var protocolError *textproto.Error
	switch {
	case errors.Is(err, context.DeadlineExceeded), errors.As(err, &networkError) && networkError.Timeout():
		return "timeout"
	case errors.As(err, &protocolError) && protocolError.Code == 535:
		return "authentication"
	case errors.As(err, &protocolError):
		return "rejected"
	case strings.Contains(strings.ToLower(err.Error()), "tls"):
		return "tls"
	default:
		return "interrupted"
	}
}
