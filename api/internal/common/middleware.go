package common

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"log/slog"
	"net/http"
	"regexp"
	"time"

	"github.com/google/uuid"
	"go.opentelemetry.io/otel/trace"
)

func RequestID(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := r.Header.Get("X-Request-ID")
		if _, err := uuid.Parse(id); err != nil {
			id = uuid.NewString()
		}
		w.Header().Set("X-Request-ID", id)
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), RequestIDKey{}, id)))
	})
}

func InlineHashes(document []byte, expression *regexp.Regexp) []string {
	matches := expression.FindAllSubmatch(document, -1)
	hashes := make([]string, 0, len(matches))
	for _, match := range matches {
		sum := sha256.Sum256(bytes.Clone(match[1]))
		hashes = append(hashes, "'sha256-"+base64.StdEncoding.EncodeToString(sum[:])+"'")
	}
	return hashes
}

func AccessLog(logger *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			started := time.Now()
			recorder := &StatusRecorder{ResponseWriter: w, Status: http.StatusOK}
			next.ServeHTTP(recorder, r)
			if recorder.Status >= http.StatusOK && recorder.Status < http.StatusMultipleChoices &&
				(r.URL.Path == "/health/live" || r.URL.Path == "/health/ready") {
				return
			}
			attributes := []any{
				"request_id", RequestIDFrom(r.Context()), "method", r.Method,
				"path", r.URL.Path,
				"status", recorder.Status,
				"duration_ms", time.Since(started).Milliseconds(),
			}
			spanContext := trace.SpanContextFromContext(r.Context())
			if spanContext.IsValid() {
				attributes = append(attributes, "trace_id", spanContext.TraceID().String(), "span_id", spanContext.SpanID().String())
			}
			logger.InfoContext(r.Context(), "request completed", attributes...)
		})
	}
}

type StatusRecorder struct {
	http.ResponseWriter
	Status      int  `json:"-"`
	WroteHeader bool `json:"-"`
}

func (r *StatusRecorder) Write(body []byte) (int, error) {
	if !r.WroteHeader {
		r.WriteHeader(http.StatusOK)
	}
	return r.ResponseWriter.Write(body)
}

func (r *StatusRecorder) WriteHeader(status int) {
	if r.WroteHeader {
		return
	}
	r.WroteHeader = true
	r.Status = status
	r.ResponseWriter.WriteHeader(status)
}

func (r *StatusRecorder) Unwrap() http.ResponseWriter {
	return r.ResponseWriter
}
