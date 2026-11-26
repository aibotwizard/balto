package usecases

// UC-18 Create a team, UC-19 Share and rotate the join link, UC-20 A5/A6 removing and leaving,
// UC-27 device links: the link-based access (plan, section "The access model"). Ported from
// legacy test/use-cases/uc-18-19.test.ts where the behaviour survives; the rest is new.

import (
	"encoding/base64"
	"regexp"
	"strings"
	"testing"

	"balto/internal/domain/core"
	"balto/internal/store"
	"balto/internal/testkit"
)

// pngBytes is a picture as the browser sends it: only its first bytes are checked.
func pngBytes(size int) []byte {
	b := make([]byte, size)
	copy(b, []byte{0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A})
	return b
}

func avatarBody(mime string, data []byte) map[string]any {
	return map[string]any{"mime": mime, "data": base64.StdEncoding.EncodeToString(data)}
}

func boolPtr(b bool) *bool { return &b }

func TestUC18CreateTeam(t *testing.T) {
	t.Run("UC-18: a person names a team, becomes its admin, and gets a member token and the join link", func(t *testing.T) {
		h := testkit.New(t)
		res := h.Anonymous().Post("/api/app/teams", map[string]any{"name": " Payments ", "firstName": "Teo", "lastName": "Admin"}).Status(t, 200)
		teamID := res.String(t, "team.id")
		if res.String(t, "team.name") != "Payments" {
			t.Fatalf("team name: %s", res.Body)
		}
		if res.String(t, "member.role") != "admin" || res.String(t, "member.status") != "active" || res.Get(t, "member.avatarUrl") != nil {
			t.Fatalf("member: %s", res.Body)
		}
		if got := res.Get(t, "member.projectIds").([]any); len(got) != 0 {
			t.Fatalf("a new team has no project: %v", got)
		}
		if !strings.HasPrefix(res.String(t, "memberToken"), "bm_") {
			t.Fatalf("member token: %s", res.String(t, "memberToken"))
		}
		link := regexp.MustCompile(`^https://balto\.test/join/` + teamID + `#[A-Za-z0-9_-]{43}$`)
		if !link.MatchString(res.String(t, "joinLink")) {
			t.Fatalf("join link: %s", res.String(t, "joinLink"))
		}
		session := h.WithToken(res.String(t, "memberToken")).Get("/api/app/session").Status(t, 200)
		if session.String(t, "member.role") != "admin" || session.String(t, "team.name") != "Payments" || session.String(t, "state") != "member" {
			t.Fatalf("session: %s", session.Body)
		}
		// UC-19 A3: the team carries the time its link was made.
		team := h.WithToken(res.String(t, "memberToken")).Get("/api/app/team").Status(t, 200)
		if team.String(t, "joinLinkChangedAt") != h.NowISO() {
			t.Fatalf("joinLinkChangedAt: %s", team.Body)
		}
	})

	t.Run("UC-18 E1: an empty name, the team's or the person's, is refused, naming the field", func(t *testing.T) {
		h := testkit.New(t)
		for field, body := range map[string]map[string]any{
			"name":      {"name": "   ", "firstName": "Teo", "lastName": "Admin"},
			"firstName": {"name": "Payments", "firstName": " ", "lastName": "Admin"},
			"lastName":  {"name": "Payments", "firstName": "Teo", "lastName": "  "},
		} {
			res := h.Anonymous().Post("/api/app/teams", body).Status(t, 400)
			if res.String(t, "field") != field || res.Refusal(t) != "name_missing" {
				t.Fatalf("%s: %s", field, res.Body)
			}
		}
		if n := len(h.Docs(core.CTeams)); n != 0 {
			t.Fatalf("%d teams were created", n)
		}
	})

	t.Run("UC-18 E1: a name longer than 100 characters is refused", func(t *testing.T) {
		h := testkit.New(t)
		res := h.Anonymous().Post("/api/app/teams", map[string]any{"name": strings.Repeat("x", 101), "firstName": "Teo", "lastName": "Admin"}).Status(t, 400)
		if res.String(t, "field") != "name" {
			t.Fatalf("got %s", res.Body)
		}
	})

	t.Run("UC-18 A3, E3: with --allow-create=false the first team is created and any further one refused", func(t *testing.T) {
		h := testkit.New(t, testkit.Options{AllowCreate: boolPtr(false)})
		h.CreateTeam()
		res := h.Anonymous().Post("/api/app/teams", map[string]any{"name": "Platform", "firstName": "Ana", "lastName": "Member"}).Status(t, 403)
		if res.Refusal(t) != "create_closed" || res.String(t, "message") != "This Balto does not allow new teams. Ask its operator." {
			t.Fatalf("got %s", res.Body)
		}
		if n := len(h.Docs(core.CTeams)); n != 1 {
			t.Fatalf("%d teams", n)
		}
	})

	t.Run("UC-18 E2: a refused picture creates nothing", func(t *testing.T) {
		h := testkit.New(t)
		res := h.Anonymous().Post("/api/app/teams", map[string]any{"name": "Payments", "firstName": "Teo", "lastName": "Admin", "avatar": avatarBody("image/jpeg", pngBytes(100))}).Status(t, 400)
		if res.Refusal(t) != "avatar_invalid" {
			t.Fatalf("got %s", res.Body)
		}
		if n := len(h.Docs(core.CTeams)) + len(h.Docs(core.CMembers)); n != 0 {
			t.Fatalf("%d documents were created", n)
		}
	})

	t.Run("UC-18 E2: the team is created with a picture, served at the member's avatarUrl", func(t *testing.T) {
		h := testkit.New(t)
		res := h.Anonymous().Post("/api/app/teams", map[string]any{"name": "Payments", "firstName": "Teo", "lastName": "Admin", "avatar": avatarBody("image/png", pngBytes(200))}).Status(t, 200)
		url := res.String(t, "member.avatarUrl")
		if !strings.HasPrefix(url, "/avatars/") {
			t.Fatalf("avatarUrl: %s", res.Body)
		}
		h.Anonymous().Get(url).Status(t, 200)
	})

	t.Run("UC-18: the join secret and the member token are stored as hashes only", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		dump := h.Dump()
		if strings.Contains(dump, team.Secret) || strings.Contains(dump, team.Token) || strings.Contains(dump, team.Token[3:]) {
			t.Fatal("a secret is stored in clear")
		}
	})

	t.Run("UC-18 A1: one person creates two teams from one device and is a member of each", func(t *testing.T) {
		h := testkit.New(t)
		a := h.CreateTeam()
		b := h.CreateTeam(testkit.TeamOpts{Name: "Platform"})
		if a.TeamID == b.TeamID || a.MemberID == b.MemberID {
			t.Fatal("two teams, two members")
		}
		if b.Get("/api/app/session").Status(t, 200).String(t, "team.name") != "Platform" {
			t.Fatal("the second token opens the second team")
		}
	})

	t.Run("UC-18: the admin changes the team's settings; a member cannot", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		ana := h.Join(team, "Ana", "Member")
		changed := team.Patch("/api/app/team", map[string]any{"name": " Payments EU ", "aiReviewerUsername": "@review-bot", "whoMayAddProjects": "admins_only"}).Status(t, 200)
		if changed.String(t, "name") != "Payments EU" || changed.String(t, "aiReviewerUsername") != "review-bot" || changed.String(t, "whoMayAddProjects") != "admins_only" {
			t.Fatalf("got %s", changed.Body)
		}
		if strings.Contains(string(changed.Body), team.Secret) {
			t.Fatal("the join secret is never returned")
		}
		cleared := team.Patch("/api/app/team", map[string]any{"aiReviewerUsername": nil}).Status(t, 200)
		if cleared.Get(t, "aiReviewerUsername") != nil {
			t.Fatalf("got %s", cleared.Body)
		}
		if ana.Patch("/api/app/team", map[string]any{"name": "Mine"}).Status(t, 403).Refusal(t) != "admins_only" {
			t.Fatal("a member cannot change the team")
		}
		// UC-21 A6: only admins add projects now.
		team.Put("/api/app/team/addresses", map[string]any{"gitlabUrl": testkit.GitLab}).Status(t, 200)
		ana.Post("/api/app/projects", map[string]any{"gitlabPath": "payments/api"}).Status(t, 403)
	})
}

func TestUC19JoinLink(t *testing.T) {
	t.Run("UC-19: a new member is allocated to all of the team's projects by default", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		ana := h.Join(team.Team, "Ana", "Member")
		members := team.Get("/api/app/members").Status(t, 200)
		for _, m := range members.Get(t, "members").([]any) {
			m := m.(map[string]any)
			if m["id"] == ana.MemberID {
				ids := m["projectIds"].([]any)
				if len(ids) != 1 || ids[0] != team.ProjectID {
					t.Fatalf("projectIds %v", ids)
				}
				return
			}
		}
		t.Fatal("Ana is not listed")
	})

	t.Run("UC-19 A2: the admin rotates the link; the old one stops working, members already in are not affected", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		ana := h.Join(team, "Ana", "Member")
		before := team.Get("/api/app/team").Status(t, 200).String(t, "joinLinkChangedAt")
		h.Advance(60)
		rotated := team.Post("/api/app/team/join-link", nil).Status(t, 200)
		newLink := rotated.String(t, "joinLink")
		if newLink == team.JoinLink || !strings.HasPrefix(newLink, "https://balto.test/join/"+team.TeamID+"#") {
			t.Fatalf("new link: %s", newLink)
		}
		if rotated.String(t, "changedAt") != h.NowISO() {
			t.Fatalf("changedAt: %s", rotated.Body)
		}
		after := team.Get("/api/app/team").Status(t, 200).String(t, "joinLinkChangedAt")
		if after != rotated.String(t, "changedAt") || after <= before {
			t.Fatalf("joinLinkChangedAt %s, before %s", after, before)
		}
		// The old link answers as UC-02 E1.
		refused := h.Anonymous().Post("/api/app/join", map[string]any{"teamId": team.TeamID, "secret": team.Secret, "firstName": "Ben", "lastName": "B"}).Status(t, 404)
		if refused.Refusal(t) != "link_invalid" {
			t.Fatalf("got %s", refused.Body)
		}
		h.Anonymous().Post("/api/app/join/preview", map[string]any{"teamId": team.TeamID, "secret": team.Secret}).Status(t, 404)
		_, secret := testkit.ParseLink(newLink)
		h.Anonymous().Post("/api/app/join/preview", map[string]any{"teamId": team.TeamID, "secret": secret}).Status(t, 200)
		// Members already in keep working.
		ana.Get("/api/app/session").Status(t, 200)
		team.Get("/api/app/session").Status(t, 200)
		if strings.Contains(h.Dump(), secret) {
			t.Fatal("the new secret is stored in clear")
		}
	})

	t.Run("UC-19 E1: a member who is not an admin cannot rotate the link", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		ana := h.Join(team, "Ana", "Member")
		if ana.Post("/api/app/team/join-link", nil).Status(t, 403).Refusal(t) != "admins_only" {
			t.Fatal("refused with admins_only")
		}
		h.Anonymous().Post("/api/app/join/preview", map[string]any{"teamId": team.TeamID, "secret": team.Secret}).Status(t, 200)
	})

	t.Run("UC-19 E4: a member, or the admin, types the GitLab username when no extension reported it", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		ana := h.Join(team, "Ana", "Member")
		find := func(res *testkit.Response) map[string]any {
			for _, m := range res.Get(t, "members").([]any) {
				if m.(map[string]any)["id"] == ana.MemberID {
					return m.(map[string]any)
				}
			}
			t.Fatal("Ana is not listed")
			return nil
		}
		before := find(team.Get("/api/app/members").Status(t, 200))
		if !strings.Contains(stringsOf(before["problems"]), "gitlab_user_unknown") {
			t.Fatalf("problems %v", before["problems"])
		}
		ana.Patch("/api/app/members/"+ana.MemberID, map[string]any{"gitlabUsername": "@ana"}).Status(t, 200)
		after := find(team.Get("/api/app/members").Status(t, 200))
		if after["gitlabUsername"] != "ana" {
			t.Fatalf("gitlabUsername %v", after["gitlabUsername"])
		}
	})
}

func stringsOf(v any) string {
	parts := []string{}
	for _, x := range v.([]any) {
		parts = append(parts, x.(string))
	}
	return strings.Join(parts, ",")
}

func TestUC20RemoveAndLeave(t *testing.T) {
	t.Run("UC-20 A5: an admin removes a member; every member token and API token of theirs stops working", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		ana := h.Join(team.Team, "Ana", "Member")
		token := h.Token(ana.Client)
		h.WithToken(token.Secret).Get("/api/v1/me").Status(t, 200)
		team.Delete("/api/app/members/"+ana.MemberID).Status(t, 200)
		if ana.Get("/api/app/session").Status(t, 401).Refusal(t) != "not_signed_in" {
			t.Fatal("the member token stopped working")
		}
		if h.WithToken(token.Secret).Get("/api/v1/me").Status(t, 401).Refusal(t) != "token_refused" {
			t.Fatal("the API token stopped working")
		}
		for _, m := range team.Get("/api/app/members").Status(t, 200).Get(t, "members").([]any) {
			if m.(map[string]any)["id"] == ana.MemberID {
				t.Fatal("a removed member is not listed")
			}
		}
		// Their name is free again, and they can join again as a new member (UC-02 E6).
		again := h.Join(team.Team, "Ana", "Member")
		if again.MemberID == ana.MemberID {
			t.Fatal("a new member")
		}
		team.Get("/api/app/session").Status(t, 200)
	})

	t.Run("UC-20 A5: only an admin removes a member", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		ana := h.Join(team, "Ana", "Member")
		ben := h.Join(team, "Ben", "B")
		if ana.Delete("/api/app/members/"+ben.MemberID).Status(t, 403).Refusal(t) != "admins_only" {
			t.Fatal("refused")
		}
		ben.Get("/api/app/session").Status(t, 200)
	})

	t.Run("UC-20 E3: an admin cannot remove themselves; they leave instead", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		h.Join(team, "Ana", "Member")
		if team.Delete("/api/app/members/"+team.MemberID).Status(t, 409).Refusal(t) != "cannot_remove_yourself" {
			t.Fatal("refused")
		}
		team.Get("/api/app/session").Status(t, 200)
	})

	t.Run("UC-20 A6: a member leaves; their tokens stop working", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		ana := h.Join(team, "Ana", "Member")
		token := h.Token(ana.Client)
		ana.Post("/api/app/leave", nil).Status(t, 200)
		ana.Get("/api/app/session").Status(t, 401)
		h.WithToken(token.Secret).Get("/api/v1/me").Status(t, 401)
		members := team.Get("/api/app/members").Status(t, 200).Get(t, "members").([]any)
		if len(members) != 1 {
			t.Fatalf("%d members", len(members))
		}
	})

	t.Run("UC-20 E1: the last admin cannot leave while others are in the team", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		ana := h.Join(team, "Ana", "Member")
		if team.Post("/api/app/leave", nil).Status(t, 409).Refusal(t) != "last_admin" {
			t.Fatal("refused with last_admin")
		}
		team.Get("/api/app/session").Status(t, 200)
		team.Patch("/api/app/members/"+ana.MemberID, map[string]any{"role": "admin"}).Status(t, 200)
		team.Post("/api/app/leave", nil).Status(t, 200)
		team.Get("/api/app/session").Status(t, 401)
		ana.Get("/api/app/session").Status(t, 200)
	})

	t.Run("UC-20 E1: the last admin may leave a team nobody else is in", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		team.Post("/api/app/leave", nil).Status(t, 200)
		team.Get("/api/app/session").Status(t, 401)
	})

	t.Run("UC-20 A1: a changed name stays unique in the team", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		ana := h.Join(team, "Ana", "Member")
		if ana.Patch("/api/app/members/"+ana.MemberID, map[string]any{"firstName": "teo", "lastName": "ADMIN"}).Status(t, 409).Refusal(t) != "name_taken" {
			t.Fatal("refused with name_taken")
		}
		ana.Patch("/api/app/members/"+ana.MemberID, map[string]any{"firstName": "Anna"}).Status(t, 200)
	})

	t.Run("UC-20: a member token of another team gets 404 for this team's member", func(t *testing.T) {
		h := testkit.New(t)
		a := h.CreateTeam()
		ana := h.Join(a, "Ana", "Member")
		b := h.CreateTeam(testkit.TeamOpts{Name: "Platform", FirstName: "Bea", LastName: "Other"})
		if b.Patch("/api/app/members/"+ana.MemberID, map[string]any{"gitlabUsername": "x"}).Status(t, 404).Refusal(t) != "not_found" {
			t.Fatal("not found")
		}
		b.Delete("/api/app/members/"+ana.MemberID).Status(t, 404)
		ana.Get("/api/app/session").Status(t, 200)
		for _, m := range b.Get("/api/app/members").Status(t, 200).Get(t, "members").([]any) {
			if m.(map[string]any)["id"] == ana.MemberID {
				t.Fatal("another team's member is listed")
			}
		}
	})
}

func TestUC27DeviceLink(t *testing.T) {
	t.Run("UC-27 A1: a device link opens Balto on another device as the same member, once", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		link := team.Post("/api/app/device-link", nil).Status(t, 200)
		url := link.String(t, "url")
		if !regexp.MustCompile(`^https://balto\.test/device/` + team.TeamID + `#[A-Za-z0-9_-]{43}$`).MatchString(url) {
			t.Fatalf("url %s", url)
		}
		if link.String(t, "expiresAt") != "2026-11-23T09:15:00.000Z" {
			t.Fatalf("expiresAt %s", link.String(t, "expiresAt"))
		}
		teamID, secret := testkit.ParseLink(url)
		used := h.Anonymous().Post("/api/app/device", map[string]any{"teamId": teamID, "secret": secret}).Status(t, 200)
		if used.String(t, "member.id") != team.MemberID || used.Get(t, "joinLink") != nil || used.String(t, "team.name") != "Payments" {
			t.Fatalf("got %s", used.Body)
		}
		token := used.String(t, "memberToken")
		if token == team.Token {
			t.Fatal("the other device gets its own token")
		}
		h.WithToken(token).Get("/api/app/session").Status(t, 200)
		if h.Anonymous().Post("/api/app/device", map[string]any{"teamId": teamID, "secret": secret}).Status(t, 404).Refusal(t) != "link_invalid" {
			t.Fatal("works once")
		}
		if strings.Contains(h.Dump(), secret) {
			t.Fatal("the device link's secret is stored in clear")
		}
	})

	t.Run("UC-27 E1: a device link no longer works after 15 minutes", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		teamID, secret := testkit.ParseLink(team.Post("/api/app/device-link", nil).Status(t, 200).String(t, "url"))
		h.Advance(15)
		if h.Anonymous().Post("/api/app/device", map[string]any{"teamId": teamID, "secret": secret}).Status(t, 404).Refusal(t) != "link_invalid" {
			t.Fatal("expired")
		}
	})

	t.Run("UC-27 E1: a wrong secret, or the link under another team, does not work", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		other := h.CreateTeam(testkit.TeamOpts{Name: "Platform"})
		_, secret := testkit.ParseLink(team.Post("/api/app/device-link", nil).Status(t, 200).String(t, "url"))
		h.Anonymous().Post("/api/app/device", map[string]any{"teamId": other.TeamID, "secret": secret}).Status(t, 404)
		h.Anonymous().Post("/api/app/device", map[string]any{"teamId": team.TeamID, "secret": secret + "x"}).Status(t, 404)
		h.Anonymous().Post("/api/app/device", map[string]any{"teamId": team.TeamID, "secret": team.Secret}).Status(t, 404)
		h.Anonymous().Post("/api/app/device", map[string]any{"teamId": team.TeamID, "secret": secret}).Status(t, 200)
	})

	t.Run("UC-02 A4: forgetting this device ends only its member token", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		teamID, secret := testkit.ParseLink(team.Post("/api/app/device-link", nil).Status(t, 200).String(t, "url"))
		second := h.WithToken(h.Anonymous().Post("/api/app/device", map[string]any{"teamId": teamID, "secret": secret}).Status(t, 200).String(t, "memberToken"))
		second.Post("/api/app/session/end", nil).Status(t, 200)
		second.Get("/api/app/session").Status(t, 401)
		team.Get("/api/app/session").Status(t, 200)
		// The member stays in the team.
		members := team.Get("/api/app/members").Status(t, 200).Get(t, "members").([]any)
		if len(members) != 1 {
			t.Fatalf("%d members", len(members))
		}
		tokens := h.Docs(core.CMemberTokens, store.F("memberId", store.Eq, team.MemberID))
		revoked := 0
		for _, tok := range tokens {
			if tok["revokedAt"] != nil {
				revoked++
			}
		}
		if len(tokens) != 2 || revoked != 1 {
			t.Fatalf("%d tokens, %d revoked", len(tokens), revoked)
		}
	})
}
