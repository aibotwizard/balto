package app

// Knows when each MR was last seen and which MRs Balto wants looked at again (UC-04 E3, UC-24 A4).
// Legacy freshness/freshness.ts.

import (
	"context"
	"slices"
	"time"

	"balto/internal/domain/core"
	"balto/internal/platform"
	"balto/internal/store"
)

const (
	// FreshForMinutes: no reminder is sent on an observation older than this (constitution article 10).
	FreshForMinutes = 30
	// CheckingForMinutes: after "I reviewed it" or "Check now" the MR reads "Checking" this long,
	// unless a browser answers sooner (UC-06 E3).
	CheckingForMinutes = 2
)

// IsFreshEnough is true when the MR was seen within the last 30 minutes.
func IsFreshEnough(lastSeenAt string, now time.Time) bool {
	return now.Sub(parseISO(lastSeenAt)) <= FreshForMinutes*time.Minute
}

// FreshLookView is the FreshLook schema.
type FreshLookView struct {
	WebURL      string `json:"webUrl"`
	ProjectPath string `json:"projectPath"`
	Iid         int    `json:"iid"`
	Reason      string `json:"reason"`
}

// FreshLookWanted is a fresh look Balto asks for.
type FreshLookWanted struct {
	TeamID         string
	ProjectID      string
	MergeRequestID string
	WebURL         string
	ProjectPath    string
	Iid            int
	Reason         string // missing_from_snapshot | before_reminder | member_asked
}

// WantFreshLook asks the extensions to read an MR again. One open request per MR: its id is the MR's.
func WantFreshLook(ctx context.Context, d *Deps, look FreshLookWanted) (FreshLookView, error) {
	doc := core.FreshLookDoc{TeamID: look.TeamID, ProjectID: look.ProjectID, MergeRequestID: look.MergeRequestID, WebURL: look.WebURL, ProjectPath: look.ProjectPath, Iid: look.Iid, Reason: look.Reason, WantedAt: d.NowISO()}
	if err := d.Store.Set(ctx, core.CFreshLooks, look.MergeRequestID, doc); err != nil {
		return FreshLookView{}, err
	}
	return FreshLookView{WebURL: look.WebURL, ProjectPath: look.ProjectPath, Iid: look.Iid, Reason: look.Reason}, nil
}

// AskFreshLook is UC-06 E3, UC-04 E3: a member asks for a fresh look, with "I reviewed it" or
// "Check now". Nothing about the MR is recorded: it changes when a browser has seen it. reason ""
// is member_asked.
func AskFreshLook(ctx context.Context, d *Deps, mr *core.MergeRequestDoc, reason string) error {
	if reason == "" {
		reason = "member_asked"
	}
	project, err := store.Get[core.ProjectDoc](ctx, d.Store, core.CProjects, mr.ProjectID)
	if err != nil || project == nil {
		return err
	}
	_, err = WantFreshLook(ctx, d, FreshLookWanted{TeamID: mr.TeamID, ProjectID: mr.ProjectID, MergeRequestID: mr.ID, WebURL: mr.WebURL, ProjectPath: project.GitlabPath, Iid: mr.GitlabIid, Reason: reason})
	return err
}

// AnswerFreshLook: a new observation of the MR answers the request.
func AnswerFreshLook(ctx context.Context, d *Deps, mergeRequestID string) error {
	look, err := store.Get[core.FreshLookDoc](ctx, d.Store, core.CFreshLooks, mergeRequestID)
	if err != nil {
		return err
	}
	if look != nil && look.AnsweredAt == nil {
		return d.Store.Update(ctx, core.CFreshLooks, mergeRequestID, map[string]any{"answeredAt": d.NowISO()})
	}
	return nil
}

func unansweredLooks(ctx context.Context, d *Deps, teamID string) ([]core.FreshLookDoc, error) {
	return store.Query[core.FreshLookDoc](ctx, d.Store, core.CFreshLooks, []store.Filter{store.F("teamId", store.Eq, teamID), store.F("answeredAt", store.Eq, nil)})
}

// MergeRequestsBeingChecked is UC-06 E3: the MRs of a team that a member asked to have looked at
// again, not answered yet and asked no longer than two minutes ago.
func MergeRequestsBeingChecked(ctx context.Context, d *Deps, teamID string) (map[string]bool, error) {
	looks, err := unansweredLooks(ctx, d, teamID)
	if err != nil {
		return nil, err
	}
	since := iso(d.Now().Add(-CheckingForMinutes * time.Minute))
	out := map[string]bool{}
	for _, l := range looks {
		if l.Reason == "member_asked" && l.WantedAt >= since {
			out[l.MergeRequestID] = true
		}
	}
	return out, nil
}

// FreshLooksFor are the fresh looks wanted in the projects this member is allocated to.
func FreshLooksFor(ctx context.Context, d *Deps, member *core.MemberDoc) ([]FreshLookView, error) {
	looks, err := unansweredLooks(ctx, d, member.TeamID)
	if err != nil {
		return nil, err
	}
	out := []FreshLookView{}
	for _, l := range looks {
		if slices.Contains(member.ProjectIDs, l.ProjectID) {
			out = append(out, FreshLookView{WebURL: l.WebURL, ProjectPath: l.ProjectPath, Iid: l.Iid, Reason: l.Reason})
		}
	}
	return out, nil
}

// ReaderReport is the body of POST /reader-reports.
type ReaderReport struct {
	GitlabVersion *string `json:"gitlabVersion"`
	ReaderVersion string  `json:"readerVersion"`
	Detail        string  `json:"detail"`
}

// ReportReaderOutOfDate is UC-24 E2: a reader could not find a field. Kept once per GitLab
// version and reader version.
func ReportReaderOutOfDate(ctx context.Context, d *Deps, member *core.MemberDoc, input ReaderReport) error {
	existing, err := store.Query[core.ReaderReportDoc](ctx, d.Store, core.CReaderReports, []store.Filter{store.F("teamId", store.Eq, member.TeamID)})
	if err != nil {
		return err
	}
	for _, r := range existing {
		if sameString(r.GitlabVersion, input.GitlabVersion) && r.ReaderVersion == input.ReaderVersion {
			return nil
		}
	}
	doc := core.ReaderReportDoc{TeamID: member.TeamID, GitlabVersion: input.GitlabVersion, ReaderVersion: input.ReaderVersion, Detail: input.Detail, ReportedBy: member.ID, ReportedAt: d.NowISO()}
	return d.Store.Create(ctx, core.CReaderReports, platform.RandomID(), doc)
}
