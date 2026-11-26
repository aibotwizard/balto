package usecases

import (
	"strings"
	"testing"

	"balto/internal/testkit"
)

// The HTTP skeleton (ROADMAP R5): health, unknown routes, body limits, closed schema.
func TestSmoke(t *testing.T) {
	h := testkit.New(t)

	t.Run("health answers with the version", func(t *testing.T) {
		res := h.Anonymous().Get("/api/health").Status(t, 200)
		if res.String(t, "status") != "ok" || res.String(t, "version") != "test" {
			t.Fatalf("got %s", res.Body)
		}
		if res.Header.Get("Cache-Control") != "private, no-store" {
			t.Fatalf("an API answer must never be cached: %q", res.Header.Get("Cache-Control"))
		}
		if !strings.Contains(res.Header.Get("Content-Security-Policy"), "script-src 'self'") {
			t.Fatal("missing Content-Security-Policy")
		}
	})

	t.Run("an unknown endpoint is 404 not_found", func(t *testing.T) {
		res := h.Anonymous().Get("/api/app/nothing-here").Status(t, 404)
		if res.Refusal(t) != "not_found" {
			t.Fatalf("got %s", res.Body)
		}
	})

	t.Run("a body over 2 MB is refused", func(t *testing.T) {
		big := `{"name":"` + strings.Repeat("x", 3<<20) + `"}`
		res := h.Anonymous().Post("/api/app/teams", big).Status(t, 413)
		if res.Refusal(t) != "too_large" {
			t.Fatalf("got %s", res.Body)
		}
	})

	t.Run("an unknown field is refused with its name", func(t *testing.T) {
		res := h.Anonymous().Post("/api/app/teams", map[string]any{"name": "Payments", "firstName": "Teo", "lastName": "Admin", "diff": "+a"}).Status(t, 400)
		if res.Refusal(t) != "unknown_field" || res.String(t, "field") != "diff" {
			t.Fatalf("got %s", res.Body)
		}
	})
}
