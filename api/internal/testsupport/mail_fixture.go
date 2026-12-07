package testsupport

import (
	"bufio"
	"net"
	"strings"
	"sync"
	"testing"
)

func StartPlainSMTPServer(t *testing.T, dropQuit ...bool) (string, func() string) {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = listener.Close() })
	var mu sync.Mutex
	var transcript strings.Builder
	go func() {
		connection, acceptErr := listener.Accept()
		if acceptErr != nil {
			return
		}
		defer connection.Close()
		_, _ = connection.Write([]byte("220 smtp.test ESMTP\r\n"))
		reader := bufio.NewReader(connection)
		inData := false
		for {
			line, readErr := reader.ReadString('\n')
			if readErr != nil {
				return
			}
			mu.Lock()
			transcript.WriteString(line)
			mu.Unlock()
			trimmed := strings.TrimSpace(line)
			if inData {
				if trimmed == "." {
					inData = false
					_, _ = connection.Write([]byte("250 queued\r\n"))
				}
				continue
			}
			switch {
			case strings.HasPrefix(trimmed, "EHLO"):
				_, _ = connection.Write([]byte("250-smtp.test\r\n250 OK\r\n"))
			case strings.HasPrefix(trimmed, "HELO"), strings.HasPrefix(trimmed, "MAIL FROM"), strings.HasPrefix(trimmed, "RCPT TO"):
				_, _ = connection.Write([]byte("250 OK\r\n"))
			case trimmed == "DATA":
				inData = true
				_, _ = connection.Write([]byte("354 End data\r\n"))
			case trimmed == "QUIT":
				if len(dropQuit) > 0 && dropQuit[0] {
					return
				}
				_, _ = connection.Write([]byte("221 Bye\r\n"))
				return
			default:
				_, _ = connection.Write([]byte("250 OK\r\n"))
			}
		}
	}()
	return listener.Addr().String(), func() string { mu.Lock(); defer mu.Unlock(); return transcript.String() }
}
