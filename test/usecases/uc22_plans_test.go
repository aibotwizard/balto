package usecases

// Port of legacy/backend-ts/test/use-cases/uc-22.test.ts: choose who reviews a ticket, sparring
// partners, a pool, or anyone. The harness starts on Monday 23 November 2026 at 09:00 UTC, 10:00
// in Bern.

import (
	"reflect"
	"regexp"
	"slices"
	"sort"
	"testing"

	"balto/internal/testkit"
)

func uc22Setup(t *testing.T, opts ...testkit.PlanTeamOpts) (*testkit.Harness, *testkit.PlanTeam) {
	h := testkit.New(t)
	return h, h.PlanTeam(opts...)
}

// uc22Equal is Jest's toEqual on decoded JSON.
func uc22Equal(t *testing.T, what string, got, want any) {
	t.Helper()
	if !reflect.DeepEqual(testkit.AsJSON(got), testkit.AsJSON(want)) {
		t.Fatalf("%s:\n got: %s\nwant: %s", what, testkit.Pretty(got), testkit.Pretty(want))
	}
}

func uc22People(members ...*testkit.Member) []any {
	out := []any{}
	for _, m := range members {
		out = append(out, map[string]any{"memberId": m.MemberID})
	}
	return out
}

func TestUC22ReviewPlans(t *testing.T) {
	t.Run("UC-22 main flow: the lead makes a Sparring plan, the partner accepts, and every MR of the ticket goes to the partner", func(t *testing.T) {
		_, s := uc22Setup(t)
		s.Busy(1, "ana") // Ana has more reviews today than Ben: as next developer Ben would be picked

		made := s.Plan(s.Client, map[string]any{"jiraKey": "pay-123", "mode": "sparring", "people": uc22People(s.Ana)}).Status(t, 200)
		testkit.Match(t, made.Map(t), map[string]any{"created": true, "plan": map[string]any{"plan": map[string]any{"jiraKey": "PAY-123", "label": "PAY-123", "scope": "ticket", "mode": "sparring", "status": "active", "lead": map[string]any{"memberId": s.TeoID, "name": "Teo Admin"}, "myRole": "lead", "canEdit": true}}})
		id := made.String(t, "plan.plan.id")
		// Step 4: the partner is asked, and sees the request in "Review plans".
		testkit.Match(t, made.Get(t, "plan.plan.people"), []any{map[string]any{"memberId": s.Ana.MemberID, "name": "Ana Member", "answer": "asked"}})
		asked := s.Ana.Get("/api/app/review-plans").Status(t, 200).Get(t, "plans")
		testkit.Match(t, asked, []any{map[string]any{"id": id, "myRole": "partner", "myAnswer": "asked", "canEdit": false}})
		uc22Equal(t, "Ben's plans", s.Ben.Get("/api/app/review-plans").Status(t, 200).Get(t, "plans"), []any{})

		accepted := s.Answer(s.Ana.Client, id, true).Status(t, 200)
		testkit.Match(t, accepted.Get(t, "plan"), map[string]any{"assignedAs": "sparring", "people": []any{map[string]any{"answer": "accepted"}}})

		// Step 5: from then on the ticket's MRs are assigned by the plan.
		mrID := s.TicketMr(7, "", nil)
		uc22Equal(t, "reviewPlan", s.Card(mrID, nil)["reviewPlan"], map[string]any{"id": id, "label": "PAY-123", "mode": "sparring", "general": false, "assignedAs": "sparring"})
		first := s.Named(mrID)
		uc22Equal(t, "reviewers", first.Reviewers, []string{s.Ana.MemberID})
		uc22Equal(t, "route", first.Route, "sparring_partner")
		uc22Equal(t, "reason", testkit.Summary(first.MR)["reviewerReason"], "Ana is your sparring partner on PAY-123.")
		uc22Equal(t, "reason for Ana", testkit.Summary(s.Card(mrID, s.Ana.Client))["reviewerReason"], "You are Teo's sparring partner on PAY-123.")
		uc22Equal(t, "reason for Ben", testkit.Summary(s.Card(mrID, s.Ben.Client))["reviewerReason"], "Ana is Teo's sparring partner on PAY-123.")
		uc22Equal(t, "second MR", s.Named(s.TicketMr(8, "", nil)).Reviewers, []string{s.Ana.MemberID})

		// R8: the plan lists the ticket's MRs.
		detail := s.Get("/api/app/review-plans/"+id).Status(t, 200).Map(t)
		uc22Equal(t, "openMrs", testkit.Dig(detail, "plan.openMrs"), 2)
		refs := []string{}
		for _, mr := range detail["open"].([]any) {
			refs = append(refs, mr.(map[string]any)["reference"].(string))
		}
		sort.Strings(refs)
		uc22Equal(t, "open", refs, []string{"!7", "!8"})
	})

	t.Run("UC-22 main flow: a Pool plan gives each MR to the next developer among the pool, and pool members are not asked", func(t *testing.T) {
		_, s := uc22Setup(t, testkit.PlanTeamOpts{Mia: true})
		s.Busy(1, "ana") // Mia has the fewest reviews of all, but is not in the pool
		made := s.Plan(s.Client, map[string]any{"jiraKey": "PAY-123", "mode": "pool", "people": uc22People(s.Ana, s.Ben)}).Status(t, 200)
		testkit.Match(t, made.Get(t, "plan.plan"), map[string]any{"mode": "pool", "assignedAs": "pool", "people": []any{map[string]any{"answer": "not_asked"}, map[string]any{"answer": "not_asked"}}})
		// A pool is never notified as a group: its members do not even see the plan among theirs.
		uc22Equal(t, "Ben's plans", s.Ben.Get("/api/app/review-plans").Status(t, 200).Get(t, "plans"), []any{})

		mrID := s.TicketMr(7, "", nil)
		picked := s.Named(mrID)
		uc22Equal(t, "reviewers", picked.Reviewers, []string{s.Ben.MemberID})
		uc22Equal(t, "route", picked.Route, "pool")
		uc22Equal(t, "reason", testkit.Summary(picked.MR)["reviewerReason"], "Ben is in the pool for PAY-123.")
		uc22Equal(t, "reason for Ben", testkit.Summary(s.Card(mrID, s.Ben.Client))["reviewerReason"], "You are in the pool for PAY-123.")
		if s.Mia.MemberID == s.Ben.MemberID {
			t.Fatal("Mia and Ben share an id")
		}
	})

	t.Run("UC-22 main flow: an MR stacked on an MR of the ticket belongs to the ticket", func(t *testing.T) {
		_, s := uc22Setup(t)
		s.Busy(1, "ana")
		s.Sparring([]*testkit.Member{s.Ana}, nil)
		s.TicketMr(7, "", nil) // on the branch pay-123-7
		stacked := s.See(map[string]any{"iid": 8, "title": "Follow-up", "jiraKeys": []any{}, "sourceBranch": "follow-up", "targetBranch": "pay-123-7"})
		got := s.Named(stacked)
		uc22Equal(t, "reviewers", got.Reviewers, []string{s.Ana.MemberID})
		uc22Equal(t, "route", got.Route, "sparring_partner")
	})

	t.Run("UC-22 main flow: the lead ends the plan; it stays as history and the ticket can be planned again", func(t *testing.T) {
		_, s := uc22Setup(t)
		s.Busy(1, "ana")
		id := s.Sparring([]*testkit.Member{s.Ana}, nil)
		ended := s.Post("/api/app/review-plans/"+id+"/end", nil).Status(t, 200)
		testkit.Match(t, ended.Get(t, "plan"), map[string]any{"status": "ended", "canEdit": false})
		if ended.Get(t, "plan.endedAt") == nil {
			t.Fatal("endedAt is null")
		}
		uc22Equal(t, "refusal", s.Put("/api/app/review-plans/"+id, map[string]any{"mode": "anyone", "people": []any{}}).Status(t, 409).Refusal(t), "plan_ended")
		// Without a plan the MR goes to the next developer.
		got := s.Named(s.TicketMr(7, "", nil))
		uc22Equal(t, "reviewers", got.Reviewers, []string{s.Ben.MemberID})
		uc22Equal(t, "route", got.Route, "anyone")
		testkit.Match(t, s.Get("/api/app/review-plans").Status(t, 200).Get(t, "plans"), []any{map[string]any{"id": id, "status": "ended"}})
		again := s.Plan(s.Client, map[string]any{"jiraKey": "PAY-123", "mode": "anyone", "people": []any{}}).Status(t, 200)
		uc22Equal(t, "created", again.Get(t, "created"), true)
		if again.String(t, "plan.plan.id") == id {
			t.Fatal("the new plan has the old id")
		}
	})

	t.Run("UC-22 A1: with no plan, every MR of the ticket goes to the next developer", func(t *testing.T) {
		_, s := uc22Setup(t)
		s.Busy(1, "ana")
		mrID := s.TicketMr(7, "", nil)
		if plan, present := s.Card(mrID, nil)["reviewPlan"]; !present || plan != nil {
			t.Fatalf("reviewPlan %v", plan)
		}
		got := s.Named(mrID)
		uc22Equal(t, "reviewers", got.Reviewers, []string{s.Ben.MemberID})
		uc22Equal(t, "route", got.Route, "anyone")
	})

	t.Run("UC-22 A2: until a partner accepts, MRs are assigned as in Anyone; after a decline or no answer Balto proposes the next candidate", func(t *testing.T) {
		h, s := uc22Setup(t)
		s.Busy(1, "ana")
		made := s.Plan(s.Client, map[string]any{"jiraKey": "PAY-123", "mode": "sparring", "people": uc22People(s.Ana)}).Status(t, 200)
		id := made.String(t, "plan.plan.id")
		testkit.Match(t, made.Get(t, "plan.plan"), map[string]any{"assignedAs": "anyone", "proposedNext": nil})
		got := s.Named(s.TicketMr(7, "", nil))
		uc22Equal(t, "reviewers", got.Reviewers, []string{s.Ben.MemberID})
		uc22Equal(t, "route", got.Route, "anyone")

		// No answer within the response target of four working hours.
		h.Advance(240)
		waited := s.Get("/api/app/review-plans/"+id).Status(t, 200).Get(t, "plan")
		testkit.Match(t, waited, map[string]any{"people": []any{map[string]any{"answer": "no_answer"}}, "proposedNext": map[string]any{"memberId": s.Ben.MemberID, "name": "Ben Member"}})

		declined := s.Answer(s.Ana.Client, id, false).Status(t, 200)
		testkit.Match(t, declined.Get(t, "plan"), map[string]any{"assignedAs": "anyone", "people": []any{map[string]any{"answer": "declined"}}})
		seenByLead := s.Get("/api/app/review-plans/"+id).Status(t, 200).Get(t, "plan")
		uc22Equal(t, "proposedNext", testkit.Dig(seenByLead, "proposedNext"), map[string]any{"memberId": s.Ben.MemberID, "name": "Ben Member"})
		// Someone who declined no longer has the plan among theirs.
		uc22Equal(t, "Ana's plans", s.Ana.Get("/api/app/review-plans").Status(t, 200).Get(t, "plans"), []any{})
	})

	t.Run("UC-22 A3: a plan for one MR overrides the ticket plan for that MR only", func(t *testing.T) {
		_, s := uc22Setup(t, testkit.PlanTeamOpts{Mia: true})
		s.Busy(1, "mia")
		s.Sparring([]*testkit.Member{s.Ana}, nil)
		seven := s.TicketMr(7, "", nil)
		one := s.Plan(s.Client, map[string]any{"mergeRequestId": seven, "mode": "pool", "people": uc22People(s.Ben, s.Mia)}).Status(t, 200)
		testkit.Match(t, one.Get(t, "plan.plan"), map[string]any{"scope": "merge_request", "mergeRequestId": seven, "label": "!7"})
		picked := s.Named(seven)
		uc22Equal(t, "reviewers", picked.Reviewers, []string{s.Ben.MemberID})
		uc22Equal(t, "route", picked.Route, "pool")
		uc22Equal(t, "reason", testkit.Summary(picked.MR)["reviewerReason"], "Ben is in the pool for this MR.")
		testkit.Match(t, s.Card(seven, nil)["reviewPlan"], map[string]any{"id": one.String(t, "plan.plan.id"), "mode": "pool"})
		// The ticket's next MR follows the ticket's plan.
		eightNamed := s.Named(s.TicketMr(8, "", nil))
		uc22Equal(t, "reviewers of !8", eightNamed.Reviewers, []string{s.Ana.MemberID})
		uc22Equal(t, "route of !8", eightNamed.Route, "sparring_partner")
		// Only the person accountable for an MR plans its review.
		eight := s.TicketMr(9, "", nil)
		uc22Equal(t, "refusal", s.Plan(s.Ana.Client, map[string]any{"mergeRequestId": eight, "mode": "anyone", "people": []any{}}).Status(t, 403).Refusal(t), "lead_only")
	})

	t.Run("UC-22 A4, UC-05 A7: with the only partner off for longer than the response target, the MR goes to a stand-in and the plan keeps its partner; a named stand-in partner covers the period", func(t *testing.T) {
		_, s := uc22Setup(t)
		id := s.Sparring([]*testkit.Member{s.Ana}, nil)
		s.Ana.Post("/api/app/calendar/away", map[string]any{"until": "2026-11-27"}).Status(t, 200)

		seven := s.TicketMr(7, "", nil)
		covered := s.Named(seven)
		uc22Equal(t, "reviewers", covered.Reviewers, []string{s.Ben.MemberID})
		uc22Equal(t, "route", covered.Route, "stand_in")
		uc22Equal(t, "reason", testkit.Summary(covered.MR)["reviewerReason"], "Ben is standing in for Ana. Ben: 0 reviews today, 0 this week")
		uc22Equal(t, "reason for Ben", testkit.Summary(s.Card(seven, s.Ben.Client))["reviewerReason"], "You are standing in for Ana on this MR. You are next: 0 reviews today, 0 this week.")
		kept := s.Get("/api/app/review-plans/"+id).Status(t, 200).Get(t, "plan")
		testkit.Match(t, kept, map[string]any{"assignedAs": "sparring", "people": []any{map[string]any{"memberId": s.Ana.MemberID, "answer": "accepted"}}})
		if testkit.Dig(kept, "people.0.offUntil") == nil {
			t.Fatal("offUntil is null")
		}

		// The lead names Ben as stand-in partner for the days Ana is off.
		changed := s.Put("/api/app/review-plans/"+id, map[string]any{"mode": "sparring", "people": []any{map[string]any{"memberId": s.Ana.MemberID}, map[string]any{"memberId": s.Ben.MemberID, "standInFor": s.Ana.MemberID, "standInUntil": "2026-11-27"}}}).Status(t, 200)
		testkit.Match(t, changed.Get(t, "plan.people"), []any{map[string]any{"answer": "accepted"}, map[string]any{"answer": "asked", "standInForName": "Ana Member", "standInUntil": "2026-11-27"}})
		s.Answer(s.Ben.Client, id, true).Status(t, 200)
		eight := s.Named(s.TicketMr(8, "", nil))
		uc22Equal(t, "reviewers of !8", eight.Reviewers, []string{s.Ben.MemberID})
		uc22Equal(t, "route of !8", eight.Route, "sparring_partner")
		uc22Equal(t, "reason of !8", testkit.Summary(eight.MR)["reviewerReason"], "Ben is your sparring partner on PAY-123.")
	})

	t.Run("UC-22 A5: work without a Jira key gets a title, and the lead attaches its MRs", func(t *testing.T) {
		_, s := uc22Setup(t)
		s.Busy(1, "ana")
		made := s.Plan(s.Client, map[string]any{"title": " Payment refactor ", "mode": "sparring", "people": uc22People(s.Ana)}).Status(t, 200)
		id := made.String(t, "plan.plan.id")
		testkit.Match(t, made.Get(t, "plan.plan"), map[string]any{"jiraKey": nil, "title": "Payment refactor", "label": "Payment refactor"})
		s.Answer(s.Ana.Client, id, true).Status(t, 200)
		uc22Equal(t, "refusal", s.Plan(s.Client, map[string]any{"mode": "anyone", "people": []any{}}).Status(t, 400).Refusal(t), "ticket_missing")

		mrID := s.See(map[string]any{"iid": 7, "title": "Split the payment module", "jiraKeys": []any{}, "sourceBranch": "split-payments"})
		if plan, present := s.Card(mrID, nil)["reviewPlan"]; !present || plan != nil {
			t.Fatalf("reviewPlan %v", plan)
		}
		// Only the lead or an admin attaches an MR.
		uc22Equal(t, "refusal", s.Ana.Put("/api/app/merge-requests/"+mrID+"/review-plan", map[string]any{"planId": id}).Status(t, 403).Refusal(t), "lead_only")
		attached := s.Put("/api/app/merge-requests/"+mrID+"/review-plan", map[string]any{"planId": id}).Status(t, 200)
		testkit.Match(t, attached.Get(t, "reviewPlan"), map[string]any{"id": id, "label": "Payment refactor"})
		picked := s.Named(mrID)
		uc22Equal(t, "reviewers", picked.Reviewers, []string{s.Ana.MemberID})
		uc22Equal(t, "route", picked.Route, "sparring_partner")
		uc22Equal(t, "reason", testkit.Summary(picked.MR)["reviewerReason"], "Ana is your sparring partner on Payment refactor.")
	})

	t.Run("UC-22 A6: the lead changes the people and a partner steps down; the change applies to MRs not yet under review", func(t *testing.T) {
		_, s := uc22Setup(t)
		id := s.Sparring([]*testkit.Member{s.Ana}, nil)
		seven := s.TicketMr(7, "", nil)
		uc22Equal(t, "reviewers of !7", s.Named(seven).Reviewers, []string{s.Ana.MemberID})

		changed := s.Put("/api/app/review-plans/"+id, map[string]any{"mode": "sparring", "people": uc22People(s.Ben)}).Status(t, 200)
		testkit.Match(t, changed.Get(t, "plan.people"), []any{map[string]any{"memberId": s.Ben.MemberID, "answer": "asked"}})
		s.Answer(s.Ben.Client, id, true).Status(t, 200)
		// The MR already under review stays with Ana; the next one goes to Ben.
		uc22Equal(t, "holder of !7", testkit.HolderIDs(s.Card(seven, nil)), []string{s.Ana.MemberID})
		eight := s.Named(s.TicketMr(8, "", nil))
		uc22Equal(t, "reviewers of !8", eight.Reviewers, []string{s.Ben.MemberID})
		uc22Equal(t, "route of !8", eight.Route, "sparring_partner")

		// Ben steps down. With no partner left, MRs are assigned as in Anyone.
		stepped := s.Answer(s.Ben.Client, id, false).Status(t, 200)
		testkit.Match(t, stepped.Get(t, "plan"), map[string]any{"assignedAs": "anyone", "people": []any{map[string]any{"answer": "declined"}}})
		s.Busy(20, "ben")
		s.Busy(21, "ben")
		uc22Equal(t, "route of !9", s.Named(s.TicketMr(9, "", nil)).Route, "anyone")
		// Someone who was never asked cannot answer.
		uc22Equal(t, "refusal", s.Answer(s.Ana.Client, id, true).Status(t, 409).Refusal(t), "not_asked")
	})

	t.Run("UC-22 A8, UC-05 A9: a larger MR, or the third open MR of a ticket under Anyone, asks the lead for a sparring partner and still goes to the next developer", func(t *testing.T) {
		_, s := uc22Setup(t)
		large := s.TicketMr(7, "PAY-123", map[string]any{"changedLines": 500})
		uc22Equal(t, "suggestSparring", s.Card(large, nil)["suggestSparring"], true)
		uc22Equal(t, "suggestSparring for Ana", s.Card(large, s.Ana.Client)["suggestSparring"], false) // only the lead is asked
		uc22Equal(t, "route", s.Named(large).Route, "anyone")                                          // a prompt, not a block

		s.TicketMr(8, "PAY-200", nil)
		second := s.TicketMr(9, "PAY-200", nil)
		uc22Equal(t, "second", s.Card(second, nil)["suggestSparring"], false)
		third := s.TicketMr(10, "PAY-200", nil)
		uc22Equal(t, "third", s.Card(third, nil)["suggestSparring"], true)
		// Once the lead has decided, Balto does not ask again.
		s.Plan(s.Client, map[string]any{"jiraKey": "PAY-200", "mode": "anyone", "people": []any{}}).Status(t, 200)
		testkit.Match(t, s.Card(third, nil), map[string]any{"suggestSparring": false, "reviewPlan": map[string]any{"mode": "anyone"}})
	})

	t.Run("UC-22 A9: when the lead asks that every partner reviews, each partner holds the MR", func(t *testing.T) {
		h, s := uc22Setup(t)
		s.Sparring([]*testkit.Member{s.Ana, s.Ben}, map[string]any{"everyPartnerReviews": true})
		mrID := s.TicketMr(7, "", nil)
		both := s.Named(mrID)
		uc22Equal(t, "state", testkit.Summary(both.MR)["state"], "waiting_for_review")
		got := slices.Clone(both.Reviewers)
		sort.Strings(got)
		want := []string{s.Ana.MemberID, s.Ben.MemberID}
		sort.Strings(want)
		uc22Equal(t, "reviewers", got, want)
		routes := []string{}
		for _, a := range h.Assignments(mrID) {
			routes = append(routes, string(a.Route))
		}
		uc22Equal(t, "routes", routes, []string{"sparring_partner", "sparring_partner"})
		uc22Equal(t, "reason for Ben", testkit.Summary(s.Card(mrID, s.Ben.Client))["reviewerReason"], "You are Teo's sparring partner on PAY-123.")
		uc22Equal(t, "reason for Ana", testkit.Summary(s.Card(mrID, s.Ana.Client))["reviewerReason"], "You are Teo's sparring partner on PAY-123.")
	})

	t.Run("UC-22 A11: a general sparring partner reviews the tickets a member leads without a plan; a plan wins; narrowed, bug fixes go to the next developer; off, the next developer stands in", func(t *testing.T) {
		_, s := uc22Setup(t, testkit.PlanTeamOpts{Mia: true})
		s.Busy(1, "ana")
		s.Busy(2, "ana")
		s.Busy(3, "mia")

		asked := s.Put("/api/app/general-partner", map[string]any{"memberId": s.Ana.MemberID}).Status(t, 200)
		testkit.Match(t, asked.Map(t), map[string]any{"partner": map[string]any{"memberId": s.Ana.MemberID, "name": "Ana Member", "answer": "asked"}, "onlyWithSparring": false})
		for _, c := range asked.Get(t, "candidates").([]any) {
			if c.(map[string]any)["memberId"] == s.TeoID {
				t.Fatal("Teo is a candidate for his own general partner")
			}
		}
		// Until Ana accepts, Teo's MRs go to the next developer.
		one := s.Named(s.TicketMr(7, "PAY-1", nil))
		uc22Equal(t, "reviewers of PAY-1", one.Reviewers, []string{s.Ben.MemberID})
		uc22Equal(t, "route of PAY-1", one.Route, "anyone")

		testkit.Match(t, s.Ana.Get("/api/app/review-plans").Status(t, 200).Get(t, "generalRequests"), []any{map[string]any{"memberId": s.TeoID, "name": "Teo Admin"}})
		s.Ana.Post("/api/app/general-partner/answer", map[string]any{"memberId": s.TeoID, "accept": true}).Status(t, 200)
		uc22Equal(t, "answer", s.Get("/api/app/general-partner").Status(t, 200).Get(t, "partner.answer"), "accepted")
		uc22Equal(t, "refusal", s.Ben.Post("/api/app/general-partner/answer", map[string]any{"memberId": s.TeoID, "accept": true}).Status(t, 409).Refusal(t), "not_asked")

		two := s.TicketMr(8, "PAY-2", nil)
		uc22Equal(t, "reviewPlan", s.Card(two, nil)["reviewPlan"], map[string]any{"id": nil, "label": nil, "mode": "sparring", "general": true, "assignedAs": "sparring"})
		twoNamed := s.Named(two)
		uc22Equal(t, "reviewers of PAY-2", twoNamed.Reviewers, []string{s.Ana.MemberID})
		uc22Equal(t, "route of PAY-2", twoNamed.Route, "sparring_partner")
		uc22Equal(t, "reason for Ana", testkit.Summary(s.Card(two, s.Ana.Client))["reviewerReason"], "You are Teo's general sparring partner.")

		// A review plan made for a ticket always wins.
		s.Plan(s.Client, map[string]any{"jiraKey": "PAY-3", "mode": "pool", "people": uc22People(s.Ben, s.Mia)}).Status(t, 200)
		uc22Equal(t, "route of PAY-3", s.Named(s.TicketMr(9, "PAY-3", nil)).Route, "pool")

		// Off: the next developer stands in.
		s.Ana.Post("/api/app/calendar/away", map[string]any{"until": "2026-11-27"}).Status(t, 200)
		four := s.Named(s.TicketMr(10, "PAY-4", nil))
		uc22Equal(t, "route of PAY-4", four.Route, "stand_in")
		if slices.Contains(four.Reviewers, s.Ana.MemberID) {
			t.Fatalf("Ana reviews while off: %v", four.Reviewers)
		}
		if reason, _ := testkit.Summary(four.MR)["reviewerReason"].(string); !regexp.MustCompile(` is standing in for Ana\. `).MatchString(reason) {
			t.Fatalf("reason %q", reason)
		}
		s.Ana.Post("/api/app/calendar/back", nil).Status(t, 200)

		// Narrowed to tickets where Teo chooses Sparring: the partner keeps the acceptance, bug fixes go to the next developer.
		narrowed := s.Put("/api/app/general-partner", map[string]any{"memberId": s.Ana.MemberID, "onlyWithSparring": true}).Status(t, 200)
		testkit.Match(t, narrowed.Map(t), map[string]any{"partner": map[string]any{"answer": "accepted"}, "onlyWithSparring": true})
		five := s.TicketMr(11, "PAY-5", nil)
		if plan, present := s.Card(five, nil)["reviewPlan"]; !present || plan != nil {
			t.Fatalf("reviewPlan %v", plan)
		}
		uc22Equal(t, "route of PAY-5", s.Named(five).Route, "anyone")

		removed := s.Put("/api/app/general-partner", map[string]any{"memberId": nil}).Status(t, 200)
		if partner, present := removed.Map(t)["partner"]; !present || partner != nil {
			t.Fatalf("partner %v", partner)
		}
	})

	t.Run("UC-22 A13: another application creates and changes the plan through the public API with the lead's token", func(t *testing.T) {
		h, s := uc22Setup(t)
		put := func(body map[string]any) *testkit.Response { return h.PublicPlan(s.Token.Secret, body) }
		made := put(map[string]any{"jiraKey": "PAY-123", "mode": "pool", "people": []any{"ana", "@ben"}}).Status(t, 200)
		testkit.Match(t, made.Map(t), map[string]any{"created": true, "plan": map[string]any{"jiraKey": "PAY-123", "mode": "pool", "lead": map[string]any{"memberId": s.TeoID}}})
		planID := made.String(t, "plan.id")
		changed := put(map[string]any{"jiraKey": "PAY-123", "mode": "sparring", "people": []any{"ana"}}).Status(t, 200)
		testkit.Match(t, changed.Map(t), map[string]any{"created": false, "plan": map[string]any{"id": planID, "mode": "sparring", "people": []any{map[string]any{"memberId": s.Ana.MemberID, "answer": "asked"}}}})
		// Everything sent with a token is recorded as done by that member.
		pairs := [][2]string{}
		for _, a := range h.AuditEntries(s.TeamID) {
			if a.Target == "plan:"+planID {
				pairs = append(pairs, [2]string{a.Action, a.Cause})
			}
		}
		sort.Slice(pairs, func(i, j int) bool { return pairs[i][0]+pairs[i][1] < pairs[j][0]+pairs[j][1] })
		uc22Equal(t, "audit", pairs, [][2]string{{"plan_changed", "member:" + s.TeoID}, {"plan_created", "member:" + s.TeoID}})
		uc22Equal(t, "unknown member", put(map[string]any{"jiraKey": "PAY-9", "mode": "sparring", "people": []any{"nobody"}}).Status(t, 400).Refusal(t), "unknown_member")
		uc22Equal(t, "unknown project", put(map[string]any{"projectPath": "other/project", "jiraKey": "PAY-9", "mode": "anyone", "people": []any{}}).Status(t, 400).Refusal(t), "unknown_project")
		// A token that may only read cannot make a plan.
		readOnly := h.NamedToken(s.Client, "Reader", "read")
		h.PublicPlan(readOnly.Secret, map[string]any{"jiraKey": "PAY-9", "mode": "anyone", "people": []any{}}).Status(t, 403)
	})

	t.Run("UC-22 E1: a partner at the limit of tickets is not proposed, but the lead may still ask", func(t *testing.T) {
		_, s := uc22Setup(t, testkit.PlanTeamOpts{Agreement: map[string]any{"sparringTicketLimit": 1}})
		s.Sparring([]*testkit.Member{s.Ana}, map[string]any{"jiraKey": "PAY-1"})
		offered := s.Get("/api/app/review-plans/candidates?projectId="+s.ProjectID).Status(t, 200).Map(t)
		uc22Equal(t, "limit", offered["limit"], 1)
		testkit.Match(t, offered["candidates"], []any{
			map[string]any{"memberId": s.Ben.MemberID, "ticketCount": 0, "atLimit": false, "off": nil, "proposed": true},
			map[string]any{"memberId": s.Ana.MemberID, "ticketCount": 1, "atLimit": true, "proposed": false},
		})
		asked := s.Plan(s.Client, map[string]any{"jiraKey": "PAY-2", "mode": "sparring", "people": uc22People(s.Ana)}).Status(t, 200)
		testkit.Match(t, asked.Map(t), map[string]any{"created": true, "plan": map[string]any{"plan": map[string]any{"people": []any{map[string]any{"memberId": s.Ana.MemberID, "answer": "asked"}}}}})
	})

	t.Run("UC-22 step 3: someone with time off in the coming days is not proposed, and only the dates are shown", func(t *testing.T) {
		_, s := uc22Setup(t)
		s.Ben.Post("/api/app/calendar/time-off", map[string]any{"startDate": "2026-11-25", "endDate": "2026-11-26", "privateNote": "Dentist"}).Status(t, 200)
		offered := s.Get("/api/app/review-plans/candidates?projectId="+s.ProjectID).Status(t, 200).Get(t, "candidates")
		uc22Equal(t, "candidates", offered, []any{
			map[string]any{"memberId": s.Ana.MemberID, "name": "Ana Member", "ticketCount": 0, "atLimit": false, "off": nil, "proposed": true},
			map[string]any{"memberId": s.Ben.MemberID, "name": "Ben Member", "ticketCount": 0, "atLimit": false, "off": map[string]any{"from": "2026-11-25", "until": "2026-11-26"}, "proposed": false},
		})
	})

	t.Run("UC-22 E2: a ticket has one active plan: making it again opens the existing one, and only its lead or an admin changes it", func(t *testing.T) {
		_, s := uc22Setup(t)
		made := s.Plan(s.Ana.Client, map[string]any{"jiraKey": "PAY-200", "mode": "sparring", "people": uc22People(s.Ben)}).Status(t, 200)
		id := made.String(t, "plan.plan.id")
		again := s.Plan(s.Ben.Client, map[string]any{"jiraKey": "PAY-200", "mode": "anyone", "people": []any{}}).Status(t, 200)
		testkit.Match(t, again.Map(t), map[string]any{"created": false, "plan": map[string]any{"plan": map[string]any{"id": id, "mode": "sparring", "lead": map[string]any{"name": "Ana Member"}, "canEdit": false}}})

		change := map[string]any{"mode": "anyone", "people": []any{}}
		refused := s.Ben.Put("/api/app/review-plans/"+id, change).Status(t, 403)
		testkit.Match(t, refused.Map(t), map[string]any{"error": "lead_only", "message": "Ana leads this plan. Only Ana or an admin can change it."})
		uc22Equal(t, "end refusal", s.Ben.Post("/api/app/review-plans/"+id+"/end", nil).Status(t, 403).Refusal(t), "lead_only")
		uc22Equal(t, "mode", s.Put("/api/app/review-plans/"+id, change).Status(t, 200).Get(t, "plan.mode"), "anyone")
	})

	t.Run("UC-22 E3: someone removed from the project is taken out of the plan; with no partner, or fewer than two in a pool, MRs go as Anyone", func(t *testing.T) {
		_, s := uc22Setup(t)
		spar := s.Sparring([]*testkit.Member{s.Ana}, map[string]any{"jiraKey": "PAY-1"})
		pool := s.Plan(s.Client, map[string]any{"jiraKey": "PAY-2", "mode": "pool", "people": uc22People(s.Ana, s.Ben)}).Status(t, 200).String(t, "plan.plan.id")

		s.Patch("/api/app/members/"+s.Ana.MemberID, map[string]any{"projectIds": []any{}}).Status(t, 200)
		afterSpar := s.Get("/api/app/review-plans/"+spar).Status(t, 200).Get(t, "plan")
		testkit.Match(t, afterSpar, map[string]any{"people": []any{}, "removed": []any{map[string]any{"name": "Ana Member"}}, "assignedAs": "anyone"})
		afterPool := s.Get("/api/app/review-plans/"+pool).Status(t, 200).Get(t, "plan")
		testkit.Match(t, afterPool, map[string]any{"people": []any{map[string]any{"memberId": s.Ben.MemberID}}, "removed": []any{map[string]any{"name": "Ana Member"}}, "assignedAs": "anyone"})
		got := s.Named(s.TicketMr(7, "PAY-2", nil))
		uc22Equal(t, "reviewers", got.Reviewers, []string{s.Ben.MemberID})
		uc22Equal(t, "route", got.Route, "anyone")
		// Someone outside the project cannot be named again.
		refused := s.Put("/api/app/review-plans/"+spar, map[string]any{"mode": "sparring", "people": uc22People(s.Ana)}).Status(t, 400)
		testkit.Match(t, refused.Map(t), map[string]any{"error": "not_in_project", "field": "people"})
	})

	t.Run("UC-22 E4: the lead cannot name themselves, as partner, in a pool, or as their own general partner", func(t *testing.T) {
		_, s := uc22Setup(t)
		teo := &testkit.Member{Client: s.Client, MemberID: s.TeoID}
		self := s.Plan(s.Client, map[string]any{"jiraKey": "PAY-123", "mode": "sparring", "people": uc22People(teo)}).Status(t, 400)
		testkit.Match(t, self.Map(t), map[string]any{"error": "lead_cannot_review", "field": "people"})
		uc22Equal(t, "pool with the lead", s.Plan(s.Client, map[string]any{"jiraKey": "PAY-123", "mode": "pool", "people": uc22People(teo, s.Ana)}).Status(t, 400).Refusal(t), "lead_cannot_review")
		uc22Equal(t, "general partner", s.Put("/api/app/general-partner", map[string]any{"memberId": s.TeoID}).Status(t, 400).Refusal(t), "lead_cannot_review")
		// Step 3: a pool needs at least two people, and Sparring at least one.
		uc22Equal(t, "pool of one", s.Plan(s.Client, map[string]any{"jiraKey": "PAY-123", "mode": "pool", "people": uc22People(s.Ana)}).Status(t, 400).Refusal(t), "pool_too_small")
		uc22Equal(t, "no partner", s.Plan(s.Client, map[string]any{"jiraKey": "PAY-123", "mode": "sparring", "people": []any{}}).Status(t, 400).Refusal(t), "partner_missing")
		uc22Equal(t, "plans", s.Get("/api/app/review-plans").Status(t, 200).Get(t, "plans"), []any{})
	})

	t.Run("UC-22 E5: with nobody else allocated to the project, no plan can be made", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		refused := team.Post("/api/app/review-plans", map[string]any{"projectId": team.ProjectID, "jiraKey": "PAY-123", "mode": "anyone", "people": []any{}}).Status(t, 409)
		testkit.Match(t, refused.Map(t), map[string]any{"error": "nobody_else_in_project", "message": "Nobody else is allocated to api. No plan can be made."})
	})

	t.Run("UC-22 E7, UC-05 A11: when nobody in the pool is free, the MR goes to the next developer as a stand-in", func(t *testing.T) {
		_, s := uc22Setup(t, testkit.PlanTeamOpts{Mia: true})
		s.Plan(s.Client, map[string]any{"jiraKey": "PAY-123", "mode": "pool", "people": uc22People(s.Ana, s.Ben)}).Status(t, 200)
		for _, busy := range []*testkit.Member{s.Ana, s.Ben} {
			busy.Put("/api/app/calendar/capacity", map[string]any{"atCapacity": true}).Status(t, 200)
		}
		mrID := s.TicketMr(7, "", nil)
		covered := s.Named(mrID)
		uc22Equal(t, "reviewers", covered.Reviewers, []string{s.Mia.MemberID})
		uc22Equal(t, "route", covered.Route, "stand_in")
		uc22Equal(t, "reason", testkit.Summary(covered.MR)["reviewerReason"], "Mia is standing in: nobody in the pool was free. Mia: 0 reviews today, 0 this week")
		uc22Equal(t, "reason for Mia", testkit.Summary(s.Card(mrID, s.Mia.Client))["reviewerReason"], "You are standing in: nobody in the pool was free. You are next: 0 reviews today, 0 this week.")
	})

	t.Run("UC-05 A8: a sparring partner who is At capacity still gets the MR of their ticket", func(t *testing.T) {
		_, s := uc22Setup(t)
		s.Sparring([]*testkit.Member{s.Ana}, nil)
		s.Ana.Put("/api/app/calendar/capacity", map[string]any{"atCapacity": true}).Status(t, 200)
		got := s.Named(s.TicketMr(7, "", nil))
		uc22Equal(t, "reviewers", got.Reviewers, []string{s.Ana.MemberID})
		uc22Equal(t, "route", got.Route, "sparring_partner")
	})

	t.Run("UC-22: a review plan is returned only to members of its team", func(t *testing.T) {
		h, s := uc22Setup(t)
		id := s.Sparring([]*testkit.Member{s.Ana}, nil)
		other := h.CreateTeam(testkit.TeamOpts{Name: "Other", FirstName: "Zoe", LastName: "Other"})
		other.Get("/api/app/review-plans/"+id).Status(t, 404)
		other.Put("/api/app/review-plans/"+id, map[string]any{"mode": "anyone", "people": []any{}}).Status(t, 404)
		other.Post("/api/app/review-plans/"+id+"/end", nil).Status(t, 404)
		uc22Equal(t, "plans", other.Get("/api/app/review-plans").Status(t, 200).Get(t, "plans"), []any{})
	})
}
