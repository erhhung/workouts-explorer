package common

import (
	"context"
	"crypto/md5"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"html"
	"io"
	"net/http"
	"strings"
	"time"
)

type avatarEntry struct {
	ContentType  string `json:"-"`
	Body         []byte `json:"-"`
	Etag         string `json:"-"`
	expires      time.Time
	CacheControl string `json:"-"`
}

type avatarService struct {
	Client *http.Client `json:"-"`
}

func NewAvatarService() *avatarService {
	return &avatarService{
		Client: &http.Client{Timeout: 5 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
	}
}

func (s *avatarService) Get(ctx context.Context, canonicalEmail, fullName string) avatarEntry {
	// Browser caching remains identity-scoped. Do not retain identity-keyed
	// private images in API memory after an account purge.
	digest := md5.Sum([]byte(canonicalEmail)) //nolint:gosec // Required solely as a non-security Gravatar lookup identifier.
	request, _ := http.NewRequestWithContext(ctx, http.MethodGet, "https://secure.gravatar.com/avatar/"+hex.EncodeToString(digest[:])+"?d=404&s=160", nil)
	request.Header.Set("User-Agent", "Workouts-Explorer-Avatar-Proxy/1")
	response, err := s.Client.Do(request)
	if err == nil {
		defer response.Body.Close()
		contentType := strings.ToLower(strings.TrimSpace(strings.Split(response.Header.Get("Content-Type"), ";")[0]))
		if response.StatusCode == http.StatusOK && (contentType == "image/png" || contentType == "image/jpeg" || contentType == "image/webp") {
			body, readErr := io.ReadAll(io.LimitReader(response.Body, 1<<20+1))
			if readErr == nil && len(body) > 0 && len(body) <= 1<<20 {
				return makeAvatarEntry(contentType, body, 24*time.Hour, "private, max-age=3600")
			}
		}
	}
	return FallbackAvatar(fullName)
}

func FallbackAvatar(fullName string) avatarEntry {
	initial := "?"
	if trimmed := strings.TrimSpace(fullName); trimmed != "" {
		initial = strings.ToUpper(string([]rune(trimmed)[0]))
	}
	body := []byte(fmt.Sprintf(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" role="img"><rect width="160" height="160" rx="80" fill="#174f46"/><text x="80" y="112" text-anchor="middle" font-family="sans-serif" font-size="72" fill="#f7f1df">%s</text></svg>`, html.EscapeString(initial)))
	return makeAvatarEntry("image/svg+xml", body, 30*time.Second, "private, max-age=30, must-revalidate")
}

func makeAvatarEntry(contentType string, body []byte, ttl time.Duration, cacheControl string) avatarEntry {
	digest := sha256.Sum256(body)
	return avatarEntry{ContentType: contentType, Body: body, Etag: `"` + hex.EncodeToString(digest[:]) + `"`, expires: time.Now().Add(ttl), CacheControl: cacheControl}
}
