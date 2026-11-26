package app

// Team settings and base addresses (UC-18, UC-19, UC-01). Legacy core/teams/teams.ts, without
// what the link-based access replaced (creating and joining a team, invites and allowed domains:
// see access.go), and teamView of legacy http/views.ts.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"balto/internal/domain/core"
	"balto/internal/platform"
	"balto/internal/store"
)

// Nullable is a request field that may be absent, null or a value (TypeScript `x?: T | null`).
type Nullable[T any] struct {
	// Set is true when the field was in the request, null or not.
	Set   bool
	Value *T
}

// UnmarshalJSON is called only for a field that is present.
func (n *Nullable[T]) UnmarshalJSON(b []byte) error {
	n.Set = true
	if string(b) == "null" {
		n.Value = nil
		return nil
	}
	var v T
	if err := json.Unmarshal(b, &v); err != nil {
		return err
	}
	n.Value = &v
	return nil
}

// NullableOf is a present value.
func NullableOf[T any](v T) Nullable[T] { return Nullable[T]{Set: true, Value: &v} }

// TouchTeam raises the team's version so that open screens fetch again.
func TouchTeam(ctx context.Context, d *Deps, teamID string) error {
	return d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		team, err := store.Get[core.TeamDoc](ctx, tx, core.CTeams, teamID)
		if err != nil || team == nil {
			return err
		}
		return tx.Update(ctx, core.CTeams, teamID, map[string]any{"version": team.Version + 1})
	})
}

// RequireAdmin refuses a member who is not an admin.
func RequireAdmin(member *core.MemberDoc) error {
	if member.Role != core.RoleAdmin {
		return core.Refuse(403, "admins_only", "Only a team admin can do this.")
	}
	return nil
}

// TeamPatch is the body of PATCH /team.
type TeamPatch struct {
	Name               *string                 `json:"name"`
	AiReviewerUsername Nullable[string]        `json:"aiReviewerUsername"`
	WhoMayAddProjects  *core.WhoMayAddProjects `json:"whoMayAddProjects"`
}

// cleanUsername is `value?.trim().replace(/^@/, ”) || null`.
func cleanUsername(value *string) *string {
	if value == nil {
		return nil
	}
	v := strings.TrimPrefix(strings.TrimSpace(*value), "@")
	if v == "" {
		return nil
	}
	return &v
}

// PatchTeam changes the team's settings (admins only).
func PatchTeam(ctx context.Context, d *Deps, admin *core.MemberDoc, patch TeamPatch) error {
	if err := RequireAdmin(admin); err != nil {
		return err
	}
	change := map[string]any{}
	fields := []string{}
	if patch.Name != nil {
		name := strings.TrimSpace(*patch.Name)
		if name == "" {
			return core.Refuse(400, "name_missing", "Give the team a name.").WithField("name")
		}
		change["name"] = name
		fields = append(fields, "name")
	}
	if patch.AiReviewerUsername.Set {
		change["aiReviewerUsername"] = cleanUsername(patch.AiReviewerUsername.Value)
		fields = append(fields, "aiReviewerUsername")
	}
	if patch.WhoMayAddProjects != nil {
		change["whoMayAddProjects"] = *patch.WhoMayAddProjects
		fields = append(fields, "whoMayAddProjects")
	}
	if len(change) == 0 {
		return nil
	}
	if err := d.Store.Update(ctx, core.CTeams, admin.TeamID, change); err != nil {
		return err
	}
	if err := Audit(ctx, d, AuditInput{TeamID: admin.TeamID, Target: "team:" + admin.TeamID, Action: "team_settings_changed", Cause: "member:" + admin.ID, Detail: map[string]any{"fields": fields}}); err != nil {
		return err
	}
	return TouchTeam(ctx, d, admin.TeamID)
}

// ------------------------------------------------------------------ base addresses

const addressMessage = "Enter an address that starts with https://, without a page path."

func normaliseOrRefuse(input, field string) (string, error) {
	address, bad := NormaliseBaseAddress(input)
	if bad != "" {
		return "", core.Refuse(400, "address_"+string(bad), addressMessage).WithField(field)
	}
	return address, nil
}

// ProjectKeyID is the id of the key document that makes a GitLab project one team's.
func ProjectKeyID(d *Deps, gitlabURL, gitlabPath string) string {
	return platform.HashSecret(d.Config.Pepper, "project", gitlabURL+"|"+strings.ToLower(gitlabPath))
}

// AddressesInput is the body of PUT /team/addresses.
type AddressesInput struct {
	GitlabURL         Nullable[string] `json:"gitlabUrl"`
	JiraURL           Nullable[string] `json:"jiraUrl"`
	AcceptUnprotected bool             `json:"acceptUnprotected"`
	SameInstallation  *bool            `json:"sameInstallation"`
}

// AddressesResult is the AddressesResult schema.
type AddressesResult struct {
	Outcome   string  `json:"outcome"` // saved | proposed
	GitlabURL *string `json:"gitlabUrl"`
	JiraURL   *string `json:"jiraUrl"`
}

// typedAddress reads one field: unchanged (set false), cleared (nil) or a normal form.
func typedAddress(in Nullable[string], field string) (set bool, value *string, err error) {
	if !in.Set {
		return false, nil, nil
	}
	if in.Value == nil || strings.TrimSpace(*in.Value) == "" {
		return true, nil, nil
	}
	address, err := normaliseOrRefuse(*in.Value, field)
	if err != nil {
		return true, nil, err
	}
	return true, &address, nil
}

func sameString(a, b *string) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}

// SetAddresses is UC-01. An admin's address is saved. A member's is kept as a proposal until an
// admin confirms it (A3). Balto never opens the address: it is data for the extensions.
func SetAddresses(ctx context.Context, d *Deps, member *core.MemberDoc, input AddressesInput) (AddressesResult, error) {
	team, err := store.Get[core.TeamDoc](ctx, d.Store, core.CTeams, member.TeamID)
	if err != nil {
		return AddressesResult{}, err
	}
	if team == nil {
		return AddressesResult{}, core.Refuse(404, "not_found", "The team no longer exists.")
	}
	gitlabSet, gitlabURL, err := typedAddress(input.GitlabURL, "gitlabUrl")
	if err != nil {
		return AddressesResult{}, err
	}
	jiraSet, jiraURL, err := typedAddress(input.JiraURL, "jiraUrl")
	if err != nil {
		return AddressesResult{}, err
	}
	for _, f := range []struct {
		field string
		value *string
	}{{"gitlabUrl", gitlabURL}, {"jiraUrl", jiraURL}} {
		if f.value != nil && IsUnprotected(*f.value) && !input.AcceptUnprotected {
			return AddressesResult{}, core.Refuse(409, "unprotected_address", "Tokens and MR titles would travel unprotected on this address.").WithField(f.field)
		}
	}

	if member.Role != core.RoleAdmin {
		kind, address := "", ""
		if gitlabURL != nil {
			kind, address = "gitlab", *gitlabURL
		} else if jiraURL != nil {
			kind, address = "jira", *jiraURL
		}
		if kind == "" {
			return AddressesResult{}, core.Refuse(400, "address_missing", addressMessage)
		}
		proposal := core.AddressProposal{Kind: kind, Address: address, ProposedBy: member.ID}
		if err := d.Store.Update(ctx, core.CTeams, team.ID, map[string]any{"addressProposal": proposal}); err != nil {
			return AddressesResult{}, err
		}
		if err := Audit(ctx, d, AuditInput{TeamID: team.ID, Target: "team:" + team.ID, Action: "address_proposed", Cause: "member:" + member.ID, Detail: map[string]any{"kind": kind, "address": address}}); err != nil {
			return AddressesResult{}, err
		}
		if err := TouchTeam(ctx, d, team.ID); err != nil {
			return AddressesResult{}, err
		}
		return AddressesResult{Outcome: "proposed", GitlabURL: team.GitlabURL, JiraURL: team.JiraURL}, nil
	}

	nextGitlab, nextJira := team.GitlabURL, team.JiraURL
	if gitlabSet {
		nextGitlab = gitlabURL
	}
	if jiraSet {
		nextJira = jiraURL
	}
	gitlabChanges := !sameString(nextGitlab, team.GitlabURL)
	var projects []core.ProjectDoc
	if gitlabChanges {
		projects, err = store.Query[core.ProjectDoc](ctx, d.Store, core.CProjects, []store.Filter{store.F("teamId", store.Eq, team.ID)})
		if err != nil {
			return AddressesResult{}, err
		}
	}
	if gitlabChanges && team.GitlabURL != nil && len(projects) > 0 {
		// UC-01 A6: is it the same installation at a new address?
		if input.SameInstallation == nil {
			return AddressesResult{}, core.Refuse(409, "confirm_same_installation", "Is this the same GitLab at a new address?").WithField("gitlabUrl")
		}
		if !*input.SameInstallation || nextGitlab == nil {
			// What happens to the projects of another installation is not specified yet (UX question 7).
			return AddressesResult{}, core.Refuse(409, "other_installation_not_supported", "Moving the team to another GitLab installation is not supported yet. Archive the projects first.").WithField("gitlabUrl")
		}
	}

	err = d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		if gitlabChanges && team.GitlabURL != nil && *team.GitlabURL != "" && nextGitlab != nil && *nextGitlab != "" {
			for _, project := range projects {
				if err := tx.Delete(ctx, core.CProjectKeys, ProjectKeyID(d, *team.GitlabURL, project.GitlabPath)); err != nil {
					return err
				}
				if err := tx.Create(ctx, core.CProjectKeys, ProjectKeyID(d, *nextGitlab, project.GitlabPath), map[string]any{"teamId": team.ID, "projectId": project.ID}); err != nil {
					return err
				}
			}
		}
		if err := tx.Update(ctx, core.CTeams, team.ID, map[string]any{"gitlabUrl": nextGitlab, "jiraUrl": nextJira, "addressProposal": nil, "version": team.Version + 1}); err != nil {
			return err
		}
		return AuditInTx(ctx, tx, d, AuditInput{TeamID: team.ID, Target: "team:" + team.ID, Action: "addresses_set", Cause: "member:" + member.ID, Detail: map[string]any{"gitlabUrl": nextGitlab, "jiraUrl": nextJira}})
	})
	if err != nil {
		if errors.Is(err, store.ErrAlreadyExists) {
			return AddressesResult{}, core.Refuse(409, "project_tracked_elsewhere", "A project at the new address is already tracked by another team.")
		}
		return AddressesResult{}, fmt.Errorf("set addresses: %w", err)
	}
	return AddressesResult{Outcome: "saved", GitlabURL: nextGitlab, JiraURL: nextJira}, nil
}

// DecideAddressProposal is UC-01 A3: an admin confirms or rejects a member's proposed address.
func DecideAddressProposal(ctx context.Context, d *Deps, admin *core.MemberDoc, confirm bool) error {
	if err := RequireAdmin(admin); err != nil {
		return err
	}
	team, err := store.Get[core.TeamDoc](ctx, d.Store, core.CTeams, admin.TeamID)
	if err != nil {
		return err
	}
	if team == nil || team.AddressProposal == nil {
		return core.Refuse(404, "not_found", "There is no proposed address.")
	}
	proposal := team.AddressProposal
	if !confirm {
		if err := d.Store.Update(ctx, core.CTeams, team.ID, map[string]any{"addressProposal": nil}); err != nil {
			return err
		}
		if err := Audit(ctx, d, AuditInput{TeamID: team.ID, Target: "team:" + team.ID, Action: "address_proposal_rejected", Cause: "member:" + admin.ID}); err != nil {
			return err
		}
		return TouchTeam(ctx, d, team.ID)
	}
	same := true
	input := AddressesInput{AcceptUnprotected: true}
	if proposal.Kind == "gitlab" {
		input.GitlabURL = NullableOf(proposal.Address)
		input.SameInstallation = &same
	} else {
		input.JiraURL = NullableOf(proposal.Address)
	}
	_, err = SetAddresses(ctx, d, admin, input)
	return err
}

// ------------------------------------------------------------------ view

// TeamAddressProposalView is the proposal as the Team schema shows it, with the proposer's name.
type TeamAddressProposalView struct {
	Kind       string `json:"kind"`
	Address    string `json:"address"`
	ProposedBy string `json:"proposedBy"`
}

// TeamView is the Team schema.
type TeamView struct {
	ID                 string                   `json:"id"`
	Name               string                   `json:"name"`
	GitlabURL          *string                  `json:"gitlabUrl"`
	JiraURL            *string                  `json:"jiraUrl"`
	AiReviewerUsername *string                  `json:"aiReviewerUsername"`
	WhoMayAddProjects  core.WhoMayAddProjects   `json:"whoMayAddProjects"`
	AddressProposal    *TeamAddressProposalView `json:"addressProposal"`
	JoinLinkChangedAt  string                   `json:"joinLinkChangedAt"`
}

// MakeTeamView is legacy teamView: the team as its members see it. Never the join secret.
func MakeTeamView(team *core.TeamDoc, members []core.MemberDoc) TeamView {
	view := TeamView{
		ID:                 team.ID,
		Name:               team.Name,
		GitlabURL:          team.GitlabURL,
		JiraURL:            team.JiraURL,
		AiReviewerUsername: team.AiReviewerUsername,
		WhoMayAddProjects:  team.WhoMayAddProjects,
		JoinLinkChangedAt:  team.JoinLinkChangedAt,
	}
	if p := team.AddressProposal; p != nil {
		proposedBy := "A member"
		for _, m := range members {
			if m.ID == p.ProposedBy {
				proposedBy = m.FirstName + " " + m.LastName
			}
		}
		view.AddressProposal = &TeamAddressProposalView{Kind: p.Kind, Address: p.Address, ProposedBy: proposedBy}
	}
	return view
}

// CurrentTeam is GET /team: the member's team as its members see it.
func CurrentTeam(ctx context.Context, d *Deps, member *core.MemberDoc) (TeamView, error) {
	team, err := store.Get[core.TeamDoc](ctx, d.Store, core.CTeams, member.TeamID)
	if err != nil {
		return TeamView{}, err
	}
	if team == nil {
		// The same answer whether the thing does not exist or belongs to another team.
		return TeamView{}, core.Refuse(404, "not_found", "You do not have access to this.")
	}
	members, err := TeamMembers(ctx, d, member.TeamID)
	if err != nil {
		return TeamView{}, err
	}
	return MakeTeamView(team, members), nil
}

// MemberAsStored is the member as stored now, or the given one when it is gone.
func MemberAsStored(ctx context.Context, d *Deps, member *core.MemberDoc) (*core.MemberDoc, error) {
	fresh, err := store.Get[core.MemberDoc](ctx, d.Store, core.CMembers, member.ID)
	if err != nil || fresh == nil {
		return member, err
	}
	return fresh, nil
}
