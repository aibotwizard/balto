package usecases

// Port of legacy/backend-ts/test/use-cases/uc-12.test.ts: set working days, time off and
// availability. The harness starts on Monday 23 November 2026 at 09:00 UTC, 10:00 in Bern.

import (
	"strings"
	"testing"

	"balto/internal/testkit"
)

// uc12Setup is the same team as UC-03's: Teo (teo) and Ana (ana) in payments/api, no agreement.
func uc12Setup(t *testing.T) (*testkit.Harness, *uc03Team) { return uc03Setup(t) }

// uc12WaitingForAna is an MR by Teo waiting for Ana's review since a moment.
func uc12WaitingForAna(since string) map[string]any {
	return testkit.Observation(map[string]any{
		"reviewers":       []any{map[string]any{"user": testkit.User("ana", "Ana Member"), "state": "unreviewed"}},
		"activity":        []any{map[string]any{"kind": "review_requested", "actor": testkit.User("teo"), "at": since}},
		"gitlabUpdatedAt": since,
	})
}

func uc12AddOff(c *testkit.Client, body map[string]any) *testkit.Response {
	return c.Post("/api/app/calendar/time-off", body)
}

func uc12Held(t *testing.T, c *testkit.Client, id string) any {
	t.Helper()
	return c.Get("/api/app/merge-requests/"+id).Status(t, 200).Get(t, "summary.heldWorkingMinutes")
}

func uc12Find(list any, key string, value any) map[string]any {
	items, _ := list.([]any)
	for _, item := range items {
		m, _ := item.(map[string]any)
		if m != nil && m[key] == value {
			return m
		}
	}
	return nil
}

func TestUC12Calendar(t *testing.T) {
	day := func(from, to string) map[string]any { return map[string]any{"from": from, "to": to} }

	t.Run("UC-12 step 1: the calendar shows working days and hours in Bern time, Monday to Friday 09:00 to 17:00 until changed", func(t *testing.T) {
		_, s := uc12Setup(t)
		cal := s.Ana.Get("/api/app/calendar/me?from=2026-11-23&days=7").Status(t, 200).Map(t)
		nine := day("09:00", "17:00")
		testkit.Exactly(t, cal["pattern"], map[string]any{"mon": nine, "tue": nine, "wed": nine, "thu": nine, "fri": nine})
		testkit.Exactly(t, testkit.Dig(cal, "days.0"), map[string]any{"day": "2026-11-23", "kind": "working", "from": "09:00", "to": "17:00"})
		testkit.Exactly(t, testkit.Dig(cal, "days.5"), map[string]any{"day": "2026-11-28", "kind": "not_working"})
		if got := testkit.Dig(cal, "availability.kind"); got != "available" {
			t.Fatalf("availability %v", got)
		}
	})

	t.Run("UC-12 step 2: the member sets the days they work; a day left out is no longer worked", func(t *testing.T) {
		_, s := uc12Setup(t)
		eight := day("08:00", "16:00")
		fourDays := map[string]any{"mon": eight, "tue": eight, "wed": eight, "thu": eight}
		cal := s.Ana.Put("/api/app/calendar/me/schedule", map[string]any{"pattern": fourDays, "reviewWindows": []any{}}).Status(t, 200)
		testkit.Exactly(t, cal.Get(t, "pattern"), fourDays)
		days := s.Ana.Get("/api/app/calendar/me?from=2026-11-26&days=2").Status(t, 200).Get(t, "days")
		testkit.Exactly(t, days, []any{
			map[string]any{"day": "2026-11-26", "kind": "working", "from": "08:00", "to": "16:00"},
			map[string]any{"day": "2026-11-27", "kind": "not_working"},
		})
	})

	t.Run("UC-12 step 2: a changed pattern applies from today, so the clocks of earlier days keep the hours that applied then", func(t *testing.T) {
		h, s := uc12Setup(t)
		// Waiting for Ana since Friday 20 November 09:00 in Bern: a full Friday, then one hour on Monday.
		sent := h.Send(s.Token.Secret, []map[string]any{uc12WaitingForAna(uc03UTC("20", "08:00"))}).Status(t, 200)
		id := sent.String(t, "results.0.mergeRequestId")
		if got := uc12Held(t, s.Client, id); got != float64(480+60) {
			t.Fatalf("held %v", got)
		}

		// Ana stops working on Fridays and Mondays from today.
		nine := day("09:00", "17:00")
		pattern := map[string]any{"tue": nine, "wed": nine, "thu": nine}
		s.Ana.Put("/api/app/calendar/me/schedule", map[string]any{"pattern": pattern, "reviewWindows": []any{}}).Status(t, 200)
		// Last Friday keeps its eight hours; today is no longer a working day for Ana.
		if got := uc12Held(t, s.Client, id); got != float64(480) {
			t.Fatalf("held %v", got)
		}
	})

	t.Run("UC-12 step 2: a working day whose end is before its start, or no working day at all, is refused", func(t *testing.T) {
		_, s := uc12Setup(t)
		reversed := s.Ana.Put("/api/app/calendar/me/schedule", map[string]any{"pattern": map[string]any{"mon": day("17:00", "09:00")}, "reviewWindows": []any{}}).Status(t, 400)
		testkit.Match(t, reversed.Map(t), map[string]any{"error": "end_before_start", "field": "pattern.mon"})
		none := s.Ana.Put("/api/app/calendar/me/schedule", map[string]any{"pattern": map[string]any{}, "reviewWindows": []any{}}).Status(t, 400)
		if none.Refusal(t) != "no_working_day" {
			t.Fatalf("got %s", none.Body)
		}
	})

	t.Run("UC-12 step 3: time off for whole days or part of a day, with a reason only its owner sees", func(t *testing.T) {
		_, s := uc12Setup(t)
		saved := uc12AddOff(s.Ana.Client, map[string]any{"startDate": "2026-11-25", "endDate": "2026-11-26", "privateNote": "Dentist"}).Status(t, 200)
		testkit.Match(t, saved.Get(t, "entry"), map[string]any{"startDate": "2026-11-25", "endDate": "2026-11-26", "startTime": nil, "endTime": nil, "workingDays": 2, "privateNote": "Dentist"})
		uc12AddOff(s.Ana.Client, map[string]any{"startDate": "2026-11-30", "endDate": "2026-11-30", "startTime": "13:00", "endTime": "15:00"}).Status(t, 200)

		mine := s.Ana.Get("/api/app/calendar/me?from=2026-11-25&days=6").Status(t, 200).Map(t)
		notes := []any{}
		for _, entry := range mine["timeOff"].([]any) {
			notes = append(notes, entry.(map[string]any)["privateNote"])
		}
		testkit.Exactly(t, notes, []any{"Dentist", nil})
		if got := testkit.Dig(mine, "days.0.kind"); got != "time_off" {
			t.Fatalf("kind %v", got)
		}
		testkit.Exactly(t, testkit.Dig(mine, "days.5"), map[string]any{"day": "2026-11-30", "kind": "part_time_off", "from": "09:00", "to": "17:00", "offFrom": "13:00", "offTo": "15:00"})

		// Teammates see dates only (constitution article 5).
		teamView := s.Get("/api/app/calendar/team?from=2026-11-23&days=14").Status(t, 200)
		if strings.Contains(string(teamView.Body), "Dentist") {
			t.Fatal("the team calendar shows the reason")
		}
		anaRow := uc12Find(teamView.Get(t, "people"), "memberId", s.Ana.MemberID)
		testkit.Exactly(t, uc12Find(anaRow["cells"], "day", "2026-11-25"), map[string]any{"day": "2026-11-25", "kind": "time_off"})
	})

	t.Run("UC-12 step 3: nobody else can read, change or delete a member's time off", func(t *testing.T) {
		h, s := uc12Setup(t)
		saved := uc12AddOff(s.Ana.Client, map[string]any{"startDate": "2026-11-25", "endDate": "2026-11-25", "privateNote": "Private"}).Status(t, 200)
		id := saved.String(t, "entry.id")
		s.Put("/api/app/calendar/time-off/"+id, map[string]any{"startDate": "2026-11-26", "endDate": "2026-11-26"}).Status(t, 404)
		s.Delete("/api/app/calendar/time-off/"+id).Status(t, 404)
		testkit.Exactly(t, s.Get("/api/app/calendar/me").Status(t, 200).Get(t, "timeOff"), []any{})
		other := h.CreateTeam(testkit.TeamOpts{Name: "Other"})
		other.Delete("/api/app/calendar/time-off/"+id).Status(t, 404)
		otherTeam := other.Get("/api/app/calendar/team?from=2026-11-23&days=7").Status(t, 200)
		names := []any{}
		for _, p := range otherTeam.Get(t, "people").([]any) {
			names = append(names, p.(map[string]any)["name"])
		}
		testkit.Exactly(t, names, []any{"Teo Admin"})
	})

	t.Run("UC-12 step 4: before saving, Balto shows the reviews the member holds and what the entry leaves of each project", func(t *testing.T) {
		h, s := uc12Setup(t)
		h.Send(s.Token.Secret, []map[string]any{uc12WaitingForAna(uc03UTC("23", "08:30"))}).Status(t, 200)
		effect := s.Ana.Post("/api/app/calendar/time-off/preview", map[string]any{"startDate": "2026-11-24", "endDate": "2026-11-25"}).Status(t, 200).Map(t)
		if effect["workingDays"] != float64(2) || effect["backfill"] != false {
			t.Fatalf("effect %v", testkit.Pretty(effect))
		}
		// Back on Thursday at 09:00 in Bern.
		if effect["backAt"] != uc03UTC("26", "08:00") {
			t.Fatalf("backAt %v", effect["backAt"])
		}
		refs := []any{}
		for _, mr := range effect["heldReviews"].([]any) {
			refs = append(refs, mr.(map[string]any)["reference"])
		}
		testkit.Exactly(t, refs, []any{"!7"})
		testkit.Exactly(t, effect["sparringTickets"], []any{})
		// Teo and Ana review payments/api; with Ana off, one reviewer is left on both days.
		testkit.Exactly(t, effect["thinCover"], []any{
			map[string]any{"projectId": s.ProjectID, "projectName": "api", "day": "2026-11-24", "reviewers": 1},
			map[string]any{"projectId": s.ProjectID, "projectName": "api", "day": "2026-11-25", "reviewers": 1},
		})
		// A preview saves nothing.
		testkit.Exactly(t, s.Ana.Get("/api/app/calendar/me").Status(t, 200).Get(t, "timeOff"), []any{})
	})

	t.Run("UC-12 step 5: clocks pause while the holder is on time off", func(t *testing.T) {
		h, s := uc12Setup(t)
		sent := h.Send(s.Token.Secret, []map[string]any{uc12WaitingForAna(uc03UTC("23", "08:00"))}).Status(t, 200)
		id := sent.String(t, "results.0.mergeRequestId")
		uc12AddOff(s.Ana.Client, map[string]any{"startDate": "2026-11-24", "endDate": "2026-11-24"}).Status(t, 200)
		h.SetNow(uc03UTC("24", "15:00"))
		// Monday 09:00 to 17:00 counts; Tuesday is time off.
		if got := uc12Held(t, s.Client, id); got != float64(480) {
			t.Fatalf("held %v", got)
		}
	})

	t.Run("UC-12 step 6: the team calendar shows who is off, per project, and how many can review each day", func(t *testing.T) {
		_, s := uc12Setup(t)
		uc12AddOff(s.Ana.Client, map[string]any{"startDate": "2026-11-25", "endDate": "2026-11-25"}).Status(t, 200)
		cal := s.Get("/api/app/calendar/team?from=2026-11-23&days=7&projects="+s.ProjectID).Status(t, 200).Map(t)
		// The weekend is worked by nobody and left out.
		testkit.Exactly(t, cal["days"], []any{"2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27"})
		people := []any{}
		for _, p := range cal["people"].([]any) {
			p := p.(map[string]any)
			people = append(people, []any{p["name"], p["isMe"]})
		}
		testkit.Exactly(t, people, []any{[]any{"Ana Member", false}, []any{"Teo Admin", true}})
		testkit.Exactly(t, cal["projects"], []any{map[string]any{"projectId": s.ProjectID, "name": "api", "reviewers": []any{2, 2, 1, 2, 2}, "fewReviewers": []any{false, false, true, false, false}}})
	})

	t.Run(`UC-12 A2: "Away until" a date starts time off now, and the member is away until then`, func(t *testing.T) {
		_, s := uc12Setup(t)
		saved := s.Ana.Post("/api/app/calendar/away", map[string]any{"until": "2026-11-25"}).Status(t, 200)
		testkit.Match(t, saved.Get(t, "entry"), map[string]any{"startsAt": uc03UTC("23", "09:00"), "startDate": "2026-11-23", "endDate": "2026-11-25", "startTime": "10:00"})
		availability := s.Ana.Get("/api/app/calendar/availability").Status(t, 200)
		testkit.Match(t, availability.Map(t), map[string]any{"kind": "away", "awayUntil": "2026-11-25", "backAt": uc03UTC("26", "08:00"), "currentTimeOffId": saved.String(t, "entry.id")})
	})

	t.Run(`UC-12 A2: the effect of "Away until" is shown from now, so nothing in the past is recomputed`, func(t *testing.T) {
		_, s := uc12Setup(t)
		effect := s.Ana.Post("/api/app/calendar/time-off/preview", map[string]any{"startDate": "2026-11-23", "endDate": "2026-11-24", "fromNow": true}).Status(t, 200)
		testkit.Match(t, effect.Map(t), map[string]any{"backfill": false, "workingDays": 2, "backAt": uc03UTC("25", "08:00")})
	})

	t.Run("UC-12 A3: At capacity is a status, not a calendar entry, and ends when the member is available again", func(t *testing.T) {
		_, s := uc12Setup(t)
		set := s.Ana.Put("/api/app/calendar/capacity", map[string]any{"atCapacity": true}).Status(t, 200)
		testkit.Match(t, set.Map(t), map[string]any{"kind": "at_capacity", "atCapacitySince": uc03UTC("23", "09:00"), "confirmCapacity": false})
		testkit.Exactly(t, s.Ana.Get("/api/app/calendar/me").Status(t, 200).Get(t, "timeOff"), []any{})
		cleared := s.Ana.Put("/api/app/calendar/capacity", map[string]any{"atCapacity": false}).Status(t, 200)
		testkit.Match(t, cleared.Map(t), map[string]any{"kind": "available", "atCapacitySince": nil})
	})

	t.Run("UC-12 A4: review windows are saved in Bern time, up to six", func(t *testing.T) {
		_, s := uc12Setup(t)
		pattern := s.Ana.Get("/api/app/calendar/me").Status(t, 200).Get(t, "pattern")
		saved := s.Ana.Put("/api/app/calendar/me/schedule", map[string]any{"pattern": pattern, "reviewWindows": []any{"16:30", "09:30", "13:30"}}).Status(t, 200)
		testkit.Exactly(t, saved.Get(t, "reviewWindows"), []any{"09:30", "13:30", "16:30"})
		if got := saved.Get(t, "maxReviewWindows"); got != float64(6) {
			t.Fatalf("maxReviewWindows %v", got)
		}
		tooMany := []any{"08:00", "09:00", "10:00", "11:00", "12:00", "13:00", "14:00"}
		s.Ana.Put("/api/app/calendar/me/schedule", map[string]any{"pattern": pattern, "reviewWindows": tooMany}).Status(t, 400)
	})

	t.Run("UC-12 A5: an admin adds a team holiday; clocks pause for everyone and the day shows its name", func(t *testing.T) {
		h, s := uc12Setup(t)
		sent := h.Send(s.Token.Secret, []map[string]any{uc12WaitingForAna(uc03UTC("23", "08:00"))}).Status(t, 200)
		id := sent.String(t, "results.0.mergeRequestId")
		s.Ana.Put("/api/app/calendar/holidays/2026-11-24", map[string]any{"name": "Company day"}).Status(t, 403)
		list := s.Put("/api/app/calendar/holidays/2026-11-24", map[string]any{"name": "Company day"}).Status(t, 200)
		testkit.Exactly(t, list.Get(t, "holidays"), []any{map[string]any{"day": "2026-11-24", "name": "Company day"}})
		holiday := s.Ana.Get("/api/app/calendar/me?from=2026-11-24&days=1").Status(t, 200).Get(t, "days.0")
		testkit.Exactly(t, holiday, map[string]any{"day": "2026-11-24", "kind": "holiday", "holidayName": "Company day"})
		h.SetNow(uc03UTC("25", "09:00"))
		// Monday counts in full, Tuesday is the holiday, then one hour on Wednesday.
		if got := uc12Held(t, s.Client, id); got != float64(480+60) {
			t.Fatalf("held %v", got)
		}
		removed := s.Delete("/api/app/calendar/holidays/2026-11-24").Status(t, 200)
		testkit.Exactly(t, removed.Get(t, "holidays"), []any{})
	})

	t.Run("UC-12 A6: time off entered afterwards for the last two working days recomputes the clocks of those days", func(t *testing.T) {
		h, s := uc12Setup(t)
		// Review requested on Thursday 19 November at 09:00 Bern; Ana approves on Monday at 10:00.
		requested := map[string]any{"kind": "review_requested", "actor": testkit.User("teo"), "at": uc03UTC("19", "08:00")}
		sent := h.Send(s.Token.Secret, []map[string]any{testkit.Observation(map[string]any{
			"reviewers":              []any{map[string]any{"user": testkit.User("ana", "Ana Member"), "state": "approved"}},
			"approvedBy":             []any{testkit.User("ana", "Ana Member")},
			"approvalsStillRequired": 0,
			"activity":               []any{requested, map[string]any{"kind": "approved", "actor": testkit.User("ana"), "at": uc03UTC("23", "09:00")}},
			"gitlabUpdatedAt":        uc03UTC("23", "09:00"),
		})}).Status(t, 200)
		id := sent.String(t, "results.0.mergeRequestId")
		waited := func() any {
			timeline := s.Get("/api/app/merge-requests/"+id).Status(t, 200).Get(t, "timeline")
			return uc12Find(timeline, "state", "waiting_for_review")["workingMinutes"]
		}
		if got := waited(); got != float64(480+480+60) {
			t.Fatalf("waited %v", got)
		}

		// Back on Monday, Ana enters Thursday and Friday as sick days.
		saved := uc12AddOff(s.Ana.Client, map[string]any{"startDate": "2026-11-19", "endDate": "2026-11-20"}).Status(t, 200)
		if got := saved.Get(t, "recomputed"); got != true {
			t.Fatalf("recomputed %v", got)
		}
		if got := waited(); got != float64(60) {
			t.Fatalf("waited %v", got)
		}

		// Wednesday is three working days back: refused.
		tooFar := uc12AddOff(s.Ana.Client, map[string]any{"startDate": "2026-11-18", "endDate": "2026-11-18"}).Status(t, 400)
		testkit.Match(t, tooFar.Map(t), map[string]any{"error": "too_far_back", "field": "startDate"})
		if got := s.Ana.Get("/api/app/calendar/me").Status(t, 200).Get(t, "earliestStart"); got != "2026-11-19" {
			t.Fatalf("earliestStart %v", got)
		}
	})

	t.Run(`UC-12 A8: time off changed or cancelled; "I am back" ends the time off running now`, func(t *testing.T) {
		h, s := uc12Setup(t)
		saved := uc12AddOff(s.Ana.Client, map[string]any{"startDate": "2026-11-25", "endDate": "2026-11-27"}).Status(t, 200)
		id := saved.String(t, "entry.id")
		changed := s.Ana.Put("/api/app/calendar/time-off/"+id, map[string]any{"startDate": "2026-11-25", "endDate": "2026-11-25"}).Status(t, 200)
		testkit.Match(t, changed.Get(t, "entry"), map[string]any{"id": id, "endDate": "2026-11-25", "workingDays": 1})
		s.Ana.Delete("/api/app/calendar/time-off/"+id).Status(t, 200)
		testkit.Exactly(t, s.Ana.Get("/api/app/calendar/me").Status(t, 200).Get(t, "timeOff"), []any{})

		s.Ana.Post("/api/app/calendar/away", map[string]any{"until": "2026-11-27"}).Status(t, 200)
		h.Advance(60)
		back := s.Ana.Post("/api/app/calendar/back", nil).Status(t, 200)
		testkit.Match(t, back.Map(t), map[string]any{"kind": "available", "currentTimeOffId": nil})
		mine := s.Ana.Get("/api/app/calendar/me").Status(t, 200)
		testkit.Match(t, mine.Get(t, "timeOff.0"), map[string]any{"startsAt": uc03UTC("23", "09:00"), "endsAt": uc03UTC("23", "10:00")})
	})

	t.Run("UC-12 E1: an entry that leaves nobody to review in a project is allowed, and the admin sees the days", func(t *testing.T) {
		_, s := uc12Setup(t)
		uc12AddOff(s.Ana.Client, map[string]any{"startDate": "2026-11-25", "endDate": "2026-11-25"}).Status(t, 200)
		effect := s.Post("/api/app/calendar/time-off/preview", map[string]any{"startDate": "2026-11-25", "endDate": "2026-11-25"}).Status(t, 200)
		nobody := []any{map[string]any{"projectId": s.ProjectID, "projectName": "api", "day": "2026-11-25", "reviewers": 0}}
		testkit.Exactly(t, effect.Get(t, "thinCover"), nobody)
		uc12AddOff(s.Client, map[string]any{"startDate": "2026-11-25", "endDate": "2026-11-25"}).Status(t, 200)
		attention := s.Get("/api/app/attention").Status(t, 200)
		testkit.Exactly(t, attention.Get(t, "nobodyToReview"), nobody)
		cal := s.Get("/api/app/calendar/team?from=2026-11-25&days=1").Status(t, 200)
		testkit.Exactly(t, cal.Get(t, "projects.0.reviewers"), []any{0})
	})

	t.Run("UC-12 E2: overlapping entries are merged into one", func(t *testing.T) {
		_, s := uc12Setup(t)
		uc12AddOff(s.Ana.Client, map[string]any{"startDate": "2026-11-25", "endDate": "2026-11-26", "privateNote": "Trip"}).Status(t, 200)
		preview := s.Ana.Post("/api/app/calendar/time-off/preview", map[string]any{"startDate": "2026-11-26", "endDate": "2026-11-27"}).Status(t, 200)
		testkit.Exactly(t, preview.Get(t, "mergesWith"), []any{"2026-11-25"})
		saved := uc12AddOff(s.Ana.Client, map[string]any{"startDate": "2026-11-26", "endDate": "2026-11-27"}).Status(t, 200)
		testkit.Exactly(t, saved.Get(t, "mergedWith"), []any{"2026-11-25"})
		testkit.Match(t, saved.Get(t, "entry"), map[string]any{"startDate": "2026-11-25", "endDate": "2026-11-27", "workingDays": 3, "privateNote": "Trip"})
		if got := s.Ana.Get("/api/app/calendar/me").Status(t, 200).Get(t, "timeOff").([]any); len(got) != 1 {
			t.Fatalf("%d entries", len(got))
		}
	})

	t.Run("UC-12 E3: At capacity for more than 5 working days asks the member to confirm it", func(t *testing.T) {
		h, s := uc12Setup(t)
		s.Ana.Put("/api/app/calendar/capacity", map[string]any{"atCapacity": true}).Status(t, 200)
		h.SetNow("2026-11-30T09:00:00.000Z")
		if got := s.Ana.Get("/api/app/calendar/availability").Status(t, 200).Get(t, "confirmCapacity"); got != false {
			t.Fatalf("confirmCapacity %v", got)
		}
		h.SetNow("2026-12-01T09:00:00.000Z")
		if got := s.Ana.Get("/api/app/calendar/availability").Status(t, 200).Get(t, "confirmCapacity"); got != true {
			t.Fatalf("confirmCapacity %v", got)
		}
		// "Yes, keep it" confirms, and keeps the original start.
		kept := s.Ana.Put("/api/app/calendar/capacity", map[string]any{"atCapacity": true}).Status(t, 200)
		testkit.Match(t, kept.Map(t), map[string]any{"kind": "at_capacity", "atCapacitySince": uc03UTC("23", "09:00"), "confirmCapacity": false})
	})

	t.Run("UC-12 E4: an end before the start is rejected", func(t *testing.T) {
		_, s := uc12Setup(t)
		days := uc12AddOff(s.Ana.Client, map[string]any{"startDate": "2026-11-26", "endDate": "2026-11-25"}).Status(t, 400)
		testkit.Match(t, days.Map(t), map[string]any{"error": "end_before_start", "field": "endDate"})
		hours := uc12AddOff(s.Ana.Client, map[string]any{"startDate": "2026-11-26", "endDate": "2026-11-26", "startTime": "15:00", "endTime": "13:00"}).Status(t, 400)
		testkit.Match(t, hours.Map(t), map[string]any{"error": "end_before_start", "field": "endTime"})
		s.Ana.Post("/api/app/calendar/away", map[string]any{"until": "2026-11-20"}).Status(t, 400)
	})

	t.Run("UC-12 E5: when time off ends, the member is available from their first working hour", func(t *testing.T) {
		h, s := uc12Setup(t)
		uc12AddOff(s.Ana.Client, map[string]any{"startDate": "2026-11-24", "endDate": "2026-11-24"}).Status(t, 200)
		h.SetNow(uc03UTC("24", "12:00"))
		testkit.Match(t, s.Ana.Get("/api/app/calendar/availability").Status(t, 200).Map(t), map[string]any{"kind": "away", "backAt": uc03UTC("25", "08:00")})
		h.SetNow(uc03UTC("25", "08:00"))
		if got := s.Ana.Get("/api/app/calendar/availability").Status(t, 200).Get(t, "kind"); got != "available" {
			t.Fatalf("kind %v", got)
		}
	})
}
