package usecases

// Port of legacy/backend-ts/test/use-cases/uc-04-24.test.ts: track an MR from the observations
// extensions send (UC-04), keep MRs up to date from the browser (UC-24) and the GitLab username
// the extension reports (UC-19 E4, step 6).

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"balto/internal/domain/core"
	"balto/internal/store"
	"balto/internal/testkit"
)

func uc04At(clock string) string { return "2026-11-23T" + clock + ":00.000Z" }

func uc04Events(h *testkit.Harness, field, value string) []map[string]any {
	return h.Docs(core.CRawEvents, store.F(field, store.Eq, value))
}

func uc04Outcomes(t *testing.T, res *testkit.Response) []string {
	t.Helper()
	out := []string{}
	for _, r := range res.Get(t, "results").([]any) {
		out = append(out, r.(map[string]any)["outcome"].(string))
	}
	return out
}

func uc04Equal(t *testing.T, got, want any) {
	t.Helper()
	if !reflect.DeepEqual(testkit.AsJSON(got), testkit.AsJSON(want)) {
		t.Fatalf("got %s\nwant %s", testkit.Pretty(got), testkit.Pretty(want))
	}
}

func uc04List(t *testing.T, res *testkit.Response, path string) []any {
	t.Helper()
	list, ok := res.Get(t, path).([]any)
	if !ok {
		t.Fatalf("%s is not a list: %s", path, res.Body)
	}
	return list
}

func TestUC04TrackAnMR(t *testing.T) {
	t.Run("UC-04: an observation is stored unchanged with its sender, and the MR appears with its holder", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		sent := h.Send(team.Token.Secret, []map[string]any{testkit.Observation(nil)}).Status(t, 200)
		if got := sent.String(t, "results.0.outcome"); got != "stored" {
			t.Fatalf("outcome %q", got)
		}
		id := sent.String(t, "results.0.mergeRequestId")

		events := uc04Events(h, "mergeRequestId", id)
		if len(events) == 0 {
			t.Fatal("no raw event")
		}
		event := events[0]
		uc04Equal(t, event["observation"], testkit.Observation(nil))
		testkit.Match(t, event, map[string]any{"source": "extension", "apiTokenId": team.Token.ID, "teamId": team.TeamID})

		home := team.Get("/api/app/home").Status(t, 200)
		if n := len(uc04List(t, home, "open")); n != 1 {
			t.Fatalf("%d open", n)
		}
		// Ready, checks green, no reviewer named: nobody holds it (the error state Phase 1 removes).
		testkit.Match(t, home.Get(t, "open.0"), map[string]any{"reference": "!7", "state": "needs_reviewer", "holder": map[string]any{"kind": "nobody"}, "jiraKey": "PAY-123", "projectName": "api"})
		if got := home.Get(t, "open.0.lastSeenBy"); got != "Teo Admin" {
			t.Fatalf("lastSeenBy %v", got)
		}
	})

	t.Run("UC-04: every MR carries when it was last seen, and is marked stale after 30 minutes", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		h.Send(team.Token.Secret, []map[string]any{testkit.Observation(nil)}).Status(t, 200)
		fresh := team.Get("/api/app/home").Status(t, 200)
		if got := fresh.Get(t, "open.0.stale"); got != false {
			t.Fatalf("stale %v", got)
		}
		if got := fresh.Get(t, "open.0.lastSeenAt"); got != h.NowISO() {
			t.Fatalf("lastSeenAt %v", got)
		}
		h.Advance(31)
		old := team.Get("/api/app/home").Status(t, 200)
		if got := old.Get(t, "open.0.stale"); got != true {
			t.Fatalf("stale %v", got)
		}
		if got := old.Get(t, "counts.stale"); got != float64(1) {
			t.Fatalf("counts.stale %v", got)
		}
	})

	t.Run(`UC-04 step 3: the same observation again stores nothing new and only moves "last seen"`, func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		first := h.Send(team.Token.Secret, []map[string]any{testkit.Observation(nil)}).Status(t, 200)
		id := first.String(t, "results.0.mergeRequestId")
		h.Advance(10)
		// Read another way, by another trigger: still the same observation.
		again := h.Send(team.Token.Secret, []map[string]any{testkit.Observation(map[string]any{"trigger": "background"})}).Status(t, 200)
		if got := again.String(t, "results.0.outcome"); got != "unchanged" {
			t.Fatalf("outcome %q", got)
		}
		if n := len(uc04Events(h, "mergeRequestId", id)); n != 1 {
			t.Fatalf("%d raw events", n)
		}
		card := team.Get("/api/app/merge-requests/"+id).Status(t, 200)
		if got := card.Get(t, "summary.lastSeenAt"); got != h.NowISO() {
			t.Fatalf("lastSeenAt %v", got)
		}
	})

	t.Run("UC-04 A1: a draft is tracked under drafts, held by its author", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		me := team.Get("/api/app/session").String(t, "member.id")
		team.Patch("/api/app/members/"+me, map[string]any{"gitlabUsername": "teo"}).Status(t, 200)
		h.Send(team.Token.Secret, []map[string]any{testkit.Observation(map[string]any{"draft": true})}).Status(t, 200)
		home := team.Get("/api/app/home").Status(t, 200)
		if n := len(uc04List(t, home, "open")); n != 0 {
			t.Fatalf("%d open", n)
		}
		testkit.Match(t, home.Get(t, "drafts.0"), map[string]any{"state": "draft", "holder": map[string]any{"kind": "author", "names": []any{"Teo Admin"}}})
	})

	t.Run("UC-04: the holder follows the review: reviewer, then author after changes are requested", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		ana := h.Join(team.Team, "Ana", "Member")
		ana.Patch("/api/app/members/"+ana.MemberID, map[string]any{"gitlabUsername": "ana"}).Status(t, 200)
		reviewer := map[string]any{"user": testkit.User("ana", "Ana Member"), "state": "unreviewed"}
		requested := map[string]any{"kind": "review_requested", "actor": testkit.User("teo"), "at": uc04At("08:50")}
		sent := h.Send(team.Token.Secret, []map[string]any{testkit.Observation(map[string]any{"reviewers": []any{reviewer}, "activity": []any{requested}})}).Status(t, 200)
		id := sent.String(t, "results.0.mergeRequestId")
		waiting := team.Get("/api/app/merge-requests/"+id).Status(t, 200)
		testkit.Match(t, waiting.Get(t, "summary"), map[string]any{"state": "waiting_for_review", "holder": map[string]any{"kind": "reviewers", "names": []any{"Ana Member"}, "memberIds": []any{ana.MemberID}}})

		h.Advance(30)
		h.Send(team.Token.Secret, []map[string]any{testkit.Observation(map[string]any{
			"reviewers":       []any{map[string]any{"user": testkit.User("ana", "Ana Member"), "state": "requested_changes"}},
			"activity":        []any{requested, map[string]any{"kind": "changes_requested", "actor": testkit.User("ana"), "at": uc04At("09:20")}},
			"gitlabUpdatedAt": uc04At("09:20"),
		})}).Status(t, 200)
		back := team.Get("/api/app/merge-requests/"+id).Status(t, 200)
		if got := back.Get(t, "summary.state"); got != "with_author" {
			t.Fatalf("state %v", got)
		}
		states := []string{}
		for _, i := range uc04List(t, back, "timeline") {
			states = append(states, i.(map[string]any)["state"].(string))
		}
		uc04Equal(t, states, []string{"waiting_for_review", "with_author"})
		// GitLab's time decides where the step lands, not the time the observation arrived (step 4).
		if got := back.Get(t, "timeline.1.startedAt"); got != uc04At("09:20") {
			t.Fatalf("startedAt %v", got)
		}
	})

	t.Run("UC-04 A2: an MR opened by a service account belongs to its assignee and is tagged agent-authored", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		ana := h.Join(team.Team, "Ana", "Member")
		ana.Patch("/api/app/members/"+ana.MemberID, map[string]any{"gitlabUsername": "ana"}).Status(t, 200)
		h.Send(team.Token.Secret, []map[string]any{testkit.Observation(map[string]any{"draft": true, "author": testkit.Bot("agent-bot", "Agent"), "assignees": []any{testkit.User("ana", "Ana Member")}})}).Status(t, 200)
		home := team.Get("/api/app/home").Status(t, 200)
		testkit.Match(t, home.Get(t, "drafts.0"), map[string]any{"agentAuthored": true, "authorName": "Ana Member", "holder": map[string]any{"kind": "author", "memberIds": []any{ana.MemberID}}})
	})

	t.Run("UC-04 A3: an MR by an author outside the team is tracked and listed for the admin", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		h.Send(team.Token.Secret, []map[string]any{testkit.Observation(map[string]any{"author": testkit.User("guest", "Guest Dev")})}).Status(t, 200)
		attention := team.Get("/api/app/attention").Status(t, 200)
		refs := []string{}
		for _, mr := range uc04List(t, attention, "authorsOutsideTeam") {
			refs = append(refs, mr.(map[string]any)["reference"].(string))
		}
		uc04Equal(t, refs, []string{"!7"})
	})

	t.Run("UC-04 A4: a change seen late lands at the time GitLab recorded", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		h.SetNow("2026-11-24T08:00:00.000Z") // seen the next morning
		sent := h.Send(team.Token.Secret, []map[string]any{testkit.Observation(map[string]any{
			"state":                  "merged",
			"gitlabUpdatedAt":        uc04At("16:30"),
			"reviewers":              []any{map[string]any{"user": testkit.User("ana"), "state": "approved"}},
			"approvedBy":             []any{testkit.User("ana")},
			"approvalsStillRequired": 0,
			"activity": []any{
				map[string]any{"kind": "review_requested", "actor": testkit.User("teo"), "at": uc04At("10:00")},
				map[string]any{"kind": "approved", "actor": testkit.User("ana"), "at": uc04At("15:00")},
				map[string]any{"kind": "merged", "actor": testkit.User("teo"), "at": uc04At("16:30")},
			},
		})}).Status(t, 200)
		card := team.Get("/api/app/merge-requests/"+sent.String(t, "results.0.mergeRequestId")).Status(t, 200)
		startedAt := func(state string) any {
			for _, i := range uc04List(t, card, "timeline") {
				if i.(map[string]any)["state"] == state {
					return i.(map[string]any)["startedAt"]
				}
			}
			return nil
		}
		if got := startedAt("ready_to_merge"); got != uc04At("15:00") {
			t.Fatalf("ready_to_merge %v", got)
		}
		if got := startedAt("merged"); got != uc04At("16:30") {
			t.Fatalf("merged %v", got)
		}
	})

	t.Run("UC-04 E1: a request without a valid token is refused", func(t *testing.T) {
		h := testkit.New(t)
		h.Anonymous().Post("/api/v1/observations", map[string]any{"observations": []any{testkit.Observation(nil)}}).Status(t, 401)
	})

	t.Run("UC-04 E2, E4: an observation older than the stored one is kept but does not change the state", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		sent := h.Send(team.Token.Secret, []map[string]any{testkit.Observation(map[string]any{"state": "merged", "gitlabUpdatedAt": uc04At("08:58"), "activity": []any{map[string]any{"kind": "merged", "actor": testkit.User("teo"), "at": uc04At("08:58")}}})}).Status(t, 200)
		id := sent.String(t, "results.0.mergeRequestId")
		h.Advance(5)
		h.Send(team.Token.Secret, []map[string]any{testkit.Observation(map[string]any{"gitlabUpdatedAt": uc04At("08:40")})}).Status(t, 200) // an older view arrives late
		if n := len(uc04Events(h, "mergeRequestId", id)); n != 2 {
			t.Fatalf("%d raw events", n)
		}
		card := team.Get("/api/app/merge-requests/"+id).Status(t, 200)
		if got := card.Get(t, "summary.state"); got != "merged" {
			t.Fatalf("state %v", got)
		}
	})

	t.Run(`UC-04 E5: an agent-authored MR with no assignee has no holder and is listed under "Needs owner"`, func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		h.Send(team.Token.Secret, []map[string]any{testkit.Observation(map[string]any{"draft": true, "author": testkit.Bot("agent-bot", "Agent"), "assignees": []any{}})}).Status(t, 200)
		attention := team.Get("/api/app/attention").Status(t, 200)
		if n := len(uc04List(t, attention, "needsOwner")); n != 1 {
			t.Fatalf("%d need an owner", n)
		}
		if got := attention.Get(t, "needsOwner.0.holder.kind"); got != "nobody" {
			t.Fatalf("holder %v", got)
		}
	})

	t.Run("UC-04 E6: another GitLab address, an untracked project and an archived project are refused with the reason", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		refused := h.Send(team.Token.Secret, []map[string]any{
			testkit.Observation(map[string]any{"gitlabUrl": "https://gitlab.elsewhere.org", "webUrl": "https://gitlab.elsewhere.org/payments/api/-/merge_requests/7"}),
			testkit.Observation(map[string]any{"webUrl": "https://gitlab.elsewhere.org/payments/api/-/merge_requests/7"}),
			testkit.Observation(map[string]any{"projectPath": "payments/untracked", "webUrl": testkit.GitLab + "/payments/untracked/-/merge_requests/7"}),
		}).Status(t, 200)
		uc04Equal(t, uc04Outcomes(t, refused), []string{"refused", "refused", "refused"})
		if got := refused.Get(t, "results.2.reason"); got != "This project is not tracked, or is archived." {
			t.Fatalf("reason %v", got)
		}
		if n := len(uc04Events(h, "teamId", team.TeamID)); n != 0 {
			t.Fatalf("%d raw events", n)
		}

		team.Patch("/api/app/projects/"+team.ProjectID, map[string]any{"archived": true}).Status(t, 200) // UC-21 A2
		archived := h.Send(team.Token.Secret, []map[string]any{testkit.Observation(nil)}).Status(t, 200)
		if got := archived.String(t, "results.0.outcome"); got != "refused" {
			t.Fatalf("outcome %q", got)
		}
	})

	t.Run("UC-04 E6: an unknown field is refused, so no description, comment or diff can come along", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		for _, field := range []string{"description", "diff", "comments"} {
			o := testkit.Observation(map[string]any{field: "text that must not be stored"})
			refused := h.WithToken(team.Token.Secret).Post("/api/v1/observations", map[string]any{"observations": []any{o}}).Status(t, 400)
			testkit.Match(t, refused.Map(t), map[string]any{"error": "unknown_field", "field": "observations.0." + field})
		}
		if n := len(uc04Events(h, "teamId", team.TeamID)); n != 0 {
			t.Fatalf("%d raw events", n)
		}
	})

	t.Run("UC-04: an observation with a missing field is refused", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		incomplete := testkit.Observation(nil)
		delete(incomplete, "title")
		h.WithToken(team.Token.Secret).Post("/api/v1/observations", map[string]any{"observations": []any{incomplete}}).Status(t, 400)
	})

	t.Run("UC-04: a team's MR is not found by a member of another team, like an unknown one", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		sent := h.Send(team.Token.Secret, []map[string]any{testkit.Observation(nil)}).Status(t, 200)
		other := h.CreateTeam(testkit.TeamOpts{Name: "Other", FirstName: "Eve", LastName: "Other"})
		theirs := other.Get("/api/app/merge-requests/"+sent.String(t, "results.0.mergeRequestId")).Status(t, 404)
		unknown := other.Get("/api/app/merge-requests/nope").Status(t, 404)
		uc04Equal(t, theirs.Map(t), unknown.Map(t))
		if n := len(uc04List(t, other.Get("/api/app/home").Status(t, 200), "open")); n != 0 {
			t.Fatalf("%d open", n)
		}
	})

	t.Run("UC-04 step 6: open screens learn of a change through the version they poll", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		before := team.Get("/api/app/changes").Status(t, 200)
		version := uc04Version(t, before)
		same := team.Get("/api/app/changes?since="+version).Status(t, 200)
		if got := same.Get(t, "changed"); got != false {
			t.Fatalf("changed %v", got)
		}
		h.Send(team.Token.Secret, []map[string]any{testkit.Observation(nil)}).Status(t, 200)
		after := team.Get("/api/app/changes?since="+version).Status(t, 200)
		if got := after.Get(t, "changed"); got != true {
			t.Fatalf("changed %v", got)
		}
		h.Anonymous().Get("/api/app/changes").Status(t, 401)
	})
}

// uc04Version is the version of a /changes answer as the screens put it in the query.
func uc04Version(t *testing.T, res *testkit.Response) string {
	t.Helper()
	var body struct {
		Version json.RawMessage `json:"version"`
	}
	res.JSON(t, &body)
	var s string
	if json.Unmarshal(body.Version, &s) == nil {
		return s
	}
	return string(body.Version)
}

func TestUC24KeepMRsUpToDate(t *testing.T) {
	webURL := func(iid string) string { return testkit.GitLab + "/payments/api/-/merge_requests/" + iid }

	t.Run(`UC-24 A8: an MR that looks as last sent goes as "still the same" and moves only "last seen"`, func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		first := h.Send(team.Token.Secret, []map[string]any{testkit.Observation(nil)}).Status(t, 200)
		id := first.String(t, "results.0.mergeRequestId")
		h.Advance(10)
		same := map[string]any{"gitlabUrl": testkit.GitLab, "projectPath": "payments/api", "iid": 7, "webUrl": testkit.Observation(nil)["webUrl"], "fingerprint": testkit.Fingerprint(testkit.Observation(nil)), "trigger": "background"}
		again := h.Send(team.Token.Secret, []map[string]any{}, map[string]any{"stillTheSame": []any{same}}).Status(t, 200)
		uc04Equal(t, again.Get(t, "results"), []any{map[string]any{"webUrl": same["webUrl"], "outcome": "unchanged", "mergeRequestId": id}})
		if n := len(uc04Events(h, "mergeRequestId", id)); n != 1 {
			t.Fatalf("%d raw events", n)
		}
		card := team.Get("/api/app/merge-requests/"+id).Status(t, 200)
		if got := card.Get(t, "summary.lastSeenAt"); got != h.NowISO() {
			t.Fatalf("lastSeenAt %v", got)
		}
	})

	t.Run(`UC-24 A8: a "still the same" Balto does not hold is answered "send in full" and changes nothing`, func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		h.Send(team.Token.Secret, []map[string]any{testkit.Observation(nil)}).Status(t, 200)
		before := h.Docs(core.CMergeRequests)[0]
		h.Advance(10)
		unknown := map[string]any{"gitlabUrl": testkit.GitLab, "projectPath": "payments/api", "iid": 7, "webUrl": testkit.Observation(nil)["webUrl"], "fingerprint": strings.Repeat("0", 32), "trigger": "background"}
		other := map[string]any{}
		for k, v := range unknown {
			other[k] = v
		}
		other["iid"] = 8
		other["webUrl"] = webURL("8")
		answer := h.Send(team.Token.Secret, []map[string]any{}, map[string]any{"stillTheSame": []any{unknown, other}}).Status(t, 200)
		uc04Equal(t, uc04Outcomes(t, answer), []string{"send_in_full", "send_in_full"})
		if got := h.Docs(core.CMergeRequests)[0]["lastSeenAt"]; got != before["lastSeenAt"] {
			t.Fatalf("lastSeenAt %v, was %v", got, before["lastSeenAt"])
		}
	})

	t.Run(`UC-24 A8, E5: "still the same" passes the same scope check as an observation`, func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		elsewhere := map[string]any{"gitlabUrl": "https://gitlab.other.com", "projectPath": "payments/api", "iid": 7, "webUrl": "https://gitlab.other.com/payments/api/-/merge_requests/7", "fingerprint": strings.Repeat("0", 32), "trigger": "background"}
		untracked := map[string]any{}
		for k, v := range elsewhere {
			untracked[k] = v
		}
		untracked["gitlabUrl"] = testkit.GitLab
		untracked["projectPath"] = "payments/web"
		untracked["webUrl"] = testkit.GitLab + "/payments/web/-/merge_requests/7"
		answer := h.Send(team.Token.Secret, []map[string]any{}, map[string]any{"stillTheSame": []any{elsewhere, untracked}}).Status(t, 200)
		uc04Equal(t, uc04Outcomes(t, answer), []string{"refused", "refused"})
	})

	t.Run(`UC-24 A8: a complete snapshot counts MRs sent as "still the same" as seen`, func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		snapshot := map[string]any{"complete": true, "projectPath": "payments/api"}
		h.Send(team.Token.Secret, []map[string]any{testkit.Observation(map[string]any{"iid": 1}), testkit.Observation(map[string]any{"iid": 2})}, snapshot).Status(t, 200)
		h.Advance(10)
		two := testkit.Observation(map[string]any{"iid": 2})
		same := map[string]any{"gitlabUrl": testkit.GitLab, "projectPath": "payments/api", "iid": 2, "webUrl": two["webUrl"], "fingerprint": testkit.Fingerprint(two), "trigger": "overview"}
		next := h.Send(team.Token.Secret, []map[string]any{testkit.Observation(map[string]any{"iid": 1})}, snapshot, map[string]any{"stillTheSame": []any{same}}).Status(t, 200)
		uc04Equal(t, next.Get(t, "freshLooks"), []any{})
	})

	t.Run("UC-24 A8: the fingerprint is the one the extension computes (shared vector)", func(t *testing.T) {
		raw, err := os.ReadFile(filepath.Join("..", "..", "api", "fixtures", "fingerprint-vector.json"))
		if err != nil {
			t.Fatal(err)
		}
		var vector struct {
			Observation map[string]any `json:"observation"`
			Fingerprint string         `json:"fingerprint"`
		}
		if err := json.Unmarshal(raw, &vector); err != nil {
			t.Fatal(err)
		}
		if got := testkit.Fingerprint(vector.Observation); got != vector.Fingerprint {
			t.Fatalf("fingerprint %s, want %s", got, vector.Fingerprint)
		}
	})

	t.Run(`UC-24 A8: an unknown field in "still the same" is refused, like in an observation`, func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		same := map[string]any{"gitlabUrl": testkit.GitLab, "projectPath": "payments/api", "iid": 7, "webUrl": testkit.Observation(nil)["webUrl"], "fingerprint": strings.Repeat("0", 32), "trigger": "background", "description": "text"}
		h.Send(team.Token.Secret, []map[string]any{}, map[string]any{"stillTheSame": []any{same}}).Status(t, 400)
	})

	t.Run("UC-24: a complete snapshot creates the MRs and asks for a look at open MRs it did not contain", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		snapshot := map[string]any{"complete": true, "projectPath": "payments/api"}
		h.Send(team.Token.Secret, []map[string]any{testkit.Observation(map[string]any{"iid": 1}), testkit.Observation(map[string]any{"iid": 2})}, snapshot).Status(t, 200)
		h.Advance(10)
		next := h.Send(team.Token.Secret, []map[string]any{testkit.Observation(map[string]any{"iid": 1})}, snapshot).Status(t, 200)
		uc04Equal(t, next.Get(t, "freshLooks"), []any{map[string]any{"webUrl": webURL("2"), "projectPath": "payments/api", "iid": 2, "reason": "missing_from_snapshot"}})
	})

	t.Run("UC-24 A4: extensions fetch the fresh looks wanted; a new observation answers one", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		snapshot := map[string]any{"complete": true, "projectPath": "payments/api"}
		h.Send(team.Token.Secret, []map[string]any{testkit.Observation(map[string]any{"iid": 1}), testkit.Observation(map[string]any{"iid": 2})}, snapshot).Status(t, 200)
		h.Send(team.Token.Secret, []map[string]any{testkit.Observation(map[string]any{"iid": 1})}, snapshot).Status(t, 200)
		wanted := h.WithToken(team.Token.Secret).Get("/api/v1/fresh-looks").Status(t, 200)
		iids := []float64{}
		for _, l := range uc04List(t, wanted, "freshLooks") {
			iids = append(iids, l.(map[string]any)["iid"].(float64))
		}
		uc04Equal(t, iids, []float64{2})
		h.Send(team.Token.Secret, []map[string]any{testkit.Observation(map[string]any{"iid": 2, "state": "merged", "gitlabUpdatedAt": uc04At("09:01"), "trigger": "fresh_look"})}).Status(t, 200)
		after := h.WithToken(team.Token.Secret).Get("/api/v1/fresh-looks").Status(t, 200)
		uc04Equal(t, after.Get(t, "freshLooks"), []any{})
	})

	t.Run("UC-24 A4: fresh looks of another team's projects are not handed out", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		snapshot := map[string]any{"complete": true, "projectPath": "payments/api"}
		h.Send(team.Token.Secret, []map[string]any{testkit.Observation(map[string]any{"iid": 1}), testkit.Observation(map[string]any{"iid": 2})}, snapshot).Status(t, 200)
		h.Send(team.Token.Secret, []map[string]any{testkit.Observation(map[string]any{"iid": 1})}, snapshot).Status(t, 200)
		other := h.CreateTeam(testkit.TeamOpts{Name: "Other", FirstName: "Eve", LastName: "Other"})
		token := h.Token(other.Client)
		wanted := h.WithToken(token.Secret).Get("/api/v1/fresh-looks").Status(t, 200)
		uc04Equal(t, wanted.Get(t, "freshLooks"), []any{})
	})

	t.Run(`UC-24 E2: "reader out of date" is recorded once per GitLab version and shown under Attention`, func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		report := map[string]any{"gitlabVersion": "19.0", "readerVersion": "1.0.0", "detail": "reviewers"}
		h.WithToken(team.Token.Secret).Post("/api/v1/reader-reports", report).Status(t, 200)
		h.WithToken(team.Token.Secret).Post("/api/v1/reader-reports", report).Status(t, 200)
		attention := team.Get("/api/app/attention").Status(t, 200)
		if n := len(uc04List(t, attention, "readerReports")); n != 1 {
			t.Fatalf("%d reader reports", n)
		}
		testkit.Match(t, attention.Get(t, "readerReports.0"), map[string]any{"gitlabVersion": "19.0", "detail": "reviewers"})
	})

	t.Run("UC-24 E8: the same change reported by two extensions is stored once", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		ana := h.Join(team.Team, "Ana", "Member")
		hers := h.Token(ana.Client)
		first := h.Send(team.Token.Secret, []map[string]any{testkit.Observation(nil)}).Status(t, 200)
		second := h.Send(hers.Secret, []map[string]any{testkit.Observation(nil)}).Status(t, 200)
		if got := second.String(t, "results.0.outcome"); got != "unchanged" {
			t.Fatalf("outcome %q", got)
		}
		if n := len(uc04Events(h, "mergeRequestId", first.String(t, "results.0.mergeRequestId"))); n != 1 {
			t.Fatalf("%d raw events", n)
		}
	})

	t.Run("UC-19 E4: when a GitLab username becomes known, MRs seen earlier get their author and reviewer", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		sent := h.Send(team.Token.Secret, []map[string]any{testkit.Observation(map[string]any{"draft": true})}).Status(t, 200)
		id := sent.String(t, "results.0.mergeRequestId")
		if got := team.Get("/api/app/merge-requests/"+id).Status(t, 200).Get(t, "authorOutsideTeam"); got != true {
			t.Fatalf("authorOutsideTeam %v", got)
		}
		me := team.Get("/api/app/session").String(t, "member.id")
		team.Patch("/api/app/members/"+me, map[string]any{"gitlabUsername": "teo"}).Status(t, 200)
		after := team.Get("/api/app/merge-requests/"+id).Status(t, 200)
		if got := after.Get(t, "authorOutsideTeam"); got != false {
			t.Fatalf("authorOutsideTeam %v", got)
		}
		uc04Equal(t, after.Get(t, "summary.holder.memberIds"), []any{me})
	})

	t.Run("UC-19 step 6: the username the extension reports applies to the MRs of the same report", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		sent := h.Send(team.Token.Secret, []map[string]any{testkit.Observation(map[string]any{"draft": true})}, map[string]any{"gitlabUser": testkit.User("teo", "Teo Admin")}).Status(t, 200)
		card := team.Get("/api/app/merge-requests/"+sent.String(t, "results.0.mergeRequestId")).Status(t, 200)
		if got := card.Get(t, "authorOutsideTeam"); got != false {
			t.Fatalf("authorOutsideTeam %v", got)
		}
	})

	t.Run("UC-19 step 6: the extension tells Balto the member's GitLab username, and that it is connected", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		h.Send(team.Token.Secret, []map[string]any{testkit.Observation(nil)}, map[string]any{"gitlabUser": testkit.User("teo", "Teo Admin")}).Status(t, 200)
		members := team.Get("/api/app/members").Status(t, 200)
		testkit.Match(t, members.Get(t, "members.0"), map[string]any{"gitlabUsername": "teo", "extensionConnected": true, "problems": []any{}})
	})
}
