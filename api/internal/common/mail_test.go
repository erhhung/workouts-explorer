package common_test

import (
	"context"
	"fmt"
	"mime"
	"net/mail"
	"strings"
	"testing"
	"time"

	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/erhhung/workouts-explorer/internal/config"
	"github.com/google/uuid"
)

func TestSMTPRequiresSTARTTLSOutsideDevelopment(t *testing.T) {
	address, commands := apitestutil.StartPlainSMTPServer(t)
	sender := &apicore.SmtpSender{Config: config.SMTP{Address: address, Username: "user", FromAddress: "sender@example.test"}, Password: "password"}
	if err := sender.Send(context.Background(), mail.Address{Address: "recipient@example.test"}, "Subject", "Body"); err == nil || !strings.Contains(err.Error(), "STARTTLS") {
		t.Fatalf("plaintext production SMTP error=%v", err)
	}
	if strings.Contains(commands(), "MAIL FROM") {
		t.Fatal("production sender transmitted an envelope before STARTTLS")
	}
}

func TestSMTPDevelopmentDeliveryAndHeaderSanitation(t *testing.T) {
	address, commands := apitestutil.StartPlainSMTPServer(t)
	sender := &apicore.SmtpSender{Config: config.SMTP{Address: address, FromAddress: "sender@example.test", AllowInsecureLocal: true}}
	if err := sender.Send(context.Background(), mail.Address{Address: "recipient@example.test"}, "Subject", "Body"); err != nil {
		t.Fatal(err)
	}
	if transcript := commands(); !strings.Contains(transcript, "MAIL FROM:<sender@example.test>") || !strings.Contains(transcript, "Subject: Subject") {
		t.Fatalf("development SMTP transcript did not contain expected envelope/message: %q", transcript)
	}
	if err := sender.Send(context.Background(), mail.Address{Address: "recipient@example.test\r\nBcc: victim@example.test"}, "Subject", "Body"); err == nil {
		t.Fatal("SMTP recipient header injection was accepted")
	}
}

func TestSMTPRecipientDisplayNameAndEnvelope(t *testing.T) {
	for _, name := range []string{"Full Name", "Doe, \"Jane\"", "J\u00f6rg Garc\u00eda", "\u9673\u7f8e\u73b2", "", "   "} {
		t.Run(fmt.Sprintf("%q", name), func(t *testing.T) {
			address, commands := apitestutil.StartPlainSMTPServer(t)
			sender := &apicore.SmtpSender{Config: config.SMTP{Address: address, FromAddress: "sender@example.test", AllowInsecureLocal: true}}
			recipient := mail.Address{Name: name, Address: "recipient@example.test"}
			if err := sender.Send(context.Background(), recipient, "Subject", "Body"); err != nil {
				t.Fatal(err)
			}
			wire := commands()
			if !strings.Contains(wire, "RCPT TO:<recipient@example.test>\r\n") {
				t.Fatal("display name altered the SMTP envelope", wire)
			}
			_, data, ok := strings.Cut(wire, "DATA\r\n")
			if !ok {
				t.Fatal("missing message DATA", wire)
			}
			message, err := mail.ReadMessage(strings.NewReader(data))
			if err != nil {
				t.Fatal(err)
			}
			addresses, err := message.Header.AddressList("To")
			if err != nil || len(addresses) != 1 || addresses[0].Address != recipient.Address || addresses[0].Name != strings.TrimSpace(name) {
				t.Fatal("To header did not round-trip", message.Header.Get("To"), addresses, err)
			}
			if strings.TrimSpace(name) == "" && message.Header.Get("To") != recipient.Address {
				t.Fatal("unknown names should retain the bare address")
			}
			if strings.ContainsAny(name, "\u00f6\u9673") && !strings.Contains(strings.ToLower(message.Header.Get("To")), "=?utf-8?") {
				t.Fatal("Unicode recipient name was not MIME encoded", message.Header.Get("To"))
			}
		})
	}
}

func TestSMTPFromUsesApplicationNameAndConfiguredEnvelopeMailbox(t *testing.T) {
	for _, mailbox := range []string{"sender@example.test", "updated.sender@different.example.test"} {
		t.Run(mailbox, func(t *testing.T) {
			address, commands := apitestutil.StartPlainSMTPServer(t)
			sender := &apicore.SmtpSender{Config: config.SMTP{Address: address, FromAddress: mailbox, AllowInsecureLocal: true}}
			id := uuid.New()
			ctx := context.WithValue(context.Background(), apicore.NotificationMessageID{}, id)
			if err := sender.Send(ctx, mail.Address{Name: "Recipient Name", Address: "recipient@example.test"}, "Subject", "Body"); err != nil {
				t.Fatal(err)
			}
			wire := commands()
			_, data, ok := strings.Cut(wire, "DATA\r\n")
			if !ok {
				t.Fatal("missing SMTP DATA")
			}
			message, err := mail.ReadMessage(strings.NewReader(data))
			if err != nil {
				t.Fatal(err)
			}
			from, err := message.Header.AddressList("From")
			if err != nil || len(from) != 1 || from[0].Name != "Workouts Explorer" || from[0].Address != mailbox {
				t.Fatal("incorrect sender header", message.Header.Get("From"), err)
			}
			if !strings.Contains(wire, "MAIL FROM:<"+mailbox+">\r\n") {
				t.Fatal("display name changed the SMTP envelope sender", wire)
			}
			_, domain, _ := strings.Cut(mailbox, "@")
			if message.Header.Get("Message-ID") != "<"+id.String()+"@"+domain+">" {
				t.Fatal("message identity did not retain configured sender domain", message.Header.Get("Message-ID"))
			}
		})
	}
}

func TestSMTPRejectsRecipientHeaderInjectionBeforeDial(t *testing.T) {
	sender := &apicore.SmtpSender{Config: config.SMTP{Address: "127.0.0.1:1", FromAddress: "sender@example.test", AllowInsecureLocal: true}}
	for _, recipient := range []mail.Address{{Name: "Person\r\nBcc: other@example.test", Address: "recipient@example.test"}, {Name: "Person", Address: "recipient@example.test\r\nBcc: other@example.test"}, {Address: "Name <recipient@example.test>"}, {Address: "first@example.test, second@example.test"}} {
		if err := sender.Send(context.Background(), recipient, "Subject", "Body"); err == nil || err.Error() != "SMTP message headers are invalid" {
			t.Fatal("invalid recipient reached SMTP connection", err)
		}
	}
}

func TestAnnouncementEmailImportanceAndEncodedSubject(t *testing.T) {
	for _, important := range []bool{false, true} {
		t.Run(fmt.Sprint(important), func(t *testing.T) {
			address, commands := apitestutil.StartPlainSMTPServer(t)
			sender := &apicore.SmtpSender{Config: config.SMTP{Address: address, FromAddress: "sender@example.test", AllowInsecureLocal: true}}
			id := uuid.New()
			ctx := context.WithValue(context.Background(), apicore.NotificationMessageID{}, id)
			ctx = context.WithValue(ctx, apicore.MailHighImportance{}, important)
			subject := "Maintenance \u2014 scheduled"
			if err := sender.Send(ctx, mail.Address{Address: "recipient@example.test"}, subject, "First line\nSecond line"); err != nil {
				t.Fatal(err)
			}
			message := commands()
			if strings.Contains(message, "Importance: high") != important || strings.Contains(message, "X-Priority: 1") != important {
				t.Fatal("importance headers", message)
			}
			if !strings.Contains(message, "Message-ID: <"+id.String()+"@example.test>") || !strings.Contains(message, "Subject: "+mime.QEncoding.Encode("UTF-8", subject)) {
				t.Fatal("message identity/subject", message)
			}
		})
	}
}

func TestDeliveryQueueFullIsBoundedAndRecorded(t *testing.T) {
	service := &apicore.DeliveryService{Queue: make(chan apicore.DeliveryWork, 32)}
	for range 32 {
		service.Queue <- apicore.DeliveryWork{}
	}
	category := ""
	if service.Enqueue(apicore.DeliveryWork{Done: func(value string) bool { category = value; return true }}) {
		t.Fatal("full recovery queue accepted more work")
	}
	if category != "queue_full" {
		t.Fatalf("queue-full category=%q", category)
	}
}

func TestSMTPAcknowledgementSurvivesQuitFailure(t *testing.T) {
	address, transcript := apitestutil.StartPlainSMTPServer(t, true)
	sender := &apicore.SmtpSender{Config: config.SMTP{Address: address, FromAddress: "sender@example.test", AllowInsecureLocal: true}}
	if err := sender.Send(context.Background(), mail.Address{Address: "recipient@example.test"}, "Subject", "Body"); err != nil {
		t.Fatal("accepted message was reported as failed: ", err)
	}
	if !strings.Contains(transcript(), "QUIT") {
		t.Fatal("SMTP session was not closed")
	}
}

func TestAcceptedDeliveryDoesNotBecomeSendFailureWhenRecordingFails(t *testing.T) {
	service := apicore.NewDeliveryService(&apitestutil.RecordingSender{})
	defer service.Close()
	result := make(chan string, 1)
	if !service.Enqueue(apicore.DeliveryWork{To: mail.Address{Address: "recipient@example.test"}, Subject: "Subject", Body: "Body", Done: func(string) bool { return false }, Result: result}) {
		t.Fatal("delivery was not queued")
	}
	select {
	case category := <-result:
		if category != "" {
			t.Fatal("accepted SMTP delivery became a send failure: ", category)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("delivery acknowledgement deadline")
	}
}
