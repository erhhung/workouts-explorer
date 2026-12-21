package uploads

import (
	"bufio"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestTransferActivityReaderOnlyTouchesAdvancingBytes(t *testing.T) {
	touches := 0
	reader := activityUploadReader{body: strings.NewReader("abc"), interval: time.Hour, lastTouch: time.Now().Add(-2 * time.Hour), touch: func() error { touches++; return nil }}
	buffer := make([]byte, 1)
	if n, err := reader.Read(buffer); n != 1 || err != nil || touches != 1 {
		t.Fatal(n, err, touches)
	}
	if n, err := reader.Read(buffer); n != 1 || err != nil || touches != 1 {
		t.Fatal("unthrottled activity", n, err, touches)
	}
	reader.lastTouch = time.Now().Add(-2 * time.Hour)
	if n, err := reader.Read(buffer); n != 1 || err != nil || touches != 2 {
		t.Fatal(n, err, touches)
	}
	reader.lastTouch = time.Now().Add(-2 * time.Hour)
	if n, err := reader.Read(buffer); n != 0 || err != io.EOF || touches != 2 {
		t.Fatal("EOF renewed inactivity", n, err, touches)
	}
	failure := errors.New("activity receipt failed")
	reader.body = strings.NewReader("x")
	reader.touch = func() error { return failure }
	if n, err := reader.Read(buffer); n != 1 || !errors.Is(err, failure) {
		t.Fatal("lost activity receipt ignored", n, err)
	}
}

func TestUploadReadInactivityDeadline(t *testing.T) {
	for _, stall := range []bool{true, false} {
		t.Run(fmt.Sprint(stall), func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				reader := idleUploadReader{r.Body, http.NewResponseController(w), time.Now().Add(2 * time.Second), 200 * time.Millisecond}
				data, err := io.ReadAll(reader)
				if err != nil {
					w.WriteHeader(http.StatusRequestTimeout)
					return
				}
				if len(data) != 3 {
					w.WriteHeader(http.StatusBadRequest)
					return
				}
				w.WriteHeader(http.StatusNoContent)
			}))
			defer server.Close()
			connection, err := net.DialTimeout("tcp", strings.TrimPrefix(server.URL, "http://"), time.Second)
			if err != nil {
				t.Fatal(err)
			}
			defer connection.Close()
			_ = connection.SetDeadline(time.Now().Add(2 * time.Second))
			if _, err := fmt.Fprint(connection, "PUT / HTTP/1.1\r\nHost: example.test\r\nContent-Length: 3\r\nConnection: close\r\n\r\na"); err != nil {
				t.Fatal(err)
			}
			if !stall {
				for _, part := range []string{"b", "c"} {
					time.Sleep(120 * time.Millisecond)
					if _, err := io.WriteString(connection, part); err != nil {
						t.Fatal(err)
					}
				}
			}
			response, err := http.ReadResponse(bufio.NewReader(connection), nil)
			if err != nil {
				t.Fatal(err)
			}
			defer response.Body.Close()
			want := http.StatusNoContent
			if stall {
				want = http.StatusRequestTimeout
			}
			if response.StatusCode != want {
				t.Fatal(response.StatusCode, want)
			}
		})
	}
}
