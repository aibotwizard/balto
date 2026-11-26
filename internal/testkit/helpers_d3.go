package testkit

// Helpers of the reviewer's and author's actions and of the reminder ladder (UC-07 to UC-10,
// wave 3, agent d): the review team with a fourth member, Mia, as the legacy setup() of those
// tests; a stored document read by its id; and a notification channel that records what it was
// asked to send.

import (
	"context"
	"encoding/json"
	"sync"

	"balto/internal/app"
)

// ReviewTeamMia is the review team with Mia (GitLab username mia) as a fourth member.
type ReviewTeamMia struct {
	*ReviewTeam
	Mia *Member
}

// ReviewTeamWithMia is Teo, the author and admin, with Ana, Ben and Mia in the project and a
// published working agreement (legacy setup() of uc-07, uc-08-10 and uc-09).
func (h *Harness) ReviewTeamWithMia() *ReviewTeamMia {
	h.t.Helper()
	rt := h.ReviewTeam(ReviewTeamOpts{NoAgreement: true})
	mia := h.Join(rt.Team, "Mia", "Member")
	mia.Patch("/api/app/members/"+mia.MemberID, map[string]any{"gitlabUsername": "mia"}).Status(h.t, 200)
	h.PublishAgreement(rt.Client, nil)
	return &ReviewTeamMia{ReviewTeam: rt, Mia: mia}
}

// Doc reads one stored document by its id, as decoded JSON with its id; nil when absent.
func (h *Harness) Doc(collection, id string) map[string]any {
	h.t.Helper()
	raw, ok, err := h.DB.GetRaw(context.Background(), collection, id)
	if err != nil {
		h.t.Fatalf("get %s/%s: %v", collection, id, err)
	}
	if !ok {
		return nil
	}
	var doc map[string]any
	if err := json.Unmarshal(raw, &doc); err != nil {
		h.t.Fatalf("decode %s/%s: %v", collection, id, err)
	}
	doc["id"] = id
	return doc
}

// SentMessage is one message a RecordingChannel was asked to send.
type SentMessage struct {
	To      string
	Message app.NotificationMessage
}

// RecordingChannel is a notification channel for the tests: it records what it was asked to send
// and delivers, or not (legacy channel()).
type RecordingChannel struct {
	Delivers bool
	mu       sync.Mutex
	messages []SentMessage
}

// NewChannel makes a channel that delivers, or fails with "gone".
func NewChannel(delivers bool) *RecordingChannel { return &RecordingChannel{Delivers: delivers} }

// Name is the channel's name.
func (c *RecordingChannel) Name() string { return "test" }

// Send records the message.
func (c *RecordingChannel) Send(_ context.Context, to string, message app.NotificationMessage) (app.DeliveryResult, error) {
	c.mu.Lock()
	c.messages = append(c.messages, SentMessage{To: to, Message: message})
	c.mu.Unlock()
	if c.Delivers {
		return app.DeliveryResult{Delivered: true}, nil
	}
	return app.DeliveryResult{Delivered: false, Reason: "gone"}, nil
}

// Messages are the messages sent so far.
func (c *RecordingChannel) Messages() []SentMessage {
	c.mu.Lock()
	defer c.mu.Unlock()
	return append([]SentMessage(nil), c.messages...)
}
