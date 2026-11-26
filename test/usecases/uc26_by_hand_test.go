package usecases

// Port of legacy/backend-ts/test/use-cases/uc-26.test.ts: add an MR by its link and record its
// steps by hand, without an extension.

import (
	"reflect"
	"slices"
	"testing"

	"balto/internal/domain/core"
	"balto/internal/store"
	"balto/internal/testkit"
)

const uc26MR = testkit.GitLab + "/payments/api/-/merge_requests/12"

// uc26Team is a team with one tracked project, its admin Teo, and a second member Ana. No
// extension anywhere.
func uc26Team(t *testing.T) (*testkit.Harness, *testkit.TeamWithProject, *testkit.Member, string) {
	h := testkit.New(t)
	team := h.TeamWithProject()
	ana := h.Join(team.Team, "Ana", "Member")
	teoID := team.Get("/api/app/session").String(t, "member.id")
	return h, team, ana, teoID
}

func uc26Add(t *testing.T, c *testkit.Client, body map[string]any) string {
	t.Helper()
	return c.Post("/api/app/merge-requests", body).Status(t, 200).String(t, "mergeRequest.summary.id")
}

func uc26Events(h *testkit.Harness, id string) []map[string]any {
	return h.Docs(core.CRawEvents, store.F("mergeRequestId", store.Eq, id))
}

func TestUC26ByHand(t *testing.T) {
	t.Run("UC-26: an MR added by its link is stored as an observation by the member and shown like any MR", func(t *testing.T) {
		h, team, _, _ := uc26Team(t)
		added := team.Post("/api/app/merge-requests", map[string]any{"url": uc26MR, "title": "Retry failed payouts", "jiraKey": "pay-123"}).Status(t, 200)
		if got := added.Get(t, "created"); got != true {
			t.Fatalf("created %v", got)
		}
		mr := added.Get(t, "mergeRequest.summary").(map[string]any)
		testkit.Match(t, mr, map[string]any{"reference": "!12", "title": "Retry failed payouts", "jiraKey": "PAY-123", "state": "needs_reviewer", "enteredByHand": "Teo Admin", "lastSeenBy": "Teo Admin", "stale": false})
		if mr["webUrl"] != uc26MR {
			t.Fatalf("webUrl %v", mr["webUrl"])
		}

		// Stored unchanged and attributed to the member, without a token (constitution article 11).
		events := uc26Events(h, mr["id"].(string))
		if len(events) == 0 {
			t.Fatal("no raw event")
		}
		event := events[0]
		testkit.Match(t, event, map[string]any{"source": "by_hand", "apiTokenId": nil})
		if _, ok := event["reportedBy"].(string); !ok {
			t.Fatalf("reportedBy %v", event["reportedBy"])
		}
		testkit.Match(t, event["observation"], map[string]any{"trigger": "by_hand", "title": "Retry failed payouts", "jiraKeys": []any{"PAY-123"}})

		home := team.Get("/api/app/home").Status(t, 200)
		ids := []string{}
		for _, m := range home.Get(t, "open").([]any) {
			ids = append(ids, m.(map[string]any)["id"].(string))
		}
		if !reflect.DeepEqual(ids, []string{mr["id"].(string)}) {
			t.Fatalf("open %v", ids)
		}
	})

	t.Run("UC-26: recorded steps drive the holder and the timeline: review requested, changes, hand back, approved, merged", func(t *testing.T) {
		h, team, ana, teoID := uc26Team(t)
		id := uc26Add(t, team.Client, map[string]any{"url": uc26MR})
		step := func(c *testkit.Client, body map[string]any) *testkit.Response {
			return c.Post("/api/app/merge-requests/"+id+"/steps", body)
		}

		h.Advance(5)
		requested := step(team.Client, map[string]any{"step": "request_review", "reviewerIds": []any{ana.MemberID}}).Status(t, 200)
		testkit.Match(t, requested.Get(t, "summary"), map[string]any{"state": "waiting_for_review", "holder": map[string]any{"kind": "reviewers", "names": []any{"Ana Member"}, "memberIds": []any{ana.MemberID}}})

		h.Advance(30)
		changes := step(ana.Client, map[string]any{"step": "changes_requested"}).Status(t, 200)
		testkit.Match(t, changes.Get(t, "summary"), map[string]any{"state": "with_author", "holder": map[string]any{"kind": "author", "memberIds": []any{teoID}}})
		if !slices.Contains(testkit.Strings(changes.Get(t, "summary.allowedActions")), "step:hand_back") {
			t.Fatalf("allowedActions %v", changes.Get(t, "summary.allowedActions"))
		}

		h.Advance(20)
		back := step(team.Client, map[string]any{"step": "hand_back"}).Status(t, 200)
		if got := back.Get(t, "round"); got != float64(2) {
			t.Fatalf("round %v", got)
		}
		if got := back.Get(t, "summary.state"); got != "waiting_for_review" {
			t.Fatalf("state %v", got)
		}

		h.Advance(10)
		approved := step(ana.Client, map[string]any{"step": "approved"}).Status(t, 200)
		testkit.Match(t, approved.Get(t, "summary"), map[string]any{"state": "ready_to_merge", "holder": map[string]any{"kind": "author"}})

		merged := step(team.Client, map[string]any{"step": "merged"}).Status(t, 200)
		if got := merged.Get(t, "summary.state"); got != "merged" {
			t.Fatalf("state %v", got)
		}
		states := []string{}
		for _, i := range merged.Get(t, "timeline").([]any) {
			states = append(states, i.(map[string]any)["state"].(string))
		}
		if want := []string{"needs_reviewer", "waiting_for_review", "with_author", "waiting_for_review", "ready_to_merge", "merged"}; !reflect.DeepEqual(states, want) {
			t.Fatalf("timeline %v", states)
		}
		// The steps are new observations; none was changed (constitution article 9).
		if n := len(uc26Events(h, id)); n != 6 {
			t.Fatalf("%d raw events", n)
		}
	})

	t.Run("UC-26 step 5: each recorded step counts as a fresh look", func(t *testing.T) {
		h, team, ana, _ := uc26Team(t)
		id := uc26Add(t, team.Client, map[string]any{"url": uc26MR})
		h.Advance(45)
		if got := team.Get("/api/app/merge-requests/"+id).Status(t, 200).Get(t, "summary.stale"); got != true {
			t.Fatalf("stale %v", got)
		}
		after := ana.Post("/api/app/merge-requests/"+id+"/steps", map[string]any{"step": "set_jira_key", "jiraKey": "PAY-9"}).Status(t, 200)
		testkit.Match(t, after.Get(t, "summary"), map[string]any{"stale": false, "lastSeenBy": "Ana Member", "lastSeenAt": h.NowISO(), "jiraKey": "PAY-9"})
	})

	t.Run("UC-26 A1, A5: with only the link the MR is named after its project and number until a title is set", func(t *testing.T) {
		_, team, _, _ := uc26Team(t)
		added := team.Post("/api/app/merge-requests", map[string]any{"url": uc26MR + "/diffs?tab=x"}).Status(t, 200)
		testkit.Match(t, added.Get(t, "mergeRequest.summary"), map[string]any{"title": "api !12", "jiraKey": nil})
		id := added.String(t, "mergeRequest.summary.id")
		titled := team.Post("/api/app/merge-requests/"+id+"/steps", map[string]any{"step": "set_title", "title": "Retry failed payouts"}).Status(t, 200)
		if got := titled.Get(t, "summary.title"); got != "Retry failed payouts" {
			t.Fatalf("title %v", got)
		}
	})

	t.Run("UC-26 A2: the Jira key can be set and removed later on the card", func(t *testing.T) {
		_, team, _, _ := uc26Team(t)
		id := uc26Add(t, team.Client, map[string]any{"url": uc26MR})
		set := team.Post("/api/app/merge-requests/"+id+"/steps", map[string]any{"step": "set_jira_key", "jiraKey": "PAY-123"}).Status(t, 200)
		if got := set.Get(t, "summary.jiraKey"); got != "PAY-123" {
			t.Fatalf("jiraKey %v", got)
		}
		removed := team.Post("/api/app/merge-requests/"+id+"/steps", map[string]any{"step": "set_jira_key", "jiraKey": nil}).Status(t, 200)
		summary := removed.Get(t, "summary").(map[string]any)
		if v, ok := summary["jiraKey"]; !ok || v != nil {
			t.Fatalf("jiraKey %v", v)
		}
	})

	t.Run("UC-26 A3: adding asks the extensions for a fresh look, and once one reads the MR its readings take precedence", func(t *testing.T) {
		h, team, _, _ := uc26Team(t)
		id := uc26Add(t, team.Client, map[string]any{"url": uc26MR, "title": "Typed by hand"})
		looks := h.WithToken(team.Token.Secret).Get("/api/v1/fresh-looks").Status(t, 200)
		list, ok := looks.Get(t, "freshLooks").([]any)
		if !ok {
			list, _ = looks.Get(t, "").([]any)
		}
		found := false
		for _, l := range list {
			if testkit.Matches(l, map[string]any{"iid": 12, "projectPath": "payments/api"}) {
				found = true
			}
		}
		if !found {
			t.Fatalf("fresh looks %s", looks.Body)
		}

		h.Advance(5)
		h.Send(team.Token.Secret, []map[string]any{testkit.Observation(map[string]any{"iid": 12, "title": "Read from GitLab", "draft": true, "gitlabUpdatedAt": "2026-11-22T10:00:00.000Z"})}).Status(t, 200)
		card := team.Get("/api/app/merge-requests/"+id).Status(t, 200)
		testkit.Match(t, card.Get(t, "summary"), map[string]any{"title": "Read from GitLab", "state": "draft", "enteredByHand": nil, "allowedActions": []any{}})
		// The hand entry stays stored; it is only set aside.
		sources := []string{}
		for _, e := range uc26Events(h, id) {
			sources = append(sources, e["source"].(string))
		}
		slices.Sort(sources)
		if !reflect.DeepEqual(sources, []string{"by_hand", "extension"}) {
			t.Fatalf("sources %v", sources)
		}
	})

	t.Run("UC-26 A4: a member records the review of another member, and the observation stays attributed to the recorder", func(t *testing.T) {
		h, team, ana, _ := uc26Team(t)
		id := uc26Add(t, team.Client, map[string]any{"url": uc26MR, "authorId": ana.MemberID})
		sam := h.Join(team.Team, "Sam", "Member")
		team.Post("/api/app/merge-requests/"+id+"/steps", map[string]any{"step": "request_review", "reviewerIds": []any{sam.MemberID}}).Status(t, 200)
		approved := team.Post("/api/app/merge-requests/"+id+"/steps", map[string]any{"step": "approved", "reviewerId": sam.MemberID}).Status(t, 200)
		testkit.Match(t, approved.Get(t, "summary"), map[string]any{"state": "ready_to_merge", "authorName": "Ana Member", "holder": map[string]any{"kind": "author", "memberIds": []any{ana.MemberID}}})
		teoID := team.Get("/api/app/session").String(t, "member.id")
		reporters := map[any]bool{}
		for _, e := range uc26Events(h, id) {
			reporters[e["reportedBy"]] = true
		}
		if !reflect.DeepEqual(reporters, map[any]bool{teoID: true}) {
			t.Fatalf("reportedBy %v", reporters)
		}
	})

	t.Run("UC-26 E1: an address that is not an MR on the team GitLab is refused", func(t *testing.T) {
		_, team, _, _ := uc26Team(t)
		for _, url := range []string{"https://github.com/a/b/pull/1", testkit.GitLab + "/payments/api", "not a link"} {
			refused := team.Post("/api/app/merge-requests", map[string]any{"url": url}).Status(t, 400)
			testkit.Match(t, refused.Map(t), map[string]any{"error": "invalid_mr_address", "field": "url"})
		}
	})

	t.Run("UC-26 E2: an MR in a project the team does not track is refused with the way to add it", func(t *testing.T) {
		_, team, _, _ := uc26Team(t)
		refused := team.Post("/api/app/merge-requests", map[string]any{"url": testkit.GitLab + "/other/web/-/merge_requests/3"}).Status(t, 409)
		testkit.Match(t, refused.Map(t), map[string]any{"error": "project_not_tracked"})
	})

	t.Run("UC-26 E3: an MR Balto already follows is not added again", func(t *testing.T) {
		h, team, _, _ := uc26Team(t)
		first := uc26Add(t, team.Client, map[string]any{"url": uc26MR})
		again := team.Post("/api/app/merge-requests", map[string]any{"url": uc26MR, "title": "Other"}).Status(t, 200)
		testkit.Match(t, again.Map(t), map[string]any{"created": false, "mergeRequest": map[string]any{"summary": map[string]any{"id": first, "title": "api !12"}}})
		if n := len(uc26Events(h, first)); n != 1 {
			t.Fatalf("%d raw events", n)
		}
	})

	t.Run("UC-26 E4: a step that does not fit the MR is refused with the reason", func(t *testing.T) {
		_, team, ana, teoID := uc26Team(t)
		id := uc26Add(t, team.Client, map[string]any{"url": uc26MR})
		step := func(c *testkit.Client, body map[string]any) *testkit.Response {
			return c.Post("/api/app/merge-requests/"+id+"/steps", body)
		}

		if got := step(ana.Client, map[string]any{"step": "approved"}).Status(t, 409).String(t, "message"); got != "Nobody is reviewing this MR. Request a review first." {
			t.Fatalf("message %q", got)
		}
		if got := step(team.Client, map[string]any{"step": "request_review", "reviewerIds": []any{}}).Status(t, 400).Refusal(t); got != "no_reviewer" {
			t.Fatalf("error %q", got)
		}
		if got := step(team.Client, map[string]any{"step": "request_review", "reviewerIds": []any{teoID}}).Status(t, 400).Refusal(t); got != "author_reviews" {
			t.Fatalf("error %q", got)
		}
		step(team.Client, map[string]any{"step": "request_review", "reviewerIds": []any{ana.MemberID}}).Status(t, 200)
		if got := step(team.Client, map[string]any{"step": "approved"}).Status(t, 409).String(t, "message"); got != "The author cannot review their own MR." {
			t.Fatalf("message %q", got)
		}
		step(team.Client, map[string]any{"step": "merged"}).Status(t, 200)
		if got := step(ana.Client, map[string]any{"step": "approved"}).Status(t, 409).String(t, "message"); got != "This MR is merged." {
			t.Fatalf("message %q", got)
		}
	})

	t.Run("UC-26 E5: steps are refused on an MR an extension reads", func(t *testing.T) {
		h, team, _, _ := uc26Team(t)
		sent := h.Send(team.Token.Secret, []map[string]any{testkit.Observation(map[string]any{"iid": 12})}).Status(t, 200)
		id := sent.String(t, "results.0.mergeRequestId")
		refused := team.Post("/api/app/merge-requests/"+id+"/steps", map[string]any{"step": "merged"}).Status(t, 409)
		if got := refused.String(t, "message"); got != "An extension reads this MR from GitLab. Change it in GitLab and it shows here within minutes." {
			t.Fatalf("message %q", got)
		}
	})

	t.Run("UC-26 E6: a Jira key that is not a key is refused", func(t *testing.T) {
		_, team, _, _ := uc26Team(t)
		refused := team.Post("/api/app/merge-requests", map[string]any{"url": uc26MR, "jiraKey": "UTF 8"}).Status(t, 400)
		testkit.Match(t, refused.Map(t), map[string]any{"error": "invalid_jira_key", "field": "jiraKey", "message": "A Jira key looks like PAY-123."})
	})

	t.Run("UC-26: a token cannot send an observation marked as entered by hand", func(t *testing.T) {
		h, team, _, _ := uc26Team(t)
		sent := h.Send(team.Token.Secret, []map[string]any{testkit.Observation(map[string]any{"trigger": "by_hand", "author": testkit.User("teo")})}).Status(t, 200)
		testkit.Match(t, sent.Get(t, "results.0"), map[string]any{"outcome": "refused", "reason": "Only the Balto app records steps by hand."})
	})
}
