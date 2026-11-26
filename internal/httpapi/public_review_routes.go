package httpapi

// The public API's review routes under /api/v1, called with a member's API token: an MR by its
// address, review plans made by another application (UC-22 A13), and the panel on the MR's
// GitLab page with the member's own actions (UC-25). Legacy http/public/routes.ts.

import (
	"context"
	"net/http"
	"strings"

	"balto/internal/app"
	"balto/internal/domain/core"
	"balto/internal/domain/timeline"
)

func unknownMergeRequest() *core.Refused {
	return core.Refuse(http.StatusNotFound, "not_found", "Balto does not know this merge request.")
}

// mergeRequestByURL is the team's MR with this GitLab address, nil when Balto does not know it.
func (s *Server) mergeRequestByURL(ctx context.Context, teamID, url string) (*core.MergeRequestDoc, error) {
	return app.MergeRequestByURL(ctx, s.d, teamID, url)
}

// publicViewContext is legacy public routes' view context: no viewer facts and no checking.
func publicViewContext(data *app.PlanData, memberID string) *app.ViewContext {
	return &app.ViewContext{Now: data.Now, Members: data.Members, Projects: data.Projects, Hours: app.HoursLookup(data.Calendar), Agreements: data.Agreements, ViewerID: memberID}
}

type setReviewerView struct {
	Username  string `json:"username"`
	FirstName string `json:"firstName"`
}

type panelView struct {
	MergeRequest  app.MergeRequestView `json:"mergeRequest"`
	HeldSince     *string              `json:"heldSince"`
	Plan          *app.PanelPlan       `json:"plan"`
	PlanChoice    *app.PanelPlanChoice `json:"planChoice"`
	ReviewOptions *app.ReviewOptions   `json:"reviewOptions"`
	SetReviewer   *setReviewerView     `json:"setReviewer"`
}

// panelOf is UC-25: what the panel on the MR's GitLab page shows to this member. The rules are in
// core; this puts their answers together.
func (s *Server) panelOf(ctx context.Context, member *core.MemberDoc, mr *core.MergeRequestDoc) (*panelView, error) {
	data, err := app.LoadPlanData(ctx, s.d, member.TeamID)
	if err != nil {
		return nil, err
	}
	viewer := member
	for i := range data.Members {
		if data.Members[i].ID == member.ID {
			viewer = &data.Members[i]
			break
		}
	}
	card := app.PlanOnCard(mr, data, member.ID)
	view := &panelView{
		MergeRequest: app.MakeMrDetail(mr, publicViewContext(data, member.ID), card),
		Plan:         app.MakePanelPlan(mr, card.Applied, data),
		PlanChoice:   app.MakePanelPlanChoice(mr, card.Applied, data, viewer),
	}
	if mr.Open && len(mr.Timeline) > 0 {
		view.HeldSince = &mr.Timeline[len(mr.Timeline)-1].StartedAt
	}
	if holdsAsReviewer(mr, member.ID) && mr.Open && stateIs(mr, timeline.StateWaitingForReview) {
		options, err := app.ReviewOptionsFor(ctx, s.d, member, mr.ID)
		if err != nil {
			return nil, err
		}
		view.ReviewOptions = &options
	}
	if toSet := core.ReviewerToSetInGitLab(mr, member.ID); toSet != nil {
		first := toSet.Username
		for _, m := range data.Members {
			if m.ID == toSet.MemberID {
				first = m.FirstName
				break
			}
		}
		view.SetReviewer = &setReviewerView{Username: toSet.Username, FirstName: first}
	}
	return view, nil
}

type publicPlanInput struct {
	ProjectPath         string          `json:"projectPath"`
	JiraKey             *string         `json:"jiraKey"`
	Title               *string         `json:"title"`
	MergeRequestURL     *string         `json:"mergeRequestUrl"`
	Mode                core.ReviewMode `json:"mode"`
	EveryPartnerReviews *bool           `json:"everyPartnerReviews"`
	People              []string        `json:"people"`
}

type panelAction struct {
	Action string                  `json:"action"`
	Choice *string                 `json:"choice"`
	To     *string                 `json:"to"`
	Reason *timeline.HandOffReason `json:"reason"`
}

func (s *Server) registerPublicReviewRoutes() {
	d := s.d

	s.handleToken("GET /api/v1/merge-requests", string(core.RightRead), func(w http.ResponseWriter, r *http.Request, tc *app.TokenContext) (any, error) {
		ctx := r.Context()
		member := tc.Member
		mr, err := s.mergeRequestByURL(ctx, member.TeamID, r.URL.Query().Get("url"))
		if err != nil {
			return nil, err
		}
		if mr == nil || mr.State == nil {
			return nil, unknownMergeRequest()
		}
		data, err := app.LoadPlanData(ctx, d, member.TeamID)
		if err != nil {
			return nil, err
		}
		return app.MakeMrDetail(mr, publicViewContext(data, member.ID), app.PlanOnCard(mr, data, member.ID)), nil
	})

	// UC-22 A13: another application makes or changes a plan with the lead's token. People are
	// named by GitLab username; the token decides who the lead is.
	s.handleToken("PUT /api/v1/review-plans", string(core.RightSync), func(w http.ResponseWriter, r *http.Request, tc *app.TokenContext) (any, error) {
		ctx := r.Context()
		body, err := parse[publicPlanInput](w, r, "PublicReviewPlanInput")
		if err != nil {
			return nil, err
		}
		member := tc.Member
		members, err := app.TeamMembers(ctx, d, member.TeamID)
		if err != nil {
			return nil, err
		}
		projects, err := app.TeamProjects(ctx, d, member.TeamID)
		if err != nil {
			return nil, err
		}
		var project *core.ProjectDoc
		wanted := strings.ToLower(strings.TrimSpace(body.ProjectPath))
		for i := range projects {
			if projects[i].ArchivedAt == nil && strings.ToLower(projects[i].GitlabPath) == wanted {
				project = &projects[i]
				break
			}
		}
		if project == nil {
			return nil, core.Refuse(http.StatusBadRequest, "unknown_project", "Balto does not track this project for your team.").WithField("projectPath")
		}
		people := []app.PlanPersonInput{}
		for _, username := range body.People {
			name := strings.ToLower(strings.TrimPrefix(strings.TrimSpace(username), "@"))
			var found *core.MemberDoc
			for i := range members {
				m := &members[i]
				if m.Status == core.MemberActive && m.GitlabUsername != nil && strings.ToLower(*m.GitlabUsername) == name {
					found = m
					break
				}
			}
			if found == nil {
				return nil, core.Refuse(http.StatusBadRequest, "unknown_member", "No member of your team has the GitLab username "+username+".").WithField("people")
			}
			people = append(people, app.PlanPersonInput{MemberID: found.ID})
		}
		var mergeRequestID *string
		if body.MergeRequestURL != nil && *body.MergeRequestURL != "" {
			mr, err := s.mergeRequestByURL(ctx, member.TeamID, *body.MergeRequestURL)
			if err != nil {
				return nil, err
			}
			if mr == nil {
				return nil, core.Refuse(http.StatusBadRequest, "unknown_merge_request", "Balto does not know this merge request.").WithField("mergeRequestUrl")
			}
			mergeRequestID = &mr.ID
		}
		every := body.EveryPartnerReviews != nil && *body.EveryPartnerReviews
		change := app.PlanChange{Mode: body.Mode, EveryPartnerReviews: &every, People: people}
		created, id, err := app.CreatePlan(ctx, d, member, app.PlanInput{PlanChange: change, ProjectID: project.ID, JiraKey: body.JiraKey, Title: body.Title, MergeRequestID: mergeRequestID})
		if err != nil {
			return nil, err
		}
		// The ticket already has a plan (E2): the same call changes it, when this member may.
		if !created {
			if err := app.ChangePlan(ctx, d, member, id, change); err != nil {
				return nil, err
			}
		}
		// A plan may make an MR that found nobody nameable, and one that still waits is named now (UC-25 step 5).
		if err := app.RetryNaming(ctx, d, member.TeamID); err != nil {
			return nil, err
		}
		if err := app.NameChosenNow(ctx, d, member.TeamID); err != nil {
			return nil, err
		}
		data, err := app.LoadPlanData(ctx, d, member.TeamID)
		if err != nil {
			return nil, err
		}
		for i := range data.Plans {
			if data.Plans[i].ID == id {
				return map[string]any{"created": created, "plan": app.MakePlanView(&data.Plans[i], data, member)}, nil
			}
		}
		return nil, notFound()
	})

	s.handleToken("GET /api/v1/panel", string(core.RightRead), func(w http.ResponseWriter, r *http.Request, tc *app.TokenContext) (any, error) {
		mr, err := s.mergeRequestByURL(r.Context(), tc.Member.TeamID, r.URL.Query().Get("url"))
		if err != nil {
			return nil, err
		}
		if mr == nil || mr.State == nil {
			return nil, unknownMergeRequest()
		}
		return s.panelOf(r.Context(), tc.Member, mr)
	})

	// UC-25 A4, UC-07, UC-10 step 3: the member's own actions, by the same rules as in the app.
	s.handleToken("POST /api/v1/merge-requests/{id}/actions", string(core.RightSync), func(w http.ResponseWriter, r *http.Request, tc *app.TokenContext) (any, error) {
		ctx := r.Context()
		body, err := parse[panelAction](w, r, "PanelAction")
		if err != nil {
			return nil, err
		}
		member := tc.Member
		id := r.PathValue("id")
		switch body.Action {
		case "commit":
			if body.Choice == nil {
				return nil, core.Refuse(http.StatusBadRequest, "choice_missing", "Choose a time to commit to.").WithField("choice")
			}
			if err := app.CommitTo(ctx, d, member, id, *body.Choice); err != nil {
				return nil, err
			}
		case "hand_off":
			if err := app.HandOff(ctx, d, member, id, app.HandOffInput{To: body.To, Reason: body.Reason}); err != nil {
				return nil, err
			}
			if err := app.RetryNaming(ctx, d, member.TeamID); err != nil { // UC-07 E1: an MR returned to "Needs reviewer" is tried at the next run
				return nil, err
			}
		default:
			if err := app.HandBack(ctx, d, member, id, nil); err != nil {
				return nil, err
			}
		}
		mr, err := app.GetMergeRequest(ctx, d, id)
		if err != nil {
			return nil, err
		}
		// The same answer whether the MR does not exist or belongs to another team.
		if mr == nil || mr.TeamID != member.TeamID || mr.State == nil {
			return nil, unknownMergeRequest()
		}
		return s.panelOf(ctx, member, mr)
	})
}
