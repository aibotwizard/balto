package testkit

// Helpers of the review tests (UC-05 to UC-10, UC-22, UC-25): a team of three with a published
// working agreement, observations that are always newer than the one before, and a partial match
// of JSON answers that reads like the legacy tests' toMatchObject.

import (
	"context"
	"encoding/json"
	"fmt"
	"reflect"
	"sort"
	"strings"
	"testing"
	"time"

	"balto/internal/domain/core"
	"balto/internal/platform"
	"balto/internal/store"
)

// AgreementValues is the working agreement the review tests publish (legacy AGREEMENT).
func AgreementValues(overrides map[string]any) map[string]any {
	v := map[string]any{
		"responseTargetMinutes":   240,
		"escalationBufferMinutes": 120,
		"dailyReminderCap":        3,
		"sparringTicketLimit":     2,
		"sparringHintLines":       400,
		"openReviewLimit":         5,
		"authorOpenMrLimit":       nil,
		"digestTime":              "09:00",
		"preWeekendCheckTime":     "14:00",
		"projectResponseTargets":  []any{},
	}
	for k, x := range overrides {
		v[k] = x
	}
	return v
}

// PublishAgreement saves the draft and publishes it, as an admin.
func (h *Harness) PublishAgreement(c *Client, overrides map[string]any) {
	h.t.Helper()
	c.Put("/api/app/agreement/draft", AgreementValues(overrides)).Status(h.t, 200)
	c.Post("/api/app/agreement/publish", nil).Status(h.t, 200)
}

// Reviewer is a reviewer as an observation lists it.
func Reviewer(username, state string) map[string]any {
	return map[string]any{"user": User(username, username), "state": state}
}

// ReviewTeamOpts change the review team.
type ReviewTeamOpts struct {
	// NoAgreement: no working agreement is published.
	NoAgreement bool
	// Agreement overrides values of the published agreement.
	Agreement map[string]any
	// NoBen: only Teo and Ana.
	NoBen bool
}

// ReviewTeam is Teo, the author and admin, with Ana and Ben in the project (GitLab usernames teo,
// ana, ben) and a published agreement (legacy setup() of the review tests).
type ReviewTeam struct {
	*TeamWithProject
	h       *Harness
	TeoID   string
	Ana     *Member
	Ben     *Member
	updated time.Time
}

// ReviewTeam makes the team of the review tests.
func (h *Harness) ReviewTeam(opts ...ReviewTeamOpts) *ReviewTeam {
	h.t.Helper()
	var o ReviewTeamOpts
	if len(opts) > 0 {
		o = opts[0]
	}
	team := h.TeamWithProject()
	rt := &ReviewTeam{TeamWithProject: team, h: h, TeoID: team.MemberID, updated: platform.MustISO("2026-11-23T08:00:00.000Z")}
	team.Patch("/api/app/members/"+team.MemberID, map[string]any{"gitlabUsername": "teo"}).Status(h.t, 200)
	rt.Ana = h.Join(team.Team, "Ana", "Member")
	rt.Ana.Patch("/api/app/members/"+rt.Ana.MemberID, map[string]any{"gitlabUsername": "ana"}).Status(h.t, 200)
	if !o.NoBen {
		rt.Ben = h.Join(team.Team, "Ben", "Member")
		rt.Ben.Patch("/api/app/members/"+rt.Ben.MemberID, map[string]any{"gitlabUsername": "ben"}).Status(h.t, 200)
	}
	if !o.NoAgreement {
		h.PublishAgreement(team.Client, o.Agreement)
	}
	return rt
}

// See sends one observation of an MR, newer in GitLab than the one before, and returns the MR's id.
func (rt *ReviewTeam) See(overrides map[string]any) string {
	rt.h.t.Helper()
	rt.updated = rt.updated.Add(time.Second)
	o := map[string]any{"gitlabUpdatedAt": platform.ISO(rt.updated)}
	for k, v := range overrides {
		o[k] = v
	}
	res := rt.h.Send(rt.Token.Secret, []map[string]any{Observation(o)}).Status(rt.h.t, 200)
	return res.String(rt.h.t, "results.0.mergeRequestId")
}

// Chosen is an MR on which the author set the reviewer in GitLab (state "unreviewed" by default).
func (rt *ReviewTeam) Chosen(iid int, username string, state string, extra map[string]any) string {
	rt.h.t.Helper()
	if state == "" {
		state = "unreviewed"
	}
	o := map[string]any{"iid": iid, "reviewers": []any{Reviewer(username, state)}}
	for k, v := range extra {
		o[k] = v
	}
	return rt.See(o)
}

// Card is the MR as the client sees it (the admin Teo when c is nil).
func (rt *ReviewTeam) Card(id string, c *Client) map[string]any {
	rt.h.t.Helper()
	if c == nil {
		c = rt.Client
	}
	return c.Get("/api/app/merge-requests/"+id).Status(rt.h.t, 200).Map(rt.h.t)
}

// Minutes lets the worker run every minute for count minutes.
func (h *Harness) Minutes(count int) {
	h.t.Helper()
	for i := 0; i < count; i++ {
		h.Advance(1)
		h.RunWorker()
	}
}

// Assignments are the stored assignments of an MR, oldest first.
func (h *Harness) Assignments(mergeRequestID string) []core.ReviewerAssignmentDoc {
	h.t.Helper()
	list, err := store.Query[core.ReviewerAssignmentDoc](context.Background(), h.DB, core.CReviewerAssignments, []store.Filter{store.F("mergeRequestId", store.Eq, mergeRequestID)})
	if err != nil {
		h.t.Fatal(err)
	}
	sort.SliceStable(list, func(i, j int) bool { return list[i].AssignedAt < list[j].AssignedAt })
	return list
}

// AuditEntries are the audit entries of a team.
func (h *Harness) AuditEntries(teamID string) []core.AuditDoc {
	h.t.Helper()
	list, err := store.Query[core.AuditDoc](context.Background(), h.DB, core.CAudit, []store.Filter{store.F("teamId", store.Eq, teamID)})
	if err != nil {
		h.t.Fatal(err)
	}
	return list
}

// ------------------------------------------------------------------ matching

// AsJSON turns any value into decoded JSON (maps, slices, float64, string, bool, nil).
func AsJSON(v any) any {
	b, err := json.Marshal(v)
	if err != nil {
		panic(err)
	}
	var out any
	if err := json.Unmarshal(b, &out); err != nil {
		panic(err)
	}
	return out
}

// Match checks got against want as Jest's toMatchObject does: objects need only the keys of want,
// arrays need the same length and each element matching. Fails the test with the path that differs.
func Match(t testing.TB, got, want any) {
	t.Helper()
	if err := matchJSON(AsJSON(got), AsJSON(want), ""); err != nil {
		t.Fatalf("%v\n got: %s", err, Pretty(got))
	}
}

// Matches is Match without failing the test.
func Matches(got, want any) bool {
	return matchJSON(AsJSON(got), AsJSON(want), "") == nil
}

func matchJSON(got, want any, path string) error {
	switch w := want.(type) {
	case map[string]any:
		g, ok := got.(map[string]any)
		if !ok {
			return fmt.Errorf("%s: got %v, want an object", nonEmpty(path), got)
		}
		keys := make([]string, 0, len(w))
		for k := range w {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		for _, k := range keys {
			gv, present := g[k]
			if !present {
				return fmt.Errorf("%s: missing", join(path, k))
			}
			if err := matchJSON(gv, w[k], join(path, k)); err != nil {
				return err
			}
		}
		return nil
	case []any:
		g, ok := got.([]any)
		if !ok {
			return fmt.Errorf("%s: got %v, want an array", nonEmpty(path), got)
		}
		if len(g) != len(w) {
			return fmt.Errorf("%s: got %d items, want %d", nonEmpty(path), len(g), len(w))
		}
		for i := range w {
			if err := matchJSON(g[i], w[i], join(path, fmt.Sprint(i))); err != nil {
				return err
			}
		}
		return nil
	default:
		if !reflect.DeepEqual(got, want) {
			return fmt.Errorf("%s: got %v, want %v", nonEmpty(path), got, want)
		}
		return nil
	}
}

func join(path, key string) string {
	if path == "" {
		return key
	}
	return path + "." + key
}

func nonEmpty(path string) string {
	if path == "" {
		return "(value)"
	}
	return path
}

// Pretty is a value as indented JSON, for failure messages.
func Pretty(v any) string {
	b, _ := json.MarshalIndent(v, "", "  ")
	s := string(b)
	if len(s) > 4000 {
		s = s[:4000] + "…"
	}
	return strings.TrimSpace(s)
}

// Strings reads a decoded JSON array of strings.
func Strings(v any) []string {
	out := []string{}
	if list, ok := v.([]any); ok {
		for _, x := range list {
			s, _ := x.(string)
			out = append(out, s)
		}
	}
	return out
}

// Summary is the summary of an MR card (the MergeRequest schema).
func Summary(card map[string]any) map[string]any {
	s, _ := card["summary"].(map[string]any)
	return s
}

// HolderIDs are the member ids of a card's holder.
func HolderIDs(card map[string]any) []string {
	return Strings(Dig(card, "summary.holder.memberIds"))
}
