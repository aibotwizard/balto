package app

// Names the reviewer of an MR that has had none for the grace period (UC-05). It gathers what
// the pure rule needs (the candidates with their calendar and load, the agreement), asks
// `ChooseReviewers`, and records the outcome: an `assign_reviewer` event that the timeline engine
// reads, the assignment with its cause, and the audit entry. Run by the worker, every minute.
// The review plan that applies (UC-22) is handed to the rule as data. Legacy assignment/name_reviewer.ts.

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"balto/internal/domain/clock"
	"balto/internal/domain/core"
	"balto/internal/domain/timeline"
	"balto/internal/platform"
	"balto/internal/store"
)

const (
	// namePerRun is how many MRs one run takes. The rest are still due at the next run, a minute later.
	namePerRun = 50
	// nameRetryMinutes: with nobody eligible and nobody known to come back, the next try is this much later.
	nameRetryMinutes = 60
)

// RecentAssignment is an assignment as the load counts it.
type RecentAssignment struct {
	MemberID   string
	AssignedAt string
}

// TeamData is what the reviewer rule reads of a team.
type TeamData struct {
	Members   []core.MemberDoc
	Calendar  CalendarData
	Agreement *core.PublishedAgreement
	Open      []core.MergeRequestDoc
	Plans     []core.ReviewPlanDoc
	Recent    []RecentAssignment
}

// LoadTeam loads what the reviewer rule reads of a team.
func LoadTeam(ctx context.Context, d *Deps, teamID string) (*TeamData, error) {
	since := iso(d.Now().Add(-time.Duration(LoadWindowDays+1) * 24 * time.Hour))
	members, err := store.Query[core.MemberDoc](ctx, d.Store, core.CMembers, []store.Filter{store.F("teamId", store.Eq, teamID)})
	if err != nil {
		return nil, err
	}
	agreements, err := PublishedAgreements(ctx, d, teamID)
	if err != nil {
		return nil, err
	}
	open, err := store.Query[core.MergeRequestDoc](ctx, d.Store, core.CMergeRequests, []store.Filter{store.F("teamId", store.Eq, teamID), store.F("open", store.Eq, true)})
	if err != nil {
		return nil, err
	}
	assignments, err := AssignmentsSince(ctx, d, teamID, since)
	if err != nil {
		return nil, err
	}
	plans, err := store.Query[core.ReviewPlanDoc](ctx, d.Store, core.CReviewPlans, []store.Filter{store.F("teamId", store.Eq, teamID), store.F("status", store.Eq, string(core.PlanActive))})
	if err != nil {
		return nil, err
	}
	calendar, err := LoadCalendar(ctx, d, teamID, members)
	if err != nil {
		return nil, err
	}
	recent := make([]RecentAssignment, 0, len(assignments))
	for _, a := range assignments {
		recent = append(recent, RecentAssignment{MemberID: a.MemberID, AssignedAt: a.AssignedAt})
	}
	// The rules of today decide who can be picked today: the version in force now.
	var agreement *core.PublishedAgreement
	if len(agreements) > 0 {
		agreement = &agreements[0]
	}
	return &TeamData{Members: members, Calendar: calendar, Agreement: agreement, Open: open, Plans: plans, Recent: recent}, nil
}

// CandidatesFor is UC-05 step 3: everyone allocated to the MR's project, with their calendar and their load right now.
func CandidatesFor(mr *core.MergeRequestDoc, team *TeamData, now time.Time) []core.Candidate {
	out := []core.Candidate{}
	for i := range team.Members {
		m := &team.Members[i]
		if m.Status != core.MemberActive || !slices.Contains(m.ProjectIDs, mr.ProjectID) {
			continue
		}
		calendar := ReviewAvailabilityOf(m, team.Calendar, now)
		own := []string{}
		for _, a := range team.Recent {
			if a.MemberID == m.ID {
				own = append(own, core.LocalDateOfInstant(a.AssignedAt))
			}
		}
		openReviews, onThisTicket := 0, 0
		for j := range team.Open {
			other := &team.Open[j]
			if other.ID == mr.ID || !IsOpenReviewOf(other, m.ID) {
				continue
			}
			openReviews++
			if mr.JiraKey != nil && other.JiraKey != nil && *other.JiraKey == *mr.JiraKey {
				onThisTicket++
			}
		}
		today, lastFive := 0, 0
		for _, day := range own {
			if day == calendar.Today {
				today++
			}
			if day >= calendar.FiveWorkingDaysFrom {
				lastFive++
			}
		}
		out = append(out, core.Candidate{
			Member:              m.ID,
			GitlabUsernameKnown: m.GitlabUsername != nil,
			// Set by a "wrong person" hand-off (UC-07 A3), which comes with the review actions.
			FlaggedCannotApprove:            false,
			AtCapacity:                      m.AtCapacitySince != nil && *m.AtCapacitySince != "",
			OpenReviews:                     openReviews,
			OpenReviewsOnThisTicket:         onThisTicket,
			AssignedToday:                   today,
			AssignedLastFiveWorkingDays:     lastFive,
			LastAssignedAt:                  m.LastReviewAssignedAt,
			WorkingMinutesBeforeNextTimeOff: calendar.WorkingMinutesBeforeNextTimeOff,
			OffUntil:                        calendar.OffUntil,
			WorkingNow:                      calendar.WorkingNow,
		})
	}
	return out
}

// personIDs are the member ids of people, without those outside the team.
func personIDs(people []timeline.Person) []string {
	out := []string{}
	for _, p := range people {
		if p.MemberID != nil {
			out = append(out, *p.MemberID)
		}
	}
	return out
}

// nameReviewer names the reviewer of one due MR, or records that nobody is eligible. True when something changed.
func nameReviewer(ctx context.Context, d *Deps, mr *core.MergeRequestDoc, team *TeamData) (bool, error) {
	now := d.Now()
	at := iso(now)
	if !mr.Open || mr.State == nil || *mr.State != timeline.StateNeedsReviewer || len(mr.Timeline) == 0 {
		return false, d.Store.Update(ctx, core.CMergeRequests, mr.ID, map[string]any{"assignDueAt": nil, "noReviewer": nil})
	}
	current := mr.Timeline[len(mr.Timeline)-1]
	since := current.StartedAt
	if team.Agreement == nil {
		// UC-05 precondition: without a published agreement Balto names nobody. Publishing one asks again.
		waiting := core.NoReviewer{Since: since, Reason: "no_agreement"}
		return false, d.Store.Update(ctx, core.CMergeRequests, mr.ID, map[string]any{"assignDueAt": nil, "noReviewer": waiting})
	}

	// UC-07 A3, E1: whoever said "wrong person" or returned this MR is not named for it again.
	assignable := core.AssignableMr{AccountableHuman: mr.Accountable, Reviewers: []timeline.Person{}, Excluded: core.ExcludedFrom(mr)}
	candidates := CandidatesFor(mr, team, now)
	rules := core.AssignmentRules{ResponseTargetMinutes: core.ResponseTargetFor(team.Agreement.Values, mr.ProjectID), OpenReviewLimit: team.Agreement.Values.OpenReviewLimit}
	// UC-05 step 1: the plan for this MR, otherwise its ticket's, otherwise the lead's general
	// sparring partner. With none, or while a plan cannot be followed yet, the mode is Anyone.
	applied := core.AppliedPlanOf(mr, team.Plans, team.Open, team.Members, core.LocalDateOfInstant(at))
	var rule *core.ReviewPlan
	if applied != nil {
		rule = applied.Rule
	}
	choice := core.ChooseReviewers(assignable, rule, candidates, rules, at)

	if choice == nil {
		// UC-05 E1: the MR stays in "Needs reviewer". Try again when the first person is back.
		returning := []core.Candidate{}
		for _, c := range candidates {
			if c.OffUntil == nil || *c.OffUntil != clock.FarFuture {
				returning = append(returning, c)
			}
		}
		back := core.BackFirst(returning, assignable)
		retryAt := iso(now.Add(nameRetryMinutes * time.Minute))
		if back != nil && back.At > at {
			retryAt = back.At
		}
		waiting := core.NoReviewer{Since: since, Reason: "nobody_eligible"}
		if back != nil {
			waiting.BackFirst = ptr(back.Member)
			waiting.BackAt = ptr(back.At)
		}
		if err := d.Store.Update(ctx, core.CMergeRequests, mr.ID, map[string]any{"assignDueAt": retryAt, "noReviewer": waiting}); err != nil {
			return false, err
		}
		before := mr.NoReviewer
		if before == nil {
			return true, nil
		}
		return before.Reason != waiting.Reason || !sameStringPtr(before.BackFirst, waiting.BackFirst) || !sameStringPtr(before.BackAt, waiting.BackAt), nil
	}

	// One reviewer, or every sparring partner when the lead asked for that (UC-22 A9).
	if len(choice.Reviewers) == 0 || len(choice.Picks) != len(choice.Reviewers) {
		return false, nil
	}
	reviewer := choice.Reviewers[0]
	followsPlan := applied != nil && (choice.Route == core.RouteSparringPartner || choice.Route == core.RoutePool || choice.Route == core.RouteStandIn)
	var via *core.AssignedVia
	if followsPlan {
		via = &core.AssignedVia{PlanID: applied.PlanID, General: applied.General, Label: applied.Label, LeadID: applied.LeadID}
		if choice.Route == core.RouteStandIn && len(applied.Partners) > 0 {
			via.StandInFor = ptr(applied.Partners[0])
		}
	}
	type namedPick struct {
		pick   core.PickExplanation
		member *core.MemberDoc
		docs   AssignmentDocuments
	}
	named := []namedPick{}
	for _, pick := range choice.Picks {
		named = append(named, namedPick{
			pick:   pick,
			member: memberIn(team.Members, pick.Member),
			docs: AssignmentDocs(NewAssignment{
				TeamID: mr.TeamID, ProjectID: mr.ProjectID, MergeRequestID: mr.ID, MemberID: pick.Member, Route: choice.Route,
				Cause: core.CauseAutoAssigned, AssignedAt: at, AssignedToday: ptr(pick.AssignedToday), AssignedLastFiveWorkingDays: ptr(pick.AssignedLastFiveWorkingDays),
			}, at),
		})
	}
	// One event per wait: a run that happens twice finds it there and names nobody again.
	eventID := fmt.Sprintf("assign_%s_%d", mr.ID, platform.MustISO(since).UnixMilli())
	action := timeline.BaltoAction{Type: timeline.ActionAssignReviewer, Reviewer: reviewer}
	if others := choice.Reviewers[1:]; len(others) > 0 {
		action.Others = append([]string{}, others...)
	}
	event := core.RawEventDoc{TeamID: mr.TeamID, MergeRequestID: mr.ID, ReportedBy: "balto", ReceivedAt: at, Source: core.SourceBaltoAction, Action: &action}
	assigned := []core.AssignedReviewer{}
	for _, a := range mr.Assigned {
		if !slices.Contains(choice.Reviewers, a.MemberID) {
			assigned = append(assigned, a)
		}
	}
	for _, n := range named {
		assigned = append(assigned, core.AssignedReviewer{MemberID: n.pick.Member, Route: choice.Route,
			AssignedToday: ptr(n.pick.AssignedToday), AssignedLastFiveWorkingDays: ptr(n.pick.AssignedLastFiveWorkingDays), Via: via})
	}
	err := d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		// Assigned this MR before, by their own or the author's choice: that assignment stands and is not counted again.
		before := make([]bool, len(named))
		for i, n := range named {
			existing, err := store.Get[core.ReviewerAssignmentDoc](ctx, tx, core.CReviewerAssignments, n.docs.ID)
			if err != nil {
				return err
			}
			before[i] = existing != nil
		}
		if err := tx.Create(ctx, core.CRawEvents, eventID, event); err != nil {
			return err
		}
		for i, n := range named {
			if !before[i] {
				if err := tx.Create(ctx, core.CReviewerAssignments, n.docs.ID, n.docs.Assignment); err != nil {
					return err
				}
			}
			if err := tx.Create(ctx, core.CAudit, n.docs.AuditID, n.docs.Audit); err != nil {
				return err
			}
			if err := tx.Update(ctx, core.CMembers, n.pick.Member, map[string]any{"lastReviewAssignedAt": LastAssigned(n.member, at)}); err != nil {
				return err
			}
		}
		return tx.Update(ctx, core.CMergeRequests, mr.ID, map[string]any{"assignDueAt": nil, "noReviewer": nil, "assigned": assigned})
	})
	if err != nil {
		if !errors.Is(err, store.ErrAlreadyExists) {
			return false, err
		}
		return false, d.Store.Update(ctx, core.CMergeRequests, mr.ID, map[string]any{"assignDueAt": nil})
	}
	// The next MR of this run sees these assignments in the load.
	for _, n := range named {
		team.Recent = append(team.Recent, RecentAssignment{MemberID: n.pick.Member, AssignedAt: at})
		if n.member != nil {
			n.member.LastReviewAssignedAt = ptr(LastAssigned(n.member, at))
		}
	}
	for i := range team.Open {
		local := &team.Open[i]
		if local.ID != mr.ID {
			continue
		}
		local.State = ptr(timeline.StateWaitingForReview)
		local.Reviewers = []timeline.Person{}
		for _, n := range named {
			p := timeline.Person{MemberID: ptr(n.pick.Member)}
			if n.member != nil {
				if n.member.GitlabUsername != nil {
					p.GitlabUsername = *n.member.GitlabUsername
				}
				p.Name = memberName(n.member)
			}
			local.Reviewers = append(local.Reviewers, p)
		}
	}
	// The intake rebuilds the MR from its events right after storing one: here too.
	if err := ProcessMergeRequest(ctx, d, mr.ID); err != nil {
		return true, err
	}
	return true, nil
}

func sameStringPtr(a, b *string) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}

// NameDueReviewers is the worker's step for UC-05: every MR whose grace period is over gets its
// reviewer. Returns how many teams had a reviewer named or an MR newly found stuck.
func NameDueReviewers(ctx context.Context, d *Deps) (int, error) {
	due, err := store.Query[core.MergeRequestDoc](ctx, d.Store, core.CMergeRequests, []store.Filter{store.F("assignDueAt", store.Lte, d.NowISO())},
		store.QueryOptions{OrderBy: "assignDueAt", Limit: namePerRun})
	if err != nil {
		return 0, err
	}
	teams := map[string]*TeamData{}
	changed := []string{}
	for i := range due {
		mr := &due[i]
		team := teams[mr.TeamID]
		if team == nil {
			if team, err = LoadTeam(ctx, d, mr.TeamID); err != nil {
				return 0, err
			}
			teams[mr.TeamID] = team
		}
		did, err := nameReviewer(ctx, d, mr, team)
		if err != nil {
			return 0, err
		}
		if did && !slices.Contains(changed, mr.TeamID) {
			changed = append(changed, mr.TeamID)
		}
	}
	for _, teamID := range changed {
		if err := TouchTeam(ctx, d, teamID); err != nil {
			return 0, err
		}
	}
	return len(changed), nil
}

// RetryNaming: something changed that may make someone eligible: an agreement was published, a
// member came back, stopped being At capacity or joined a project. The MRs that found nobody are
// tried again at the next run.
func RetryNaming(ctx context.Context, d *Deps, teamID string) error {
	open, err := store.Query[core.MergeRequestDoc](ctx, d.Store, core.CMergeRequests, []store.Filter{store.F("teamId", store.Eq, teamID), store.F("open", store.Eq, true)})
	if err != nil {
		return err
	}
	now := d.NowISO()
	for _, mr := range open {
		due := clock.FarFuture
		if mr.AssignDueAt != nil {
			due = *mr.AssignDueAt
		}
		if mr.State != nil && *mr.State == timeline.StateNeedsReviewer && mr.NoReviewer != nil && due > now {
			if err := d.Store.Update(ctx, core.CMergeRequests, mr.ID, map[string]any{"assignDueAt": now}); err != nil {
				return err
			}
		}
	}
	return nil
}

// NameChosenNow is UC-25 step 5: the lead has just chosen who reviews. The MRs of that choice
// which still wait out the grace period are named at the next run.
func NameChosenNow(ctx context.Context, d *Deps, teamID string) error {
	plans, err := store.Query[core.ReviewPlanDoc](ctx, d.Store, core.CReviewPlans, []store.Filter{store.F("teamId", store.Eq, teamID)})
	if err != nil {
		return err
	}
	open, err := store.Query[core.MergeRequestDoc](ctx, d.Store, core.CMergeRequests, []store.Filter{store.F("teamId", store.Eq, teamID), store.F("open", store.Eq, true)})
	if err != nil {
		return err
	}
	now := d.NowISO()
	for i := range open {
		mr := &open[i]
		due := ""
		if mr.AssignDueAt != nil {
			due = *mr.AssignDueAt
		}
		if mr.State != nil && *mr.State == timeline.StateNeedsReviewer && mr.NoReviewer == nil && due > now && core.PlanOf(mr, plans, open) != nil {
			if err := d.Store.Update(ctx, core.CMergeRequests, mr.ID, map[string]any{"assignDueAt": now}); err != nil {
				return err
			}
		}
	}
	return nil
}
