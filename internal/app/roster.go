package app

// Members, projects and who is allocated where (UC-20, UC-21). Legacy core/roster/roster.ts.

import (
	"context"
	"errors"
	"sort"
	"strings"
	"time"

	"balto/internal/domain/core"
	"balto/internal/platform"
	"balto/internal/store"
)

// localeLess orders as JavaScript's localeCompare does for names: case first ignored, then not.
func localeLess(a, b string) bool {
	la, lb := strings.ToLower(a), strings.ToLower(b)
	if la != lb {
		return la < lb
	}
	return a < b
}

func fullName(m *core.MemberDoc) string { return m.FirstName + " " + m.LastName }

// MemberProblem is a marker shown to admins.
type MemberProblem string

// MemberViewModel is the Member schema: a member as teammates may see them. It carries no speed
// number and no reason for time off (constitution article 5). The problem markers are for admins.
type MemberViewModel struct {
	ID                    string            `json:"id"`
	FirstName             string            `json:"firstName"`
	LastName              string            `json:"lastName"`
	AvatarURL             *string           `json:"avatarUrl"`
	Role                  core.MemberRole   `json:"role"`
	Status                core.MemberStatus `json:"status"`
	GitlabUsername        *string           `json:"gitlabUsername"`
	ProjectIDs            []string          `json:"projectIds"`
	ExtensionConnected    bool              `json:"extensionConnected"`
	ExtensionLastReportAt *string           `json:"extensionLastReportAt"`
	Problems              []MemberProblem   `json:"problems"`
}

// AvatarURL is where a member's picture is served, or nil for initials.
func AvatarURL(member *core.MemberDoc) *string {
	if member.AvatarID == nil || *member.AvatarID == "" {
		return nil
	}
	url := "/avatars/" + *member.AvatarID
	return &url
}

// MemberView is legacy memberView.
func MemberView(member *core.MemberDoc, now time.Time, forAdmin bool) MemberViewModel {
	connected := member.ExtensionLastReportAt != nil && now.Sub(parseISO(*member.ExtensionLastReportAt)) < 24*time.Hour
	problems := []MemberProblem{}
	if forAdmin && member.Status == core.MemberActive {
		if member.GitlabUsername == nil {
			problems = append(problems, "gitlab_user_unknown")
		}
		if member.ExtensionLastReportAt == nil {
			problems = append(problems, "no_extension")
		}
		if len(member.ProjectIDs) == 0 {
			problems = append(problems, "no_project")
		}
	}
	projectIDs := member.ProjectIDs
	if projectIDs == nil {
		projectIDs = []string{}
	}
	return MemberViewModel{
		ID: member.ID, FirstName: member.FirstName, LastName: member.LastName, AvatarURL: AvatarURL(member),
		Role: member.Role, Status: member.Status, GitlabUsername: member.GitlabUsername, ProjectIDs: projectIDs,
		ExtensionConnected: connected, ExtensionLastReportAt: member.ExtensionLastReportAt, Problems: problems,
	}
}

// TeamMembers are the team's members who were not removed, by name.
func TeamMembers(ctx context.Context, d *Deps, teamID string) ([]core.MemberDoc, error) {
	members, err := store.Query[core.MemberDoc](ctx, d.Store, core.CMembers, []store.Filter{store.F("teamId", store.Eq, teamID)})
	if err != nil {
		return nil, err
	}
	out := []core.MemberDoc{}
	for _, m := range members {
		if m.Status != core.MemberRemoved {
			out = append(out, m)
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return localeLess(fullName(&out[i]), fullName(&out[j])) })
	return out, nil
}

// ListMembers is GET /members.
func ListMembers(ctx context.Context, d *Deps, viewer *core.MemberDoc) ([]MemberViewModel, error) {
	admin := viewer.Role == core.RoleAdmin
	members, err := TeamMembers(ctx, d, viewer.TeamID)
	if err != nil {
		return nil, err
	}
	out := []MemberViewModel{}
	for i := range members {
		if admin || members[i].Status == core.MemberActive {
			out = append(out, MemberView(&members[i], d.Now(), admin))
		}
	}
	return out, nil
}

// MemberPatch is the body of PATCH /members/{id}.
type MemberPatch struct {
	GitlabUsername Nullable[string] `json:"gitlabUsername"`
	FirstName      *string          `json:"firstName"`
	LastName       *string          `json:"lastName"`
	ProjectIDs     *[]string        `json:"projectIds"`
	Role           *core.MemberRole `json:"role"`
}

// PatchMember changes a member: their name or GitLab username (themselves or an admin), their
// projects or role (an admin).
func PatchMember(ctx context.Context, d *Deps, actor *core.MemberDoc, memberID string, patch MemberPatch) (MemberViewModel, error) {
	target, err := store.Get[core.MemberDoc](ctx, d.Store, core.CMembers, memberID)
	if err != nil {
		return MemberViewModel{}, err
	}
	if target == nil || target.TeamID != actor.TeamID || target.Status == core.MemberRemoved {
		return MemberViewModel{}, core.Refuse(404, "not_found", "There is no such member.")
	}
	self := actor.ID == target.ID
	admin := actor.Role == core.RoleAdmin
	change := map[string]any{}
	fields := []string{}
	after := *target

	if patch.FirstName != nil || patch.LastName != nil {
		if !self && !admin {
			return MemberViewModel{}, core.Refuse(403, "admins_only", "Only a team admin can do this.")
		}
		if patch.FirstName != nil {
			after.FirstName = strings.TrimSpace(*patch.FirstName)
			change["firstName"] = after.FirstName
			fields = append(fields, "firstName")
			if after.FirstName == "" {
				return MemberViewModel{}, core.Refuse(400, "name_missing", "Enter a name and a surname.").WithField("firstName")
			}
		}
		if patch.LastName != nil {
			after.LastName = strings.TrimSpace(*patch.LastName)
			change["lastName"] = after.LastName
			fields = append(fields, "lastName")
			if after.LastName == "" {
				return MemberViewModel{}, core.Refuse(400, "name_missing", "Enter a name and a surname.").WithField("firstName")
			}
		}
		// UC-20 A1: the name stays unique in the team (UC-02 E2).
		if err := checkNameFree(ctx, d.Store, target.TeamID, after.FirstName, after.LastName, target.ID); err != nil {
			return MemberViewModel{}, err
		}
	}
	if patch.GitlabUsername.Set {
		// UC-19 E4: the member types it, or the admin enters it.
		if !self && !admin {
			return MemberViewModel{}, core.Refuse(403, "admins_only", "Only a team admin can do this.")
		}
		after.GitlabUsername = cleanUsername(patch.GitlabUsername.Value)
		change["gitlabUsername"] = after.GitlabUsername
		fields = append(fields, "gitlabUsername")
	}
	if patch.ProjectIDs != nil {
		if err := RequireAdmin(actor); err != nil {
			return MemberViewModel{}, err
		}
		projects, err := store.Query[core.ProjectDoc](ctx, d.Store, core.CProjects, []store.Filter{store.F("teamId", store.Eq, actor.TeamID)})
		if err != nil {
			return MemberViewModel{}, err
		}
		known := map[string]bool{}
		for _, p := range projects {
			known[p.ID] = true
		}
		ids := []string{}
		seen := map[string]bool{}
		for _, id := range *patch.ProjectIDs {
			if !known[id] {
				return MemberViewModel{}, core.Refuse(400, "unknown_project", "One of the projects does not belong to this team.").WithField("projectIds")
			}
			if !seen[id] {
				seen[id] = true
				ids = append(ids, id)
			}
		}
		after.ProjectIDs = ids
		change["projectIds"] = ids
		fields = append(fields, "projectIds")
	}
	if patch.Role != nil && *patch.Role != target.Role {
		if err := RequireAdmin(actor); err != nil {
			return MemberViewModel{}, err
		}
		if target.Role == core.RoleAdmin {
			// UC-20 E1: the last admin cannot be demoted.
			if err := requireAnotherAdmin(ctx, d, actor.TeamID); err != nil {
				return MemberViewModel{}, err
			}
		}
		after.Role = *patch.Role
		change["role"] = *patch.Role
		fields = append(fields, "role")
	}
	if len(change) > 0 {
		if err := d.Store.Update(ctx, core.CMembers, memberID, change); err != nil {
			return MemberViewModel{}, err
		}
		if err := Audit(ctx, d, AuditInput{TeamID: actor.TeamID, Target: "member:" + memberID, Action: "member_changed", Cause: "member:" + actor.ID, Detail: map[string]any{"fields": fields}}); err != nil {
			return MemberViewModel{}, err
		}
		if err := TouchTeam(ctx, d, actor.TeamID); err != nil {
			return MemberViewModel{}, err
		}
	}
	return MemberView(&after, d.Now(), admin), nil
}

// requireAnotherAdmin refuses when the team has one active admin or none (UC-20 E1).
func requireAnotherAdmin(ctx context.Context, d *Deps, teamID string) error {
	members, err := TeamMembers(ctx, d, teamID)
	if err != nil {
		return err
	}
	admins := 0
	for _, m := range members {
		if m.Role == core.RoleAdmin && m.Status == core.MemberActive {
			admins++
		}
	}
	if admins <= 1 {
		return core.Refuse(409, "last_admin", "Name another admin first: a team needs at least one.")
	}
	return nil
}

// ------------------------------------------------------------------------ projects

// ProjectView is the Project schema.
type ProjectView struct {
	ID          string   `json:"id"`
	GitlabPath  string   `json:"gitlabPath"`
	Name        string   `json:"name"`
	Archived    bool     `json:"archived"`
	MemberIDs   []string `json:"memberIds"`
	OpenMrCount int      `json:"openMrCount"`
	Warnings    []string `json:"warnings"`
}

func contains(list []string, v string) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}

func projectView(project *core.ProjectDoc, members []core.MemberDoc, openMrCount int) ProjectView {
	memberIDs := []string{}
	for _, m := range members {
		if m.Status == core.MemberActive && contains(m.ProjectIDs, project.ID) {
			memberIDs = append(memberIDs, m.ID)
		}
	}
	warnings := []string{}
	// UC-21 E3: allowed, with a warning.
	if project.ArchivedAt == nil && len(memberIDs) < 2 {
		warnings = append(warnings, "fewer_than_two_members")
	}
	return ProjectView{ID: project.ID, GitlabPath: project.GitlabPath, Name: project.Name, Archived: project.ArchivedAt != nil, MemberIDs: memberIDs, OpenMrCount: openMrCount, Warnings: warnings}
}

// TeamProjects are the team's projects, by name.
func TeamProjects(ctx context.Context, d *Deps, teamID string) ([]core.ProjectDoc, error) {
	projects, err := store.Query[core.ProjectDoc](ctx, d.Store, core.CProjects, []store.Filter{store.F("teamId", store.Eq, teamID)})
	if err != nil {
		return nil, err
	}
	sort.SliceStable(projects, func(i, j int) bool { return localeLess(projects[i].Name, projects[j].Name) })
	return projects, nil
}

func openMergeRequests(ctx context.Context, d *Deps, teamID string) ([]core.MergeRequestDoc, error) {
	return store.Query[core.MergeRequestDoc](ctx, d.Store, core.CMergeRequests, []store.Filter{store.F("teamId", store.Eq, teamID), store.F("open", store.Eq, true)})
}

// ListProjects is GET /projects.
func ListProjects(ctx context.Context, d *Deps, viewer *core.MemberDoc) ([]ProjectView, error) {
	projects, err := TeamProjects(ctx, d, viewer.TeamID)
	if err != nil {
		return nil, err
	}
	members, err := TeamMembers(ctx, d, viewer.TeamID)
	if err != nil {
		return nil, err
	}
	open, err := openMergeRequests(ctx, d, viewer.TeamID)
	if err != nil {
		return nil, err
	}
	out := []ProjectView{}
	for i := range projects {
		count := 0
		for _, mr := range open {
			if mr.ProjectID == projects[i].ID {
				count++
			}
		}
		out = append(out, projectView(&projects[i], members, count))
	}
	return out, nil
}

// ProjectInput is the body of POST /projects.
type ProjectInput struct {
	GitlabPath *string `json:"gitlabPath"`
	URL        *string `json:"url"`
	Name       *string `json:"name"`
}

type projectKey struct {
	TeamID    string `json:"teamId"`
	ProjectID string `json:"projectId"`
}

// AddProject is UC-21: track a GitLab project. Asked for by the extension (main flow) or pasted in
// Balto (A5). Tracking the same project twice returns the project that exists.
func AddProject(ctx context.Context, d *Deps, member *core.MemberDoc, input ProjectInput) (ProjectView, error) {
	team, err := store.Get[core.TeamDoc](ctx, d.Store, core.CTeams, member.TeamID)
	if err != nil {
		return ProjectView{}, err
	}
	if team == nil {
		return ProjectView{}, core.Refuse(404, "not_found", "The team no longer exists.")
	}
	if team.WhoMayAddProjects == core.AdminsOnly { // UC-21 A6
		if err := RequireAdmin(member); err != nil {
			return ProjectView{}, err
		}
	}
	if team.GitlabURL == nil || *team.GitlabURL == "" {
		return ProjectView{}, core.Refuse(409, "no_gitlab_address", "Set the team's GitLab address first, in Team setup.")
	}
	gitlabURL := *team.GitlabURL
	path := ""
	usedURL := input.GitlabPath == nil || *input.GitlabPath == ""
	if !usedURL {
		path = NormaliseProjectPath(*input.GitlabPath)
	} else if input.URL != nil && *input.URL != "" {
		path = ProjectPathFromURL(gitlabURL, *input.URL)
	}
	if path == "" {
		field := "gitlabPath"
		if input.URL != nil && *input.URL != "" {
			field = "url"
		}
		return ProjectView{}, core.Refuse(400, "invalid_project", "Enter the project's address under "+gitlabURL+", for example "+gitlabURL+"/group/project.").WithField(field)
	}
	keyID := ProjectKeyID(d, gitlabURL, path)
	projectID := platform.RandomID()
	name := ""
	if input.Name != nil {
		name = strings.TrimSpace(*input.Name)
	}
	if name == "" {
		parts := strings.Split(path, "/")
		name = parts[len(parts)-1]
		if name == "" {
			name = path
		}
	}
	project := core.ProjectDoc{TeamID: team.ID, GitlabPath: path, Name: name, AddedBy: member.ID, CreatedAt: d.NowISO()}
	members, err := TeamMembers(ctx, d, team.ID)
	if err != nil {
		return ProjectView{}, err
	}

	err = d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		if err := tx.Create(ctx, core.CProjectKeys, keyID, projectKey{TeamID: team.ID, ProjectID: projectID}); err != nil {
			return err
		}
		if err := tx.Create(ctx, core.CProjects, projectID, project); err != nil {
			return err
		}
		// Every active member is allocated to a new project; an admin narrows it afterwards.
		for _, m := range members {
			if m.Status == core.MemberActive {
				if err := tx.Update(ctx, core.CMembers, m.ID, map[string]any{"projectIds": append(append([]string{}, m.ProjectIDs...), projectID)}); err != nil {
					return err
				}
			}
		}
		return nil
	})
	if err != nil {
		if !errors.Is(err, store.ErrAlreadyExists) {
			return ProjectView{}, err
		}
		key, err := store.Get[projectKey](ctx, d.Store, core.CProjectKeys, keyID)
		if err != nil {
			return ProjectView{}, err
		}
		if key != nil && key.TeamID == team.ID {
			existing, err := store.Get[core.ProjectDoc](ctx, d.Store, core.CProjects, key.ProjectID)
			if err != nil {
				return ProjectView{}, err
			}
			if existing != nil {
				return projectView(existing, members, 0), nil
			}
		}
		// UC-21 E1. The other team is not named: a team's data is visible only to its members.
		return ProjectView{}, core.Refuse(409, "project_tracked_elsewhere", "This project is already tracked by another team.")
	}
	if err := Audit(ctx, d, AuditInput{TeamID: team.ID, Target: "project:" + projectID, Action: "project_tracked", Cause: "member:" + member.ID, Detail: map[string]any{"gitlabPath": path}}); err != nil {
		return ProjectView{}, err
	}
	if err := TouchTeam(ctx, d, team.ID); err != nil {
		return ProjectView{}, err
	}
	allocated := make([]core.MemberDoc, len(members))
	for i, m := range members {
		if m.Status == core.MemberActive {
			m.ProjectIDs = append(append([]string{}, m.ProjectIDs...), projectID)
		}
		allocated[i] = m
	}
	project.ID = projectID
	return projectView(&project, allocated, 0), nil
}

// ProjectPatch is the body of PATCH /projects/{id}.
type ProjectPatch struct {
	Name      *string   `json:"name"`
	Archived  *bool     `json:"archived"`
	MemberIDs *[]string `json:"memberIds"`
}

// PatchProject renames, archives or allocates a project (admins only).
func PatchProject(ctx context.Context, d *Deps, admin *core.MemberDoc, projectID string, patch ProjectPatch) (ProjectView, error) {
	if err := RequireAdmin(admin); err != nil {
		return ProjectView{}, err
	}
	project, err := store.Get[core.ProjectDoc](ctx, d.Store, core.CProjects, projectID)
	if err != nil {
		return ProjectView{}, err
	}
	if project == nil || project.TeamID != admin.TeamID {
		return ProjectView{}, core.Refuse(404, "not_found", "There is no such project.")
	}
	members, err := TeamMembers(ctx, d, admin.TeamID)
	if err != nil {
		return ProjectView{}, err
	}
	change := map[string]any{}
	after := *project
	if patch.Name != nil && strings.TrimSpace(*patch.Name) != "" {
		after.Name = strings.TrimSpace(*patch.Name)
		change["name"] = after.Name
	}
	if patch.Archived != nil {
		if *patch.Archived {
			if project.ArchivedAt == nil {
				after.ArchivedAt = ptr(d.NowISO())
			}
		} else {
			after.ArchivedAt = nil
		}
		change["archivedAt"] = after.ArchivedAt
	}
	var wanted map[string]bool
	if patch.MemberIDs != nil {
		wanted = map[string]bool{}
		for _, id := range *patch.MemberIDs {
			wanted[id] = true
			found := false
			for _, m := range members {
				found = found || m.ID == id
			}
			if !found {
				return ProjectView{}, core.Refuse(400, "unknown_member", "One of the members does not belong to this team.").WithField("memberIds")
			}
		}
	}
	err = d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		if len(change) > 0 {
			if err := tx.Update(ctx, core.CProjects, projectID, change); err != nil {
				return err
			}
		}
		if wanted != nil {
			for _, m := range members {
				has := contains(m.ProjectIDs, projectID)
				if wanted[m.ID] && !has {
					if err := tx.Update(ctx, core.CMembers, m.ID, map[string]any{"projectIds": append(append([]string{}, m.ProjectIDs...), projectID)}); err != nil {
						return err
					}
				}
				if !wanted[m.ID] && has {
					if err := tx.Update(ctx, core.CMembers, m.ID, map[string]any{"projectIds": without(m.ProjectIDs, projectID)}); err != nil {
						return err
					}
				}
			}
		}
		return nil
	})
	if err != nil {
		return ProjectView{}, err
	}
	fields := []string{}
	if patch.Name != nil {
		fields = append(fields, "name")
	}
	if patch.Archived != nil {
		fields = append(fields, "archived")
	}
	if patch.MemberIDs != nil {
		fields = append(fields, "memberIds")
	}
	if err := Audit(ctx, d, AuditInput{TeamID: admin.TeamID, Target: "project:" + projectID, Action: "project_changed", Cause: "member:" + admin.ID, Detail: map[string]any{"fields": fields}}); err != nil {
		return ProjectView{}, err
	}
	if err := TouchTeam(ctx, d, admin.TeamID); err != nil {
		return ProjectView{}, err
	}
	allocated := members
	if wanted != nil {
		allocated = make([]core.MemberDoc, len(members))
		for i, m := range members {
			if wanted[m.ID] {
				if !contains(m.ProjectIDs, projectID) {
					m.ProjectIDs = append(append([]string{}, m.ProjectIDs...), projectID)
				}
			} else {
				m.ProjectIDs = without(m.ProjectIDs, projectID)
			}
			allocated[i] = m
		}
	}
	open, err := openMergeRequests(ctx, d, admin.TeamID)
	if err != nil {
		return ProjectView{}, err
	}
	count := 0
	for _, mr := range open {
		if mr.ProjectID == projectID {
			count++
		}
	}
	return projectView(&after, allocated, count), nil
}

func without(list []string, v string) []string {
	out := []string{}
	for _, x := range list {
		if x != v {
			out = append(out, x)
		}
	}
	return out
}
