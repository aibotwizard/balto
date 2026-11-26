package usecases

// Port of legacy/backend-ts/test/use-cases/uc-13.test.ts: review team health, the baseline.

import (
	"reflect"
	"regexp"
	"sort"
	"testing"
	"time"

	"balto/internal/app"
	"balto/internal/domain/core"
	"balto/internal/platform"
	"balto/internal/testkit"
)

// uc13Merged is a merged MR: review requested, approved after reviewHours working hours, merged
// soon after.
func uc13Merged(iid int, day string, reviewHours float64, extra map[string]any) map[string]any {
	requested := platform.MustISO(day + "T09:00:00.000Z")
	approved := requested.Add(time.Duration(reviewHours * float64(time.Hour)))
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
			map[string]any{"kind": "review_requested", "actor": testkit.User("teo"), "at": platform.ISO(requested)},
			map[string]any{"kind": "commented", "actor": testkit.User("ana"), "at": platform.ISO(approved.Add(-time.Minute))},
			map[string]any{"kind": "approved", "actor": testkit.User("ana"), "at": platform.ISO(approved)},
			map[string]any{"kind": "merged", "actor": testkit.User("teo"), "at": platform.ISO(mergedAt)},
		},
	}
	for k, v := range extra {
		o[k] = v
	}
	return testkit.Observation(o)
}

func uc13TeamWithHistory(t *testing.T, count int) (*testkit.Harness, *testkit.TeamWithProject) {
	h := testkit.New(t)
	team := h.TeamWithProject()
	ana := h.Join(team.Team, "Ana", "Member")
	ana.Patch("/api/app/members/"+ana.MemberID, map[string]any{"gitlabUsername": "ana"}).Status(t, 200)
	// Mondays to Fridays of the two weeks before "now" (Monday 23 November 2026).
	days := []string{"2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13", "2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20"}
	observations := []map[string]any{}
	for i := 0; i < count; i++ {
		observations = append(observations, uc13Merged(i+1, days[i%len(days)], float64(1+i%5), nil))
	}
	h.Send(team.Token.Secret, observations).Status(t, 200)
	return h, team
}

func uc13Baseline(t *testing.T, c *testkit.Client, query string) map[string]any {
	t.Helper()
	return c.Get("/api/app/insights/baseline"+query).Status(t, 200).Map(t)
}

func uc13Weeks(baseline map[string]any) []map[string]any {
	out := []map[string]any{}
	for _, w := range baseline["weeks"].([]any) {
		out = append(out, w.(map[string]any))
	}
	return out
}

func uc13Partial(baseline map[string]any) []any {
	out := []any{}
	for _, w := range uc13Weeks(baseline) {
		out = append(out, w["partial"])
	}
	return out
}

func uc13Equal(t *testing.T, got, want any) {
	t.Helper()
	if !reflect.DeepEqual(testkit.AsJSON(got), testkit.AsJSON(want)) {
		t.Fatalf("got %s\nwant %s", testkit.Pretty(got), testkit.Pretty(want))
	}
}

func TestUC13Baseline(t *testing.T) {
	t.Run("UC-13: percentiles use the nearest rank", func(t *testing.T) {
		if got := core.Percentile([]int{}, 75); got != nil {
			t.Fatalf("empty: %v", *got)
		}
		for _, c := range []struct {
			values []int
			p      float64
			want   int
		}{{[]int{10}, 90, 10}, {[]int{1, 2, 3, 4}, 75, 3}, {[]int{5, 1, 4, 2, 3, 6, 7, 8, 9, 10}, 90, 9}} {
			got := core.Percentile(c.values, c.p)
			if got == nil || *got != c.want {
				t.Fatalf("percentile %v of %v: %v, want %d", c.p, c.values, got, c.want)
			}
		}
	})

	t.Run("UC-13: a week starts on Monday", func(t *testing.T) {
		if got := app.WeekStart("2026-11-22T23:00:00.000Z"); got != "2026-11-16" { // a Sunday
			t.Fatalf("Sunday: %s", got)
		}
		if got := app.WeekStart("2026-11-23T00:00:00.000Z"); got != "2026-11-23" {
			t.Fatalf("Monday: %s", got)
		}
	})

	t.Run("UC-13: per week, first-response time and time in review at the 75th and 90th percentile, in working minutes", func(t *testing.T) {
		_, team := uc13TeamWithHistory(t, 20)
		baseline := uc13Baseline(t, team.Client, "")
		if baseline["mrCount"] != float64(20) {
			t.Fatalf("mrCount %v", baseline["mrCount"])
		}
		if baseline["enoughData"] != true {
			t.Fatalf("enoughData %v", baseline["enoughData"])
		}
		starts := []any{}
		for _, w := range uc13Weeks(baseline) {
			starts = append(starts, w["weekStart"])
		}
		uc13Equal(t, starts, []string{"2026-11-09", "2026-11-16"})
		week := uc13Weeks(baseline)[0]
		if week["mrCount"] != float64(10) {
			t.Fatalf("week mrCount %v", week["mrCount"])
		}
		// Reviews took 1 to 5 working hours, two of each per week.
		testkit.Match(t, week["speed"], map[string]any{"firstResponseP75": 240, "firstResponseP90": 300, "timeInReviewP75": 240, "timeInReviewP90": 300, "shareOver24h": 0})
		if got := testkit.Dig(baseline, "whereTimeWent.reviewer"); got != float64(20*3*60) {
			t.Fatalf("whereTimeWent.reviewer %v", got)
		}
	})

	t.Run("UC-13: every speed number comes with its health checks (constitution article 6)", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		rushed := uc13Merged(1, "2026-11-17", 0, map[string]any{"changedLines": 800})
		activity := []any{}
		for _, a := range rushed["activity"].([]any) {
			if a.(map[string]any)["kind"] != "commented" {
				activity = append(activity, a) // approved at once, without a comment
			}
		}
		rushed["activity"] = activity
		h.Send(team.Token.Secret, []map[string]any{rushed, uc13Merged(2, "2026-11-17", 2, nil)}).Status(t, 200)
		baseline := uc13Baseline(t, team.Client, "")
		uc13Equal(t, uc13Weeks(baseline)[0]["health"], map[string]any{"approvalsWithoutComments": 1, "approvalsWithinAMinute": 1})
		for _, week := range uc13Weeks(baseline) {
			if week["health"] == nil {
				t.Fatalf("week without health: %v", week)
			}
		}
	})

	t.Run("UC-13 E1: with fewer than 20 MRs, counts and the MRs are returned instead of percentiles", func(t *testing.T) {
		_, team := uc13TeamWithHistory(t, 19)
		baseline := uc13Baseline(t, team.Client, "")
		if baseline["enoughData"] != false {
			t.Fatalf("enoughData %v", baseline["enoughData"])
		}
		for _, w := range uc13Weeks(baseline) {
			speed, present := w["speed"]
			if !present || speed != nil || !(w["mrCount"].(float64) > 0) {
				t.Fatalf("week %v", w)
			}
		}
		if len(baseline["slowest"].([]any)) == 0 {
			t.Fatal("no slowest MRs")
		}
	})

	t.Run("UC-13 step 2: the slowest MRs come first", func(t *testing.T) {
		_, team := uc13TeamWithHistory(t, 20)
		baseline := uc13Baseline(t, team.Client, "")
		minutes := []float64{}
		for _, mr := range baseline["slowest"].([]any) {
			minutes = append(minutes, mr.(map[string]any)["timeInReviewMinutes"].(float64))
		}
		if len(minutes) == 0 || minutes[0] != 300 {
			t.Fatalf("slowest %v", minutes)
		}
		sorted := append([]float64{}, minutes...)
		sort.Sort(sort.Reverse(sort.Float64Slice(sorted)))
		if !reflect.DeepEqual(sorted, minutes) {
			t.Fatalf("not slowest first: %v", minutes)
		}
		if len(minutes) != 10 {
			t.Fatalf("%d slowest", len(minutes))
		}
	})

	t.Run("UC-13 A2: the numbers can be split by agent-authored and human-authored", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		h.Send(team.Token.Secret, []map[string]any{uc13Merged(1, "2026-11-17", 1, nil), uc13Merged(2, "2026-11-17", 2, map[string]any{"author": testkit.Bot("agent-bot", "Agent"), "assignees": []any{testkit.User("teo", "Teo Admin")}})}).Status(t, 200)
		for query, want := range map[string]float64{"?authored=agent": 1, "?authored=human": 1, "": 2} {
			if got := uc13Baseline(t, team.Client, query)["mrCount"]; got != want {
				t.Fatalf("%q: mrCount %v, want %v", query, got, want)
			}
		}
	})

	t.Run("UC-13 A8: every number can be filtered to one project", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		web := team.Post("/api/app/projects", map[string]any{"gitlabPath": "payments/web"}).Status(t, 200)
		h.Send(team.Token.Secret, []map[string]any{uc13Merged(1, "2026-11-17", 1, nil), uc13Merged(2, "2026-11-17", 2, map[string]any{"projectPath": "payments/web", "webUrl": "https://gitlab.company.com/payments/web/-/merge_requests/2"})}).Status(t, 200)
		filtered := uc13Baseline(t, team.Client, "?projects="+web.String(t, "id"))
		if filtered["mrCount"] != float64(1) {
			t.Fatalf("mrCount %v", filtered["mrCount"])
		}
		if got := testkit.Dig(filtered, "slowest.0.projectName"); got != "web" {
			t.Fatalf("projectName %v", got)
		}
	})

	t.Run("UC-13 E3: the running week is marked partial", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		h.SetNow("2026-11-25T12:00:00.000Z")
		h.Send(team.Token.Secret, []map[string]any{uc13Merged(1, "2026-11-17", 1, nil), uc13Merged(2, "2026-11-24", 1, nil)}).Status(t, 200)
		uc13Equal(t, uc13Partial(uc13Baseline(t, team.Client, "")), []bool{false, true})
	})

	t.Run("UC-01 E7, UC-13 E3: while a history import runs the baseline is partial, with how far it has come", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		h.SetNow("2026-11-25T12:00:00.000Z")
		h.Send(team.Token.Secret, []map[string]any{uc13Merged(1, "2026-11-17", 1, nil)}, map[string]any{"historyImport": map[string]any{"projectPath": "payments/api", "read": 60, "total": 100, "done": false}}).Status(t, 200)
		running := uc13Baseline(t, team.Client, "")
		uc13Equal(t, running["historyImport"], map[string]any{"percent": 60, "done": false})
		uc13Equal(t, uc13Partial(running), []bool{true})

		// Interrupted and continued later: the progress picks up where it stopped, and completes.
		h.Send(team.Token.Secret, []map[string]any{uc13Merged(2, "2026-11-18", 1, nil)}, map[string]any{"historyImport": map[string]any{"projectPath": "payments/api", "read": 100, "total": 100, "done": true}}).Status(t, 200)
		done := uc13Baseline(t, team.Client, "")
		uc13Equal(t, done["historyImport"], map[string]any{"percent": 100, "done": true})
		uc13Equal(t, uc13Partial(done), []bool{false})
	})

	t.Run("UC-01 E7: without an import the baseline names none, and progress for an untracked project is ignored", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		h.Send(team.Token.Secret, []map[string]any{uc13Merged(1, "2026-11-17", 1, nil)}, map[string]any{"historyImport": map[string]any{"projectPath": "other/project", "read": 1, "total": 2, "done": false}}).Status(t, 200)
		baseline := uc13Baseline(t, team.Client, "")
		if v, present := baseline["historyImport"]; !present || v != nil {
			t.Fatalf("historyImport %v", v)
		}
	})

	t.Run("UC-01 E7: the import percentage needs every total, and never shows 100 before it is done", func(t *testing.T) {
		total := func(n int) *int { return &n }
		if got := app.ImportStateOf([]core.HistoryImport{}); got != nil {
			t.Fatalf("no imports: %v", got)
		}
		uc13Equal(t, app.ImportStateOf([]core.HistoryImport{{Read: 5, Total: nil, Done: false}}), map[string]any{"percent": nil, "done": false})
		uc13Equal(t, app.ImportStateOf([]core.HistoryImport{{Read: 100, Total: total(100), Done: false}}), map[string]any{"percent": 99, "done": false})
		uc13Equal(t, app.ImportStateOf([]core.HistoryImport{{Read: 10, Total: total(40), Done: false}, {Read: 30, Total: total(30), Done: true}}), map[string]any{"percent": 57, "done": false})
	})

	t.Run("UC-13: the baseline holds team numbers only: no person's name or speed", func(t *testing.T) {
		_, team := uc13TeamWithHistory(t, 20)
		text := string(team.Get("/api/app/insights/baseline").Status(t, 200).Body)
		if regexp.MustCompile(`Ana|Teo|memberId|reviewer"\s*:\s*"`).MatchString(text) {
			t.Fatalf("baseline names a person: %s", text)
		}
	})

	t.Run("UC-13: another team's MRs are not counted", func(t *testing.T) {
		h, _ := uc13TeamWithHistory(t, 20)
		other := h.CreateTeam(testkit.TeamOpts{Name: "Other", FirstName: "Eve", LastName: "Other"})
		if got := uc13Baseline(t, other.Client, "")["mrCount"]; got != float64(0) {
			t.Fatalf("mrCount %v", got)
		}
	})
}
