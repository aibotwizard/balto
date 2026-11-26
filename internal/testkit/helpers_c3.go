package testkit

// Helpers of the review plan and panel tests (UC-22, UC-25), wave 3 agent c: the review team
// with Mia when asked, MRs of a ticket, plans and the panel of the extension.

import (
	"fmt"
	"net/url"
	"strings"
)

// PlanTeamOpts change the team of the plan tests.
type PlanTeamOpts struct {
	// Mia joins as a third member besides Ana and Ben.
	Mia bool
	// Agreement overrides values of the published agreement.
	Agreement map[string]any
}

// PlanTeam is Teo, the lead, author and admin, with Ana, Ben and (when asked) Mia in the project,
// and a published agreement (legacy setup() of uc-22 and uc-25).
type PlanTeam struct {
	*ReviewTeam
	Mia *Member
}

// PlanTeam makes the team of the plan tests.
func (h *Harness) PlanTeam(opts ...PlanTeamOpts) *PlanTeam {
	h.t.Helper()
	var o PlanTeamOpts
	if len(opts) > 0 {
		o = opts[0]
	}
	rt := h.ReviewTeam(ReviewTeamOpts{NoAgreement: true})
	pt := &PlanTeam{ReviewTeam: rt}
	if o.Mia {
		pt.Mia = h.Join(rt.Team, "Mia", "Member")
		pt.Mia.Patch("/api/app/members/"+pt.Mia.MemberID, map[string]any{"gitlabUsername": "mia"}).Status(h.t, 200)
	}
	h.PublishAgreement(rt.Client, o.Agreement)
	return pt
}

// TicketMr is an MR of Teo's for the ticket, each on its own branch (key "PAY-123" when empty).
func (pt *PlanTeam) TicketMr(iid int, key string, extra map[string]any) string {
	pt.h.t.Helper()
	if key == "" {
		key = "PAY-123"
	}
	o := map[string]any{"iid": iid, "title": fmt.Sprintf("%s Part %d", key, iid), "jiraKeys": []any{key}, "sourceBranch": fmt.Sprintf("%s-%d", strings.ToLower(key), iid)}
	for k, v := range extra {
		o[k] = v
	}
	return pt.See(o)
}

// Busy is work that belongs to no ticket, on which the author set the reviewer in GitLab: a review
// assigned to that person today.
func (pt *PlanTeam) Busy(iid int, username string) string {
	pt.h.t.Helper()
	return pt.See(map[string]any{"iid": iid, "title": fmt.Sprintf("Chore %d", iid), "jiraKeys": []any{}, "sourceBranch": fmt.Sprintf("chore-%d", iid), "reviewers": []any{Reviewer(username, "unreviewed")}})
}

// Plan posts a review plan for the team's project as the client.
func (pt *PlanTeam) Plan(c *Client, body map[string]any) *Response {
	pt.h.t.Helper()
	b := map[string]any{"projectId": pt.ProjectID}
	for k, v := range body {
		b[k] = v
	}
	return c.Post("/api/app/review-plans", b)
}

// Answer is a partner's answer to a plan.
func (pt *PlanTeam) Answer(c *Client, planID string, accept bool) *Response {
	pt.h.t.Helper()
	return c.Post("/api/app/review-plans/"+planID+"/answer", map[string]any{"accept": accept})
}

// Sparring is a Sparring plan of Teo's for PAY-123 (unless body says otherwise) whose partners
// have accepted. Returns the plan's id.
func (pt *PlanTeam) Sparring(partners []*Member, body map[string]any) string {
	pt.h.t.Helper()
	people := []any{}
	for _, p := range partners {
		people = append(people, map[string]any{"memberId": p.MemberID})
	}
	b := map[string]any{"jiraKey": "PAY-123", "mode": "sparring", "people": people}
	for k, v := range body {
		b[k] = v
	}
	made := pt.Plan(pt.Client, b).Status(pt.h.t, 200)
	id := made.String(pt.h.t, "plan.plan.id")
	for _, p := range partners {
		pt.Answer(p.Client, id, true).Status(pt.h.t, 200)
	}
	return id
}

// NamedReviewer is the reviewer of an MR once the grace period is over.
type NamedReviewer struct {
	MR        map[string]any
	Reviewers []string
	Route     string
}

// Named lets five minutes pass and reads who was named.
func (pt *PlanTeam) Named(id string) NamedReviewer {
	pt.h.t.Helper()
	pt.h.Minutes(5)
	mr := pt.Card(id, nil)
	out := NamedReviewer{MR: mr, Reviewers: HolderIDs(mr)}
	if list := pt.h.Assignments(id); len(list) > 0 {
		out.Route = string(list[0].Route)
	}
	return out
}

// MrURL is the GitLab address of an MR of payments/api.
func MrURL(iid int) string { return fmt.Sprintf("%s/payments/api/-/merge_requests/%d", GitLab, iid) }

// Panel is what the panel on the MR's GitLab page gets with the token.
func (h *Harness) Panel(secret string, iid int) *Response {
	h.t.Helper()
	return h.WithToken(secret).Get("/api/v1/panel?url=" + url.QueryEscape(MrURL(iid)))
}

// PublicPlan puts a review plan through the public API with the token (projectPath payments/api
// unless body says otherwise).
func (h *Harness) PublicPlan(secret string, body map[string]any) *Response {
	h.t.Helper()
	b := map[string]any{"projectPath": "payments/api"}
	for k, v := range body {
		b[k] = v
	}
	return h.WithToken(secret).Put("/api/v1/review-plans", b)
}

// Act posts an action on an MR through the public API with the token.
func (h *Harness) Act(secret, mergeRequestID string, body map[string]any) *Response {
	h.t.Helper()
	return h.WithToken(secret).Post("/api/v1/merge-requests/"+mergeRequestID+"/actions", body)
}
