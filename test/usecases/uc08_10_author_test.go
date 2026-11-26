package usecases

// Port of legacy/backend-ts/test/use-cases/uc-08-10.test.ts: see what blocks me and unblock it,
// and hand an MR back after changes. The harness starts on Monday 23 November 2026 at 09:00 UTC,
// 10:00 in Bern. Everyone works 09:00 to 17:00 in Bern.

import (
	"reflect"
	"slices"
	"testing"

	"balto/internal/domain/core"
	"balto/internal/testkit"
)

func uc08UTC(day, clock string) string { return "2026-11-" + day + "T" + clock + ":00.000Z" }

// uc08Setup is the legacy setup(): Teo with Ana, Ben and Mia, and the observations the tests send.
type uc08Setup struct {
	*testkit.ReviewTeamMia
	h *testkit.Harness
}

func newUC08(t *testing.T) (*testkit.Harness, *uc08Setup) {
	h := testkit.New(t)
	return h, &uc08Setup{ReviewTeamMia: h.ReviewTeamWithMia(), h: h}
}

func uc08Reviewer(username, state string) []any {
	if state == "" {
		state = "unreviewed"
	}
	return []any{testkit.Reviewer(username, state)}
}

// changesRequested: the reviewer asked for changes, the MR is back with its author.
func (s *uc08Setup) changesRequested(iid int, username string) string {
	return s.See(map[string]any{"iid": iid, "reviewers": uc08Reviewer(username, "requested_changes"), "activity": []any{map[string]any{"kind": "changes_requested", "actor": testkit.User(username, username), "at": s.h.NowISO()}}})
}

func (s *uc08Setup) approved(iid int, username string) string {
	return s.See(map[string]any{"iid": iid, "reviewers": uc08Reviewer(username, "approved"), "approvedBy": []any{testkit.User(username, username)}, "approvalsStillRequired": 0, "activity": []any{map[string]any{"kind": "approved", "actor": testkit.User(username, username), "at": s.h.NowISO()}}})
}

type uc08Row struct {
	ID             string   `json:"id"`
	Reference      string   `json:"reference"`
	NextAction     *string  `json:"nextAction"`
	AllowedActions []string `json:"allowedActions"`
}

type uc08Mine struct {
	YourMove        []uc08Row `json:"yourMove"`
	WaitingOnOthers []uc08Row `json:"waitingOnOthers"`
	Drafts          []uc08Row `json:"drafts"`
}

func uc08MineOf(t *testing.T, c *testkit.Client) uc08Mine {
	t.Helper()
	var m uc08Mine
	c.Get("/api/app/mine").Status(t, 200).JSON(t, &m)
	return m
}

// uc08Pairs is [id, nextAction] of each row; a null next action is "".
func uc08Pairs(rows []uc08Row) [][2]string {
	out := [][2]string{}
	for _, r := range rows {
		next := ""
		if r.NextAction != nil {
			next = *r.NextAction
		}
		out = append(out, [2]string{r.ID, next})
	}
	return out
}

func uc08Options(c *testkit.Client, id string) *testkit.Response {
	return c.Get("/api/app/merge-requests/" + id + "/author-options")
}

func uc08Act(c *testkit.Client, id, action string, body map[string]any) *testkit.Response {
	if body == nil {
		body = map[string]any{}
	}
	return c.Post("/api/app/merge-requests/"+id+"/"+action, body)
}

func uc08Refused(t *testing.T, r *testkit.Response, status int, code string) {
	t.Helper()
	r.Status(t, status)
	if got := r.Refusal(t); got != code {
		t.Fatalf("refusal %q, want %q: %s", got, code, r.Body)
	}
}

func uc08Actions(card map[string]any) []string {
	return testkit.Strings(testkit.Dig(card, "summary.allowedActions"))
}

func uc08Find(list []core.ReviewerAssignmentDoc, memberID string) *core.ReviewerAssignmentDoc {
	for i := range list {
		if list[i].MemberID == memberID {
			return &list[i]
		}
	}
	return nil
}

func TestUC08SeeWhatBlocksMe(t *testing.T) {
	t.Run(`UC-08 main flow step 1, A3, A4: "My MRs" lists the member's own MRs by whose move it is, each with one next action the API chose`, func(t *testing.T) {
		h, s := newUC08(t)
		waiting := s.Chosen(1, "ana", "", nil)
		draft := s.See(map[string]any{"iid": 2, "draft": true})
		s.Chosen(3, "ana", "", nil)
		h.Advance(20)
		answered := s.changesRequested(3, "ana")
		s.Chosen(4, "ben", "", nil)
		h.Advance(10)
		ready := s.approved(4, "ben")
		h.Advance(5)
		failed := s.See(map[string]any{"iid": 6, "pipeline": "failed"})
		// An MR of someone else is not one of mine.
		s.See(map[string]any{"iid": 5, "author": testkit.User("ana", "Ana Member"), "reviewers": uc08Reviewer("ben", "")})

		list := uc08MineOf(t, s.Client)
		// Your move: longest held first.
		if got, want := uc08Pairs(list.YourMove), [][2]string{{answered, "hand_back"}, {ready, "merge_in_gitlab"}, {failed, "fix_pipeline"}}; !reflect.DeepEqual(got, want) {
			t.Fatalf("yourMove %v, want %v", got, want)
		}
		if got, want := uc08Pairs(list.WaitingOnOthers), [][2]string{{waiting, ""}}; !reflect.DeepEqual(got, want) {
			t.Fatalf("waitingOnOthers %v", got)
		}
		if slices.Contains(list.WaitingOnOthers[0].AllowedActions, "nudge") {
			t.Fatalf("allowedActions %v", list.WaitingOnOthers[0].AllowedActions)
		}
		drafts := []string{}
		for _, r := range list.Drafts {
			drafts = append(drafts, r.ID)
		}
		if !reflect.DeepEqual(drafts, []string{draft}) {
			t.Fatalf("drafts %v", drafts)
		}
		refs := []string{}
		for _, r := range uc08MineOf(t, s.Ana.Client).WaitingOnOthers {
			refs = append(refs, r.Reference)
		}
		if !reflect.DeepEqual(refs, []string{"!5"}) {
			t.Fatalf("Ana's waitingOnOthers %v", refs)
		}
	})

	t.Run("UC-08 step 1: MRs that wait on others are ordered past target first, then least time left", func(t *testing.T) {
		h, s := newUC08(t)
		late := s.Chosen(1, "ana", "", nil)
		h.Advance(200)
		sooner := s.Chosen(2, "ben", "", nil)
		h.Advance(30)
		later := s.Chosen(3, "mia", "", nil)
		h.Advance(20) // !1 is 10 minutes past its target
		pairs := uc08Pairs(uc08MineOf(t, s.Client).WaitingOnOthers)
		if want := [][2]string{{late, "nudge"}, {sooner, ""}, {later, ""}}; !reflect.DeepEqual(pairs, want) {
			t.Fatalf("waitingOnOthers %v, want %v", pairs, want)
		}
	})

	t.Run(`UC-08 step 2, A1: "Nudge" is refused before the target with the time left, and afterwards is recorded once`, func(t *testing.T) {
		h, s := newUC08(t)
		ana, ben := s.Ana, s.Ben
		id := s.Chosen(7, "ana", "", nil)
		h.Advance(1)
		testkit.Match(t, testkit.Summary(s.Card(id, nil)), map[string]any{"mine": true, "nextAction": nil, "nudgedAt": nil})
		early := uc08Act(s.Client, id, "nudge", nil).Status(t, 409)
		testkit.Match(t, early.Map(t), map[string]any{"error": "target_not_missed", "message": "Ana has 3 h 59 min left on the response target."})

		h.Advance(240)
		testkit.Match(t, testkit.Summary(s.Card(id, nil)), map[string]any{"nextAction": "nudge", "responseMinutesLeft": -1})
		if a := uc08Actions(s.Card(id, nil)); !slices.Contains(a, "nudge") {
			t.Fatalf("actions %v", a)
		}
		// Only the author or the accountable human can nudge, and the reviewer is not offered it.
		testkit.Match(t, testkit.Summary(s.Card(id, ana.Client)), map[string]any{"mine": false, "nextAction": nil})
		uc08Refused(t, uc08Act(ben.Client, id, "nudge", nil), 409, "not_author")

		nudged := uc08Act(s.Client, id, "nudge", nil).Status(t, 200).Map(t)
		testkit.Match(t, nudged["summary"], map[string]any{"nudgedAt": uc08UTC("23", "13:01"), "nextAction": nil, "holder": map[string]any{"memberIds": []any{ana.MemberID}}})
		if a := uc08Actions(nudged); slices.Contains(a, "nudge") {
			t.Fatalf("actions %v", a)
		}
		// Everyone sees that a nudge went out.
		if got := testkit.Summary(s.Card(id, ana.Client))["nudgedAt"]; got != uc08UTC("23", "13:01") {
			t.Fatalf("nudgedAt %v", got)
		}
		uc08Refused(t, uc08Act(s.Client, id, "nudge", nil), 409, "already_nudged")
		audit := []core.AuditDoc{}
		for _, a := range h.AuditEntries(s.TeamID) {
			if a.Action == "nudged" {
				audit = append(audit, a)
			}
		}
		testkit.Match(t, audit, []any{map[string]any{"target": "mr:" + id, "cause": "member:" + s.TeoID}})
	})

	t.Run("UC-08 steps 3 and 4: after the buffer the author is offered the next developer, and the reassignment gives them the MR with a fresh clock", func(t *testing.T) {
		h, s := newUC08(t)
		ana, ben, mia := s.Ana, s.Ben, s.Mia
		s.Chosen(1, "mia", "", nil) // Mia has a review assigned today, so Ben is next
		id := s.Chosen(7, "ana", "", nil)
		h.Advance(241)
		uc08Act(s.Client, id, "nudge", nil).Status(t, 200)
		h.Advance(118)
		if a := uc08Actions(s.Card(id, nil)); slices.Contains(a, "reassign") {
			t.Fatalf("actions %v", a)
		}
		uc08Refused(t, uc08Act(s.Client, id, "reassign", map[string]any{"to": ben.MemberID}), 409, "too_early")

		h.Advance(2) // the buffer of two hours since the nudge has passed
		testkit.Match(t, testkit.Summary(s.Card(id, nil)), map[string]any{"nextAction": "reassign"})
		offered := uc08Options(s.Client, id).Status(t, 200).Get(t, "reassign")
		testkit.Match(t, offered, map[string]any{"current": []any{"Ana"}, "proposed": map[string]any{"memberId": ben.MemberID, "name": "Ben Member", "assignedToday": 0}, "others": []any{map[string]any{"memberId": mia.MemberID}}})
		uc08Refused(t, uc08Act(s.Client, id, "reassign", map[string]any{"to": ana.MemberID}), 409, "not_eligible")
		uc08Refused(t, uc08Act(ben.Client, id, "reassign", map[string]any{"to": ben.MemberID}), 409, "not_author")

		after := uc08Act(s.Client, id, "reassign", map[string]any{"to": ben.MemberID}).Status(t, 200).Map(t)
		testkit.Match(t, after["summary"], map[string]any{"holder": map[string]any{"memberIds": []any{ben.MemberID}}, "responseMinutesLeft": 240, "nudgedAt": nil, "nextAction": nil, "reviewerReason": "Teo reassigned it to Ben."})
		if got := testkit.Summary(s.Card(id, ben.Client))["reviewerReason"]; got != "Teo reassigned it to you." {
			t.Fatalf("reviewerReason for Ben %v", got)
		}
		s.Chosen(7, "ana", "", nil) // GitLab still shows Ana: the reassignment stands
		if got := testkit.HolderIDs(s.Card(id, nil)); !reflect.DeepEqual(got, []string{ben.MemberID}) {
			t.Fatalf("holder %v", got)
		}
		testkit.Match(t, uc08Find(h.Assignments(id), ben.MemberID), map[string]any{"cause": "reassigned_by_author", "route": "anyone"})
		audit := []core.AuditDoc{}
		for _, a := range h.AuditEntries(s.TeamID) {
			if a.Cause == "reassigned_by_author" {
				audit = append(audit, a)
			}
		}
		testkit.Match(t, audit, []any{map[string]any{"target": "mr:" + id, "detail": map[string]any{"memberId": ben.MemberID, "by": s.TeoID, "previous": []any{ana.MemberID}}}})
	})

	t.Run("UC-08 step 3: without a nudge, reassignment is offered once the buffer after the target has passed", func(t *testing.T) {
		h, s := newUC08(t)
		id := s.Chosen(7, "ana", "", nil)
		h.Advance(359)
		if got := testkit.Summary(s.Card(id, nil))["nextAction"]; got != "nudge" {
			t.Fatalf("nextAction %v", got)
		}
		h.Advance(1)
		if got := testkit.Summary(s.Card(id, nil))["nextAction"]; got != "reassign" {
			t.Fatalf("nextAction %v", got)
		}
		if a := uc08Actions(s.Card(id, nil)); !slices.Contains(a, "nudge") || !slices.Contains(a, "reassign") {
			t.Fatalf("actions %v", a)
		}
	})

	t.Run("UC-07 E3: a missed commitment offers the author the reassignment at once, without the buffer", func(t *testing.T) {
		h, s := newUC08(t)
		ana, ben := s.Ana, s.Ben
		id := s.Chosen(7, "ana", "", nil)
		h.Advance(10)
		ana.Post("/api/app/merge-requests/"+id+"/commit", map[string]any{"choice": "within_1_hour"}).Status(t, 200)
		h.Advance(300) // past the target, and the commitment stood: no nudge
		if got := testkit.Summary(s.Card(id, nil))["nextAction"]; got != "reassign" {
			t.Fatalf("nextAction %v", got)
		}
		uc08Act(s.Client, id, "reassign", map[string]any{"to": ben.MemberID}).Status(t, 200)

		kept := s.Chosen(8, "ana", "", nil)
		h.Advance(10)
		ana.Post("/api/app/merge-requests/"+kept+"/commit", map[string]any{"choice": "end_of_day"}).Status(t, 200)
		h.Advance(30)
		// While a commitment stands, the author neither nudges nor reassigns.
		testkit.Match(t, testkit.Summary(s.Card(kept, nil)), map[string]any{"nextAction": nil, "commitment": map[string]any{"by": "Ana"}})
		uc08Act(s.Client, kept, "nudge", nil).Status(t, 409)
		uc08Act(s.Client, kept, "reassign", map[string]any{"to": ben.MemberID}).Status(t, 409)
	})

	t.Run("UC-08 A2: the author marks an MR urgent with a reason; it is counted and the team sees it", func(t *testing.T) {
		_, s := newUC08(t)
		ana, ben := s.Ana, s.Ben
		id := s.Chosen(7, "ana", "", nil)
		if a := uc08Actions(s.Card(id, nil)); !slices.Contains(a, "mark_urgent") {
			t.Fatalf("actions %v", a)
		}
		if got, want := uc08Options(s.Client, id).Status(t, 200).Get(t, "urgent"), testkit.AsJSON(map[string]any{"thisMonth": 0}); !reflect.DeepEqual(got, want) {
			t.Fatalf("urgent %v", got)
		}
		uc08Act(s.Client, id, "urgent", map[string]any{}).Status(t, 400)
		uc08Act(s.Client, id, "urgent", map[string]any{"reason": "it is late"}).Status(t, 400)
		uc08Refused(t, uc08Act(ben.Client, id, "urgent", map[string]any{"reason": "incident"}), 409, "not_author")

		marked := uc08Act(s.Client, id, "urgent", map[string]any{"reason": "incident"}).Status(t, 200).Map(t)
		testkit.Match(t, marked["summary"], map[string]any{"urgent": map[string]any{"reason": "incident"}, "holder": map[string]any{"memberIds": []any{ana.MemberID}}})
		if a := uc08Actions(marked); slices.Contains(a, "mark_urgent") {
			t.Fatalf("actions %v", a)
		}
		if got, want := testkit.Summary(s.Card(id, ben.Client))["urgent"], testkit.AsJSON(map[string]any{"reason": "incident"}); !reflect.DeepEqual(got, want) {
			t.Fatalf("urgent %v", got)
		}
		uc08Refused(t, uc08Act(s.Client, id, "urgent", map[string]any{"reason": "blocks_several"}), 409, "already_urgent")

		// The next sheet says how often the team used it this month.
		other := s.Chosen(8, "ben", "", nil)
		if got, want := uc08Options(s.Client, other).Status(t, 200).Get(t, "urgent"), testkit.AsJSON(map[string]any{"thisMonth": 1}); !reflect.DeepEqual(got, want) {
			t.Fatalf("urgent %v", got)
		}
	})

	t.Run("UC-08 E2: an action on an MR that changed a moment ago is refused with the new state, and nothing changes", func(t *testing.T) {
		h, s := newUC08(t)
		ben := s.Ben
		id := s.Chosen(7, "ana", "", nil)
		h.Advance(400)
		if got := testkit.Summary(s.Card(id, nil))["nextAction"]; got != "reassign" {
			t.Fatalf("nextAction %v", got)
		}
		s.approved(7, "ana")
		nudge := uc08Act(s.Client, id, "nudge", nil).Status(t, 409)
		testkit.Match(t, nudge.Map(t), map[string]any{"error": "changed", "message": "Approved a moment ago. Nothing was sent."})
		reassign := uc08Act(s.Client, id, "reassign", map[string]any{"to": ben.MemberID}).Status(t, 409)
		testkit.Match(t, reassign.Map(t), map[string]any{"error": "changed", "message": "Approved a moment ago. Nothing was reassigned."})
		testkit.Match(t, testkit.Summary(s.Card(id, nil)), map[string]any{"state": "ready_to_merge", "nudgedAt": nil, "nextAction": "merge_in_gitlab"})
	})

	t.Run("UC-08: the author's actions on an MR of another team are refused as unknown", func(t *testing.T) {
		h, s := newUC08(t)
		id := s.Chosen(7, "ana", "", nil)
		other := h.CreateTeam(testkit.TeamOpts{Name: "Other", FirstName: "Eve", LastName: "Other"})
		uc08Options(other.Client, id).Status(t, 404)
		for _, action := range []string{"nudge", "reassign", "urgent", "hand-back"} {
			body := map[string]any{}
			switch action {
			case "urgent":
				body = map[string]any{"reason": "incident"}
			case "reassign":
				body = map[string]any{"to": "x"}
			}
			uc08Act(other.Client, id, action, body).Status(t, 404)
		}
		testkit.Match(t, other.Get("/api/app/mine").Status(t, 200).Map(t), map[string]any{"yourMove": []any{}, "waitingOnOthers": []any{}, "drafts": []any{}})
	})
}

func TestUC10HandBackAfterChanges(t *testing.T) {
	t.Run(`UC-10 main flow: the author sees who asked for changes, and "Hand back" returns the MR to the same reviewer with a new round and clock`, func(t *testing.T) {
		h, s := newUC08(t)
		ana, ben := s.Ana, s.Ben
		id := s.Chosen(7, "ana", "", nil)
		h.Advance(30)
		s.changesRequested(7, "ana")
		h.Advance(45)
		before := s.Card(id, nil)
		testkit.Match(t, before, map[string]any{"round": 1, "summary": map[string]any{"state": "with_author", "answeredBy": []any{"Ana"}, "nextAction": "hand_back", "mine": true}})
		if a := uc08Actions(before); !slices.Contains(a, "hand_back") {
			t.Fatalf("actions %v", a)
		}
		if a := uc08Actions(s.Card(id, ana.Client)); slices.Contains(a, "hand_back") {
			t.Fatalf("Ana's actions %v", a)
		}
		if got, want := uc08Options(s.Client, id).Status(t, 200).Get(t, "handBack"), testkit.AsJSON(map[string]any{"to": []any{"Ana"}, "away": false, "proposed": nil}); !reflect.DeepEqual(got, want) {
			t.Fatalf("handBack %v", got)
		}
		uc08Refused(t, uc08Act(ben.Client, id, "hand-back", nil), 409, "not_author")

		back := uc08Act(s.Client, id, "hand-back", nil).Status(t, 200).Map(t)
		testkit.Match(t, back, map[string]any{"round": 2, "summary": map[string]any{"state": "waiting_for_review", "holder": map[string]any{"memberIds": []any{ana.MemberID}}, "responseMinutesLeft": 240, "answeredBy": []any{}, "nextAction": nil}})
		// GitLab still shows "requested changes": the hand-back stands (E2), and there is nothing to hand back twice.
		s.changesRequested(7, "ana")
		if got := s.Card(id, nil)["round"]; got != 2.0 {
			t.Fatalf("round %v", got)
		}
		uc08Refused(t, uc08Act(s.Client, id, "hand-back", nil), 409, "changed")
	})

	t.Run("UC-10 A3: when the reviewer is away, Balto proposes another reviewer for the new round", func(t *testing.T) {
		h, s := newUC08(t)
		ana, ben := s.Ana, s.Ben
		s.Chosen(1, "mia", "", nil)
		id := s.Chosen(7, "ana", "", nil)
		h.Advance(30)
		s.changesRequested(7, "ana")
		// Not away: the round goes back to Ana and nobody else can be named.
		uc08Refused(t, uc08Act(s.Client, id, "hand-back", map[string]any{"to": ben.MemberID}), 409, "reviewer_is_here")
		ana.Post("/api/app/calendar/away", map[string]any{"until": "2026-11-24"}).Status(t, 200)
		testkit.Match(t, uc08Options(s.Client, id).Status(t, 200).Get(t, "handBack"), map[string]any{"to": []any{"Ana"}, "away": true, "proposed": map[string]any{"memberId": ben.MemberID, "name": "Ben Member"}})

		back := uc08Act(s.Client, id, "hand-back", map[string]any{"to": ben.MemberID}).Status(t, 200).Map(t)
		testkit.Match(t, back, map[string]any{"round": 2, "summary": map[string]any{"state": "waiting_for_review", "holder": map[string]any{"memberIds": []any{ben.MemberID}}, "reviewerReason": "Teo reassigned it to Ben."}})
		testkit.Match(t, uc08Find(h.Assignments(id), ben.MemberID), map[string]any{"cause": "holder_went_away"})
		if got := s.Card(id, nil)["round"]; got != 2.0 {
			t.Fatalf("round %v", got)
		}
	})
}
