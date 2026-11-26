package usecases

// Port of legacy/backend-ts/test/use-cases/uc-25.test.ts: choose the reviewer and start the review
// from the GitLab page. The harness starts on Monday 23 November 2026 at 09:00 UTC, 10:00 in Bern.
// Everyone works 09:00 to 17:00 in Bern.

import (
	"regexp"
	"slices"
	"sort"
	"testing"

	"balto/internal/testkit"
)

// uc25Person is a member with a token as their extension holds it.
type uc25Person struct {
	*testkit.Member
	Secret string
}

type uc25Team struct {
	*testkit.PlanTeam
	h             *testkit.Harness
	Teo, Ana, Ben uc25Person
	Mia           uc25Person
}

// uc25Setup is Teo, the author and admin, with Ana, Ben and Mia in the project, each with a token.
func uc25Setup(t *testing.T) *uc25Team {
	h := testkit.New(t)
	s := h.PlanTeam(testkit.PlanTeamOpts{Mia: true})
	person := func(m *testkit.Member) uc25Person { return uc25Person{Member: m, Secret: h.Token(m.Client).Secret} }
	return &uc25Team{
		PlanTeam: s, h: h,
		Teo: uc25Person{Member: &testkit.Member{Client: s.Client, MemberID: s.TeoID}, Secret: s.Token.Secret},
		Ana: person(s.Ana), Ben: person(s.Ben), Mia: person(s.Mia),
	}
}

func (s *uc25Team) panel(p uc25Person, iid ...int) *testkit.Response {
	n := 7
	if len(iid) > 0 {
		n = iid[0]
	}
	return s.h.Panel(p.Secret, n)
}

func (s *uc25Team) plan(p uc25Person, body map[string]any) *testkit.Response {
	return s.h.PublicPlan(p.Secret, body)
}

func (s *uc25Team) act(p uc25Person, id string, body map[string]any) *testkit.Response {
	return s.h.Act(p.Secret, id, body)
}

func uc25WithReviewer(username string, extra ...map[string]any) map[string]any {
	o := map[string]any{"reviewers": []any{testkit.Reviewer(username, "unreviewed")}}
	for _, e := range extra {
		for k, v := range e {
			o[k] = v
		}
	}
	return o
}

func uc25Usernames(candidates any) []string {
	out := []string{}
	for _, c := range candidates.([]any) {
		out = append(out, c.(map[string]any)["username"].(string))
	}
	sort.Strings(out)
	return out
}

func uc25IsNull(t *testing.T, what string, m map[string]any, key string) {
	t.Helper()
	if v, present := m[key]; !present || v != nil {
		t.Fatalf("%s: %s is %v, want null", what, key, v)
	}
}

func TestUC25Panel(t *testing.T) {
	t.Run("UC-25 main flow: the author chooses on a draft, marks it ready, and the reviewer is named without the five-minute wait", func(t *testing.T) {
		s := uc25Setup(t)
		s.See(map[string]any{"draft": true})

		// Steps 1 and 2: the holder, no clock on a draft, and the question for the ticket.
		draft := s.panel(s.Teo).Status(t, 200).Map(t)
		testkit.Match(t, testkit.Dig(draft, "mergeRequest.summary"), map[string]any{"state": "draft", "holder": map[string]any{"kind": "author"}, "responseMinutesLeft": nil, "jiraKey": "PAY-123"})
		testkit.Match(t, draft["planChoice"], map[string]any{"scope": "ticket", "jiraKey": "PAY-123", "projectPath": "payments/api", "prefilled": map[string]any{"mode": "anyone", "people": []any{}}})
		uc22Equal(t, "candidates", uc25Usernames(testkit.Dig(draft, "planChoice.candidates")), []string{"ana", "ben", "mia"})
		first, _ := testkit.Dig(draft, "planChoice.candidates.0").(map[string]any)
		if _, ok := first["name"].(string); !ok {
			t.Fatalf("candidate %v has no name", first)
		}
		testkit.Match(t, first, map[string]any{"proposed": true, "atLimit": false, "off": nil})
		testkit.Match(t, draft, map[string]any{"plan": nil, "reviewOptions": nil, "setReviewer": nil})

		// Step 3: the choice goes to the API with the people chosen.
		s.plan(s.Teo, map[string]any{"jiraKey": "PAY-123", "mode": "pool", "people": []any{"ana", "ben"}}).Status(t, 200)
		testkit.Match(t, s.panel(s.Teo).Status(t, 200).Get(t, "plan"), map[string]any{"label": "PAY-123", "mode": "pool", "general": false, "people": []any{"Ana", "Ben"}})

		// Steps 4 to 6: "Mark as ready" is reported as what GitLab shows, and Balto names the reviewer at the worker's next run.
		s.See(map[string]any{"draft": false})
		s.h.Minutes(1)
		ready := s.panel(s.Teo).Status(t, 200).Map(t)
		testkit.Match(t, testkit.Dig(ready, "mergeRequest.summary"), map[string]any{"state": "waiting_for_review", "holder": map[string]any{"kind": "reviewers"}, "responseMinutesLeft": 240})
		// Ana and Ben have the same load, so either is the next developer of the pool.
		if holder := testkit.Dig(ready, "mergeRequest.summary.holder.memberIds.0"); holder != s.Ana.MemberID && holder != s.Ben.MemberID {
			t.Fatalf("holder %v", holder)
		}
		reason, _ := testkit.Dig(ready, "mergeRequest.summary.reviewerReason").(string)
		if !regexp.MustCompile(`^(Ana|Ben) is in the pool for PAY-123\.$`).MatchString(reason) {
			t.Fatalf("reason %q", reason)
		}
	})

	t.Run("UC-25 main flow: without a review plan Balto still waits five minutes before it names a reviewer", func(t *testing.T) {
		s := uc25Setup(t)
		s.See(nil)
		s.h.Minutes(4)
		uc22Equal(t, "state after 4 minutes", s.panel(s.Teo).Status(t, 200).Get(t, "mergeRequest.summary.state"), "needs_reviewer")
		s.h.Minutes(1)
		uc22Equal(t, "state after 5 minutes", s.panel(s.Teo).Status(t, 200).Get(t, "mergeRequest.summary.state"), "waiting_for_review")
	})

	t.Run("UC-25 main flow: a plan chosen while the MR already waits names the reviewer at once", func(t *testing.T) {
		s := uc25Setup(t)
		s.See(nil)
		s.h.Minutes(1)
		s.plan(s.Teo, map[string]any{"jiraKey": "PAY-123", "mode": "pool", "people": []any{"ben", "mia"}}).Status(t, 200)
		s.h.Minutes(1)
		holder := s.panel(s.Teo).Status(t, 200).Get(t, "mergeRequest.summary.holder")
		uc22Equal(t, "kind", testkit.Dig(holder, "kind"), "reviewers")
		if id := testkit.Dig(holder, "memberIds.0"); id != s.Ben.MemberID && id != s.Mia.MemberID {
			t.Fatalf("holder %v", holder)
		}
	})

	t.Run("UC-25 main flow step 2: the choice is prefilled with the author's general sparring partner", func(t *testing.T) {
		s := uc25Setup(t)
		s.Put("/api/app/general-partner", map[string]any{"memberId": s.Ana.MemberID}).Status(t, 200)
		s.See(map[string]any{"draft": true})
		uc22Equal(t, "prefilled", s.panel(s.Teo).Status(t, 200).Get(t, "planChoice.prefilled"), map[string]any{"mode": "sparring", "people": []any{"ana"}})
	})

	t.Run("UC-25 main flow step 7: the author is offered to set the named reviewer in GitLab until GitLab shows them", func(t *testing.T) {
		s := uc25Setup(t)
		s.plan(s.Teo, map[string]any{"jiraKey": "PAY-123", "mode": "sparring", "people": []any{"ana"}}).Status(t, 200)
		planID := s.Ana.Get("/api/app/review-plans").Status(t, 200).String(t, "plans.0.id")
		s.Ana.Post("/api/app/review-plans/"+planID+"/answer", map[string]any{"accept": true}).Status(t, 200)
		s.See(nil)
		s.h.Minutes(1)
		uc22Equal(t, "setReviewer", s.panel(s.Teo).Status(t, 200).Get(t, "setReviewer"), map[string]any{"username": "ana", "firstName": "Ana"})
		// Only the author sets it, as the author.
		uc25IsNull(t, "Ana's panel", s.panel(s.Ana).Status(t, 200).Map(t), "setReviewer")
		uc25IsNull(t, "Ben's panel", s.panel(s.Ben).Status(t, 200).Map(t), "setReviewer")
		// The extension set it and read the page again: the line disappears.
		s.See(uc25WithReviewer("ana"))
		after := s.panel(s.Teo).Status(t, 200).Map(t)
		uc25IsNull(t, "after", after, "setReviewer")
		uc22Equal(t, "holder", testkit.Dig(after, "mergeRequest.summary.holder.memberIds"), []any{s.Ana.MemberID})
	})

	t.Run("UC-25 A1: the ticket already has a plan; the panel shows it and the author changes it for this MR only", func(t *testing.T) {
		s := uc25Setup(t)
		s.plan(s.Teo, map[string]any{"jiraKey": "PAY-123", "mode": "sparring", "people": []any{"ana"}}).Status(t, 200)
		s.See(map[string]any{"draft": true})
		shown := s.panel(s.Teo).Status(t, 200).Map(t)
		testkit.Match(t, shown["plan"], map[string]any{"label": "PAY-123", "mode": "sparring", "people": []any{"Ana"}})
		testkit.Match(t, shown["planChoice"], map[string]any{"scope": "merge_request", "prefilled": map[string]any{"mode": "sparring", "people": []any{"ana"}}})

		s.plan(s.Teo, map[string]any{"mergeRequestUrl": testkit.MrURL(7), "mode": "pool", "people": []any{"ben", "mia"}}).Status(t, 200)
		testkit.Match(t, s.panel(s.Teo).Status(t, 200).Get(t, "plan"), map[string]any{"label": "!7", "mode": "pool", "people": []any{"Ben", "Mia"}})
		// The ticket's other MRs keep the ticket's plan.
		s.See(map[string]any{"iid": 8, "draft": true, "sourceBranch": "pay-123-part-2"})
		testkit.Match(t, s.panel(s.Teo, 8).Status(t, 200).Get(t, "plan"), map[string]any{"label": "PAY-123", "mode": "sparring"})
		if len([]string{s.Ana.MemberID, s.Ben.MemberID, s.Mia.MemberID}) != 3 {
			t.Fatal("three people")
		}
	})

	t.Run("UC-25 A2: an MR opened as ready starts the flow with its first observation", func(t *testing.T) {
		s := uc25Setup(t)
		s.plan(s.Teo, map[string]any{"jiraKey": "PAY-123", "mode": "pool", "people": []any{"ana", "ben"}}).Status(t, 200)
		s.See(nil)
		s.h.Minutes(1)
		holder := s.panel(s.Teo).Status(t, 200).Get(t, "mergeRequest.summary.holder")
		uc22Equal(t, "kind", testkit.Dig(holder, "kind"), "reviewers")
		if id := testkit.Dig(holder, "memberIds.0"); id != s.Ana.MemberID && id != s.Ben.MemberID {
			t.Fatalf("holder %v", holder)
		}
	})

	t.Run("UC-25 A3: back to draft stops the clocks", func(t *testing.T) {
		s := uc25Setup(t)
		s.See(uc25WithReviewer("ana"))
		testkit.Match(t, s.panel(s.Teo).Status(t, 200).Get(t, "mergeRequest.summary"), map[string]any{"state": "waiting_for_review", "responseMinutesLeft": 240})
		s.See(uc25WithReviewer("ana", map[string]any{"draft": true}))
		testkit.Match(t, s.panel(s.Teo).Status(t, 200).Get(t, "mergeRequest.summary"), map[string]any{"state": "draft", "holder": map[string]any{"kind": "author"}, "responseMinutesLeft": nil})
	})

	t.Run(`UC-25 A4: the reviewer sees the times to commit to and "Can't review", and answers from the panel`, func(t *testing.T) {
		s := uc25Setup(t)
		id := s.See(uc25WithReviewer("ana"))
		mine := s.panel(s.Ana).Status(t, 200).Map(t)
		allowed := testkit.Strings(testkit.Dig(mine, "mergeRequest.summary.allowedActions"))
		if !slices.Contains(allowed, "commit") || !slices.Contains(allowed, "cant_review") {
			t.Fatalf("allowedActions %v", allowed)
		}
		choices := []string{}
		for _, c := range testkit.Dig(mine, "reviewOptions.commit.choices").([]any) {
			choices = append(choices, c.(map[string]any)["choice"].(string))
		}
		uc22Equal(t, "choices", choices, []string{"within_1_hour", "end_of_day", "tomorrow_morning"})
		if proposed := testkit.Dig(mine, "reviewOptions.handOff.proposed.memberId"); proposed != s.Ben.MemberID && proposed != s.Mia.MemberID {
			t.Fatalf("proposed %v", proposed)
		}
		uc25IsNull(t, "Ana's panel", mine, "planChoice")

		committed := s.act(s.Ana, id, map[string]any{"action": "commit", "choice": "within_1_hour"}).Status(t, 200).Map(t)
		testkit.Match(t, testkit.Dig(committed, "mergeRequest.summary.commitment"), map[string]any{"by": "Ana", "mine": true})
		testkit.Match(t, testkit.Dig(committed, "reviewOptions.commit"), map[string]any{"choices": []any{}})
		if _, ok := testkit.Dig(committed, "reviewOptions.commit.made.promisedFor").(string); !ok {
			t.Fatalf("made %v", testkit.Dig(committed, "reviewOptions.commit.made"))
		}
		uc22Equal(t, "second commitment", s.act(s.Ana, id, map[string]any{"action": "commit", "choice": "end_of_day"}).Status(t, 409).Refusal(t), "already_committed")

		s.h.Advance(10)
		handed := s.act(s.Ana, id, map[string]any{"action": "hand_off", "to": s.Ben.MemberID, "reason": "no_capacity"}).Status(t, 200).Map(t)
		testkit.Match(t, testkit.Dig(handed, "mergeRequest.summary"), map[string]any{"holder": map[string]any{"kind": "reviewers", "memberIds": []any{s.Ben.MemberID}}, "reviewerReason": "Ana handed it off to Ben."})
		uc25IsNull(t, "after the hand-off", handed, "reviewOptions")
		// Someone who does not hold the review cannot answer for it.
		uc22Equal(t, "Teo commits", s.act(s.Teo, id, map[string]any{"action": "commit", "choice": "within_1_hour"}).Status(t, 409).Refusal(t), "not_reviewer")
	})

	t.Run("UC-25 A4: the author hands back from the panel, which starts a new round", func(t *testing.T) {
		s := uc25Setup(t)
		id := s.See(uc25WithReviewer("ana"))
		s.See(map[string]any{"reviewers": []any{testkit.Reviewer("ana", "requested_changes")}})
		mine := s.panel(s.Teo).Status(t, 200).Map(t)
		if allowed := testkit.Strings(testkit.Dig(mine, "mergeRequest.summary.allowedActions")); !slices.Contains(allowed, "hand_back") {
			t.Fatalf("allowedActions %v", allowed)
		}
		back := s.act(s.Teo, id, map[string]any{"action": "hand_back"}).Status(t, 200).Map(t)
		testkit.Match(t, back["mergeRequest"], map[string]any{"round": 2, "summary": map[string]any{"state": "waiting_for_review", "holder": map[string]any{"memberIds": []any{s.Ana.MemberID}}}})
	})

	t.Run("UC-25 A5: anyone else sees who holds the MR and since when, and can change nothing", func(t *testing.T) {
		s := uc25Setup(t)
		id := s.See(uc25WithReviewer("ana"))
		s.h.Advance(30)
		seen := s.panel(s.Mia).Status(t, 200).Map(t)
		testkit.Match(t, testkit.Dig(seen, "mergeRequest.summary"), map[string]any{"holder": map[string]any{"kind": "reviewers", "memberIds": []any{s.Ana.MemberID}}, "mine": false})
		uc22Equal(t, "heldSince", seen["heldSince"], "2026-11-23T09:00:00.000Z")
		testkit.Match(t, seen, map[string]any{"planChoice": nil, "reviewOptions": nil, "setReviewer": nil})
		if allowed := testkit.Strings(testkit.Dig(seen, "mergeRequest.summary.allowedActions")); slices.Contains(allowed, "commit") {
			t.Fatalf("allowedActions %v", allowed)
		}
		s.act(s.Mia, id, map[string]any{"action": "hand_off", "to": nil}).Status(t, 409)
	})

	t.Run("UC-25 A6: a plan made in the Balto app is the plan the panel shows", func(t *testing.T) {
		s := uc25Setup(t)
		s.Post("/api/app/review-plans", map[string]any{"projectId": s.ProjectID, "jiraKey": "PAY-123", "mode": "pool", "people": uc22People(s.Ben.Member, s.Mia.Member)}).Status(t, 200)
		s.See(map[string]any{"draft": true})
		testkit.Match(t, s.panel(s.Teo).Status(t, 200).Get(t, "plan"), map[string]any{"label": "PAY-123", "mode": "pool", "people": []any{"Ben", "Mia"}})
	})

	t.Run("UC-25 E3: a chosen person who is not a member, or not allocated to the project, is refused with the reason", func(t *testing.T) {
		s := uc25Setup(t)
		s.See(map[string]any{"draft": true})
		s.Post("/api/app/projects", map[string]any{"gitlabPath": "payments/web"}).Status(t, 200)
		otherID := ""
		for _, p := range s.Get("/api/app/projects").Status(t, 200).Get(t, "projects").([]any) {
			if p.(map[string]any)["gitlabPath"] == "payments/web" {
				otherID = p.(map[string]any)["id"].(string)
			}
		}
		s.Patch("/api/app/members/"+s.Mia.MemberID, map[string]any{"projectIds": []any{otherID}}).Status(t, 200)

		refused := s.plan(s.Teo, map[string]any{"jiraKey": "PAY-123", "mode": "sparring", "people": []any{"mia"}}).Status(t, 400)
		uc22Equal(t, "error", refused.Refusal(t), "not_in_project")
		if msg := refused.String(t, "message"); !regexp.MustCompile(`^Mia Member is not allocated to \S+\.$`).MatchString(msg) {
			t.Fatalf("message %q", msg)
		}
		uc22Equal(t, "stranger", s.plan(s.Teo, map[string]any{"jiraKey": "PAY-123", "mode": "sparring", "people": []any{"stranger"}}).Status(t, 400).Refusal(t), "unknown_member")
		// Nothing was saved, and Mia is no longer offered.
		after := s.panel(s.Teo).Status(t, 200).Map(t)
		uc25IsNull(t, "after", after, "plan")
		uc22Equal(t, "candidates", uc25Usernames(testkit.Dig(after, "planChoice.candidates")), []string{"ana", "ben"})
	})

	t.Run("UC-25 E4: an MR without a Jira key gets a plan for this MR only", func(t *testing.T) {
		s := uc25Setup(t)
		s.See(map[string]any{"draft": true, "title": "Tidy the build", "jiraKeys": []any{}, "sourceBranch": "tidy"})
		testkit.Match(t, s.panel(s.Teo).Status(t, 200).Get(t, "planChoice"), map[string]any{"scope": "merge_request", "jiraKey": nil})
		s.plan(s.Teo, map[string]any{"mergeRequestUrl": testkit.MrURL(7), "mode": "pool", "people": []any{"ana", "ben"}}).Status(t, 200)
		testkit.Match(t, s.panel(s.Teo).Status(t, 200).Get(t, "plan"), map[string]any{"label": "!7", "mode": "pool"})
	})

	t.Run("UC-25 E6: someone who is not the author sees the plan and cannot change it", func(t *testing.T) {
		s := uc25Setup(t)
		s.plan(s.Teo, map[string]any{"jiraKey": "PAY-123", "mode": "pool", "people": []any{"ana", "mia"}}).Status(t, 200)
		s.See(map[string]any{"draft": true})
		seen := s.panel(s.Ben).Status(t, 200).Map(t)
		testkit.Match(t, seen["plan"], map[string]any{"label": "PAY-123", "mode": "pool", "people": []any{"Ana", "Mia"}})
		uc25IsNull(t, "Ben's panel", seen, "planChoice")
		uc22Equal(t, "MR plan", s.plan(s.Ben, map[string]any{"mergeRequestUrl": testkit.MrURL(7), "mode": "anyone", "people": []any{}}).Status(t, 403).Refusal(t), "lead_only")
		uc22Equal(t, "ticket plan", s.plan(s.Ben, map[string]any{"jiraKey": "PAY-123", "mode": "anyone", "people": []any{}}).Status(t, 403).Refusal(t), "lead_only")
	})

	t.Run("UC-25: the panel and its actions answer only the MR's own team, and a read-only token cannot act", func(t *testing.T) {
		s := uc25Setup(t)
		id := s.See(uc25WithReviewer("ana"))
		stranger := s.h.CreateTeam(testkit.TeamOpts{Name: "Other", FirstName: "Zoe"})
		zoe := uc25Person{Member: &testkit.Member{Client: stranger.Client}, Secret: s.h.Token(stranger.Client).Secret}
		s.panel(zoe).Status(t, 404)
		s.act(zoe, id, map[string]any{"action": "commit", "choice": "within_1_hour"}).Status(t, 404)
		s.h.Panel(s.Token.Secret, 99).Status(t, 404)

		readOnly := uc25Person{Member: s.Ana.Member, Secret: s.h.NamedToken(s.Ana.Client, "Reader", "read").Secret}
		s.panel(readOnly).Status(t, 200)
		s.act(readOnly, id, map[string]any{"action": "commit", "choice": "within_1_hour"}).Status(t, 403)
		if s.act(s.Ana, id, map[string]any{"action": "approve"}).Status(t, 400).Get(t, "error") == nil {
			t.Fatal("no error code")
		}
	})
}
