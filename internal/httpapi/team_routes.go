package httpapi

// The app API's team, members, tokens, projects, calendar, agreement and baseline (legacy
// http/app/routes.ts). The follow-up work of each legacy handler (rebuilding MRs, naming reviewers
// again, rescheduling reminders) is kept.

import (
	"context"
	"net/http"

	"balto/internal/app"
	"balto/internal/domain/core"
)

// currentTeam is the Team schema for the member's team.
func (s *Server) currentTeam(ctx context.Context, member *core.MemberDoc) (any, error) {
	return app.CurrentTeam(ctx, s.d, member)
}

// memberHandler is a handler for the active member of the request.
type memberHandler func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error)

func (s *Server) handleMember(pattern string, h memberHandler) {
	s.handle(pattern, func(w http.ResponseWriter, r *http.Request) (any, error) {
		member, err := s.member(r)
		if err != nil {
			return nil, err
		}
		return h(w, r, member)
	})
}

// applied: a calendar change that reaches into the past recomputes the clocks it touches (UC-12 A5,
// A6, step 2), the reviewer rule tries again (UC-05 E1: the calendar decides who is eligible) and
// the reminders follow the new hours (UC-09).
func (s *Server) applied(ctx context.Context, member *core.MemberDoc, recomputeFrom *string) error {
	if err := app.RecomputeClocks(ctx, s.d, member.TeamID, recomputeFrom); err != nil {
		return err
	}
	if err := app.RetryNaming(ctx, s.d, member.TeamID); err != nil {
		return err
	}
	return app.RescheduleTeam(ctx, s.d, member.TeamID)
}

// timeOffPreview is the TimeOffPreview schema.
type timeOffPreview struct {
	WorkingDays     int             `json:"workingDays"`
	BackAt          *string         `json:"backAt"`
	Backfill        bool            `json:"backfill"`
	MergesWith      []string        `json:"mergesWith"`
	HeldReviews     []app.MrSummary `json:"heldReviews"`
	SparringTickets []string        `json:"sparringTickets"`
	ThinCover       []app.ThinCover `json:"thinCover"`
}

func (s *Server) registerTeamRoutes() {
	// -------------------------------------------------------------------- team
	s.handleMember("GET /api/app/team", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		return s.currentTeam(r.Context(), member)
	})

	s.handleMember("PATCH /api/app/team", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		body, err := parse[app.TeamPatch](w, r, "TeamPatch")
		if err != nil {
			return nil, err
		}
		if err := app.PatchTeam(r.Context(), s.d, member, body); err != nil {
			return nil, err
		}
		return s.currentTeam(r.Context(), member)
	})

	s.handleMember("PUT /api/app/team/addresses", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		body, err := parse[app.AddressesInput](w, r, "AddressesInput")
		if err != nil {
			return nil, err
		}
		return app.SetAddresses(r.Context(), s.d, member, body)
	})

	s.handleMember("POST /api/app/team/address-proposal", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		body, err := parse[struct {
			Confirm bool `json:"confirm"`
		}](w, r, "ProposalDecision")
		if err != nil {
			return nil, err
		}
		if err := app.DecideAddressProposal(r.Context(), s.d, member, body.Confirm); err != nil {
			return nil, err
		}
		return s.currentTeam(r.Context(), member)
	})

	// ----------------------------------------------------------------- members
	s.handleMember("GET /api/app/members", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		members, err := app.ListMembers(r.Context(), s.d, member)
		if err != nil {
			return nil, err
		}
		return map[string]any{"members": members}, nil
	})

	s.handleMember("PATCH /api/app/members/{id}", func(w http.ResponseWriter, r *http.Request, actor *core.MemberDoc) (any, error) {
		body, err := parse[app.MemberPatch](w, r, "MemberPatch")
		if err != nil {
			return nil, err
		}
		ctx := r.Context()
		changed, err := app.PatchMember(ctx, s.d, actor, r.PathValue("id"), body)
		if err != nil {
			return nil, err
		}
		// Who a GitLab username belongs to decides authors and reviewers, so the open MRs are rebuilt.
		if body.GitlabUsername.Set {
			if err := app.ReprocessOpenMergeRequests(ctx, s.d, actor.TeamID); err != nil {
				return nil, err
			}
		}
		// UC-22 E3: someone no longer allocated to a project leaves its review plans.
		if body.ProjectIDs != nil {
			if _, err := app.LeavePlansOutsideProjects(ctx, s.d, &core.MemberDoc{ID: changed.ID, TeamID: actor.TeamID}, changed.ProjectIDs, "member:"+actor.ID); err != nil {
				return nil, err
			}
		}
		// UC-05 E1: someone may be eligible now.
		if err := app.RetryNaming(ctx, s.d, actor.TeamID); err != nil {
			return nil, err
		}
		return changed, nil
	})

	// ------------------------------------------------------------------ tokens
	s.handleMember("GET /api/app/tokens", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		scope := "mine"
		if r.URL.Query().Get("scope") == "team" {
			scope = "team"
		}
		return app.ListTokens(r.Context(), s.d, member, scope)
	})

	s.handleMember("POST /api/app/tokens", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		body, err := parse[app.TokenCreate](w, r, "TokenCreate")
		if err != nil {
			return nil, err
		}
		return app.CreateToken(r.Context(), s.d, member, body)
	})

	s.handleMember("DELETE /api/app/tokens/{id}", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		if err := app.RevokeToken(r.Context(), s.d, member, r.PathValue("id")); err != nil {
			return nil, err
		}
		return ok{true}, nil
	})

	s.handleMember("POST /api/app/tokens/{id}/exclusion", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		body, err := parse[struct {
			ExcludedFrom string `json:"excludedFrom"`
		}](w, r, "TokenExclusion")
		if err != nil {
			return nil, err
		}
		ctx := r.Context()
		affected, err := app.ExcludeTokenObservations(ctx, s.d, member, r.PathValue("id"), body.ExcludedFrom)
		if err != nil {
			return nil, err
		}
		// Rebuild the affected timelines without the excluded observations.
		for _, id := range affected {
			if err := app.ProcessMergeRequest(ctx, s.d, id); err != nil {
				return nil, err
			}
		}
		return ok{true}, nil
	})

	// ---------------------------------------------------------------- projects
	s.handleMember("GET /api/app/projects", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		projects, err := app.ListProjects(r.Context(), s.d, member)
		if err != nil {
			return nil, err
		}
		return map[string]any{"projects": projects}, nil
	})

	s.handleMember("POST /api/app/projects", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		body, err := parse[app.ProjectInput](w, r, "ProjectInput")
		if err != nil {
			return nil, err
		}
		return app.AddProject(r.Context(), s.d, member, body)
	})

	s.handleMember("PATCH /api/app/projects/{id}", func(w http.ResponseWriter, r *http.Request, admin *core.MemberDoc) (any, error) {
		body, err := parse[app.ProjectPatch](w, r, "ProjectPatch")
		if err != nil {
			return nil, err
		}
		changed, err := app.PatchProject(r.Context(), s.d, admin, r.PathValue("id"), body)
		if err != nil {
			return nil, err
		}
		if err := app.RetryNaming(r.Context(), s.d, admin.TeamID); err != nil {
			return nil, err
		}
		return changed, nil
	})

	// ---------------------------------------------------------------- calendar
	s.handleMember("GET /api/app/calendar/me", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		q := r.URL.Query()
		return app.MyCalendar(r.Context(), s.d, member, q.Get("from"), q.Get("days"))
	})

	s.handleMember("PUT /api/app/calendar/me/schedule", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		body, err := parse[app.ScheduleInput](w, r, "ScheduleInput")
		if err != nil {
			return nil, err
		}
		ctx := r.Context()
		changed, err := app.SetSchedule(ctx, s.d, member, body)
		if err != nil {
			return nil, err
		}
		if err := s.applied(ctx, member, changed.RecomputeFrom); err != nil {
			return nil, err
		}
		fresh, err := app.MemberAsStored(ctx, s.d, member)
		if err != nil {
			return nil, err
		}
		return app.MyCalendar(ctx, s.d, fresh, "", "")
	})

	s.handleMember("POST /api/app/calendar/time-off/preview", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		body, err := parse[app.TimeOffPreviewInput](w, r, "TimeOffPreviewInput")
		if err != nil {
			return nil, err
		}
		ctx := r.Context()
		effect, err := app.PreviewTimeOff(ctx, s.d, member, body)
		if err != nil {
			return nil, err
		}
		vc, err := s.viewContext(ctx, member)
		if err != nil {
			return nil, err
		}
		held := []app.MrSummary{}
		for i := range effect.HeldReviews {
			held = append(held, app.MakeMrSummary(&effect.HeldReviews[i], vc))
		}
		return timeOffPreview{WorkingDays: effect.WorkingDays, BackAt: effect.BackAt, Backfill: effect.Backfill, MergesWith: effect.MergesWith, HeldReviews: held, SparringTickets: effect.SparringTickets, ThinCover: effect.ThinCover}, nil
	})

	s.handleMember("POST /api/app/calendar/time-off", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		body, err := parse[app.TimeOffInput](w, r, "TimeOffInput")
		if err != nil {
			return nil, err
		}
		changed, err := app.AddTimeOff(r.Context(), s.d, member, body)
		if err != nil {
			return nil, err
		}
		return changed.Result, s.applied(r.Context(), member, changed.RecomputeFrom)
	})

	s.handleMember("PUT /api/app/calendar/time-off/{id}", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		body, err := parse[app.TimeOffInput](w, r, "TimeOffInput")
		if err != nil {
			return nil, err
		}
		changed, err := app.ChangeTimeOff(r.Context(), s.d, member, r.PathValue("id"), body)
		if err != nil {
			return nil, err
		}
		return changed.Result, s.applied(r.Context(), member, changed.RecomputeFrom)
	})

	s.handleMember("DELETE /api/app/calendar/time-off/{id}", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		changed, err := app.DeleteTimeOff(r.Context(), s.d, member, r.PathValue("id"))
		if err != nil {
			return nil, err
		}
		return ok{true}, s.applied(r.Context(), member, changed.RecomputeFrom)
	})

	s.handleMember("POST /api/app/calendar/away", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		body, err := parse[app.AwayInput](w, r, "AwayInput")
		if err != nil {
			return nil, err
		}
		changed, err := app.GoAway(r.Context(), s.d, member, body)
		if err != nil {
			return nil, err
		}
		return changed.Result, s.applied(r.Context(), member, changed.RecomputeFrom)
	})

	s.handleMember("POST /api/app/calendar/back", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		ctx := r.Context()
		back, err := app.ComeBack(ctx, s.d, member)
		if err != nil {
			return nil, err
		}
		if err := app.RetryNaming(ctx, s.d, member.TeamID); err != nil {
			return nil, err
		}
		return back, app.RescheduleTeam(ctx, s.d, member.TeamID)
	})

	s.handleMember("GET /api/app/calendar/availability", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		return app.Availability(r.Context(), s.d, member)
	})

	s.handleMember("PUT /api/app/calendar/capacity", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		body, err := parse[struct {
			AtCapacity bool `json:"atCapacity"`
		}](w, r, "CapacityInput")
		if err != nil {
			return nil, err
		}
		set, err := app.SetCapacity(r.Context(), s.d, member, body.AtCapacity)
		if err != nil {
			return nil, err
		}
		return set, app.RetryNaming(r.Context(), s.d, member.TeamID)
	})

	s.handleMember("GET /api/app/calendar/team", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		projects, err := app.TeamProjects(r.Context(), s.d, member.TeamID)
		if err != nil {
			return nil, err
		}
		ids, filtered := projectFilter(r, projects)
		if !filtered {
			ids = nil
		}
		q := r.URL.Query()
		return app.TeamCalendar(r.Context(), s.d, member, q.Get("from"), q.Get("days"), ids)
	})

	s.handleMember("PUT /api/app/calendar/holidays/{day}", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		body, err := parse[struct {
			Name string `json:"name"`
		}](w, r, "HolidayInput")
		if err != nil {
			return nil, err
		}
		changed, err := app.SetHoliday(r.Context(), s.d, member, r.PathValue("day"), body.Name)
		if err != nil {
			return nil, err
		}
		return changed.Result, s.applied(r.Context(), member, changed.RecomputeFrom)
	})

	s.handleMember("DELETE /api/app/calendar/holidays/{day}", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		changed, err := app.DeleteHoliday(r.Context(), s.d, member, r.PathValue("day"))
		if err != nil {
			return nil, err
		}
		return changed.Result, s.applied(r.Context(), member, changed.RecomputeFrom)
	})

	// --------------------------------------------------------------- agreement
	s.handleMember("GET /api/app/agreement", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		return app.AgreementViewFor(r.Context(), s.d, member)
	})

	s.handleMember("PUT /api/app/agreement/draft", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		body, err := parse[core.AgreementValues](w, r, "AgreementValues")
		if err != nil {
			return nil, err
		}
		if err := app.SaveDraft(r.Context(), s.d, member, body); err != nil {
			return nil, err
		}
		return app.AgreementViewFor(r.Context(), s.d, member)
	})

	s.handleMember("DELETE /api/app/agreement/draft", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		if err := app.DiscardDraft(r.Context(), s.d, member); err != nil {
			return nil, err
		}
		return app.AgreementViewFor(r.Context(), s.d, member)
	})

	s.handleMember("POST /api/app/agreement/publish", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		if _, err := app.PublishDraft(r.Context(), s.d, member); err != nil {
			return nil, err
		}
		// UC-05 precondition: MRs that waited for an agreement.
		if err := app.RetryNaming(r.Context(), s.d, member.TeamID); err != nil {
			return nil, err
		}
		return app.AgreementViewFor(r.Context(), s.d, member)
	})

	s.handleMember("GET /api/app/agreement/history", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		versions, err := app.AgreementHistory(r.Context(), s.d, member)
		if err != nil {
			return nil, err
		}
		return map[string]any{"versions": versions}, nil
	})

	// ---------------------------------------------------------------- insights
	s.handleMember("GET /api/app/insights/baseline", func(w http.ResponseWriter, r *http.Request, member *core.MemberDoc) (any, error) {
		ctx := r.Context()
		projects, err := app.TeamProjects(ctx, s.d, member.TeamID)
		if err != nil {
			return nil, err
		}
		ids, filtered := projectFilter(r, projects)
		if !filtered {
			ids = nil
		}
		return app.BaselineFor(ctx, s.d, member, projects, ids, r.URL.Query().Get("authored"))
	})
}
