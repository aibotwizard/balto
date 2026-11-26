package usecases

// Port of legacy/backend-ts/test/use-cases/uc-20-21.test.ts: see and manage team members, and
// manage projects. People join through the team's link (h.Join) instead of an email invitation;
// the tests of approving or rejecting a request to join, and of an invite link naming default
// projects, have no counterpart: the link-based access has no approval and no invite links.
// UC-20's removal and leaving tests are in uc18_19_team_link_test.go.

import (
	"regexp"
	"strings"
	"testing"

	"balto/internal/domain/core"
	"balto/internal/store"
	"balto/internal/testkit"
)

func uc20Members(t *testing.T, c *testkit.Client) []map[string]any {
	t.Helper()
	out := []map[string]any{}
	for _, m := range c.Get("/api/app/members").Status(t, 200).Get(t, "members").([]any) {
		out = append(out, m.(map[string]any))
	}
	return out
}

func uc20Member(t *testing.T, c *testkit.Client, id string) map[string]any {
	t.Helper()
	for _, m := range uc20Members(t, c) {
		if m["id"] == id {
			return m
		}
	}
	t.Fatalf("member %s is not listed", id)
	return nil
}

func TestUC20Members(t *testing.T) {
	t.Run("UC-20: the list shows name, role, projects and whether the extension is connected", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		h.Join(team.Team, "Ana", "Member")
		members := uc20Members(t, team.Client)
		if len(members) != 2 {
			t.Fatalf("%d members", len(members))
		}
		testkit.Match(t, members[0], map[string]any{"firstName": "Ana", "role": "member", "projectIds": []any{team.ProjectID}, "extensionConnected": false, "extensionLastReportAt": nil})
	})

	t.Run("UC-20: the list never carries a speed number or a reason for time off", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		h.Join(team.Team, "Ana", "Member")
		h.Send(team.Token.Secret, []map[string]any{testkit.Observation(nil)}).Status(t, 200)
		forbidden := regexp.MustCompile(`(?i)minutes|response|duration|speed|percentile|reason|note`)
		for _, m := range uc20Members(t, team.Client) {
			for field := range m {
				if forbidden.MatchString(field) {
					t.Fatalf("field %s", field)
				}
			}
		}
	})

	// The legacy test also checked that only admins see the requests to join; with the join link
	// there is no request to approve, so only the problem markers remain.
	t.Run("UC-20 step 3: only admins see the problem markers and the requests to join", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		ben := h.Join(team, "Ben", "B")
		h.Join(team, "Ana", "Member")
		ofBen := uc20Member(t, team.Client, ben.MemberID)
		testkit.Exactly(t, ofBen["problems"], []any{"gitlab_user_unknown", "no_extension", "no_project"})
		for _, m := range uc20Members(t, ben.Client) {
			if m["status"] != "active" || len(m["problems"].([]any)) != 0 {
				t.Fatalf("member %v", m)
			}
		}
	})

	t.Run("UC-20: members of another team are never returned", func(t *testing.T) {
		h := testkit.New(t)
		h.CreateTeam()
		other := h.CreateTeam(testkit.TeamOpts{Name: "Other", FirstName: "Eve", LastName: "Other"})
		names := []any{}
		for _, m := range uc20Members(t, other.Client) {
			names = append(names, m["firstName"].(string)+" "+m["lastName"].(string))
		}
		testkit.Exactly(t, names, []any{"Eve Other"})
	})

	t.Run("UC-20: a member cannot change another team's member, or anyone's projects or role", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		ana := h.Join(team.Team, "Ana", "Member")
		other := h.CreateTeam(testkit.TeamOpts{Name: "Other", FirstName: "Eve", LastName: "Other"})
		other.Patch("/api/app/members/"+ana.MemberID, map[string]any{"gitlabUsername": "x"}).Status(t, 404)
		ana.Patch("/api/app/members/"+ana.MemberID, map[string]any{"projectIds": []any{}}).Status(t, 403)
		ana.Patch("/api/app/members/"+ana.MemberID, map[string]any{"role": "admin"}).Status(t, 403)
	})

	t.Run("UC-20 A2: an admin changes a member's projects; a member cannot", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		web := team.Post("/api/app/projects", map[string]any{"gitlabPath": "payments/web"}).Status(t, 200).String(t, "id")
		ana := h.Join(team.Team, "Ana", "Member")
		changed := team.Patch("/api/app/members/"+ana.MemberID, map[string]any{"projectIds": []any{web}}).Status(t, 200)
		testkit.Exactly(t, changed.Get(t, "projectIds"), []any{web})
		testkit.Exactly(t, uc20Member(t, team.Client, ana.MemberID)["projectIds"], []any{web})
		ana.Patch("/api/app/members/"+ana.MemberID, map[string]any{"projectIds": []any{team.ProjectID}}).Status(t, 403)
		unknown := team.Patch("/api/app/members/"+ana.MemberID, map[string]any{"projectIds": []any{"no-such-project"}}).Status(t, 400)
		if unknown.Refusal(t) != "unknown_project" {
			t.Fatalf("got %s", unknown.Body)
		}
	})

	t.Run("UC-20 A3, E1: a member can be made admin; the last admin cannot be demoted", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		ana := h.Join(team, "Ana", "Member")
		me := team.Get("/api/app/session").Status(t, 200).String(t, "member.id")
		refused := team.Patch("/api/app/members/"+me, map[string]any{"role": "member"}).Status(t, 409)
		if refused.Refusal(t) != "last_admin" {
			t.Fatalf("got %s", refused.Body)
		}
		team.Patch("/api/app/members/"+ana.MemberID, map[string]any{"role": "admin"}).Status(t, 200)
		team.Patch("/api/app/members/"+me, map[string]any{"role": "member"}).Status(t, 200)
	})
}

func TestUC21Projects(t *testing.T) {
	t.Run("UC-21: a project reported by the extension is tracked, and every active member is allocated", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		h.Join(team, "Ana", "Member")
		team.Put("/api/app/team/addresses", map[string]any{"gitlabUrl": testkit.GitLab}).Status(t, 200)
		token := h.Token(team.Client)
		tracked := h.WithToken(token.Secret).Post("/api/v1/projects", map[string]any{"gitlabPath": "payments/api"}).Status(t, 200)
		testkit.Match(t, tracked.Map(t), map[string]any{"gitlabPath": "payments/api", "name": "api", "archived": false, "warnings": []any{}})
		if got := tracked.Get(t, "memberIds").([]any); len(got) != 2 {
			t.Fatalf("memberIds %v", got)
		}
	})

	t.Run("UC-21 A5: an admin pastes the project address in Balto", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		team.Put("/api/app/team/addresses", map[string]any{"gitlabUrl": "https://dev.company.com/gitlab"}).Status(t, 200)
		added := team.Post("/api/app/projects", map[string]any{"url": "https://dev.company.com/gitlab/payments/api/-/merge_requests"}).Status(t, 200)
		if got := added.String(t, "gitlabPath"); got != "payments/api" {
			t.Fatalf("gitlabPath %s", got)
		}
		wrong := team.Post("/api/app/projects", map[string]any{"url": "https://elsewhere.org/payments/api"}).Status(t, 400)
		if wrong.Refusal(t) != "invalid_project" {
			t.Fatalf("got %s", wrong.Body)
		}
	})

	t.Run("UC-21: a project cannot be added before the GitLab address is set", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		refused := team.Post("/api/app/projects", map[string]any{"gitlabPath": "payments/api"}).Status(t, 409)
		if refused.Refusal(t) != "no_gitlab_address" {
			t.Fatalf("got %s", refused.Body)
		}
	})

	t.Run("UC-21: tracking the same project twice returns the same project", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		again := team.Post("/api/app/projects", map[string]any{"gitlabPath": "Payments/API"}).Status(t, 200)
		if got := again.String(t, "id"); got != team.ProjectID {
			t.Fatalf("id %s, want %s", got, team.ProjectID)
		}
	})

	t.Run("UC-21 step 2: an admin allocates members to a project", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		ana := h.Join(team.Team, "Ana", "Member")
		changed := team.Patch("/api/app/projects/"+team.ProjectID, map[string]any{"memberIds": []any{ana.MemberID}}).Status(t, 200)
		testkit.Exactly(t, changed.Get(t, "memberIds"), []any{ana.MemberID})
		ana.Patch("/api/app/projects/"+team.ProjectID, map[string]any{"memberIds": []any{}}).Status(t, 403)
	})

	t.Run("UC-21 A2: an archived project accepts no observations and keeps its history", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		h.Send(team.Token.Secret, []map[string]any{testkit.Observation(nil)}).Status(t, 200)
		archived := team.Patch("/api/app/projects/"+team.ProjectID, map[string]any{"archived": true}).Status(t, 200)
		if got := archived.Get(t, "archived"); got != true {
			t.Fatalf("archived %v", got)
		}
		sent := h.Send(team.Token.Secret, []map[string]any{testkit.Observation(map[string]any{"gitlabUpdatedAt": "2026-11-23T09:10:00.000Z"})}).Status(t, 200)
		if got := sent.String(t, "results.0.outcome"); got != "refused" {
			t.Fatalf("outcome %s", got)
		}
		if got := h.Docs(core.CRawEvents, store.F("teamId", store.Eq, team.TeamID)); len(got) != 1 {
			t.Fatalf("%d raw events", len(got))
		}
	})

	t.Run("UC-21 A6: the team can decide that only an admin may add a project", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		ana := h.Join(team.Team, "Ana", "Member")
		ana.Post("/api/app/projects", map[string]any{"gitlabPath": "payments/web"}).Status(t, 200)
		team.Patch("/api/app/team", map[string]any{"whoMayAddProjects": "admins_only"}).Status(t, 200)
		ana.Post("/api/app/projects", map[string]any{"gitlabPath": "payments/docs"}).Status(t, 403)
	})

	t.Run("UC-21 E1: a project tracked by another team is refused, without naming that team", func(t *testing.T) {
		h := testkit.New(t)
		h.TeamWithProject()
		other := h.CreateTeam(testkit.TeamOpts{Name: "Other", FirstName: "Eve", LastName: "Other"})
		other.Put("/api/app/team/addresses", map[string]any{"gitlabUrl": testkit.GitLab}).Status(t, 200)
		refused := other.Post("/api/app/projects", map[string]any{"gitlabPath": "payments/api"}).Status(t, 409)
		if refused.Refusal(t) != "project_tracked_elsewhere" {
			t.Fatalf("got %s", refused.Body)
		}
		if strings.Contains(string(refused.Body), "Payments") {
			t.Fatalf("the refusal names the team: %s", refused.Body)
		}
	})

	t.Run("UC-21 E3: a project with fewer than two allocated members is allowed, with a warning", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		projects := team.Get("/api/app/projects").Status(t, 200)
		testkit.Exactly(t, projects.Get(t, "projects.0.warnings"), []any{"fewer_than_two_members"})
	})

	t.Run("UC-21 step 3: Home can be filtered to some projects", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		web := team.Post("/api/app/projects", map[string]any{"gitlabPath": "payments/web"}).Status(t, 200).String(t, "id")
		h.Send(team.Token.Secret, []map[string]any{testkit.Observation(map[string]any{"iid": 1}), testkit.Observation(map[string]any{"iid": 2, "projectPath": "payments/web"})}).Status(t, 200)
		if got := team.Get("/api/app/home").Status(t, 200).Get(t, "open").([]any); len(got) != 2 {
			t.Fatalf("%d open", len(got))
		}
		filtered := team.Get("/api/app/home?projects="+web).Status(t, 200)
		names := []any{}
		for _, mr := range filtered.Get(t, "open").([]any) {
			names = append(names, mr.(map[string]any)["projectName"])
		}
		testkit.Exactly(t, names, []any{"web"})
	})
}
