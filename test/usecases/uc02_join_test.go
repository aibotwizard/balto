package usecases

// UC-02 Join a team through its link (plan, section "The access model"). Ported from legacy
// test/use-cases/uc-02.test.ts where the behaviour survives (the limits per network address,
// sessions per device); the rest is new.

import (
	"bytes"
	"fmt"
	"strings"
	"testing"

	"balto/internal/domain/core"
	"balto/internal/testkit"
)

// network is the client's network address as the reverse proxy hands it on (UC-02 E9).
func network(n int) string { return fmt.Sprintf("203.0.113.%d", n+1) }

func TestUC02Join(t *testing.T) {
	t.Run("UC-02: a developer previews the team and joins through its link", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		preview := h.Anonymous().Post("/api/app/join/preview", map[string]any{"teamId": team.TeamID, "secret": team.Secret}).Status(t, 200)
		if preview.String(t, "teamName") != "Payments" || preview.Get(t, "memberCount") != float64(1) {
			t.Fatalf("preview %s", preview.Body)
		}
		joined := h.Anonymous().Post("/api/app/join", map[string]any{"teamId": team.TeamID, "secret": team.Secret, "firstName": " Ana ", "lastName": "Member"}).Status(t, 200)
		if joined.String(t, "member.firstName") != "Ana" || joined.String(t, "member.role") != "member" || joined.String(t, "member.status") != "active" || joined.Get(t, "member.avatarUrl") != nil {
			t.Fatalf("member %s", joined.Body)
		}
		if joined.String(t, "joinLink") != team.JoinLink || joined.String(t, "team.id") != team.TeamID || !strings.HasPrefix(joined.String(t, "memberToken"), "bm_") {
			t.Fatalf("access %s", joined.Body)
		}
		ana := h.WithToken(joined.String(t, "memberToken"))
		session := ana.Get("/api/app/session").Status(t, 200)
		if session.String(t, "member.firstName") != "Ana" || session.String(t, "team.name") != "Payments" {
			t.Fatalf("session %s", session.Body)
		}
		names := []string{}
		for _, m := range team.Get("/api/app/members").Status(t, 200).Get(t, "members").([]any) {
			names = append(names, m.(map[string]any)["firstName"].(string))
		}
		if strings.Join(names, ",") != "Ana,Teo" {
			t.Fatalf("members %v", names)
		}
		if h.Anonymous().Post("/api/app/join/preview", map[string]any{"teamId": team.TeamID, "secret": team.Secret}).Status(t, 200).Get(t, "memberCount") != float64(2) {
			t.Fatal("two members now")
		}
	})

	t.Run("UC-02 E2: a name another active member has, in any case, is refused", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		res := h.Anonymous().Post("/api/app/join", map[string]any{"teamId": team.TeamID, "secret": team.Secret, "firstName": "teo", "lastName": "ADMIN"}).Status(t, 409)
		if res.Refusal(t) != "name_taken" {
			t.Fatalf("got %s", res.Body)
		}
		h.Join(team, "Teo", "B. Admin")
		if n := len(h.Docs(core.CMembers)); n != 2 {
			t.Fatalf("%d members", n)
		}
	})

	t.Run("UC-02 E7: an empty name is refused, naming the field", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		res := h.Anonymous().Post("/api/app/join", map[string]any{"teamId": team.TeamID, "secret": team.Secret, "firstName": "Ana", "lastName": "   "}).Status(t, 400)
		if res.Refusal(t) != "name_missing" || res.String(t, "field") != "lastName" {
			t.Fatalf("got %s", res.Body)
		}
	})

	t.Run("UC-02 E1: a wrong secret, an unknown team and a rotated link get the same answer, which shows nothing of the team", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		old := team.Secret
		_, current := testkit.ParseLink(team.Post("/api/app/team/join-link", nil).Status(t, 200).String(t, "joinLink"))
		var first []byte
		for _, link := range [][2]string{{team.TeamID, current + "x"}, {"0123456789abcdef01234567", current}, {team.TeamID, old}} {
			preview := h.Anonymous().Post("/api/app/join/preview", map[string]any{"teamId": link[0], "secret": link[1]}).Status(t, 404)
			join := h.Anonymous().Post("/api/app/join", map[string]any{"teamId": link[0], "secret": link[1], "firstName": "Ana", "lastName": "Member"}).Status(t, 404)
			if first == nil {
				first = preview.Body
			}
			for _, res := range []*testkit.Response{preview, join} {
				if !bytes.Equal(res.Body, first) {
					t.Fatalf("answers differ: %s / %s", res.Body, first)
				}
				if strings.Contains(string(res.Body), "Payments") {
					t.Fatal("the answer names the team")
				}
			}
		}
		if testkit.Dig(mustJSON(t, first), "error") != "link_invalid" || testkit.Dig(mustJSON(t, first), "message") != "This link does not work any more. Ask a teammate for the current one." {
			t.Fatalf("got %s", first)
		}
		if n := len(h.Docs(core.CMembers)); n != 1 {
			t.Fatalf("%d members", n)
		}
	})

	t.Run("UC-02 E9: at most 20 wrong secrets an hour from one network address", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		from := h.Anonymous().Header("X-Forwarded-For", network(1))
		for i := 0; i < 20; i++ {
			from.Post("/api/app/join/preview", map[string]any{"teamId": team.TeamID, "secret": fmt.Sprintf("wrong%d", i)}).Status(t, 404)
		}
		refused := from.Post("/api/app/join/preview", map[string]any{"teamId": team.TeamID, "secret": team.Secret}).Status(t, 429)
		if refused.Refusal(t) != "too_many_tries" || refused.String(t, "message") != "Too many tries. Wait a few minutes and try again." {
			t.Fatalf("got %s", refused.Body)
		}
		if refused.Header.Get("Retry-After") == "" || refused.Get(t, "retryAfterSeconds").(float64) <= 0 {
			t.Fatalf("no wait stated: %v %s", refused.Header, refused.Body)
		}
		// Joining and device links are held back too; nothing was read for them.
		from.Post("/api/app/join", map[string]any{"teamId": team.TeamID, "secret": team.Secret, "firstName": "Ana", "lastName": "Member"}).Status(t, 429)
		from.Post("/api/app/device", map[string]any{"teamId": team.TeamID, "secret": "x"}).Status(t, 429)
		// Another network address and a member are not held back.
		h.Anonymous().Header("X-Forwarded-For", network(2)).Post("/api/app/join/preview", map[string]any{"teamId": team.TeamID, "secret": team.Secret}).Status(t, 200)
		team.Header("X-Forwarded-For", network(1)).Get("/api/app/session").Status(t, 200)
		h.Advance(60)
		from.Post("/api/app/join/preview", map[string]any{"teamId": team.TeamID, "secret": team.Secret}).Status(t, 200)
	})

	t.Run("UC-02 E9: a link that works is not counted among the wrong secrets", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		from := h.Anonymous().Header("X-Forwarded-For", network(1))
		for i := 0; i < 25; i++ {
			from.Post("/api/app/join/preview", map[string]any{"teamId": team.TeamID, "secret": team.Secret}).Status(t, 200)
		}
	})

	t.Run("UC-02 E9: at most 60 requests a minute without a member token or a known token, from one network address", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		from := h.Anonymous().Header("X-Forwarded-For", network(1))
		for i := 0; i < 40; i++ {
			from.Post("/api/app/join/preview", map[string]any{"teamId": team.TeamID}).Status(t, 400)
		}
		for i := 0; i < 20; i++ {
			h.WithToken(fmt.Sprintf("balto_unknown%d", i)).Header("X-Forwarded-For", network(1)).Get("/api/v1/me").Status(t, 401)
		}
		if from.Post("/api/app/join/preview", map[string]any{"teamId": team.TeamID, "secret": team.Secret}).Status(t, 429).Refusal(t) != "too_many_tries" {
			t.Fatal("the preview is held back")
		}
		if h.WithToken("balto_unknown").Header("X-Forwarded-For", network(1)).Get("/api/v1/me").Status(t, 429).Refusal(t) != "too_many_tries" {
			t.Fatal("an unknown token is held back")
		}
		from.Post("/api/app/teams", map[string]any{"name": "Platform", "firstName": "Ana", "lastName": "Member"}).Status(t, 429)
		// A member and another network address are not held back.
		team.Header("X-Forwarded-For", network(1)).Get("/api/app/session").Status(t, 200)
		h.Anonymous().Header("X-Forwarded-For", network(2)).Post("/api/app/join/preview", map[string]any{"teamId": team.TeamID, "secret": team.Secret}).Status(t, 200)
		h.Advance(1)
		from.Post("/api/app/join/preview", map[string]any{"teamId": team.TeamID, "secret": team.Secret}).Status(t, 200)
	})

	t.Run("UC-02 E9: calls with a known token are not counted", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		for i := 0; i < 70; i++ {
			h.WithToken(team.Token.Secret).Header("X-Forwarded-For", network(1)).Get("/api/v1/me").Status(t, 200)
		}
		h.Anonymous().Header("X-Forwarded-For", network(1)).Post("/api/app/join/preview", map[string]any{"teamId": team.TeamID, "secret": team.Secret}).Status(t, 200)
	})

	t.Run("UC-02 E3: a picture is accepted and served to anyone who has its address", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		picture := []byte("RIFF\x10\x00\x00\x00WEBPVP8 picture")
		joined := h.Anonymous().Post("/api/app/join", map[string]any{"teamId": team.TeamID, "secret": team.Secret, "firstName": "Ana", "lastName": "Member", "avatar": avatarBody("image/webp", picture)}).Status(t, 200)
		url := joined.String(t, "member.avatarUrl")
		if !strings.HasPrefix(url, "/avatars/") {
			t.Fatalf("avatarUrl %s", joined.Body)
		}
		served := h.Anonymous().Get(url).Status(t, 200)
		if !bytes.Equal(served.Body, picture) || served.Header.Get("Content-Type") != "image/webp" || served.Header.Get("Cache-Control") != "public, max-age=31536000, immutable" {
			t.Fatalf("served %q %v", served.Body, served.Header)
		}
		// Teammates see it in Members.
		found := false
		for _, m := range team.Get("/api/app/members").Status(t, 200).Get(t, "members").([]any) {
			found = found || m.(map[string]any)["avatarUrl"] == url
		}
		if !found {
			t.Fatal("Members shows the picture")
		}
		if h.Anonymous().Get("/avatars/0123456789abcdef01234567").Status(t, 404).Refusal(t) != "not_found" {
			t.Fatal("an unknown picture is 404")
		}
	})

	t.Run("UC-02 E3: a picture whose first bytes do not match its type, or larger than 64 KB, is refused", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		join := func(avatar map[string]any) *testkit.Response {
			return h.Anonymous().Post("/api/app/join", map[string]any{"teamId": team.TeamID, "secret": team.Secret, "firstName": "Ana", "lastName": "Member", "avatar": avatar})
		}
		for name, avatar := range map[string]map[string]any{
			"png bytes as jpeg": avatarBody("image/jpeg", pngBytes(100)),
			"text as png":       avatarBody("image/png", []byte("not a picture at all")),
			"too large":         avatarBody("image/png", pngBytes(64*1024+1)),
			"no data":           {"mime": "image/png"},
		} {
			if res := join(avatar).Status(t, 400); res.Refusal(t) != "avatar_invalid" {
				t.Fatalf("%s: %s", name, res.Body)
			}
		}
		if n := len(h.Docs(core.CMembers)) + len(h.Docs(core.CAvatars)); n != 1 {
			t.Fatalf("%d documents", n)
		}
		// Exactly 64 KB is accepted.
		join(avatarBody("image/png", pngBytes(64*1024))).Status(t, 200)
	})

	t.Run("UC-02 A7: a member adds, changes and removes their picture", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		first := team.Put("/api/app/me/avatar", avatarBody("image/png", pngBytes(50))).Status(t, 200).String(t, "avatarUrl")
		h.Anonymous().Get(first).Status(t, 200)
		second := team.Put("/api/app/me/avatar", avatarBody("image/jpeg", []byte{0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3})).Status(t, 200).String(t, "avatarUrl")
		if second == first || second == "" {
			t.Fatalf("new picture %s", second)
		}
		h.Anonymous().Get(first).Status(t, 404)
		if team.Put("/api/app/me/avatar", avatarBody("image/webp", pngBytes(50))).Status(t, 400).Refusal(t) != "avatar_invalid" {
			t.Fatal("refused")
		}
		removed := team.Put("/api/app/me/avatar", map[string]any{"remove": true}).Status(t, 200)
		if removed.Get(t, "avatarUrl") != nil {
			t.Fatalf("got %s", removed.Body)
		}
		h.Anonymous().Get(second).Status(t, 404)
		if team.Get("/api/app/session").Status(t, 200).Get(t, "member.avatarUrl") != nil {
			t.Fatal("no picture")
		}
	})

	t.Run("UC-02 A2: a second device gets its own member token for the same member", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		teamID, secret := testkit.ParseLink(team.Post("/api/app/device-link", nil).Status(t, 200).String(t, "url"))
		second := h.WithToken(h.Anonymous().Post("/api/app/device", map[string]any{"teamId": teamID, "secret": secret}).Status(t, 200).String(t, "memberToken"))
		team.Get("/api/app/session").Status(t, 200)
		if second.Get("/api/app/session").Status(t, 200).String(t, "member.id") != team.MemberID {
			t.Fatal("the same member")
		}
	})

	t.Run("UC-02 E6: a wrong, missing or API token on the app API is answered 401", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		token := h.Token(team.Client)
		for _, c := range []*testkit.Client{h.Anonymous(), h.WithToken("bm_wrong"), h.WithToken(token.Secret), h.WithToken(team.Token + "x")} {
			res := c.Get("/api/app/session").Status(t, 401)
			if res.Refusal(t) != "not_signed_in" || res.String(t, "message") != "Open your team's link to continue." {
				t.Fatalf("got %s", res.Body)
			}
		}
	})
}

func mustJSON(t *testing.T, body []byte) any {
	t.Helper()
	r := &testkit.Response{Body: body}
	var v any
	r.JSON(t, &v)
	return v
}
