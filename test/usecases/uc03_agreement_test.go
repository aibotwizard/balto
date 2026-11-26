package usecases

// Port of legacy/backend-ts/test/use-cases/uc-03.test.ts: define the working agreement.
// The harness starts on Monday 23 November 2026 at 09:00 UTC, 10:00 in Bern.

import (
	"fmt"
	"sort"
	"strings"
	"testing"
	"time"

	"balto/internal/domain/core"
	"balto/internal/platform"
	"balto/internal/store"
	"balto/internal/testkit"
)

func uc03UTC(day, clock string) string { return fmt.Sprintf("2026-11-%sT%s:00.000Z", day, clock) }

// uc03Defaults is the legacy DEFAULTS.
func uc03Defaults() map[string]any { return testkit.AgreementValues(nil) }

func uc03SaveDraft(c *testkit.Client, values map[string]any) *testkit.Response {
	return c.Put("/api/app/agreement/draft", testkit.AgreementValues(values))
}

func uc03Publish(c *testkit.Client) *testkit.Response {
	return c.Post("/api/app/agreement/publish", nil)
}

type uc03Team struct {
	*testkit.TeamWithProject
	TeoID string
	Ana   *testkit.Member
}

func uc03Setup(t *testing.T) (*testkit.Harness, *uc03Team) {
	h := testkit.New(t)
	team := h.TeamWithProject()
	teoID := team.Get("/api/app/session").Status(t, 200).String(t, "member.id")
	team.Patch("/api/app/members/"+teoID, map[string]any{"gitlabUsername": "teo"}).Status(t, 200)
	ana := h.Join(team.Team, "Ana", "Member")
	ana.Patch("/api/app/members/"+ana.MemberID, map[string]any{"gitlabUsername": "ana"}).Status(t, 200)
	return h, &uc03Team{TeamWithProject: team, TeoID: teoID, Ana: ana}
}

func uc03Activity(kind string, actor map[string]any, at time.Time) map[string]any {
	return map[string]any{"kind": kind, "actor": actor, "at": platform.ISO(at)}
}

// uc03Merged is a merged MR whose reviewer first responded one minute before reviewHours working hours were over.
func uc03Merged(iid int, day string, reviewHours int, extra map[string]any) map[string]any {
	requested := platform.MustISO(day + "T09:00:00.000Z")
	approved := requested.Add(time.Duration(reviewHours) * time.Hour)
	mergedAt := approved.Add(10 * time.Minute)
	o := map[string]any{
		"iid":                    iid,
		"state":                  "merged",
		"reviewers":              []any{map[string]any{"user": testkit.User("ana", "Ana Member"), "state": "approved"}},
		"approvedBy":             []any{testkit.User("ana", "Ana Member")},
		"approvalsStillRequired": 0,
		"gitlabUpdatedAt":        platform.ISO(mergedAt),
		"trigger":                "history_import",
		"activity": []any{
			uc03Activity("review_requested", testkit.User("teo"), requested),
			uc03Activity("commented", testkit.User("ana"), approved.Add(-time.Minute)),
			uc03Activity("approved", testkit.User("ana"), approved),
			uc03Activity("merged", testkit.User("teo"), mergedAt),
		},
	}
	for k, v := range extra {
		o[k] = v
	}
	return testkit.Observation(o)
}

// uc03HistoryDays: twenty reviews in the two weeks before "now", four each answered after 59, 119, 179, 239 and 299 working minutes.
var uc03HistoryDays = []string{"2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13", "2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20"}

func uc03History(count int, extra map[string]any) []map[string]any {
	out := []map[string]any{}
	for i := 0; i < count; i++ {
		out = append(out, uc03Merged(i+1, uc03HistoryDays[i%len(uc03HistoryDays)], 1+(i%5), extra))
	}
	return out
}

// uc03Requested is an open MR by Teo whose review by Ana was requested at a moment.
func uc03Requested(iid int, at string, extra map[string]any) map[string]any {
	o := map[string]any{
		"iid":             iid,
		"reviewers":       []any{map[string]any{"user": testkit.User("ana", "Ana Member"), "state": "unreviewed"}},
		"activity":        []any{map[string]any{"kind": "review_requested", "actor": testkit.User("teo"), "at": at}},
		"gitlabUpdatedAt": at,
	}
	for k, v := range extra {
		o[k] = v
	}
	return testkit.Observation(o)
}

func TestUC03WorkingAgreement(t *testing.T) {
	t.Run("UC-03 step 1: before anything is published the agreement shows the defaults as a first draft, with the range of every value", func(t *testing.T) {
		_, s := uc03Setup(t)
		seen := s.Get("/api/app/agreement").Status(t, 200).Map(t)
		if seen["current"] != nil || seen["draft"] != nil {
			t.Fatalf("current %v draft %v", seen["current"], seen["draft"])
		}
		testkit.Exactly(t, seen["values"], uc03Defaults())
		testkit.Exactly(t, seen["defaults"], uc03Defaults())
		testkit.Exactly(t, core.DefaultAgreement, uc03Defaults())
		testkit.Exactly(t, testkit.Dig(seen, "ranges.responseTargetMinutes"), map[string]any{"min": 1, "max": 2400})
		testkit.Exactly(t, testkit.Dig(seen, "ranges.escalationBufferMinutes"), map[string]any{"min": 0, "max": 2400})
		keys := []string{}
		for k := range seen["ranges"].(map[string]any) {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		testkit.Exactly(t, keys, []string{"authorOpenMrLimit", "dailyReminderCap", "escalationBufferMinutes", "openReviewLimit", "responseTargetMinutes", "sparringHintLines", "sparringTicketLimit"})
		if seen["canEdit"] != true {
			t.Fatalf("canEdit %v", seen["canEdit"])
		}
		if seen["memberCount"] != float64(2) {
			t.Fatalf("memberCount %v", seen["memberCount"])
		}
		// A member reads the agreement and cannot edit it.
		asMember := s.Ana.Get("/api/app/agreement").Status(t, 200).Map(t)
		if asMember["canEdit"] != false {
			t.Fatalf("canEdit %v", asMember["canEdit"])
		}
		testkit.Exactly(t, asMember["values"], uc03Defaults())
	})

	t.Run("UC-03 step 1: an admin edits the values as a draft, kept on the server until published or discarded; a member cannot", func(t *testing.T) {
		h, s := uc03Setup(t)
		saved := uc03SaveDraft(s.Client, map[string]any{"responseTargetMinutes": 180, "dailyReminderCap": 4}).Status(t, 200).Map(t)
		testkit.Match(t, saved["draft"], map[string]any{"by": "Teo Admin", "mine": true, "since": h.NowISO()})
		if got := testkit.Dig(saved, "values.responseTargetMinutes"); got != float64(180) {
			t.Fatalf("responseTargetMinutes %v", got)
		}
		if saved["current"] != nil {
			t.Fatalf("current %v", saved["current"])
		}
		// Another session of the same admin finds the draft.
		again := h.SecondDevice(s.Client).Get("/api/app/agreement").Status(t, 200).Map(t)
		testkit.Match(t, again["values"], map[string]any{"responseTargetMinutes": 180, "dailyReminderCap": 4})
		if got := testkit.Dig(again, "draft.mine"); got != true {
			t.Fatalf("draft.mine %v", got)
		}

		refused := uc03SaveDraft(s.Ana.Client, map[string]any{"responseTargetMinutes": 60}).Status(t, 403)
		if refused.Refusal(t) != "admins_only" {
			t.Fatalf("got %s", refused.Body)
		}
		uc03Publish(s.Ana.Client).Status(t, 403)

		discarded := s.Delete("/api/app/agreement/draft").Status(t, 200).Map(t)
		if discarded["draft"] != nil {
			t.Fatalf("draft %v", discarded["draft"])
		}
		testkit.Exactly(t, discarded["values"], uc03Defaults())
	})

	t.Run("UC-03 step 1: while one admin holds a draft, it is read only for another admin", func(t *testing.T) {
		_, s := uc03Setup(t)
		s.Patch("/api/app/members/"+s.Ana.MemberID, map[string]any{"role": "admin"}).Status(t, 200)
		uc03SaveDraft(s.Client, map[string]any{"responseTargetMinutes": 180}).Status(t, 200)

		seen := s.Ana.Get("/api/app/agreement").Status(t, 200).Map(t)
		testkit.Match(t, seen["draft"], map[string]any{"by": "Teo Admin", "mine": false})
		if seen["canEdit"] != false {
			t.Fatalf("canEdit %v", seen["canEdit"])
		}
		// The draft's values are its admin's own: everyone else sees what is in force.
		if got := testkit.Dig(seen, "values.responseTargetMinutes"); got != float64(240) {
			t.Fatalf("responseTargetMinutes %v", got)
		}
		testkit.Exactly(t, seen["changes"], []any{})
		attempts := []*testkit.Response{
			uc03SaveDraft(s.Ana.Client, map[string]any{"responseTargetMinutes": 60}),
			uc03Publish(s.Ana.Client),
			s.Ana.Delete("/api/app/agreement/draft"),
		}
		for _, attempt := range attempts {
			attempt.Status(t, 409)
			if attempt.Refusal(t) != "draft_by_another_admin" || !strings.Contains(attempt.String(t, "message"), "Teo Admin") {
				t.Fatalf("got %s", attempt.Body)
			}
		}
	})

	t.Run("UC-03 step 2: the preview states the share of the last 30 days that would have met the target, and the reminders a day", func(t *testing.T) {
		h, s := uc03Setup(t)
		h.Send(s.Token.Secret, uc03History(20, nil)).Status(t, 200)
		// With the default of 4 working hours: 16 of 20 answered in time, 4 reminders over 20 working days.
		defaults := s.Get("/api/app/agreement").Status(t, 200).Get(t, "preview")
		testkit.Exactly(t, defaults, map[string]any{"reviews": 20, "enoughHistory": true, "shareMet": 0.8, "shareMetNow": nil, "remindersPerDay": 0.2, "remindersPerDayNow": nil, "nobodyEligible": nil})

		uc03SaveDraft(s.Client, nil).Status(t, 200)
		uc03Publish(s.Client).Status(t, 200)
		// A draft of 1 hour with a buffer of 1 hour: 4 of 20 in time; 16 reminders at the target and 12 offers to the author after the buffer.
		draft := uc03SaveDraft(s.Client, map[string]any{"responseTargetMinutes": 60, "escalationBufferMinutes": 60}).Status(t, 200).Get(t, "preview")
		testkit.Exactly(t, draft, map[string]any{"reviews": 20, "enoughHistory": true, "shareMet": 0.2, "shareMetNow": 0.8, "remindersPerDay": 1.4, "remindersPerDayNow": 0.2, "nobodyEligible": nil})
	})

	t.Run("UC-03 step 2: with fewer than 20 reviews in the last 30 days the preview says how many there are and gives no share", func(t *testing.T) {
		h, s := uc03Setup(t)
		h.Send(s.Token.Secret, uc03History(12, nil)).Status(t, 200)
		preview := s.Get("/api/app/agreement").Status(t, 200).Get(t, "preview")
		testkit.Match(t, preview, map[string]any{"reviews": 12, "enoughHistory": false, "shareMet": nil, "remindersPerDay": nil})
	})

	t.Run("UC-03 step 2: a review older than 30 days is not part of the preview, and the reminders never exceed the cap for every member", func(t *testing.T) {
		now := platform.MustISO(uc03UTC("23", "09:00"))
		reviews := []core.PastReview{}
		for i := 0; i < 40; i++ {
			reviews = append(reviews, core.PastReview{ProjectID: "p", RequestedAt: uc03UTC("20", "08:00"), FirstResponseMinutes: 600 + i})
		}
		old := core.PastReview{ProjectID: "p", RequestedAt: "2026-10-01T08:00:00.000Z", FirstResponseMinutes: 10}
		values := core.DefaultAgreement
		values.DailyReminderCap = 1
		preview := core.PreviewAgreement(values, nil, append(reviews, old), core.PreviewContext{Now: now, Holidays: []string{}, ActiveMembers: 2})
		if preview.Reviews != 40 {
			t.Fatalf("reviews %d", preview.Reviews)
		}
		if preview.ShareMet == nil || *preview.ShareMet != 0 {
			t.Fatalf("shareMet %v", preview.ShareMet)
		}
		// 80 reminders over 20 working days would be 4 a day; two members with a cap of 1 receive 2 at most.
		if preview.RemindersPerDay == nil || *preview.RemindersPerDay != 2 {
			t.Fatalf("remindersPerDay %v", preview.RemindersPerDay)
		}
	})

	t.Run("UC-03 step 3: publishing makes the draft the next version, records who published it and what changed, and tells open screens", func(t *testing.T) {
		h, s := uc03Setup(t)
		before := s.Get("/api/app/changes?since=-1").Status(t, 200).Get(t, "version")
		uc03SaveDraft(s.Client, nil).Status(t, 200)
		first := uc03Publish(s.Client).Status(t, 200).Map(t)
		testkit.Match(t, first["current"], map[string]any{"version": 1, "publishedBy": "Teo Admin", "publishedAt": h.NowISO(), "values": uc03Defaults(), "changes": []any{}})
		if first["draft"] != nil {
			t.Fatalf("draft %v", first["draft"])
		}
		if got := s.Get(fmt.Sprintf("/api/app/changes?since=%v", before)).Status(t, 200).Get(t, "changed"); got != true {
			t.Fatalf("changed %v", got)
		}

		h.Advance(60)
		draft := uc03SaveDraft(s.Client, map[string]any{"responseTargetMinutes": 180, "dailyReminderCap": 4}).Status(t, 200).Map(t)
		testkit.Exactly(t, draft["changes"], []any{
			map[string]any{"field": "responseTargetMinutes", "projectName": nil, "from": "240", "to": "180"},
			map[string]any{"field": "dailyReminderCap", "projectName": nil, "from": "3", "to": "4"},
		})
		// Until it is published, the version in force is still the first.
		if got := s.Ana.Get("/api/app/agreement").Status(t, 200).Get(t, "current.version"); got != float64(1) {
			t.Fatalf("version %v", got)
		}
		second := uc03Publish(s.Client).Status(t, 200).Map(t)
		testkit.Match(t, second["current"], map[string]any{"version": 2, "changes": draft["changes"]})
		if got := testkit.Dig(second, "current.values.responseTargetMinutes"); got != float64(180) {
			t.Fatalf("responseTargetMinutes %v", got)
		}
		testkit.Exactly(t, second["changes"], []any{})

		entries := h.Docs(core.CAudit, store.F("teamId", store.Eq, s.TeamID), store.F("action", store.Eq, "agreement_published"))
		versions := []float64{}
		for _, e := range entries {
			versions = append(versions, testkit.Dig(e, "detail.version").(float64))
		}
		sort.Float64s(versions)
		testkit.Exactly(t, versions, []float64{1, 2})
	})

	t.Run("UC-03 step 3: there is nothing to publish without a draft, or with a draft that changes nothing", func(t *testing.T) {
		_, s := uc03Setup(t)
		if got := uc03Publish(s.Client).Status(t, 409).Refusal(t); got != "no_draft" {
			t.Fatalf("error %s", got)
		}
		uc03SaveDraft(s.Client, nil).Status(t, 200)
		uc03Publish(s.Client).Status(t, 200)
		uc03SaveDraft(s.Client, nil).Status(t, 200)
		if got := uc03Publish(s.Client).Status(t, 409).Refusal(t); got != "nothing_changed" {
			t.Fatalf("error %s", got)
		}
	})

	t.Run("UC-03 step 4: a new version applies only to reviews requested after it was published", func(t *testing.T) {
		h, s := uc03Setup(t)
		targetOf := func(iid int, at string) any {
			sent := h.Send(s.Token.Secret, []map[string]any{uc03Requested(iid, at, nil)}).Status(t, 200)
			id := sent.String(t, "results.0.mergeRequestId")
			return s.Get("/api/app/merge-requests/"+id).Status(t, 200).Get(t, "summary.responseTargetMinutes")
		}
		// Requested before any agreement: no target.
		if got := targetOf(1, uc03UTC("23", "08:30")); got != nil {
			t.Fatalf("target %v", got)
		}

		uc03SaveDraft(s.Client, nil).Status(t, 200)
		uc03Publish(s.Client).Status(t, 200) // version 1 at 09:00
		h.Advance(60)
		if got := targetOf(2, uc03UTC("23", "09:30")); got != float64(240) {
			t.Fatalf("target %v", got)
		}

		uc03SaveDraft(s.Client, map[string]any{"responseTargetMinutes": 180}).Status(t, 200)
		uc03Publish(s.Client).Status(t, 200) // version 2 at 10:00
		h.Advance(60)
		if got := targetOf(3, uc03UTC("23", "10:30")); got != float64(180) {
			t.Fatalf("target %v", got)
		}
		// The earlier reviews keep the version they were requested under.
		if got := targetOf(2, uc03UTC("23", "09:30")); got != float64(240) {
			t.Fatalf("target %v", got)
		}
		if got := targetOf(1, uc03UTC("23", "08:30")); got != nil {
			t.Fatalf("target %v", got)
		}
	})

	t.Run("UC-03 step 4: the version in force at a moment is the latest one published at or before it", func(t *testing.T) {
		later := core.DefaultAgreement
		later.ResponseTargetMinutes = 180
		versions := []core.PublishedAgreement{
			{Version: 2, PublishedAt: uc03UTC("23", "10:00"), Values: later},
			{Version: 1, PublishedAt: uc03UTC("23", "09:00"), Values: core.DefaultAgreement},
		}
		at := func(s string) *string { return &s }
		if got := core.AgreementAt(versions, at(uc03UTC("23", "08:59"))); got != nil {
			t.Fatalf("08:59: %v", got)
		}
		for _, c := range []struct {
			at      string
			version int
		}{{"09:00", 1}, {"09:59", 1}, {"10:00", 2}} {
			got := core.AgreementAt(versions, at(uc03UTC("23", c.at)))
			if got == nil || got.Version != c.version {
				t.Fatalf("%s: %v", c.at, got)
			}
		}
		if got := core.AgreementAt(versions, nil); got != nil {
			t.Fatalf("nil: %v", got)
		}
	})

	t.Run("UC-03 step 4: the history lists every version, newest first, with its date, its admin and its changes", func(t *testing.T) {
		h, s := uc03Setup(t)
		uc03SaveDraft(s.Client, nil).Status(t, 200)
		uc03Publish(s.Client).Status(t, 200)
		h.Advance(30)
		uc03SaveDraft(s.Client, map[string]any{"escalationBufferMinutes": 60}).Status(t, 200)
		uc03Publish(s.Client).Status(t, 200)
		versions := s.Ana.Get("/api/app/agreement/history").Status(t, 200).Get(t, "versions").([]any)
		numbers := []any{}
		for _, v := range versions {
			numbers = append(numbers, v.(map[string]any)["version"])
		}
		testkit.Exactly(t, numbers, []any{2, 1})
		testkit.Match(t, versions[0], map[string]any{"publishedBy": "Teo Admin", "changes": []any{map[string]any{"field": "escalationBufferMinutes", "projectName": nil, "from": "120", "to": "60"}}})
		testkit.Exactly(t, versions[1].(map[string]any)["changes"], []any{})
	})

	t.Run("UC-03 A1: the limit on open MRs awaiting review per author is off by default and can be switched on", func(t *testing.T) {
		_, s := uc03Setup(t)
		if got := s.Get("/api/app/agreement").Status(t, 200).Get(t, "values.authorOpenMrLimit"); got != nil {
			t.Fatalf("authorOpenMrLimit %v", got)
		}
		uc03SaveDraft(s.Client, nil).Status(t, 200)
		uc03Publish(s.Client).Status(t, 200)
		draft := uc03SaveDraft(s.Client, map[string]any{"authorOpenMrLimit": 4}).Status(t, 200).Map(t)
		testkit.Exactly(t, draft["changes"], []any{map[string]any{"field": "authorOpenMrLimit", "projectName": nil, "from": nil, "to": "4"}})
		if got := uc03Publish(s.Client).Status(t, 200).Get(t, "current.values.authorOpenMrLimit"); got != float64(4) {
			t.Fatalf("authorOpenMrLimit %v", got)
		}
		refused := uc03SaveDraft(s.Client, map[string]any{"authorOpenMrLimit": 0}).Status(t, 400)
		testkit.Match(t, refused.Map(t), map[string]any{"error": "out_of_range", "field": "authorOpenMrLimit"})
	})

	t.Run("UC-03 A2: a project can have its own response target, which governs its reviews and the preview", func(t *testing.T) {
		h, s := uc03Setup(t)
		archive := s.Post("/api/app/projects", map[string]any{"gitlabPath": "payments/archive"}).Status(t, 200).String(t, "id")
		h.Send(s.Token.Secret, uc03History(20, map[string]any{"projectPath": "payments/archive"})).Status(t, 200)

		// A slower target of 8 hours for the archive: all 20 of its reviews meet it, where 16 met the team's 4 hours.
		draft := uc03SaveDraft(s.Client, map[string]any{"projectResponseTargets": []any{map[string]any{"projectId": archive, "responseTargetMinutes": 480}}}).Status(t, 200).Map(t)
		if got := testkit.Dig(draft, "preview.shareMet"); got != float64(1) {
			t.Fatalf("shareMet %v", got)
		}
		testkit.Exactly(t, draft["changes"], []any{}) // nothing is published yet to compare with
		uc03Publish(s.Client).Status(t, 200)
		h.Advance(60)

		sent := h.Send(s.Token.Secret, []map[string]any{
			uc03Requested(101, uc03UTC("23", "09:30"), map[string]any{"projectPath": "payments/archive"}),
			uc03Requested(102, uc03UTC("23", "09:30"), nil),
		}).Status(t, 200)
		target := func(i int) any {
			id := sent.String(t, fmt.Sprintf("results.%d.mergeRequestId", i))
			return s.Get("/api/app/merge-requests/"+id).Status(t, 200).Get(t, "summary.responseTargetMinutes")
		}
		if got := target(0); got != float64(480) {
			t.Fatalf("archive target %v", got)
		}
		if got := target(1); got != float64(240) {
			t.Fatalf("api target %v", got)
		}

		// Removing the override is a change like any other, named with the project.
		removed := uc03SaveDraft(s.Client, nil).Status(t, 200).Map(t)
		testkit.Exactly(t, removed["changes"], []any{map[string]any{"field": "projectResponseTarget", "projectName": "archive", "from": "480", "to": nil}})

		unknown := uc03SaveDraft(s.Client, map[string]any{"projectResponseTargets": []any{map[string]any{"projectId": "nope", "responseTargetMinutes": 480}}}).Status(t, 400)
		if unknown.Refusal(t) != "unknown_project" {
			t.Fatalf("got %s", unknown.Body)
		}
		invalid := uc03SaveDraft(s.Client, map[string]any{"projectResponseTargets": []any{map[string]any{"projectId": archive, "responseTargetMinutes": 0}}}).Status(t, 400)
		testkit.Match(t, invalid.Map(t), map[string]any{"error": "out_of_range", "field": "projectResponseTargets"})
	})

	t.Run("UC-03 E1: an invalid value is refused with the allowed range", func(t *testing.T) {
		_, s := uc03Setup(t)
		zero := uc03SaveDraft(s.Client, map[string]any{"responseTargetMinutes": 0}).Status(t, 400)
		testkit.Match(t, zero.Map(t), map[string]any{"error": "out_of_range", "field": "responseTargetMinutes"})
		if got := zero.String(t, "message"); got != "The response target must be more than 0 and at most 40 working hours." {
			t.Fatalf("message %q", got)
		}
		longBuffer := uc03SaveDraft(s.Client, map[string]any{"escalationBufferMinutes": 2401}).Status(t, 400)
		testkit.Match(t, longBuffer.Map(t), map[string]any{"error": "out_of_range", "field": "escalationBufferMinutes"})
		if got := longBuffer.String(t, "message"); got != "The escalation buffer must be at most one week: 40 working hours." {
			t.Fatalf("message %q", got)
		}
		capped := uc03SaveDraft(s.Client, map[string]any{"dailyReminderCap": 99}).Status(t, 400)
		if got := capped.String(t, "message"); got != "The reminder cap must be between 1 and 20." {
			t.Fatalf("message %q", got)
		}
		clock := uc03SaveDraft(s.Client, map[string]any{"digestTime": "25:00"}).Status(t, 400)
		testkit.Match(t, clock.Map(t), map[string]any{"error": "invalid_time", "field": "digestTime"})
		// Nothing of this was kept.
		if got := s.Get("/api/app/agreement").Status(t, 200).Get(t, "draft"); got != nil {
			t.Fatalf("draft %v", got)
		}
	})

	t.Run("UC-03 E2: rules that leave nobody eligible are not published, and Balto names the rule", func(t *testing.T) {
		_, s := uc03Setup(t)
		draft := uc03SaveDraft(s.Client, map[string]any{"openReviewLimit": 0}).Status(t, 200)
		if got := draft.Get(t, "preview.nobodyEligible"); got != "With at most 0 open reviews per person, nobody can be assigned." {
			t.Fatalf("nobodyEligible %v", got)
		}
		refused := uc03Publish(s.Client).Status(t, 409)
		testkit.Match(t, refused.Map(t), map[string]any{"error": "nobody_eligible", "field": "openReviewLimit", "message": "With at most 0 open reviews per person, nobody can be assigned."})
		if got := s.Get("/api/app/agreement").Status(t, 200).Get(t, "current"); got != nil {
			t.Fatalf("current %v", got)
		}
	})

	t.Run("UC-03: one team never reads or changes the agreement of another (constitution article 14)", func(t *testing.T) {
		h, s := uc03Setup(t)
		uc03SaveDraft(s.Client, map[string]any{"responseTargetMinutes": 180}).Status(t, 200)
		uc03Publish(s.Client).Status(t, 200)
		other := h.CreateTeam(testkit.TeamOpts{Name: "Ops", FirstName: "Eve", LastName: "Other"})
		seen := other.Get("/api/app/agreement").Status(t, 200).Map(t)
		if seen["current"] != nil {
			t.Fatalf("current %v", seen["current"])
		}
		testkit.Exactly(t, seen["values"], uc03Defaults())
		testkit.Exactly(t, other.Get("/api/app/agreement/history").Status(t, 200).Get(t, "versions"), []any{})
	})
}
