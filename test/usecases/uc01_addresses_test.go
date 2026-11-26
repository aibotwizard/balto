package usecases

// UC-01 Set the base addresses of GitLab and Jira. Ported from legacy
// test/use-cases/uc-01.test.ts with the link-based harness.

import (
	"strings"
	"testing"

	"balto/internal/app"
	"balto/internal/domain/core"
	"balto/internal/store"
	"balto/internal/testkit"
)

func TestUC01Addresses(t *testing.T) {
	t.Run("UC-01: spellings of the same address give one normal form", func(t *testing.T) {
		for _, spelling := range []string{"https://gitlab.company.com", "https://GitLab.Company.com/", " https://gitlab.company.com:443 "} {
			if got, bad := app.NormaliseBaseAddress(spelling); got != "https://gitlab.company.com" || bad != "" {
				t.Fatalf("%q: %q %q", spelling, got, bad)
			}
		}
		if got, _ := app.NormaliseBaseAddress("https://dev.company.com:8443/gitlab/"); got != "https://dev.company.com:8443/gitlab" {
			t.Fatalf("got %q", got)
		}
		if got, _ := app.NormaliseBaseAddress("https://dev.company.com/jira"); got != "https://dev.company.com/jira" {
			t.Fatalf("got %q", got)
		}
	})

	t.Run("UC-01 E4: a malformed address, one without a scheme and one with a page path are refused", func(t *testing.T) {
		for input, want := range map[string]app.AddressError{
			"gitlab.company.com":       app.AddressNoScheme,
			"https://":                 app.AddressMalformed,
			"ftp://gitlab.company.com": app.AddressMalformed,
			"https://gitlab.company.com/group/project/-/merge_requests/7": app.AddressHasPagePath,
			"https://gitlab.company.com/dashboard":                        app.AddressHasPagePath,
			"https://gitlab.company.com/?x=1":                             app.AddressHasPagePath,
		} {
			if got, bad := app.NormaliseBaseAddress(input); bad != want || got != "" {
				t.Fatalf("%q: %q %q, want %q", input, got, bad, want)
			}
		}
	})

	t.Run("UC-01: a link lies under a base address only with the same host and sub-path", func(t *testing.T) {
		if !app.IsUnder("https://dev.company.com/gitlab", "https://dev.company.com/gitlab/a/b/-/merge_requests/1") {
			t.Fatal("under")
		}
		if app.IsUnder("https://dev.company.com/gitlab", "https://dev.company.com/gitlab-evil/a/b") {
			t.Fatal("another sub-path")
		}
		if app.IsUnder("https://gitlab.company.com", "https://gitlab.company.com.evil.org/a/b") {
			t.Fatal("another host")
		}
		if got := app.ProjectPathFromURL("https://dev.company.com/gitlab", "https://dev.company.com/gitlab/pay/api/-/merge_requests"); got != "pay/api" {
			t.Fatalf("got %q", got)
		}
	})

	t.Run("UC-01 A1: an admin types the addresses in team setup, and the change is recorded with their name", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		saved := team.Put("/api/app/team/addresses", map[string]any{"gitlabUrl": "https://GitLab.company.com/", "jiraUrl": "https://dev.company.com/jira"}).Status(t, 200)
		if string(saved.Body) != `{"outcome":"saved","gitlabUrl":"`+testkit.GitLab+`","jiraUrl":"https://dev.company.com/jira"}`+"\n" {
			t.Fatalf("got %s", saved.Body)
		}
		found := false
		for _, a := range h.Docs(core.CAudit, store.F("teamId", store.Eq, team.TeamID)) {
			found = found || (a["action"] == "addresses_set" && strings.HasPrefix(a["cause"].(string), "member:"))
		}
		if !found {
			t.Fatal("no audit entry")
		}
	})

	t.Run("UC-01 E4: http:// is accepted only after the warning", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		if team.Put("/api/app/team/addresses", map[string]any{"gitlabUrl": "http://gitlab.company.com"}).Status(t, 409).Refusal(t) != "unprotected_address" {
			t.Fatal("warned")
		}
		team.Put("/api/app/team/addresses", map[string]any{"gitlabUrl": "http://gitlab.company.com", "acceptUnprotected": true}).Status(t, 200)
	})

	t.Run("UC-01 E4: a malformed typed address is refused with the field", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		refused := team.Put("/api/app/team/addresses", map[string]any{"gitlabUrl": "gitlab.company.com"}).Status(t, 400)
		if refused.Refusal(t) != "address_no_scheme" || refused.String(t, "field") != "gitlabUrl" {
			t.Fatalf("got %s", refused.Body)
		}
	})

	t.Run("UC-01 A3: a member's address is a proposal until an admin confirms it", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		ana := h.Join(team, "Ana", "Member")
		token := h.Token(ana.Client)
		proposed := h.WithToken(token.Secret).Put("/api/v1/team/addresses", map[string]any{"gitlabUrl": testkit.GitLab}).Status(t, 200)
		if string(proposed.Body) != `{"outcome":"proposed","gitlabUrl":null,"jiraUrl":null}`+"\n" {
			t.Fatalf("got %s", proposed.Body)
		}
		settings := team.Get("/api/app/team").Status(t, 200)
		if settings.String(t, "addressProposal.kind") != "gitlab" || settings.String(t, "addressProposal.address") != testkit.GitLab || settings.String(t, "addressProposal.proposedBy") != "Ana Member" {
			t.Fatalf("got %s", settings.Body)
		}
		ana.Post("/api/app/team/address-proposal", map[string]any{"confirm": true}).Status(t, 403)
		confirmed := team.Post("/api/app/team/address-proposal", map[string]any{"confirm": true}).Status(t, 200)
		if confirmed.String(t, "gitlabUrl") != testkit.GitLab || confirmed.Get(t, "addressProposal") != nil {
			t.Fatalf("got %s", confirmed.Body)
		}
	})

	t.Run(`UC-01: an admin's token may set the addresses, so that "Take from current page" works`, func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		token := h.Token(team.Client)
		if h.WithToken(token.Secret).Put("/api/v1/team/addresses", map[string]any{"gitlabUrl": testkit.GitLab}).Status(t, 200).String(t, "outcome") != "saved" {
			t.Fatal("saved")
		}
	})

	t.Run("UC-01 A6: a changed address keeps the projects when it is the same installation", func(t *testing.T) {
		h := testkit.New(t)
		team := h.TeamWithProject()
		if team.Put("/api/app/team/addresses", map[string]any{"gitlabUrl": "https://git.company.com"}).Status(t, 409).Refusal(t) != "confirm_same_installation" {
			t.Fatal("asked")
		}
		team.Put("/api/app/team/addresses", map[string]any{"gitlabUrl": "https://git.company.com", "sameInstallation": true}).Status(t, 200)
		if n := len(team.Get("/api/app/projects").Status(t, 200).Get(t, "projects").([]any)); n != 1 {
			t.Fatalf("%d projects", n)
		}
		// The project is now known under the new address: tracking it again returns the same project.
		again := team.Post("/api/app/projects", map[string]any{"url": "https://git.company.com/payments/api"}).Status(t, 200)
		if again.String(t, "id") != team.ProjectID {
			t.Fatalf("got %s", again.Body)
		}
	})

	// The legacy test also spied on fetch to prove Balto never opens the address; the Go backend
	// has no outgoing HTTP client at all (internal/archtest keeps net/http out of internal/app).
	t.Run("UC-01 E9: an address reachable only inside the company network needs nothing special: Balto never opens it", func(t *testing.T) {
		h := testkit.New(t)
		team := h.CreateTeam()
		internal := "https://gitlab.corp.internal:8443/gitlab"
		saved := team.Put("/api/app/team/addresses", map[string]any{"gitlabUrl": internal, "jiraUrl": "https://jira.corp.internal"}).Status(t, 200)
		if saved.String(t, "outcome") != "saved" || saved.String(t, "gitlabUrl") != internal || saved.String(t, "jiraUrl") != "https://jira.corp.internal" {
			t.Fatalf("got %s", saved.Body)
		}
		team.Post("/api/app/projects", map[string]any{"url": internal + "/payments/api"}).Status(t, 200)
		token := h.Token(team.Client)
		webURL := internal + "/payments/api/-/merge_requests/7"
		sent := h.Send(token.Secret, []map[string]any{testkit.Observation(map[string]any{"gitlabUrl": internal, "webUrl": webURL})}).Status(t, 200)
		if sent.String(t, "results.0.outcome") != "stored" {
			t.Fatalf("got %s", sent.Body)
		}
	})

	t.Run("UC-01 E6: two teams may use the same GitLab address", func(t *testing.T) {
		h := testkit.New(t)
		a := h.CreateTeam()
		b := h.CreateTeam(testkit.TeamOpts{Name: "Platform", FirstName: "Ana", LastName: "Member"})
		a.Put("/api/app/team/addresses", map[string]any{"gitlabUrl": testkit.GitLab}).Status(t, 200)
		b.Put("/api/app/team/addresses", map[string]any{"gitlabUrl": testkit.GitLab}).Status(t, 200)
	})
}
