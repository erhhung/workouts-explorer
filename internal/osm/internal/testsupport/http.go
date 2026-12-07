package testsupport

import (
	"net/http"
	"strings"
)

type RoundTripFunc func(*http.Request) (*http.Response, error)

func (function RoundTripFunc) RoundTrip(request *http.Request) (*http.Response, error) {
	return function(request)
}

type IoNopCloser struct{ *strings.Reader }

// Close rolls back an uncommitted snapshot and is safe to defer.
func (IoNopCloser) Close() error { return nil }
