package app

// The working agreement (UC-03): the team's published versions and the one draft of the next.
// Each published version is kept for good; a review is governed by the version that was in force
// when it was requested. The rules themselves are in core/agreement_rules.go and are pure.
// Legacy core/roster/agreement.ts.

import (
	"context"
	"sort"
	"strconv"

	"balto/internal/domain/core"
	"balto/internal/store"
)

func draftID(teamID string) string { return teamID + "_draft" }

func versionID(teamID string, version int) string { return teamID + "_v" + strconv.Itoa(version) }

func nameOrFormer(members []core.MemberDoc, id *string) string {
	if id != nil {
		for i := range members {
			if members[i].ID == *id {
				return fullName(&members[i])
			}
		}
	}
	return "A former member"
}

// ChangeView is the AgreementChange schema.
type ChangeView struct {
	Field       core.ChangeField `json:"field"`
	ProjectName *string          `json:"projectName"`
	From        *string          `json:"from"`
	To          *string          `json:"to"`
}

// VersionView is the AgreementVersion schema.
type VersionView struct {
	Version     int                  `json:"version"`
	PublishedAt string               `json:"publishedAt"`
	PublishedBy string               `json:"publishedBy"`
	Values      core.AgreementValues `json:"values"`
	Changes     []ChangeView         `json:"changes"`
}

// DraftView says who edits the draft.
type DraftView struct {
	By    string `json:"by"`
	Since string `json:"since"`
	Mine  bool   `json:"mine"`
}

// ProjectRef is a project's id and name.
type ProjectRef struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// AgreementView is the Agreement schema.
type AgreementView struct {
	Current     *VersionView                   `json:"current"`
	Draft       *DraftView                     `json:"draft"`
	Values      core.AgreementValues           `json:"values"`
	Defaults    core.AgreementValues           `json:"defaults"`
	Ranges      map[string]core.AgreementRange `json:"ranges"`
	CanEdit     bool                           `json:"canEdit"`
	MemberCount int                            `json:"memberCount"`
	Projects    []ProjectRef                   `json:"projects"`
	Changes     []ChangeView                   `json:"changes"`
	Preview     core.AgreementPreview          `json:"preview"`
}

type loadedAgreements struct {
	versions []core.AgreementVersionDoc // published, newest first
	draft    *core.AgreementVersionDoc
}

func splitAgreements(docs []core.AgreementVersionDoc) loadedAgreements {
	out := loadedAgreements{versions: []core.AgreementVersionDoc{}}
	for i := range docs {
		if docs[i].Version != nil && docs[i].PublishedAt != nil {
			out.versions = append(out.versions, docs[i])
		}
	}
	sort.SliceStable(out.versions, func(i, j int) bool { return *out.versions[i].Version > *out.versions[j].Version })
	for i := range docs {
		if docs[i].Version == nil {
			out.draft = &docs[i]
			break
		}
	}
	return out
}

func loadAgreements(ctx context.Context, r store.Reader, teamID string) (loadedAgreements, error) {
	docs, err := store.Query[core.AgreementVersionDoc](ctx, r, core.CAgreementVersions, []store.Filter{store.F("teamId", store.Eq, teamID)})
	if err != nil {
		return loadedAgreements{}, err
	}
	return splitAgreements(docs), nil
}

// PublishedAgreements are the team's published versions, newest first, for whoever needs the
// version that governs a review.
func PublishedAgreements(ctx context.Context, d *Deps, teamID string) ([]core.PublishedAgreement, error) {
	loaded, err := loadAgreements(ctx, d.Store, teamID)
	if err != nil {
		return nil, err
	}
	out := []core.PublishedAgreement{}
	for _, v := range loaded.versions {
		out = append(out, core.PublishedAgreement{Version: *v.Version, PublishedAt: *v.PublishedAt, Values: v.Values})
	}
	return out, nil
}

func changeViews(changes []core.AgreementChange, projects []core.ProjectDoc) []ChangeView {
	out := []ChangeView{}
	for _, c := range changes {
		view := ChangeView{Field: c.Field, From: c.From, To: c.To}
		if c.ProjectID != nil {
			name := "A removed project"
			for _, p := range projects {
				if p.ID == *c.ProjectID {
					name = p.Name
				}
			}
			view.ProjectName = &name
		}
		out = append(out, view)
	}
	return out
}

func versionView(doc *core.AgreementVersionDoc, members []core.MemberDoc, projects []core.ProjectDoc) VersionView {
	return VersionView{Version: *doc.Version, PublishedAt: *doc.PublishedAt, PublishedBy: nameOrFormer(members, doc.PublishedBy), Values: doc.Values, Changes: changeViews(doc.Changes, projects)}
}

// AgreementViewFor is UC-03 steps 1 and 2: what the agreement screen shows to this member.
func AgreementViewFor(ctx context.Context, d *Deps, viewer *core.MemberDoc) (AgreementView, error) {
	loaded, err := loadAgreements(ctx, d.Store, viewer.TeamID)
	if err != nil {
		return AgreementView{}, err
	}
	members, err := store.Query[core.MemberDoc](ctx, d.Store, core.CMembers, []store.Filter{store.F("teamId", store.Eq, viewer.TeamID)})
	if err != nil {
		return AgreementView{}, err
	}
	projects, err := store.Query[core.ProjectDoc](ctx, d.Store, core.CProjects, []store.Filter{store.F("teamId", store.Eq, viewer.TeamID)})
	if err != nil {
		return AgreementView{}, err
	}
	holidays, err := store.Query[core.TeamHolidayDoc](ctx, d.Store, core.CTeamHolidays, []store.Filter{store.F("teamId", store.Eq, viewer.TeamID)})
	if err != nil {
		return AgreementView{}, err
	}
	mrs, err := store.Query[core.MergeRequestDoc](ctx, d.Store, core.CMergeRequests, []store.Filter{store.F("teamId", store.Eq, viewer.TeamID)})
	if err != nil {
		return AgreementView{}, err
	}
	var current *core.AgreementVersionDoc
	if len(loaded.versions) > 0 {
		current = &loaded.versions[0]
	}
	draft := loaded.draft
	mine := draft != nil && draft.DraftBy != nil && *draft.DraftBy == viewer.ID
	// A draft is its admin's own until it is published: everyone else sees the version in force.
	values := core.DefaultAgreement
	if mine {
		values = draft.Values
	} else if current != nil {
		values = current.Values
	}
	active := 0
	for _, m := range members {
		if m.Status == core.MemberActive {
			active++
		}
	}
	history := []core.PastReview{}
	for i := range mrs {
		requestedAt := core.ReviewRequestedAt(&mrs[i])
		if requestedAt != nil && mrs[i].FirstResponseMinutes != nil {
			history = append(history, core.PastReview{ProjectID: mrs[i].ProjectID, RequestedAt: *requestedAt, FirstResponseMinutes: *mrs[i].FirstResponseMinutes})
		}
	}
	view := AgreementView{
		Values:      values,
		Defaults:    core.DefaultAgreement,
		Ranges:      core.AgreementRanges,
		CanEdit:     viewer.Role == core.RoleAdmin && (draft == nil || mine),
		MemberCount: active,
		Projects:    []ProjectRef{},
		Changes:     []ChangeView{},
	}
	if current != nil {
		v := versionView(current, members, projects)
		view.Current = &v
	}
	if draft != nil {
		since := ""
		if draft.DraftSince != nil {
			since = *draft.DraftSince
		}
		view.Draft = &DraftView{By: nameOrFormer(members, draft.DraftBy), Since: since, Mine: mine}
	}
	for _, p := range projects {
		if p.ArchivedAt == nil {
			view.Projects = append(view.Projects, ProjectRef{ID: p.ID, Name: p.Name})
		}
	}
	sort.SliceStable(view.Projects, func(i, j int) bool { return localeLess(view.Projects[i].Name, view.Projects[j].Name) })
	if mine && current != nil {
		view.Changes = changeViews(core.AgreementChanges(current.Values, draft.Values), projects)
	}
	var published *core.AgreementValues
	if current != nil {
		published = &current.Values
	}
	days := []string{}
	for _, h := range holidays {
		days = append(days, h.Day)
	}
	view.Preview = core.PreviewAgreement(values, published, history, core.PreviewContext{Now: d.Now(), Holidays: days, ActiveMembers: active})
	return view, nil
}

func mustOwnDraft(draft *core.AgreementVersionDoc, admin *core.MemberDoc, members []core.MemberDoc) error {
	if draft != nil && (draft.DraftBy == nil || *draft.DraftBy != admin.ID) {
		owner := nameOrFormer(members, draft.DraftBy)
		return core.Refuse(409, "draft_by_another_admin", owner+" is editing a draft. It is read only until it is published or discarded.")
	}
	return nil
}

func draftOwnerCheck(ctx context.Context, tx store.Tx, draft *core.AgreementVersionDoc, admin *core.MemberDoc) error {
	var members []core.MemberDoc
	if draft != nil && (draft.DraftBy == nil || *draft.DraftBy != admin.ID) {
		var err error
		if members, err = store.Query[core.MemberDoc](ctx, tx, core.CMembers, []store.Filter{store.F("teamId", store.Eq, admin.TeamID)}); err != nil {
			return err
		}
	}
	return mustOwnDraft(draft, admin, members)
}

// SaveDraft is UC-03 step 1: keep the admin's draft of the next version. An invalid value is refused with its range (E1).
func SaveDraft(ctx context.Context, d *Deps, admin *core.MemberDoc, input core.AgreementValues) error {
	if err := RequireAdmin(admin); err != nil {
		return err
	}
	values := core.Normalised(input)
	if invalid := core.InvalidValue(values); invalid != nil {
		return core.Refuse(400, invalid.Code, invalid.Message).WithField(invalid.Field)
	}
	projects, err := store.Query[core.ProjectDoc](ctx, d.Store, core.CProjects, []store.Filter{store.F("teamId", store.Eq, admin.TeamID)})
	if err != nil {
		return err
	}
	for _, target := range values.ProjectResponseTargets {
		found := false
		for _, p := range projects {
			found = found || (p.ID == target.ProjectID && p.ArchivedAt == nil)
		}
		if !found {
			return core.Refuse(400, "unknown_project", "A response target names a project this team does not track.").WithField("projectResponseTargets")
		}
	}
	return d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		draft, err := store.Get[core.AgreementVersionDoc](ctx, tx, core.CAgreementVersions, draftID(admin.TeamID))
		if err != nil {
			return err
		}
		if err := draftOwnerCheck(ctx, tx, draft, admin); err != nil {
			return err
		}
		since := d.NowISO()
		if draft != nil && draft.DraftSince != nil {
			since = *draft.DraftSince
		}
		doc := core.AgreementVersionDoc{TeamID: admin.TeamID, Values: values, Changes: []core.AgreementChange{}, DraftBy: &admin.ID, DraftSince: &since}
		return tx.Set(ctx, core.CAgreementVersions, draftID(admin.TeamID), doc)
	})
}

// DiscardDraft throws the admin's draft away.
func DiscardDraft(ctx context.Context, d *Deps, admin *core.MemberDoc) error {
	if err := RequireAdmin(admin); err != nil {
		return err
	}
	return d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		draft, err := store.Get[core.AgreementVersionDoc](ctx, tx, core.CAgreementVersions, draftID(admin.TeamID))
		if err != nil {
			return err
		}
		if err := draftOwnerCheck(ctx, tx, draft, admin); err != nil {
			return err
		}
		if draft != nil {
			return tx.Delete(ctx, core.CAgreementVersions, draftID(admin.TeamID))
		}
		return nil
	})
}

// PublishDraft is UC-03 step 3: the draft becomes the next version. It governs the reviews
// requested from now on (step 4); the versions before it stay as they are. Rules that leave nobody
// eligible are not published (E2).
func PublishDraft(ctx context.Context, d *Deps, admin *core.MemberDoc) (int, error) {
	if err := RequireAdmin(admin); err != nil {
		return 0, err
	}
	var version int
	err := d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		loaded, err := loadAgreements(ctx, tx, admin.TeamID)
		if err != nil {
			return err
		}
		team, err := store.Get[core.TeamDoc](ctx, tx, core.CTeams, admin.TeamID)
		if err != nil {
			return err
		}
		members, err := store.Query[core.MemberDoc](ctx, tx, core.CMembers, []store.Filter{store.F("teamId", store.Eq, admin.TeamID)})
		if err != nil {
			return err
		}
		draft := loaded.draft
		if err := mustOwnDraft(draft, admin, members); err != nil {
			return err
		}
		if draft == nil {
			return core.Refuse(409, "no_draft", "There is no draft to publish.")
		}
		if blocked := core.NobodyEligible(draft.Values); blocked != nil {
			return core.Refuse(409, "nobody_eligible", blocked.Message).WithField(blocked.Field)
		}
		var current *core.AgreementVersionDoc
		if len(loaded.versions) > 0 {
			current = &loaded.versions[0]
		}
		changes := []core.AgreementChange{}
		if current != nil {
			changes = core.AgreementChanges(current.Values, draft.Values)
			if len(changes) == 0 {
				return core.Refuse(409, "nothing_changed", "This draft changes nothing. Change a value, or discard the draft.")
			}
		}
		version = 1
		if current != nil {
			version = *current.Version + 1
		}
		now := d.NowISO()
		doc := core.AgreementVersionDoc{TeamID: admin.TeamID, Version: &version, Values: draft.Values, Changes: changes, PublishedAt: &now, PublishedBy: &admin.ID}
		if err := tx.Create(ctx, core.CAgreementVersions, versionID(admin.TeamID, version), doc); err != nil {
			return err
		}
		if err := tx.Delete(ctx, core.CAgreementVersions, draft.ID); err != nil {
			return err
		}
		changed := []core.ChangeField{}
		for _, c := range changes {
			changed = append(changed, c.Field)
		}
		if err := AuditInTx(ctx, tx, d, AuditInput{TeamID: admin.TeamID, Target: "team:" + admin.TeamID, Action: "agreement_published", Cause: "member:" + admin.ID, Detail: map[string]any{"version": version, "changed": changed}}); err != nil {
			return err
		}
		// Open screens pick the new version up.
		if team != nil {
			return tx.Update(ctx, core.CTeams, admin.TeamID, map[string]any{"version": team.Version + 1})
		}
		return nil
	})
	return version, err
}

// AgreementHistory is UC-03 step 4: every published version, newest first.
func AgreementHistory(ctx context.Context, d *Deps, viewer *core.MemberDoc) ([]VersionView, error) {
	loaded, err := loadAgreements(ctx, d.Store, viewer.TeamID)
	if err != nil {
		return nil, err
	}
	members, err := store.Query[core.MemberDoc](ctx, d.Store, core.CMembers, []store.Filter{store.F("teamId", store.Eq, viewer.TeamID)})
	if err != nil {
		return nil, err
	}
	projects, err := store.Query[core.ProjectDoc](ctx, d.Store, core.CProjects, []store.Filter{store.F("teamId", store.Eq, viewer.TeamID)})
	if err != nil {
		return nil, err
	}
	out := []VersionView{}
	for i := range loaded.versions {
		out = append(out, versionView(&loaded.versions[i], members, projects))
	}
	return out, nil
}
