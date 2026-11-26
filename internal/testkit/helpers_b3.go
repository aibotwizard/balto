package testkit

// Helpers of the agreement, calendar and member tests (wave 3, agent b).

import (
	"reflect"
	"testing"
)

// SecondDevice opens Balto as the same member on another device through a device link, as the
// legacy tests signed in again: a new member token for the client's member.
func (h *Harness) SecondDevice(c *Client) *Client {
	h.t.Helper()
	teamID, secret := ParseLink(c.Post("/api/app/device-link", nil).Status(h.t, 200).String(h.t, "url"))
	res := h.Anonymous().Post("/api/app/device", map[string]any{"teamId": teamID, "secret": secret}).Status(h.t, 200)
	return h.WithToken(res.String(h.t, "memberToken"))
}

// Exactly checks got against want as Jest's toEqual does: the same JSON, no key more or less.
func Exactly(t testing.TB, got, want any) {
	t.Helper()
	if !reflect.DeepEqual(AsJSON(got), AsJSON(want)) {
		t.Fatalf("got:\n%s\nwant:\n%s", Pretty(got), Pretty(want))
	}
}
