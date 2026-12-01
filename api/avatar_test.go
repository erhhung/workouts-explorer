package api

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(request *http.Request) (*http.Response, error) { return f(request) }

func TestAvatarProxyPrivacyNoIdentityRetentionAndSizeLimit(t *testing.T) {
	requests := 0
	service := newAvatarService()
	service.client.Transport = roundTripFunc(func(request *http.Request) (*http.Response, error) {
		requests++
		if request.URL.Scheme != "https" || request.URL.Host != "secure.gravatar.com" || strings.Contains(request.URL.String(), "owner@example.test") || request.URL.Query().Get("d") != "404" {
			t.Fatalf("unsafe Gravatar request %q", request.URL.String())
		}
		return &http.Response{StatusCode: http.StatusOK, Header: http.Header{"Content-Type": []string{"image/png"}}, Body: io.NopCloser(strings.NewReader("png-data")), Request: request}, nil
	})
	first := service.get(context.Background(), "owner@example.test", "Owner")
	second := service.get(context.Background(), "owner@example.test", "Owner")
	if first.contentType != "image/png" || first.cacheControl != "private, max-age=3600" || second.etag != first.etag || requests != 2 {
		t.Fatalf("avatar cache content=%q requests=%d", first.contentType, requests)
	}

	service = newAvatarService()
	service.client.Transport = roundTripFunc(func(request *http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: http.StatusOK, Header: http.Header{"Content-Type": []string{"image/png"}}, Body: io.NopCloser(io.LimitReader(&infiniteReader{}, 1<<20+1)), Request: request}, nil
	})
	oversized := service.get(context.Background(), "large@example.test", "<Owner>")
	if oversized.contentType != "image/svg+xml" || oversized.cacheControl != "private, max-age=30, must-revalidate" || len(oversized.body) > 1024 || strings.Contains(string(oversized.body), "<Owner>") || !strings.Contains(string(oversized.body), `x="80" y="112"`) {
		t.Fatal("oversized avatar did not use a safe bounded fallback")
	}
}

func TestFallbackAvatarCanBeGeneratedWithoutGravatar(t *testing.T) {
	entry := fallbackAvatar("  owner ")
	if entry.contentType != "image/svg+xml" || !strings.Contains(string(entry.body), `y="112"`) || !strings.Contains(string(entry.body), ">O</text>") {
		t.Fatalf("unexpected fallback avatar %q", entry.body)
	}
}

func TestHeaderAvatarCanUseClientFallbackWithoutChangingLegacySVG(t *testing.T) {
	service := newAvatarService()
	service.client.Transport = roundTripFunc(func(request *http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: http.StatusNotFound, Header: http.Header{}, Body: io.NopCloser(strings.NewReader("")), Request: request}, nil
	})
	server := Server{avatars: service}
	session := authenticatedSession{canonicalEmail: "avatar@example.test", fullName: "Avatar Fixture"}
	for _, fixture := range []struct {
		fallback, imageOnly bool
		status              int
	}{{false, true, 204}, {false, false, 200}, {true, true, 200}} {
		response := httptest.NewRecorder()
		server.writeAuthenticatedAvatar(response, httptest.NewRequest(http.MethodGet, "/api/me/avatar", nil), session, fixture.fallback, fixture.imageOnly)
		if response.Code != fixture.status {
			t.Fatalf("fallback=%v imageOnly=%v status=%d", fixture.fallback, fixture.imageOnly, response.Code)
		}
		cache := "private, max-age=30, must-revalidate"
		if fixture.fallback {
			cache = "private, no-store"
		}
		if response.Header().Get("Cache-Control") != cache {
			t.Fatal("fallback response lost private cache policy")
		}
		if fixture.status == 204 && response.Body.Len() != 0 {
			t.Fatal("image-only miss returned SVG content")
		}
		if fixture.status == 200 && !strings.Contains(response.Body.String(), ">A</text>") {
			t.Fatal("legacy fallback changed")
		}
	}
	service.client.Transport = roundTripFunc(func(request *http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"image/png"}}, Body: io.NopCloser(strings.NewReader("real-image")), Request: request}, nil
	})
	response := httptest.NewRecorder()
	server.writeAuthenticatedAvatar(response, httptest.NewRequest(http.MethodGet, "/api/admin/me/avatar", nil), session, false, true)
	if response.Code != 200 || response.Body.String() != "real-image" {
		t.Fatal("real avatar was replaced with the letter fallback")
	}
}

func TestAvatarProxyDoesNotFollowRedirects(t *testing.T) {
	requests := 0
	service := newAvatarService()
	service.client.Transport = roundTripFunc(func(request *http.Request) (*http.Response, error) {
		requests++
		return &http.Response{StatusCode: http.StatusFound, Header: http.Header{"Location": []string{"http://attacker.invalid/avatar"}}, Body: io.NopCloser(strings.NewReader("")), Request: request}, nil
	})
	entry := service.get(context.Background(), "redirect@example.test", "R")
	if requests != 1 || entry.contentType != "image/svg+xml" {
		t.Fatalf("redirect requests=%d content=%q", requests, entry.contentType)
	}
}

type infiniteReader struct{}

func (*infiniteReader) Read(buffer []byte) (int, error) {
	for index := range buffer {
		buffer[index] = 'x'
	}
	return len(buffer), nil
}
