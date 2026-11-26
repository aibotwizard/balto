package usecases

// Port of legacy/backend-ts/test/use-cases/uc-06.test.ts: work the review queue. The harness
// starts on Monday 23 November 2026 at 09:00 UTC, 10:00 in Bern. Everyone works 09:00 to 17:00 in Bern.

import (
	"reflect"
	"slices"
	"testing"

	"balto/internal/platform"
	"balto/internal/testkit"
)

type uc06Queue struct {
	Waiting       []map[string]any `json:"waiting"`
	NeedsReviewer []map[string]any `json:"needsReviewer"`
	PastTarget    []map[string]any `json:"pastTarget"`
}

func uc06QueueOf(t *testing.T, c *testkit.Client) uc06Queue {
	t.Helper()
	var q uc06Queue
	c.Get("/api/app/queue").Status(t, 200).JSON(t, &q)
	return q
}

func uc06IDs(rows []map[string]any) []string {
	out := []string{}
	for _, r := range rows {
		out = append(out, r["id"].(string))
	}
	return out
}

func uc06Actions(row map[string]any) []string { return testkit.Strings(row["allowedActions"]) }

func uc06Take(c *testkit.Client, id string) *testkit.Response {
	return c.Post("/api/app/merge-requests/"+id+"/take", nil)
}

func uc06FreshLook(c *testkit.Client, id string) *testkit.Response {
	return c.Post("/api/app/merge-requests/"+id+"/fresh-look", nil)
}

func uc06Refused(t *testing.T, r *testkit.Response, status int, code string) {
	t.Helper()
	r.Status(t, status)
	if got := r.Refusal(t); got != code {
		t.Fatalf("refusal %q, want %q: %s", got, code, r.Body)
	}
}

func TestUC06WorkTheReviewQueue(t *testing.T) {
	t.Run("UC-06 main flow: the queue lists the MRs that wait for the member, least time left on the response target first", func(t *testing.T) {
		h := testkit.New(t)
		s := h.ReviewTeam()
		first := s.Chosen(1, "ana", "", nil)
		h.Advance(60)
		second := s.Chosen(2, "ana", "", nil)
		h.Advance(30)
		third := s.Chosen(3, "ana", "", nil)
		s.Chosen(4, "ben", "", nil)

		mine := uc06QueueOf(t, s.Ana.Client)
		if got := uc06IDs(mine.Waiting); !reflect.DeepEqual(got, []string{first, second, third}) {
			t.Fatalf("waiting %v", got)
		}
		left := []any{}
		for _, r := range mine.Waiting {
			left = append(left, r["responseMinutesLeft"])
		}
		if !reflect.DeepEqual(left, []any{150.0, 210.0, 240.0}) {
			t.Fatalf("responseMinutesLeft %v", left)
		}
		// The allowed actions come from the API: the reviewer reviews in GitLab, and can say so afterwards.
		for _, row := range mine.Waiting {
			actions := uc06Actions(row)
			if !slices.Contains(actions, "review_in_gitlab") || !slices.Contains(actions, "i_reviewed_it") {
				t.Fatalf("allowedActions %v", actions)
			}
		}
		if slices.Contains(uc06Actions(mine.Waiting[0]), "take") {
			t.Fatal("the reviewer is offered take")
		}
		if len(mine.PastTarget) != 0 {
			t.Fatalf("pastTarget %v", mine.PastTarget)
		}

		bens := uc06QueueOf(t, s.Ben.Client)
		refs := []string{}
		for _, r := range bens.Waiting {
			refs = append(refs, r["reference"].(string))
		}
		if !reflect.DeepEqual(refs, []string{"!4"}) {
			t.Fatalf("Ben's queue %v", refs)
		}
		if n := len(uc06QueueOf(t, s.Client).Waiting); n != 0 {
			t.Fatalf("Teo waits for %d", n)
		}
	})

	t.Run("UC-06 A2: comments without approval count as a response, and the MR passes to the author", func(t *testing.T) {
		h := testkit.New(t)
		s := h.ReviewTeam()
		id := s.Chosen(7, "ana", "", nil)
		h.Advance(30)
		s.See(map[string]any{"iid": 7, "reviewers": []any{testkit.Reviewer("ana", "reviewed")}, "activity": []any{map[string]any{"kind": "review_submitted", "actor": testkit.User("ana", "ana"), "at": h.NowISO()}}})
		testkit.Match(t, testkit.Summary(s.Card(id, nil)), map[string]any{"state": "with_author", "holder": map[string]any{"kind": "author", "names": []any{"Teo Admin"}}, "responseMinutesLeft": nil})
		if n := len(uc06QueueOf(t, s.Ana.Client).Waiting); n != 0 {
			t.Fatalf("Ana still waits for %d", n)
		}
	})

	t.Run("UC-06 A3: a review started but not submitted stays with the reviewer, is no response, and the author sees who started", func(t *testing.T) {
		h := testkit.New(t)
		s := h.ReviewTeam()
		id := s.Chosen(7, "ana", "", nil)
		h.Advance(30)
		s.Chosen(7, "ana", "review_started", nil)
		mine := uc06QueueOf(t, s.Ana.Client)
		testkit.Match(t, mine.Waiting, []any{map[string]any{"id": id, "reviewStartedBy": []any{"Ana"}, "responseMinutesLeft": 210}})
		testkit.Match(t, testkit.Summary(s.Card(id, nil)), map[string]any{"state": "waiting_for_review", "holder": map[string]any{"kind": "reviewers", "memberIds": []any{s.Ana.MemberID}}, "reviewStartedBy": []any{"Ana"}})
	})

	t.Run(`UC-06 A4: with an empty queue the member sees the MRs that need a reviewer, and "Take it" names them at once`, func(t *testing.T) {
		h := testkit.New(t)
		s := h.ReviewTeam()
		id := s.See(map[string]any{"iid": 7})
		h.Advance(2) // inside the grace period: nobody is named yet

		before := uc06QueueOf(t, s.Ben.Client)
		if len(before.Waiting) != 0 {
			t.Fatalf("waiting %v", before.Waiting)
		}
		if got := uc06IDs(before.NeedsReviewer); !reflect.DeepEqual(got, []string{id}) {
			t.Fatalf("needsReviewer %v", got)
		}
		if !slices.Contains(uc06Actions(before.NeedsReviewer[0]), "take") {
			t.Fatal("Ben is not offered take")
		}
		// The author sees it there too, and cannot take their own MR.
		authors := uc06QueueOf(t, s.Client)
		if got := uc06IDs(authors.NeedsReviewer); !reflect.DeepEqual(got, []string{id}) {
			t.Fatalf("author's needsReviewer %v", got)
		}
		if slices.Contains(uc06Actions(authors.NeedsReviewer[0]), "take") {
			t.Fatal("the author is offered take")
		}
		uc06Refused(t, uc06Take(s.Client, id), 409, "own_merge_request")

		taken := uc06Take(s.Ben.Client, id).Status(t, 200).Map(t)
		testkit.Match(t, testkit.Summary(taken), map[string]any{"state": "waiting_for_review", "holder": map[string]any{"kind": "reviewers", "names": []any{"Ben Member"}, "memberIds": []any{s.Ben.MemberID}}, "reviewerReason": "You took it."})
		if got := testkit.Summary(s.Card(id, s.Ana.Client))["reviewerReason"]; got != "Ben took it." {
			t.Fatalf("reviewerReason for Ana %v", got)
		}
		if got := uc06IDs(uc06QueueOf(t, s.Ben.Client).Waiting); !reflect.DeepEqual(got, []string{id}) {
			t.Fatalf("Ben's waiting %v", got)
		}
		if n := len(uc06QueueOf(t, s.Ana.Client).NeedsReviewer); n != 0 {
			t.Fatalf("Ana's needsReviewer has %d", n)
		}

		// Recorded like every assignment, with its cause, and counted as a review assigned.
		testkit.Match(t, h.Assignments(id), []any{map[string]any{"memberId": s.Ben.MemberID, "cause": "taken", "assignedAt": h.NowISO()}})
		audit := []any{}
		for _, a := range h.AuditEntries(s.TeamID) {
			if a.Action == "reviewer_named" && a.Target == "mr:"+id {
				audit = append(audit, a)
			}
		}
		testkit.Match(t, audit, []any{map[string]any{"cause": "taken", "detail": map[string]any{"memberId": s.Ben.MemberID}}})

		// The worker finds nothing left to name.
		h.Advance(5)
		h.RunWorker()
		if got := testkit.HolderIDs(s.Card(id, nil)); !reflect.DeepEqual(got, []string{s.Ben.MemberID}) {
			t.Fatalf("holder %v", got)
		}
		if n := len(h.Assignments(id)); n != 1 {
			t.Fatalf("%d assignments", n)
		}
	})

	t.Run(`UC-06 A5: "Take it" is offered only after the reviewer missed the response target`, func(t *testing.T) {
		h := testkit.New(t)
		s := h.ReviewTeam()
		id := s.Chosen(7, "ana", "", nil)
		h.Advance(239)
		if slices.Contains(testkit.Strings(testkit.Dig(s.Card(id, s.Ben.Client), "summary.allowedActions")), "take") {
			t.Fatal("take offered before the target was missed")
		}
		if n := len(uc06QueueOf(t, s.Ben.Client).PastTarget); n != 0 {
			t.Fatalf("pastTarget has %d", n)
		}
		early := uc06Take(s.Ben.Client, id).Status(t, 409).Map(t)
		testkit.Match(t, early, map[string]any{"error": "target_not_missed", "message": "Ana has 1 min left on the response target. You can take it after that."})
		if got := testkit.HolderIDs(s.Card(id, nil)); !reflect.DeepEqual(got, []string{s.Ana.MemberID}) {
			t.Fatalf("holder %v", got)
		}

		h.Advance(2)
		// Past target in the team: everyone but the reviewer sees it there, with its holder.
		bens := uc06QueueOf(t, s.Ben.Client)
		if got := uc06IDs(bens.PastTarget); !reflect.DeepEqual(got, []string{id}) {
			t.Fatalf("Ben's pastTarget %v", got)
		}
		if !slices.Contains(uc06Actions(bens.PastTarget[0]), "take") {
			t.Fatal("Ben is not offered take")
		}
		anas := uc06QueueOf(t, s.Ana.Client)
		if got := uc06IDs(anas.Waiting); !reflect.DeepEqual(got, []string{id}) {
			t.Fatalf("Ana's waiting %v", got)
		}
		if got := anas.Waiting[0]["responseMinutesLeft"]; got != -1.0 {
			t.Fatalf("Ana's responseMinutesLeft %v", got)
		}
		if len(anas.PastTarget) != 0 {
			t.Fatalf("Ana's pastTarget %v", anas.PastTarget)
		}
		teos := uc06QueueOf(t, s.Client)
		if len(teos.PastTarget) == 0 || slices.Contains(uc06Actions(teos.PastTarget[0]), "take") {
			t.Fatalf("Teo's pastTarget %v", teos.PastTarget)
		}

		// Balto records the new reviewer, although GitLab still shows the earlier one.
		taken := uc06Take(s.Ben.Client, id).Status(t, 200).Map(t)
		testkit.Match(t, testkit.Summary(taken), map[string]any{"state": "waiting_for_review", "holder": map[string]any{"kind": "reviewers", "memberIds": []any{s.Ben.MemberID}}, "responseMinutesLeft": 240})
		intervals := taken["timeline"].([]any)
		labels := []string{}
		for _, i := range intervals[len(intervals)-2:] {
			labels = append(labels, i.(map[string]any)["holderLabel"].(string))
		}
		if !reflect.DeepEqual(labels, []string{"ana", "Ben Member"}) { // Ana as GitLab named her on this MR
			t.Fatalf("holder labels %v", labels)
		}
		s.Chosen(7, "ana", "", nil) // the next look at GitLab shows the same reviewer field
		if got := testkit.HolderIDs(s.Card(id, nil)); !reflect.DeepEqual(got, []string{s.Ben.MemberID}) {
			t.Fatalf("holder after the next look %v", got)
		}
		if n := len(uc06QueueOf(t, s.Ana.Client).Waiting); n != 0 {
			t.Fatalf("Ana still waits for %d", n)
		}
		audit := []any{}
		for _, a := range h.AuditEntries(s.TeamID) {
			if a.Cause == "taken" {
				audit = append(audit, a)
			}
		}
		testkit.Match(t, audit, []any{map[string]any{"target": "mr:" + id, "detail": map[string]any{"memberId": s.Ben.MemberID, "previous": []any{s.Ana.MemberID}}}})

		// Ben holds it now and has a fresh response clock: nobody can take it from him yet, and he cannot take it twice.
		uc06Refused(t, uc06Take(s.Ana.Client, id), 409, "target_not_missed")
		uc06Refused(t, uc06Take(s.Ben.Client, id), 409, "already_reviewer")
	})

	t.Run(`UC-06 A5: a member who is away, or not allocated to the project, is not offered "Take it" and is refused`, func(t *testing.T) {
		h := testkit.New(t)
		s := h.ReviewTeam()
		id := s.See(map[string]any{"iid": 7})
		actions := func() []string {
			return testkit.Strings(testkit.Dig(s.Card(id, s.Ben.Client), "summary.allowedActions"))
		}
		s.Ben.Post("/api/app/calendar/away", map[string]any{"until": "2026-11-24"}).Status(t, 200)
		if slices.Contains(actions(), "take") {
			t.Fatal("take offered while away")
		}
		uc06Refused(t, uc06Take(s.Ben.Client, id), 409, "away")
		s.Ben.Post("/api/app/calendar/back", nil).Status(t, 200)
		if !slices.Contains(actions(), "take") {
			t.Fatal("take not offered once back")
		}

		s.Patch("/api/app/members/"+s.Ben.MemberID, map[string]any{"projectIds": []any{}}).Status(t, 200)
		if slices.Contains(actions(), "take") {
			t.Fatal("take offered outside the project")
		}
		uc06Refused(t, uc06Take(s.Ben.Client, id), 409, "not_in_project")
	})

	t.Run("UC-06 A5: an MR of another team cannot be taken, and is in no queue of this team", func(t *testing.T) {
		h := testkit.New(t)
		s := h.ReviewTeam()
		id := s.See(map[string]any{"iid": 7})
		other := h.CreateTeam(testkit.TeamOpts{FirstName: "Eve"})
		uc06Take(other.Client, id).Status(t, 404)
		uc06FreshLook(other.Client, id).Status(t, 404)
		theirs := uc06QueueOf(t, other.Client)
		if n := len(theirs.Waiting) + len(theirs.NeedsReviewer) + len(theirs.PastTarget); n != 0 {
			t.Fatalf("the other team sees %d", n)
		}
	})

	t.Run(`UC-06 E2: the card says when the MR last changed in GitLab, so an open card can tell it was updated`, func(t *testing.T) {
		h := testkit.New(t)
		s := h.ReviewTeam()
		id := s.Chosen(7, "ana", "", nil)
		before := testkit.Summary(s.Card(id, nil))["gitlabUpdatedAt"].(string)
		s.See(map[string]any{"iid": 7, "reviewers": []any{testkit.Reviewer("ana", "unreviewed")}, "changedLines": 180})
		after := testkit.Summary(s.Card(id, nil))["gitlabUpdatedAt"].(string)
		if !platform.MustISO(after).After(platform.MustISO(before)) {
			t.Fatalf("gitlabUpdatedAt %s is not after %s", after, before)
		}
	})

	t.Run(`UC-06 E3: "I reviewed it" asks the extensions for a fresh look, and the MR reads "Checking" until a browser confirms or two minutes pass`, func(t *testing.T) {
		h := testkit.New(t)
		s := h.ReviewTeam()
		id := s.Chosen(7, "ana", "", nil)
		// Someone who does not hold the MR is offered nothing while Balto's picture is current.
		bens := testkit.Strings(testkit.Dig(s.Card(id, s.Ben.Client), "summary.allowedActions"))
		if slices.Contains(bens, "i_reviewed_it") || slices.Contains(bens, "check_now") {
			t.Fatalf("Ben is offered %v", bens)
		}
		uc06Refused(t, uc06FreshLook(s.Ben.Client, id), 409, "not_allowed")

		asked := uc06FreshLook(s.Ana.Client, id).Status(t, 200).Map(t)
		testkit.Match(t, testkit.Summary(asked), map[string]any{"checking": true, "state": "waiting_for_review"})
		wanted := h.WithToken(s.Token.Secret).Get("/api/v1/fresh-looks").Status(t, 200).Map(t)
		if !reflect.DeepEqual(testkit.AsJSON(wanted["freshLooks"]), testkit.AsJSON([]any{map[string]any{"webUrl": testkit.GitLab + "/payments/api/-/merge_requests/7", "projectPath": "payments/api", "iid": 7, "reason": "member_asked"}})) {
			t.Fatalf("freshLooks %s", testkit.Pretty(wanted["freshLooks"]))
		}

		// Nothing was recorded: the review is known only when a browser sees it.
		h.Advance(3)
		testkit.Match(t, testkit.Summary(s.Card(id, s.Ana.Client)), map[string]any{"checking": false, "state": "waiting_for_review"})

		uc06FreshLook(s.Ana.Client, id).Status(t, 200)
		s.See(map[string]any{"iid": 7, "reviewers": []any{testkit.Reviewer("ana", "reviewed")}, "activity": []any{map[string]any{"kind": "review_submitted", "actor": testkit.User("ana", "ana"), "at": h.NowISO()}}, "trigger": "fresh_look"})
		testkit.Match(t, testkit.Summary(s.Card(id, s.Ana.Client)), map[string]any{"checking": false, "state": "with_author"})
	})

	t.Run(`UC-06 E3, UC-26: an MR entered by hand is read by no browser, so it never reads "Checking" and offers no fresh look`, func(t *testing.T) {
		h := testkit.New(t)
		s := h.ReviewTeam()
		added := s.Post("/api/app/merge-requests", map[string]any{"url": testkit.GitLab + "/payments/api/-/merge_requests/12", "title": "Retry failed payouts"}).Status(t, 200).Map(t)
		id := testkit.Dig(added, "mergeRequest.summary.id").(string)
		testkit.Match(t, testkit.Dig(added, "mergeRequest.summary"), map[string]any{"checking": false, "enteredByHand": "Teo Admin"})
		h.Advance(31)
		later := testkit.Summary(s.Card(id, nil))
		testkit.Match(t, later, map[string]any{"stale": true, "checking": false})
		if slices.Contains(testkit.Strings(later["allowedActions"]), "check_now") {
			t.Fatal("check_now offered for an MR entered by hand")
		}
		uc06FreshLook(s.Client, id).Status(t, 409)
	})

	t.Run(`UC-04 E3: once an MR was last seen more than 30 minutes ago, any member can ask for a fresh look with "Check now"`, func(t *testing.T) {
		h := testkit.New(t)
		s := h.ReviewTeam()
		id := s.Chosen(7, "ana", "", nil)
		h.Advance(31)
		card := testkit.Summary(s.Card(id, s.Ben.Client))
		testkit.Match(t, card, map[string]any{"stale": true})
		if !slices.Contains(testkit.Strings(card["allowedActions"]), "check_now") {
			t.Fatalf("allowedActions %v", card["allowedActions"])
		}
		asked := uc06FreshLook(s.Ben.Client, id).Status(t, 200).Map(t)
		if got := testkit.Dig(asked, "summary.checking"); got != true {
			t.Fatalf("checking %v", got)
		}
	})
}
