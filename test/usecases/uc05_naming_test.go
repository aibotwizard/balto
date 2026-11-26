package usecases

// Port of legacy/backend-ts/test/use-cases/uc-05.test.ts: name the reviewer according to the
// review plan. The harness starts on Monday 23 November 2026 at 09:00 UTC, 10:00 in Bern.

import (
	"fmt"
	"reflect"
	"slices"
	"testing"

	"balto/internal/domain/core"
	"balto/internal/testkit"
)

func uc05UTC(day, clock string) string { return fmt.Sprintf("2026-11-%sT%s:00.000Z", day, clock) }

// uc05Setup is Teo, the author and admin, with Ana and Ben in the project and a published agreement.
func uc05Setup(t *testing.T, opts ...testkit.ReviewTeamOpts) (*testkit.Harness, *testkit.ReviewTeam) {
	h := testkit.New(t)
	return h, h.ReviewTeam(opts...)
}

func uc05ReviewerNamed(entries []core.AuditDoc, target string) []core.AuditDoc {
	out := []core.AuditDoc{}
	for _, a := range entries {
		if a.Action == "reviewer_named" && (target == "" || a.Target == target) {
			out = append(out, a)
		}
	}
	return out
}

func TestUC05NameTheReviewer(t *testing.T) {
	t.Run("UC-05 main flow: after 5 minutes without a named reviewer, the next developer is named and the assignment is recorded with its cause", func(t *testing.T) {
		h, s := uc05Setup(t)
		s.Chosen(1, "ben", "", nil) // Ben already has a review assigned today, so Ana is next
		id := s.See(map[string]any{"iid": 7})
		testkit.Match(t, testkit.Summary(s.Card(id, nil)), map[string]any{"state": "needs_reviewer", "holder": map[string]any{"kind": "nobody"}, "reviewerReason": nil})

		h.Minutes(5)
		named := s.Card(id, nil)
		testkit.Match(t, testkit.Summary(named), map[string]any{"state": "waiting_for_review", "holder": map[string]any{"kind": "reviewers", "names": []any{"Ana Member"}, "memberIds": []any{s.Ana.MemberID}}})
		// The pick is explained to everyone, and to the reviewer in the second person (R3, reason line).
		if got := testkit.Summary(named)["reviewerReason"]; got != "Ana: 0 reviews today, 0 this week" {
			t.Fatalf("reviewerReason %v", got)
		}
		if got := testkit.Summary(s.Card(id, s.Ana.Client))["reviewerReason"]; got != "You are next." {
			t.Fatalf("reviewerReason for Ana %v", got)
		}
		states := []string{}
		for _, i := range named["timeline"].([]any) {
			states = append(states, i.(map[string]any)["state"].(string))
		}
		if !reflect.DeepEqual(states, []string{"needs_reviewer", "waiting_for_review"}) {
			t.Fatalf("timeline %v", states)
		}

		testkit.Match(t, h.Assignments(id), []any{map[string]any{"teamId": s.TeamID, "memberId": s.Ana.MemberID, "route": "anyone", "cause": "auto_assigned", "assignedAt": uc05UTC("23", "09:05")}})
		audit := uc05ReviewerNamed(h.AuditEntries(s.TeamID), "mr:"+id)
		testkit.Match(t, audit, []any{map[string]any{"cause": "auto_assigned", "detail": map[string]any{"memberId": s.Ana.MemberID, "route": "anyone", "assignedToday": 0}}})
		if s.Ben.MemberID == s.Ana.MemberID {
			t.Fatal("Ben and Ana share an id")
		}
	})

	t.Run(`UC-05 main flow: no reviewer is named before the 5-minute grace period, and none later than 10 minutes after "ready"`, func(t *testing.T) {
		h, s := uc05Setup(t)
		state := func(id string) any { return testkit.Summary(s.Card(id, nil))["state"] }
		id := s.See(map[string]any{"iid": 7})
		h.Minutes(4)
		if got := state(id); got != "needs_reviewer" {
			t.Fatalf("after 4 minutes: %v", got)
		}
		h.Minutes(1)
		if got := state(id); got != "waiting_for_review" {
			t.Fatalf("after 5 minutes: %v", got)
		}

		// A draft marked ready: the grace period runs from the moment it became ready.
		draft := s.See(map[string]any{"iid": 8, "draft": true})
		h.Minutes(10)
		if got := state(draft); got != "draft" {
			t.Fatalf("draft: %v", got)
		}
		s.See(map[string]any{"iid": 8, "draft": false})
		h.Minutes(4)
		if got := state(draft); got != "needs_reviewer" {
			t.Fatalf("ready 4 minutes: %v", got)
		}
		h.Minutes(6)
		if got := state(draft); got != "waiting_for_review" {
			t.Fatalf("ready 10 minutes: %v", got)
		}
	})

	t.Run("UC-05 main flow: the worker running twice names one reviewer once", func(t *testing.T) {
		h, s := uc05Setup(t)
		id := s.See(map[string]any{"iid": 7})
		h.Minutes(5)
		h.RunWorker()
		h.RunWorker()
		if n := len(h.Assignments(id)); n != 1 {
			t.Fatalf("%d assignments", n)
		}
		if n := len(uc05ReviewerNamed(h.AuditEntries(s.TeamID), "")); n != 1 {
			t.Fatalf("%d audit entries", n)
		}
	})

	t.Run("UC-05 precondition: without a published working agreement Balto names nobody; it does once one is published", func(t *testing.T) {
		h, s := uc05Setup(t, testkit.ReviewTeamOpts{NoAgreement: true})
		id := s.See(map[string]any{"iid": 7})
		h.Minutes(10)
		testkit.Match(t, testkit.Summary(s.Card(id, nil)), map[string]any{"state": "needs_reviewer", "nobodyEligible": nil})
		h.PublishAgreement(s.Client, nil)
		h.Minutes(1)
		if got := testkit.Summary(s.Card(id, nil))["state"]; got != "waiting_for_review" {
			t.Fatalf("state %v", got)
		}
	})

	t.Run("UC-05 A1: a reviewer the author chose in GitLab is not overridden, and is recorded as the author's choice", func(t *testing.T) {
		h, s := uc05Setup(t)
		id := s.Chosen(7, "ben", "", nil)
		h.Minutes(10)
		testkit.Match(t, testkit.Summary(s.Card(id, nil)), map[string]any{"state": "waiting_for_review", "holder": map[string]any{"memberIds": []any{s.Ben.MemberID}}, "reviewerReason": "Ben was set as reviewer in GitLab."})
		if got := testkit.Summary(s.Card(id, s.Ben.Client))["reviewerReason"]; got != "You were set as reviewer in GitLab." {
			t.Fatalf("reviewerReason for Ben %v", got)
		}
		testkit.Match(t, h.Assignments(id), []any{map[string]any{"memberId": s.Ben.MemberID, "route": "chosen_by_author", "cause": "author_chose"}})

		// Chosen within the grace period: Balto names nobody else.
		late := s.See(map[string]any{"iid": 8})
		h.Minutes(3)
		s.Chosen(8, "ben", "", nil)
		h.Minutes(10)
		testkit.Match(t, h.Assignments(late), []any{map[string]any{"memberId": s.Ben.MemberID, "route": "chosen_by_author"}})
	})

	t.Run("UC-05 A4: among people with the same load, one who is working now is picked over one who starts later", func(t *testing.T) {
		h, s := uc05Setup(t)
		// Ben was assigned a review two weeks ago and Ana never, so by the order alone Ana would be next.
		h.SetNow(uc05UTC("09", "09:00"))
		s.Chosen(1, "ben", "", map[string]any{"state": "merged"})
		h.SetNow(uc05UTC("23", "09:00"))
		afternoons := map[string]any{"from": "13:00", "to": "17:00"}
		s.Ana.Put("/api/app/calendar/me/schedule", map[string]any{"pattern": map[string]any{"mon": afternoons, "tue": afternoons, "wed": afternoons, "thu": afternoons, "fri": afternoons}, "reviewWindows": []any{}}).Status(t, 200)
		id := s.See(map[string]any{"iid": 7})
		h.Minutes(5)
		if got := testkit.HolderIDs(s.Card(id, nil)); !reflect.DeepEqual(got, []string{s.Ben.MemberID}) {
			t.Fatalf("holder %v", got)
		}
	})

	t.Run("UC-05 A5: assignment waits while the automated checks are running or not answered", func(t *testing.T) {
		h, s := uc05Setup(t)
		id := s.See(map[string]any{"iid": 7, "pipeline": "running"})
		h.Minutes(10)
		if got := testkit.Summary(s.Card(id, nil))["state"]; got != "automated_checks" {
			t.Fatalf("state %v", got)
		}
		s.See(map[string]any{"iid": 7, "pipeline": "failed"})
		h.Minutes(10)
		testkit.Match(t, testkit.Summary(s.Card(id, nil)), map[string]any{"state": "with_author", "holder": map[string]any{"kind": "author"}})
		if n := len(h.Assignments(id)); n != 0 {
			t.Fatalf("%d assignments", n)
		}

		s.See(map[string]any{"iid": 7, "pipeline": "success"})
		h.Minutes(4)
		if got := testkit.Summary(s.Card(id, nil))["state"]; got != "needs_reviewer" {
			t.Fatalf("state %v", got)
		}
		h.Minutes(1)
		if got := testkit.Summary(s.Card(id, nil))["state"]; got != "waiting_for_review" {
			t.Fatalf("state %v", got)
		}
	})

	t.Run("UC-05 A10: someone whose time off starts before they could use the response target is not picked", func(t *testing.T) {
		h, s := uc05Setup(t)
		s.Chosen(1, "ben", "", nil) // Ana has the lower load and would be next
		// Ana leaves at 13:00 Bern: three working hours from now, less than the target of four.
		s.Ana.Post("/api/app/calendar/time-off", map[string]any{"startDate": "2026-11-23", "endDate": "2026-11-24", "startTime": "13:00"}).Status(t, 200)
		id := s.See(map[string]any{"iid": 7})
		h.Minutes(5)
		if got := testkit.HolderIDs(s.Card(id, nil)); !reflect.DeepEqual(got, []string{s.Ben.MemberID}) {
			t.Fatalf("holder %v", got)
		}
	})

	t.Run("UC-05 step 3: someone on time off, At capacity, at the limit of open reviews or not in the project is not picked", func(t *testing.T) {
		h, s := uc05Setup(t, testkit.ReviewTeamOpts{Agreement: map[string]any{"openReviewLimit": 1}})
		s.Chosen(1, "ben", "", map[string]any{"state": "merged"}) // Ana has the lower load and would be next every time
		next := func(iid int) []string {
			id := s.See(map[string]any{"iid": iid})
			h.Minutes(5)
			holder := testkit.HolderIDs(s.Card(id, nil))
			s.See(map[string]any{"iid": iid, "state": "merged"}) // so that it is no open review of the next one picked
			return holder
		}
		ben := []string{s.Ben.MemberID}

		s.Ana.Put("/api/app/calendar/capacity", map[string]any{"atCapacity": true}).Status(t, 200)
		if got := next(10); !reflect.DeepEqual(got, ben) {
			t.Fatalf("at capacity: %v", got)
		}
		s.Ana.Put("/api/app/calendar/capacity", map[string]any{"atCapacity": false}).Status(t, 200)

		// Reviews assigned are counted, so from here Ben has two today and Ana none.
		s.Ana.Post("/api/app/calendar/away", map[string]any{"until": "2026-11-23"}).Status(t, 200)
		if got := next(11); !reflect.DeepEqual(got, ben) {
			t.Fatalf("away: %v", got)
		}
		s.Ana.Post("/api/app/calendar/back", nil).Status(t, 200)

		s.Chosen(2, "ana", "", nil) // one open review: Ana is at the limit of 1
		if got := next(12); !reflect.DeepEqual(got, ben) {
			t.Fatalf("open review limit: %v", got)
		}
		s.See(map[string]any{"iid": 2, "state": "merged"})

		s.Patch("/api/app/projects/"+s.ProjectID, map[string]any{"memberIds": []any{s.TeoID, s.Ben.MemberID}}).Status(t, 200)
		if got := next(13); !reflect.DeepEqual(got, ben) {
			t.Fatalf("not in the project: %v", got)
		}
		if !(h.NowISO() > uc05UTC("23", "09:00")) {
			t.Fatal("the clock did not move")
		}
	})

	t.Run(`UC-05 E1: with nobody eligible the MR stays in "Needs reviewer" and says who is back first and when`, func(t *testing.T) {
		h, s := uc05Setup(t, testkit.ReviewTeamOpts{NoBen: true})
		s.Ana.Post("/api/app/calendar/away", map[string]any{"until": "2026-11-24"}).Status(t, 200)
		id := s.See(map[string]any{"iid": 7})
		h.Minutes(5)
		testkit.Match(t, testkit.Summary(s.Card(id, nil)), map[string]any{"state": "needs_reviewer", "holder": map[string]any{"kind": "nobody"}, "nobodyEligible": map[string]any{"backFirstName": "Ana", "backAt": uc05UTC("25", "08:00")}})
		// The admin sees it under Attention.
		attention := s.Get("/api/app/attention").Status(t, 200).Map(t)
		testkit.Match(t, attention["nobodyEligible"], []any{map[string]any{"id": id, "nobodyEligible": map[string]any{"backFirstName": "Ana"}}})

		// Once Ana is back, she is named without anyone asking.
		h.SetNow(uc05UTC("25", "07:59"))
		h.RunWorker()
		if got := testkit.Summary(s.Card(id, nil))["state"]; got != "needs_reviewer" {
			t.Fatalf("before Ana is back: %v", got)
		}
		h.Minutes(1)
		testkit.Match(t, testkit.Summary(s.Card(id, nil)), map[string]any{"state": "waiting_for_review", "holder": map[string]any{"memberIds": []any{s.Ana.MemberID}}, "nobodyEligible": nil})
	})

	t.Run("UC-05 E1: a member who comes back early is named at the next run", func(t *testing.T) {
		h, s := uc05Setup(t, testkit.ReviewTeamOpts{NoBen: true})
		s.Ana.Post("/api/app/calendar/away", map[string]any{"until": "2026-11-24"}).Status(t, 200)
		id := s.See(map[string]any{"iid": 7})
		h.Minutes(5)
		if got := testkit.Summary(s.Card(id, nil))["state"]; got != "needs_reviewer" {
			t.Fatalf("state %v", got)
		}
		s.Ana.Post("/api/app/calendar/back", nil).Status(t, 200)
		h.Minutes(1)
		if got := testkit.HolderIDs(s.Card(id, nil)); !reflect.DeepEqual(got, []string{s.Ana.MemberID}) {
			t.Fatalf("holder %v", got)
		}
	})

	t.Run("UC-05 E1: with nobody away and nobody eligible, nobody is named as back first", func(t *testing.T) {
		h, s := uc05Setup(t, testkit.ReviewTeamOpts{NoBen: true})
		s.Ana.Put("/api/app/calendar/capacity", map[string]any{"atCapacity": true}).Status(t, 200)
		id := s.See(map[string]any{"iid": 7})
		h.Minutes(5)
		testkit.Match(t, testkit.Summary(s.Card(id, nil)), map[string]any{"state": "needs_reviewer", "nobodyEligible": map[string]any{"backFirstName": nil, "backAt": nil}})
	})

	t.Run("UC-05 E2: when GitLab later shows a different reviewer, Balto follows GitLab", func(t *testing.T) {
		h, s := uc05Setup(t)
		s.Chosen(1, "ben", "", nil)
		id := s.See(map[string]any{"iid": 7})
		h.Minutes(5)
		if got := testkit.HolderIDs(s.Card(id, nil)); !reflect.DeepEqual(got, []string{s.Ana.MemberID}) {
			t.Fatalf("holder %v", got)
		}

		// A minute later: two assignments in the same instant have no order, and each store lists them its own way.
		h.Advance(1)
		s.Chosen(7, "ben", "", nil)
		testkit.Match(t, testkit.Summary(s.Card(id, nil)), map[string]any{"state": "waiting_for_review", "holder": map[string]any{"memberIds": []any{s.Ben.MemberID}}, "reviewerReason": "Ben was set as reviewer in GitLab."})
		testkit.Match(t, h.Assignments(id), []any{
			map[string]any{"memberId": s.Ana.MemberID, "route": "anyone", "cause": "auto_assigned"},
			map[string]any{"memberId": s.Ben.MemberID, "route": "chosen_by_author", "cause": "author_chose"},
		})
	})

	t.Run("UC-05 E2: the reviewer Balto named, once set in GitLab too, is not counted as a second assignment", func(t *testing.T) {
		h, s := uc05Setup(t)
		s.Chosen(1, "ben", "", nil)
		id := s.See(map[string]any{"iid": 7})
		h.Minutes(5)
		s.Chosen(7, "ana", "", nil) // UC-25: "Set as reviewer in GitLab"
		testkit.Match(t, h.Assignments(id), []any{map[string]any{"memberId": s.Ana.MemberID, "route": "anyone"}})
		if got := testkit.Summary(s.Card(id, nil))["reviewerReason"]; got != "Ana: 0 reviews today, 0 this week" {
			t.Fatalf("reviewerReason %v", got)
		}
	})

	t.Run("UC-05 E4: a member whose GitLab username is not known is not picked, and the admin is told", func(t *testing.T) {
		h, s := uc05Setup(t, testkit.ReviewTeamOpts{NoBen: true})
		cleo := h.Join(s.Team, "Cleo", "Member")
		s.See(map[string]any{"iid": 1, "reviewers": []any{testkit.Reviewer("ana", "unreviewed")}}) // Cleo has the lower load
		id := s.See(map[string]any{"iid": 7})
		h.Minutes(5)
		if got := testkit.HolderIDs(s.Card(id, nil)); !reflect.DeepEqual(got, []string{s.Ana.MemberID}) {
			t.Fatalf("holder %v", got)
		}
		attention := s.Get("/api/app/attention").Status(t, 200).Map(t)
		found := false
		for _, p := range attention["memberProblems"].([]any) {
			row := p.(map[string]any)
			if row["memberId"] == cleo.MemberID && slices.Contains(testkit.Strings(row["problems"]), "gitlab_user_unknown") {
				found = true
			}
		}
		if !found {
			t.Fatalf("memberProblems %s", testkit.Pretty(attention["memberProblems"]))
		}
	})

	t.Run("UC-05 notes: reviews assigned are counted, not reviews finished, and the card explains the pick", func(t *testing.T) {
		h, s := uc05Setup(t)
		// Ana reviewed and the MR merged: it still counts as a review assigned to her today.
		s.Chosen(1, "ana", "", map[string]any{"state": "merged", "approvedBy": []any{testkit.User("ana", "ana")}, "approvalsStillRequired": 0})
		second := s.See(map[string]any{"iid": 7})
		h.Minutes(5)
		testkit.Match(t, testkit.Summary(s.Card(second, nil)), map[string]any{"holder": map[string]any{"memberIds": []any{s.Ben.MemberID}}, "reviewerReason": "Ben: 0 reviews today, 0 this week"})

		// Both have one today and one in the last five working days: Ana was assigned longest ago.
		third := s.See(map[string]any{"iid": 8})
		h.Minutes(5)
		testkit.Match(t, testkit.Summary(s.Card(third, nil)), map[string]any{"holder": map[string]any{"memberIds": []any{s.Ana.MemberID}}, "reviewerReason": "Ana: 1 review today, 1 this week"})
	})

	t.Run("UC-05 access: another team never sees the pick or its reason", func(t *testing.T) {
		h, s := uc05Setup(t)
		id := s.See(map[string]any{"iid": 7})
		h.Minutes(5)
		other := h.CreateTeam(testkit.TeamOpts{Name: "Other", FirstName: "Eve"})
		other.Get("/api/app/merge-requests/"+id).Status(t, 404)
	})
}
