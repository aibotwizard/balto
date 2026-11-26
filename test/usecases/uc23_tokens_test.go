package usecases

// UC-23 Create and manage API tokens. Ported from legacy test/use-cases/uc-23.test.ts with the
// link-based harness: h.CreateTeam() and h.Join(team, "Ana", "Member") instead of signing in.

import (
	"encoding/json"
	"strconv"
	"strings"
	"testing"
	"time"

	"balto/internal/domain/core"
	"balto/internal/platform"
	"balto/internal/store"
	"balto/internal/testkit"
)

func TestUC23Tokens(t *testing.T) {
	t.Run("UC-23: a token starts with balto_, is shown once and is stored as a hash", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		token := h.Token(team.Client)
		if !strings.HasPrefix(token.Secret, "balto_") {
			t.Fatalf("secret %s", token.Secret)
		}
		list := team.Get("/api/app/tokens").Status(t, 200)
		tokens := list.Get(t, "tokens").([]any)
		if len(tokens) != 1 {
			t.Fatalf("%d tokens", len(tokens))
		}
		first := tokens[0].(map[string]any)
		if first["name"] != "Chrome on my laptop" || stringsOf(first["rights"]) != "sync,read" || first["state"] != "active" || first["mine"] != true {
			t.Fatalf("token %v", first)
		}
		if strings.Contains(string(list.Body), token.Secret[6:20]) {
			t.Fatal("the list holds the token")
		}
		if strings.Contains(h.Dump(), token.Secret[6:]) {
			t.Fatal("the token is stored in clear")
		}
	})

	t.Run("UC-23: the extension connects and learns the member, the team and its GitLab address", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		me := h.WithToken(team.Token.Secret).Get("/api/v1/me").Status(t, 200)
		if me.String(t, "member.firstName") != "Teo" || me.String(t, "member.role") != "admin" {
			t.Fatalf("member %s", me.Body)
		}
		if me.String(t, "team.name") != "Payments" || me.String(t, "team.gitlabUrl") != "https://gitlab.company.com" {
			t.Fatalf("team %s", me.Body)
		}
		projects := me.Get(t, "projects").([]any)
		if len(projects) != 1 || projects[0].(map[string]any)["id"] != team.ProjectID || projects[0].(map[string]any)["gitlabPath"] != "payments/api" || len(projects[0].(map[string]any)) != 2 {
			t.Fatalf("projects %v", projects)
		}
	})

	t.Run("UC-23: the default expiry is 90 days and the longest one year", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		day := 24 * time.Hour
		expires := func(res *testkit.Response) time.Duration {
			return platform.MustISO(res.String(t, "token.expiresAt")).Sub(h.Now())
		}
		standard := team.Post("/api/app/tokens", map[string]any{"name": "a", "rights": []string{"sync"}}).Status(t, 200)
		if expires(standard) != 90*day {
			t.Fatalf("expires %v", expires(standard))
		}
		team.Post("/api/app/tokens", map[string]any{"name": "b", "rights": []string{"sync"}, "expiresInDays": 366}).Status(t, 400)
		year := team.Post("/api/app/tokens", map[string]any{"name": "c", "rights": []string{"sync"}, "expiresInDays": 365}).Status(t, 200)
		if expires(year) != 365*day {
			t.Fatalf("expires %v", expires(year))
		}
	})

	t.Run("UC-23: rights are enforced: a Read token cannot send, a Sync token cannot read an MR", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		read := h.NamedToken(team.Client, "reader", "read")
		sync := h.NamedToken(team.Client, "sender", "sync")
		refused := h.Send(read.Secret, []map[string]any{testkit.Observation(nil)}).Status(t, 403)
		if refused.Refusal(t) != "right_missing" {
			t.Fatalf("got %s", refused.Body)
		}
		h.Send(sync.Secret, []map[string]any{testkit.Observation(nil)}).Status(t, 200)
		url := "/api/v1/merge-requests?url=" + testkit.Observation(nil)["webUrl"].(string)
		h.WithToken(sync.Secret).Get(url).Status(t, 403)
		h.WithToken(read.Secret).Get(url).Status(t, 200)
	})

	t.Run("UC-23: a token cannot call the app API: no tokens, no team settings", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		token := h.Token(team.Client)
		c := h.WithToken(token.Secret)
		c.Post("/api/app/tokens", map[string]any{"name": "x", "rights": []string{"sync"}}).Status(t, 401)
		c.Get("/api/app/team").Status(t, 401)
		c.Get("/api/app/members").Status(t, 401)
	})

	t.Run("UC-23 E1, E2: an expired, a revoked, a wrong and a missing token get the same refusal", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		revoked := h.NamedToken(team.Client, "revoked", "sync")
		team.Delete("/api/app/tokens/"+revoked.ID).Status(t, 200)
		expiring := team.Post("/api/app/tokens", map[string]any{"name": "short", "rights": []string{"sync"}, "expiresInDays": 1}).Status(t, 200).String(t, "secret")
		h.Advance(25 * 60)
		answers := []*testkit.Response{
			h.WithToken(revoked.Secret).Get("/api/v1/me"),
			h.WithToken(expiring).Get("/api/v1/me"),
			h.WithToken("balto_wrong").Get("/api/v1/me"),
			h.WithToken("not-a-balto-token").Get("/api/v1/me"),
			h.Anonymous().Get("/api/v1/me"),
		}
		for _, answer := range answers {
			answer.Status(t, 401)
			if string(answer.Body) != string(answers[0].Body) {
				t.Fatalf("answers differ: %s / %s", answer.Body, answers[0].Body)
			}
		}
	})

	t.Run("UC-23 E4: when a member is removed from the team, all their tokens stop working", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		ana := h.Join(team.Team, "Ana", "Member")
		first := h.NamedToken(ana.Client, "Chrome on my laptop", "sync", "read")
		second := h.NamedToken(ana.Client, "Script", "read")
		h.WithToken(first.Secret).Get("/api/v1/me").Status(t, 200)
		unknown := h.WithToken("balto_wrong").Get("/api/v1/me").Status(t, 401)
		// The removal is written directly, as in the legacy test: only the member's status changes,
		// so this checks the token's own check of its member (removing by the API also revokes them).
		h.Update(core.CMembers, ana.MemberID, map[string]any{"status": "removed"})
		for _, secret := range []string{first.Secret, second.Secret} {
			refused := h.WithToken(secret).Get("/api/v1/me").Status(t, 401)
			if string(refused.Body) != string(unknown.Body) {
				t.Fatalf("got %s", refused.Body)
			}
		}
		h.Send(first.Secret, []map[string]any{testkit.Observation(nil)}).Status(t, 401)
		// The admin's token still works.
		h.WithToken(team.Token.Secret).Get("/api/v1/me").Status(t, 200)
	})

	t.Run("UC-23 A2: another application uses a token the same way, and what it sends is recorded as done by that member", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		ana := h.Join(team.Team, "Ana", "Member")
		script := h.NamedToken(ana.Client, "Review plan script", "sync", "read")
		// A plain HTTP client: the token is all it sends besides the body.
		sent := h.WithToken(script.Secret).Post("/api/v1/observations", map[string]any{"observations": []map[string]any{testkit.Observation(nil)}}).Status(t, 200)
		if sent.String(t, "results.0.outcome") != "stored" {
			t.Fatalf("got %s", sent.Body)
		}
		events := h.Docs(core.CRawEvents, store.F("mergeRequestId", store.Eq, sent.String(t, "results.0.mergeRequestId")))
		if len(events) != 1 || events[0]["reportedBy"] != ana.MemberID || events[0]["apiTokenId"] != script.ID || events[0]["teamId"] != team.TeamID {
			t.Fatalf("events %v", events)
		}
		// Nothing in the body can name another sender: the batch has a closed schema.
		h.WithToken(script.Secret).Post("/api/v1/observations", map[string]any{"observations": []map[string]any{testkit.Observation(map[string]any{"iid": 8})}, "reportedBy": "someone-else"}).Status(t, 400)
		// It reads with the same token.
		read := h.WithToken(script.Secret).Get("/api/v1/merge-requests?url="+testkit.Observation(nil)["webUrl"].(string)).Status(t, 200)
		if read.String(t, "summary.reference") != "!7" {
			t.Fatalf("got %s", read.Body)
		}
	})

	t.Run("UC-23 E3: too many requests slow the token down, with the wait stated", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		token := h.Token(team.Client)
		var limited *testkit.Response
		for i := 0; i < 301 && limited == nil; i++ {
			if answer := h.WithToken(token.Secret).Get("/api/v1/fresh-looks"); answer.Code == 429 {
				limited = answer
			}
		}
		if limited == nil || limited.Refusal(t) != "too_many_requests" {
			t.Fatal("limited")
		}
		if wait, _ := strconv.Atoi(limited.Header.Get("Retry-After")); wait <= 0 {
			t.Fatalf("Retry-After %q", limited.Header.Get("Retry-After"))
		}
		h.Advance(1)
		h.WithToken(token.Secret).Get("/api/v1/fresh-looks").Status(t, 200)
	})

	t.Run("UC-23 E6: an eleventh active token is refused until one is revoked", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		first := h.NamedToken(team.Client, "token 1", "sync")
		for i := 2; i <= 10; i++ {
			h.NamedToken(team.Client, "token "+strconv.Itoa(i), "sync")
		}
		refused := team.Post("/api/app/tokens", map[string]any{"name": "token 11", "rights": []string{"sync"}}).Status(t, 409)
		if refused.Refusal(t) != "too_many_tokens" {
			t.Fatalf("got %s", refused.Body)
		}
		team.Delete("/api/app/tokens/"+first.ID).Status(t, 200)
		team.Post("/api/app/tokens", map[string]any{"name": "token 11", "rights": []string{"sync"}}).Status(t, 200)
	})

	t.Run("UC-23 A3: a token that expires within seven days is marked", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		team.Post("/api/app/tokens", map[string]any{"name": "short", "rights": []string{"sync"}, "expiresInDays": 5}).Status(t, 200)
		if state := team.Get("/api/app/tokens").Status(t, 200).String(t, "tokens.0.state"); state != "expiring" {
			t.Fatalf("state %s", state)
		}
	})

	t.Run("UC-23 A4: an admin sees the team's tokens without values and can revoke any; a member cannot", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		ana := h.Join(team, "Ana", "Member")
		hers := h.NamedToken(ana.Client, "Ana's laptop", "sync")
		overview := team.Get("/api/app/tokens?scope=team").Status(t, 200)
		names := []string{}
		for _, tok := range overview.Get(t, "tokens").([]any) {
			names = append(names, tok.(map[string]any)["memberName"].(string))
		}
		if strings.Join(names, ",") != "Ana Member" {
			t.Fatalf("names %v", names)
		}
		if strings.Contains(string(overview.Body), hers.Secret[6:20]) {
			t.Fatal("the overview holds the token")
		}
		ana.Get("/api/app/tokens?scope=team").Status(t, 403)
		team.Delete("/api/app/tokens/"+hers.ID).Status(t, 200)
		h.WithToken(hers.Secret).Get("/api/v1/me").Status(t, 401)
	})

	t.Run("UC-23: a member cannot revoke another member's token", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		ana := h.Join(team, "Ana", "Member")
		admins := h.Token(team.Client)
		ana.Delete("/api/app/tokens/"+admins.ID).Status(t, 404)
	})

	t.Run("UC-23 E5: an admin sets aside what a token sent, and the timelines are rebuilt without it", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		ana := h.Join(team.Team, "Ana", "Member")
		ana.Patch("/api/app/members/"+ana.MemberID, map[string]any{"gitlabUsername": "ana"}).Status(t, 200)
		leaked := h.NamedToken(ana.Client, "leaked", "sync")
		sent := h.Send(team.Token.Secret, []map[string]any{testkit.Observation(map[string]any{"draft": true})}).Status(t, 200)
		id := sent.String(t, "results.0.mergeRequestId")
		before := h.NowISO()
		h.Advance(10)
		// The leaked token claims the MR was merged.
		h.Send(leaked.Secret, []map[string]any{testkit.Observation(map[string]any{"state": "merged", "gitlabUpdatedAt": "2026-11-23T09:05:00.000Z", "activity": []any{map[string]any{"kind": "merged", "actor": testkit.User("ana"), "at": "2026-11-23T09:05:00.000Z"}}})}).Status(t, 200)
		if state := team.Get("/api/app/merge-requests/"+id).Status(t, 200).String(t, "summary.state"); state != "merged" {
			t.Fatalf("state %s", state)
		}
		ana.Post("/api/app/tokens/"+leaked.ID+"/exclusion", map[string]any{"excludedFrom": before}).Status(t, 403)
		team.Post("/api/app/tokens/"+leaked.ID+"/exclusion", map[string]any{"excludedFrom": before}).Status(t, 200)
		if state := team.Get("/api/app/merge-requests/"+id).Status(t, 200).String(t, "summary.state"); state != "draft" {
			t.Fatalf("state %s", state)
		}
		// The events stay stored (constitution article 9).
		if n := len(h.Docs(core.CRawEvents, store.F("mergeRequestId", store.Eq, id))); n != 2 {
			t.Fatalf("%d events", n)
		}
	})

	t.Run("UC-23: creating, first using and revoking a token are in the audit log, without the token", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		token := h.Token(team.Client)
		h.WithToken(token.Secret).Get("/api/v1/me").Status(t, 200)
		team.Delete("/api/app/tokens/"+token.ID).Status(t, 200)
		audit := h.Docs(core.CAudit, store.F("teamId", store.Eq, team.TeamID))
		actions := map[string]bool{}
		text := ""
		for _, a := range audit {
			actions[a["action"].(string)] = true
			encoded, _ := json.Marshal(a)
			text += string(encoded)
		}
		for _, want := range []string{"token_created", "token_first_used", "token_revoked"} {
			if !actions[want] {
				t.Fatalf("missing %s in %v", want, actions)
			}
		}
		if strings.Contains(text, token.Secret[6:]) {
			t.Fatal("the audit log holds the token")
		}
	})
}
