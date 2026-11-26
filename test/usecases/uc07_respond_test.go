package usecases

// Port of legacy/backend-ts/test/use-cases/uc-07.test.ts: acknowledge or hand off. The harness
// starts on Monday 23 November 2026 at 09:00 UTC, 10:00 in Bern. Everyone works 09:00 to 17:00 in Bern.

import (
	"reflect"
	"slices"
	"sort"
	"testing"

	"balto/internal/domain/core"
	"balto/internal/testkit"
)

func uc07UTC(day, clock string) string { return "2026-11-" + day + "T" + clock + ":00.000Z" }

var uc07Weekdays = map[string]any{
	"mon": map[string]any{"from": "09:00", "to": "17:00"},
	"tue": map[string]any{"from": "09:00", "to": "17:00"},
	"wed": map[string]any{"from": "09:00", "to": "17:00"},
	"thu": map[string]any{"from": "09:00", "to": "17:00"},
	"fri": map[string]any{"from": "09:00", "to": "17:00"},
}

func uc07Options(c *testkit.Client, id string) *testkit.Response {
	return c.Get("/api/app/merge-requests/" + id + "/review-options")
}

func uc07Commit(c *testkit.Client, id, choice string) *testkit.Response {
	return c.Post("/api/app/merge-requests/"+id+"/commit", map[string]any{"choice": choice})
}

// uc07HandOff hands off to a member, or returns the MR when to is "". reason "" is null.
func uc07HandOff(c *testkit.Client, id, to, reason string) *testkit.Response {
	body := map[string]any{"to": nil, "reason": nil}
	if to != "" {
		body["to"] = to
	}
	if reason != "" {
		body["reason"] = reason
	}
	return c.Post("/api/app/merge-requests/"+id+"/hand-off", body)
}

func uc07Snooze(c *testkit.Client, id string) *testkit.Response {
	return c.Post("/api/app/merge-requests/"+id+"/snooze", nil)
}

func uc07Away(t *testing.T, m *testkit.Member) {
	t.Helper()
	m.Post("/api/app/calendar/away", map[string]any{"until": "2026-11-24"}).Status(t, 200)
}

func uc07Refused(t *testing.T, r *testkit.Response, status int, code string) {
	t.Helper()
	r.Status(t, status)
	if got := r.Refusal(t); got != code {
		t.Fatalf("refusal %q, want %q: %s", got, code, r.Body)
	}
}

func uc07Actions(card map[string]any) []string {
	return testkit.Strings(testkit.Dig(card, "summary.allowedActions"))
}

func uc07Find(list []core.ReviewerAssignmentDoc, memberID string) *core.ReviewerAssignmentDoc {
	for i := range list {
		if list[i].MemberID == memberID {
			return &list[i]
		}
	}
	return nil
}

func uc07QueueOf(t *testing.T, c *testkit.Client) map[string]any {
	t.Helper()
	return c.Get("/api/app/queue").Status(t, 200).Map(t)
}

func TestUC07AcknowledgeOrHandOff(t *testing.T) {
	t.Run(`UC-07 main flow: "Can't review" proposes the next developer, and the hand-off gives the new reviewer the MR with a fresh response clock`, func(t *testing.T) {
		h := testkit.New(t)
		s := h.ReviewTeamWithMia()
		ana, ben, mia := s.Ana, s.Ben, s.Mia
		s.Chosen(1, "mia", "", nil) // Mia already has a review assigned today, so Ben is next
		id := s.Chosen(7, "ana", "", nil)
		h.Advance(60)
		if a := uc07Actions(s.Card(id, ana.Client)); !slices.Contains(a, "commit") || !slices.Contains(a, "cant_review") {
			t.Fatalf("Ana's actions %v", a)
		}
		if a := uc07Actions(s.Card(id, ben.Client)); slices.Contains(a, "cant_review") {
			t.Fatalf("Ben's actions %v", a)
		}

		// Step 3: the proposal with its reason, and the other eligible people. Counts are reviews assigned, never a speed.
		offered := uc07Options(ana.Client, id).Status(t, 200).Get(t, "handOff")
		testkit.Match(t, offered, map[string]any{
			"handOffs":  0,
			"stopped":   false,
			"proposed":  map[string]any{"memberId": ben.MemberID, "name": "Ben Member", "workingNow": true, "assignedToday": 0, "assignedLastFiveWorkingDays": 0},
			"others":    []any{map[string]any{"memberId": mia.MemberID, "name": "Mia Member", "assignedToday": 1}},
			"canReturn": false,
		})

		// Steps 4 and 5.
		after := uc07HandOff(ana.Client, id, ben.MemberID, "no_capacity").Status(t, 200).Map(t)
		testkit.Match(t, after["summary"], map[string]any{"state": "waiting_for_review", "holder": map[string]any{"kind": "reviewers", "memberIds": []any{ben.MemberID}}, "responseMinutesLeft": 240, "handOffs": 1, "reviewerReason": "Ana handed it off to Ben."})
		if got := testkit.Summary(s.Card(id, ben.Client))["reviewerReason"]; got != "Ana handed it off to you." {
			t.Fatalf("reviewerReason for Ben %v", got)
		}
		timeline := after["timeline"].([]any)
		last := [][]any{}
		for _, i := range timeline[len(timeline)-2:] {
			m := i.(map[string]any)
			last = append(last, []any{m["holderLabel"], m["workingMinutes"]})
		}
		if !reflect.DeepEqual(last, [][]any{{"ana", 60.0}, {"Ben Member", 0.0}}) {
			t.Fatalf("timeline %v", last)
		}
		// The hand-off is Ana's response, and the MR's time in review keeps running.
		h.Advance(30)
		s.Chosen(7, "ana", "", nil) // GitLab still shows Ana: the hand-off stands
		testkit.Match(t, h.Doc(core.CMergeRequests, id), map[string]any{"firstResponseMinutes": 60, "timeInReviewMinutes": 90})
		if got := testkit.HolderIDs(s.Card(id, nil)); !reflect.DeepEqual(got, []string{ben.MemberID}) {
			t.Fatalf("holder %v", got)
		}

		assignments := h.Assignments(id)
		testkit.Match(t, uc07Find(assignments, ben.MemberID), map[string]any{"cause": "handed_off", "route": "anyone", "assignedAt": uc07UTC("23", "10:00")})
		testkit.Match(t, uc07Find(assignments, ana.MemberID), map[string]any{"handOffCount": 1, "firstResponseAt": uc07UTC("23", "10:00")})
		audit := []core.AuditDoc{}
		for _, a := range h.AuditEntries(s.TeamID) {
			if a.Cause == "handed_off" {
				audit = append(audit, a)
			}
		}
		testkit.Match(t, audit, []any{map[string]any{"target": "mr:" + id, "detail": map[string]any{"memberId": ben.MemberID, "from": ana.MemberID, "reason": "no_capacity"}}})
	})

	t.Run("UC-07 step 3: the reviewer can pick someone else who is eligible, and nobody who is not", func(t *testing.T) {
		h := testkit.New(t)
		s := h.ReviewTeamWithMia()
		ana, ben, mia := s.Ana, s.Ben, s.Mia
		s.Chosen(1, "mia", "", nil)
		id := s.Chosen(7, "ana", "", nil)
		uc07Refused(t, uc07HandOff(ana.Client, id, s.TeoID, ""), 409, "not_eligible") // the author
		uc07Refused(t, uc07HandOff(ana.Client, id, ana.MemberID, ""), 409, "not_eligible")
		uc07Away(t, ben)
		refused := uc07HandOff(ana.Client, id, ben.MemberID, "").Status(t, 409)
		testkit.Match(t, refused.Map(t), map[string]any{"error": "not_eligible", "message": "Ben cannot take this review now. Pick someone else."})
		// Only the reviewer who holds it can hand it off.
		uc07Refused(t, uc07HandOff(mia.Client, id, ben.MemberID, ""), 409, "not_reviewer")
		if got := testkit.Strings(uc07HandOff(ana.Client, id, mia.MemberID, "").Status(t, 200).Get(t, "summary.holder.memberIds")); !reflect.DeepEqual(got, []string{mia.MemberID}) {
			t.Fatalf("holder %v", got)
		}
		if got := testkit.HolderIDs(s.Card(id, nil)); !reflect.DeepEqual(got, []string{mia.MemberID}) {
			t.Fatalf("holder %v", got)
		}
	})

	t.Run("UC-07 A1: the reviewer commits to a time the API offers; the author sees it; one commitment per round", func(t *testing.T) {
		h := testkit.New(t)
		s := h.ReviewTeamWithMia()
		ana, ben := s.Ana, s.Ben
		id := s.Chosen(7, "ana", "", nil)
		h.Advance(30) // 10:30 in Bern

		// Never longer than one business day: within an hour, by the end of her day, or an hour into her next one.
		offered := uc07Options(ana.Client, id).Status(t, 200).Get(t, "commit")
		want := testkit.AsJSON(map[string]any{
			"made": nil,
			"choices": []any{
				map[string]any{"choice": "within_1_hour", "promisedFor": uc07UTC("23", "10:30")},
				map[string]any{"choice": "end_of_day", "promisedFor": uc07UTC("23", "16:00")},
				map[string]any{"choice": "tomorrow_morning", "promisedFor": uc07UTC("24", "09:00")},
			},
		})
		if !reflect.DeepEqual(offered, want) {
			t.Fatalf("commit %s", testkit.Pretty(offered))
		}
		uc07Refused(t, uc07Commit(ben.Client, id, "end_of_day"), 409, "not_reviewer")
		uc07Commit(ana.Client, id, "next_week").Status(t, 400)

		committed := uc07Commit(ana.Client, id, "end_of_day").Status(t, 200).Map(t)
		testkit.Match(t, committed["summary"], map[string]any{"state": "waiting_for_review", "holder": map[string]any{"memberIds": []any{ana.MemberID}}, "commitment": map[string]any{"by": "Ana", "promisedFor": uc07UTC("23", "16:00"), "mine": true}})
		if a := uc07Actions(committed); slices.Contains(a, "commit") {
			t.Fatalf("actions %v", a)
		}
		if got, want := testkit.Summary(s.Card(id, s.Client))["commitment"], testkit.AsJSON(map[string]any{"by": "Ana", "promisedFor": uc07UTC("23", "16:00"), "mine": false}); !reflect.DeepEqual(got, want) {
			t.Fatalf("commitment %v", got)
		}
		// A commitment is the reviewer's first response.
		if got := h.Doc(core.CMergeRequests, id)["firstResponseMinutes"]; got != 30.0 {
			t.Fatalf("firstResponseMinutes %v", got)
		}
		if got, want := uc07Options(ana.Client, id).Status(t, 200).Get(t, "commit"), testkit.AsJSON(map[string]any{"made": map[string]any{"promisedFor": uc07UTC("23", "16:00")}, "choices": []any{}}); !reflect.DeepEqual(got, want) {
			t.Fatalf("commit %v", got)
		}
		again := uc07Commit(ana.Client, id, "tomorrow_morning").Status(t, 409)
		testkit.Match(t, again.Map(t), map[string]any{"error": "already_committed", "message": "You already committed to a time in this round. One commitment per round."})

		// Round 2: Ana answered, the author handed back. The earlier commitment is over, and she may commit again.
		h.Advance(30)
		answered := map[string]any{"kind": "review_submitted", "actor": testkit.User("ana", "ana"), "at": h.NowISO()}
		s.See(map[string]any{"iid": 7, "reviewers": []any{testkit.Reviewer("ana", "reviewed")}, "activity": []any{answered}})
		h.Advance(30)
		s.See(map[string]any{"iid": 7, "reviewers": []any{testkit.Reviewer("ana", "unreviewed")}, "activity": []any{answered, map[string]any{"kind": "review_requested", "actor": testkit.User("teo", "Teo Admin"), "at": h.NowISO()}}})
		second := s.Card(id, ana.Client)
		testkit.Match(t, second, map[string]any{"round": 2, "summary": map[string]any{"state": "waiting_for_review", "commitment": nil}})
		if a := uc07Actions(second); !slices.Contains(a, "commit") {
			t.Fatalf("actions %v", a)
		}
		uc07Commit(ana.Client, id, "within_1_hour").Status(t, 200)
	})

	t.Run("UC-07 A1, UC-06 A5: while a commitment stands, nobody can take the MR although the target is missed", func(t *testing.T) {
		h := testkit.New(t)
		s := h.ReviewTeamWithMia()
		ana, ben := s.Ana, s.Ben
		id := s.Chosen(7, "ana", "", nil)
		h.Advance(200)
		uc07Commit(ana.Client, id, "end_of_day").Status(t, 200) // 17:00 in Bern
		h.Advance(60)                                           // 14:20: the target of four hours is missed
		testkit.Match(t, testkit.Summary(s.Card(id, ben.Client)), map[string]any{"responseMinutesLeft": -20})
		if a := uc07Actions(s.Card(id, ben.Client)); slices.Contains(a, "take") {
			t.Fatalf("actions %v", a)
		}
		uc07Refused(t, ben.Post("/api/app/merge-requests/"+id+"/take", nil), 409, "committed")
		h.Advance(24 * 60) // the commitment is missed
		if a := uc07Actions(s.Card(id, ben.Client)); !slices.Contains(a, "take") {
			t.Fatalf("actions %v", a)
		}
	})

	t.Run("UC-07 A2: a snooze hides the MR from the reviewer until their next review window, is private, and does not stop the clock", func(t *testing.T) {
		h := testkit.New(t)
		s := h.ReviewTeamWithMia()
		ana := s.Ana
		id := s.Chosen(7, "ana", "", nil)
		// Without review windows there is nothing to snooze to.
		if a := uc07Actions(s.Card(id, ana.Client)); slices.Contains(a, "snooze") {
			t.Fatalf("actions %v", a)
		}
		uc07Refused(t, uc07Snooze(ana.Client, id), 409, "no_review_window")

		ana.Put("/api/app/calendar/me/schedule", map[string]any{"pattern": uc07Weekdays, "reviewWindows": []any{"13:30"}}).Status(t, 200)
		if a := uc07Actions(s.Card(id, ana.Client)); !slices.Contains(a, "snooze") {
			t.Fatalf("actions %v", a)
		}
		snoozed := uc07Snooze(ana.Client, id).Status(t, 200).Map(t)
		testkit.Match(t, snoozed["summary"], map[string]any{"snoozedUntil": uc07UTC("23", "12:30"), "state": "waiting_for_review"})
		if a := uc07Actions(snoozed); slices.Contains(a, "snooze") {
			t.Fatalf("actions %v", a)
		}
		testkit.Match(t, uc07QueueOf(t, ana.Client), map[string]any{"waiting": []any{}, "snoozed": []any{map[string]any{"id": id}}})

		// Private: the author sees no snooze, and the response clock runs on.
		h.Advance(60)
		testkit.Match(t, testkit.Summary(s.Card(id, s.Client)), map[string]any{"snoozedUntil": nil, "responseMinutesLeft": 180, "holder": map[string]any{"memberIds": []any{ana.MemberID}}})
		if n := len(s.Card(id, s.Client)["timeline"].([]any)); n != 1 {
			t.Fatalf("timeline has %d intervals", n)
		}

		h.SetNow(uc07UTC("23", "12:30"))
		testkit.Match(t, uc07QueueOf(t, ana.Client), map[string]any{"waiting": []any{map[string]any{"id": id}}, "snoozed": []any{}})
		if got := testkit.Summary(s.Card(id, ana.Client))["snoozedUntil"]; got != nil {
			t.Fatalf("snoozedUntil %v", got)
		}
	})

	t.Run(`UC-07 A3: after a "wrong person" hand-off the reviewer is not offered or picked for this MR again`, func(t *testing.T) {
		h := testkit.New(t)
		s := h.ReviewTeamWithMia()
		ana, ben, mia := s.Ana, s.Ben, s.Mia
		id := s.Chosen(7, "ana", "", nil)
		uc07HandOff(ana.Client, id, ben.MemberID, "wrong_person").Status(t, 200)
		offered := uc07Options(ben.Client, id).Status(t, 200).Get(t, "handOff")
		if got := testkit.Dig(offered, "proposed.memberId"); got != mia.MemberID {
			t.Fatalf("proposed %v", got)
		}
		if got := testkit.Dig(offered, "others"); !reflect.DeepEqual(got, []any{}) {
			t.Fatalf("others %v", got)
		}
		found := false
		for _, p := range testkit.Dig(offered, "notEligible").([]any) {
			if reflect.DeepEqual(p, testkit.AsJSON(map[string]any{"name": "Ana Member", "reason": "excluded", "offUntil": nil})) {
				found = true
			}
		}
		if !found {
			t.Fatalf("notEligible %s", testkit.Pretty(testkit.Dig(offered, "notEligible")))
		}
		uc07Refused(t, uc07HandOff(ben.Client, id, ana.MemberID, ""), 409, "not_eligible")
	})

	t.Run("UC-07 A4: a sparring partner hands off to another partner of the ticket, for this MR only; the plan is unchanged", func(t *testing.T) {
		h := testkit.New(t)
		s := h.ReviewTeamWithMia()
		ana, ben, mia := s.Ana, s.Ben, s.Mia
		made := s.Post("/api/app/review-plans", map[string]any{"projectId": s.ProjectID, "jiraKey": "PAY-123", "mode": "sparring", "people": []any{map[string]any{"memberId": ana.MemberID}, map[string]any{"memberId": ben.MemberID}}}).Status(t, 200)
		planID := made.String(t, "plan.plan.id")
		for _, partner := range []*testkit.Member{ana, ben} {
			partner.Post("/api/app/review-plans/"+planID+"/answer", map[string]any{"accept": true}).Status(t, 200)
		}
		id := s.See(map[string]any{"iid": 7})
		h.Minutes(5)
		first := testkit.HolderIDs(s.Card(id, nil))[0]
		holder, other := ana, ben
		if first != ana.MemberID {
			holder, other = ben, ana
		}

		// The other partner is proposed, not Mia, who is the next developer of the project.
		offered := uc07Options(holder.Client, id).Status(t, 200).Get(t, "handOff")
		testkit.Match(t, offered, map[string]any{"proposed": map[string]any{"memberId": other.MemberID}, "sparringOn": "PAY-123"})
		others := []string{}
		for _, p := range testkit.Dig(offered, "others").([]any) {
			others = append(others, p.(map[string]any)["memberId"].(string))
		}
		if !reflect.DeepEqual(others, []string{mia.MemberID}) {
			t.Fatalf("others %v", others)
		}
		after := uc07HandOff(holder.Client, id, other.MemberID, "").Status(t, 200)
		if got := testkit.Strings(after.Get(t, "summary.holder.memberIds")); !reflect.DeepEqual(got, []string{other.MemberID}) {
			t.Fatalf("holder %v", got)
		}
		people := s.Get("/api/app/review-plans/"+planID).Status(t, 200).Get(t, "plan.people").([]any)
		got := []string{}
		for _, p := range people {
			m := p.(map[string]any)
			got = append(got, m["memberId"].(string)+"="+m["answer"].(string))
		}
		sort.Strings(got)
		want := []string{ana.MemberID + "=accepted", ben.MemberID + "=accepted"}
		sort.Strings(want)
		if !reflect.DeepEqual(got, want) {
			t.Fatalf("people %v", got)
		}
	})

	t.Run(`UC-07 E1: with nobody else eligible the hand-off is refused, and the reviewer can return the MR to "Needs reviewer"`, func(t *testing.T) {
		h := testkit.New(t)
		s := h.ReviewTeamWithMia()
		ana, ben, mia := s.Ana, s.Ben, s.Mia
		id := s.Chosen(7, "ana", "", nil)
		// Returning it is offered only when nobody can take it.
		uc07Refused(t, uc07HandOff(ana.Client, id, "", ""), 409, "someone_is_eligible")
		uc07Away(t, ben)
		uc07Away(t, mia)
		offered := uc07Options(ana.Client, id).Status(t, 200).Get(t, "handOff")
		testkit.Match(t, offered, map[string]any{"proposed": nil, "others": []any{}, "canReturn": true})
		notEligible := []string{}
		for _, p := range testkit.Dig(offered, "notEligible").([]any) {
			m := p.(map[string]any)
			notEligible = append(notEligible, m["name"].(string)+"/"+m["reason"].(string))
		}
		sort.Strings(notEligible)
		if !reflect.DeepEqual(notEligible, []string{"Ben Member/off", "Mia Member/off", "Teo Admin/author"}) {
			t.Fatalf("notEligible %v", notEligible)
		}
		uc07HandOff(ana.Client, id, ben.MemberID, "").Status(t, 409)

		returned := uc07HandOff(ana.Client, id, "", "away").Status(t, 200).Map(t)
		testkit.Match(t, returned["summary"], map[string]any{"state": "needs_reviewer", "holder": map[string]any{"kind": "nobody"}})
		// Balto does not hand it straight back to the one who returned it.
		h.Minutes(6)
		summary := testkit.Summary(s.Card(id, nil))
		testkit.Match(t, summary, map[string]any{"state": "needs_reviewer"})
		if _, ok := testkit.Dig(summary, "nobodyEligible.backFirstName").(string); !ok {
			t.Fatalf("nobodyEligible %v", summary["nobodyEligible"])
		}
		s.Chosen(7, "ana", "", nil) // GitLab still shows Ana
		if got := testkit.Summary(s.Card(id, nil))["state"]; got != "needs_reviewer" {
			t.Fatalf("state %v", got)
		}
	})

	t.Run(`UC-07 E2: after two hand-offs a third is refused, and the MR is listed under "Needs attention"`, func(t *testing.T) {
		h := testkit.New(t)
		s := h.ReviewTeamWithMia()
		ana, ben, mia := s.Ana, s.Ben, s.Mia
		id := s.Chosen(7, "ana", "", nil)
		attention := func() []string {
			out := []string{}
			for _, m := range s.Get("/api/app/attention").Status(t, 200).Get(t, "handedOffTwice").([]any) {
				out = append(out, m.(map[string]any)["id"].(string))
			}
			return out
		}
		uc07HandOff(ana.Client, id, ben.MemberID, "").Status(t, 200)
		if got := attention(); len(got) != 0 {
			t.Fatalf("attention %v", got)
		}
		uc07HandOff(ben.Client, id, mia.MemberID, "").Status(t, 200)
		if got := attention(); !reflect.DeepEqual(got, []string{id}) {
			t.Fatalf("attention %v", got)
		}

		testkit.Match(t, uc07Options(mia.Client, id).Status(t, 200).Get(t, "handOff"), map[string]any{"handOffs": 2, "stopped": true, "proposed": nil, "others": []any{}, "canReturn": false})
		refused := uc07HandOff(mia.Client, id, ana.MemberID, "").Status(t, 409)
		testkit.Match(t, refused.Map(t), map[string]any{"error": "handed_off_twice", "message": "This merge request was handed off twice, so Balto stopped reassigning it. It is listed for the admins under Needs attention."})
		testkit.Match(t, testkit.Summary(s.Card(id, nil)), map[string]any{"holder": map[string]any{"memberIds": []any{mia.MemberID}}, "handOffs": 2})
	})

	t.Run("UC-07: the reviewer's actions on an MR of another team are refused as unknown", func(t *testing.T) {
		h := testkit.New(t)
		s := h.ReviewTeamWithMia()
		id := s.Chosen(7, "ana", "", nil)
		other := h.CreateTeam(testkit.TeamOpts{Name: "Other", FirstName: "Eve", LastName: "Other"})
		uc07Options(other.Client, id).Status(t, 404)
		uc07Commit(other.Client, id, "end_of_day").Status(t, 404)
		uc07HandOff(other.Client, id, "", "").Status(t, 404)
		uc07Snooze(other.Client, id).Status(t, 404)
	})
}
