package app

// Rebuilds one MR's state, holder and timeline from its stored events (UC-04 steps 4 and 5).
// Run by the intake right after it stores an observation, and after every change the timelines
// depend on. It derives everything again from the events, so running it twice changes nothing.
// Legacy intake/process.ts.

import (
	"context"
	"encoding/json"
	"errors"
	"sort"
	"strings"
	"time"

	"balto/internal/domain/core"
	"balto/internal/domain/timeline"
	"balto/internal/store"
)

// largerMrLines: an approval without comments is a health signal on MRs at least this large.
const largerMrLines = 200

// GraceMinutes is UC-05: an MR that is ready may stay without a named reviewer this long before Balto names one.
const GraceMinutes = 5

// recordChosenInGitLab is UC-05 A1, E2: a reviewer set in GitLab is an assignment like any other,
// recorded as the author's choice. A person Balto named and who is then set in GitLab too is not
// recorded twice. History imports are left out: their reviews were assigned long before Balto counted any.
func recordChosenInGitLab(ctx context.Context, d *Deps, mr *core.MergeRequestDoc, members []core.MemberDoc, latest *timeline.MrObservation) ([]core.AssignedReviewer, error) {
	assigned := append([]core.AssignedReviewer{}, mr.Assigned...)
	if latest.Trigger == timeline.TriggerHistoryImport {
		return assigned, nil
	}
	now := d.NowISO()
	// GitLab times the request for review: that is when the review was assigned.
	requested := ""
	for _, a := range latest.Activity {
		if a.Kind == timeline.ActivityReviewRequested && a.At <= now && a.At > requested {
			requested = a.At
		}
	}
	for _, reviewer := range latest.Reviewers {
		if reviewer.User.IsBot {
			continue
		}
		var member *core.MemberDoc
		for i := range members {
			m := &members[i]
			if m.Status == core.MemberActive && m.GitlabUsername != nil && strings.EqualFold(*m.GitlabUsername, reviewer.User.Username) {
				member = m
				break
			}
		}
		if member == nil {
			continue
		}
		already := false
		for _, a := range assigned {
			already = already || a.MemberID == member.ID
		}
		if already {
			continue
		}
		assignedAt := requested
		if assignedAt == "" {
			assignedAt = now
		}
		docs := AssignmentDocs(NewAssignment{TeamID: mr.TeamID, ProjectID: mr.ProjectID, MergeRequestID: mr.ID, MemberID: member.ID, Route: core.RouteChosenByAuthor, Cause: core.CauseAuthorChose, AssignedAt: assignedAt}, now)
		err := d.Store.Create(ctx, core.CReviewerAssignments, docs.ID, docs.Assignment)
		if err == nil {
			if err := d.Store.Create(ctx, core.CAudit, docs.AuditID, docs.Audit); err != nil {
				return nil, err
			}
			if err := d.Store.Update(ctx, core.CMembers, member.ID, map[string]any{"lastReviewAssignedAt": LastAssigned(member, assignedAt)}); err != nil {
				return nil, err
			}
			assigned = append(assigned, core.AssignedReviewer{MemberID: member.ID, Route: core.RouteChosenByAuthor})
			continue
		}
		if !errors.Is(err, store.ErrAlreadyExists) {
			return nil, err
		}
		// Assigned before, and this document did not know it yet: keep the route it was assigned by.
		existing, err := store.Get[core.ReviewerAssignmentDoc](ctx, d.Store, core.CReviewerAssignments, docs.ID)
		if err != nil {
			return nil, err
		}
		route := core.RouteChosenByAuthor
		if existing != nil {
			route = existing.Route
		}
		assigned = append(assigned, core.AssignedReviewer{MemberID: member.ID, Route: route})
	}
	return assigned, nil
}

// hasChosenPlan is UC-25 step 5: a review plan of the MR or of its ticket applies. A general
// sparring partner is no choice made for this work.
func hasChosenPlan(ctx context.Context, d *Deps, mr *core.MergeRequestDoc) (bool, error) {
	plans, err := store.Query[core.ReviewPlanDoc](ctx, d.Store, core.CReviewPlans, []store.Filter{store.F("teamId", store.Eq, mr.TeamID)})
	if err != nil {
		return false, err
	}
	anyPlan := false
	for _, p := range plans {
		anyPlan = anyPlan || (p.Status == core.PlanActive && p.ProjectID == mr.ProjectID)
	}
	if !anyPlan {
		return false, nil
	}
	open, err := TeamOpenMergeRequests(ctx, d, mr.TeamID)
	if err != nil {
		return false, err
	}
	return core.PlanOf(mr, plans, open) != nil, nil
}

// withPatch is {...doc, ...patch}: the document as it is once the patch is written.
func withPatch(doc *core.MergeRequestDoc, patch map[string]any) (*core.MergeRequestDoc, error) {
	base, err := json.Marshal(doc)
	if err != nil {
		return nil, err
	}
	var merged map[string]any
	if err := json.Unmarshal(base, &merged); err != nil {
		return nil, err
	}
	encodedPatch, err := json.Marshal(patch)
	if err != nil {
		return nil, err
	}
	var plain map[string]any
	if err := json.Unmarshal(encodedPatch, &plain); err != nil {
		return nil, err
	}
	for k, v := range plain {
		merged[k] = v
	}
	encoded, err := json.Marshal(merged)
	if err != nil {
		return nil, err
	}
	var out core.MergeRequestDoc
	if err := json.Unmarshal(encoded, &out); err != nil {
		return nil, err
	}
	out.ID = doc.ID
	return &out, nil
}

func activityTimes(latest *timeline.MrObservation, kind timeline.ActivityKind) []string {
	out := []string{}
	for _, a := range latest.Activity {
		if a.Kind == kind {
			out = append(out, a.At)
		}
	}
	sort.Strings(out)
	return out
}

// ProcessMergeRequest rebuilds one MR from its events.
func ProcessMergeRequest(ctx context.Context, d *Deps, mergeRequestID string) error {
	mr, err := store.Get[core.MergeRequestDoc](ctx, d.Store, core.CMergeRequests, mergeRequestID)
	if err != nil || mr == nil {
		return err
	}
	stored, err := store.Query[core.RawEventDoc](ctx, d.Store, core.CRawEvents, []store.Filter{store.F("mergeRequestId", store.Eq, mergeRequestID)})
	if err != nil {
		return err
	}
	members, err := store.Query[core.MemberDoc](ctx, d.Store, core.CMembers, []store.Filter{store.F("teamId", store.Eq, mr.TeamID)})
	if err != nil {
		return err
	}
	exclusions, err := store.Query[core.TokenExclusionDoc](ctx, d.Store, core.CTokenExclusions, []store.Filter{store.F("teamId", store.Eq, mr.TeamID)})
	if err != nil {
		return err
	}
	// Working days, time off and holidays from the calendar (UC-12, decision D16).
	calendar, err := LoadCalendar(ctx, d, mr.TeamID, members)
	if err != nil {
		return err
	}
	hours := HoursLookup(calendar)

	excluded := func(e *core.RawEventDoc) bool {
		for _, x := range exclusions {
			if e.ApiTokenID != nil && x.ApiTokenID == *e.ApiTokenID && e.ReceivedAt >= x.ExcludedFrom {
				return true
			}
		}
		return false
	}
	// UC-26 A3: once an extension has read the MR, its readings take precedence over hand entries.
	readFromGitLab := false
	byHand := []core.RawEventDoc{}
	for i := range stored {
		e := &stored[i]
		if e.TeamID != mr.TeamID {
			continue
		}
		if (e.Source == core.SourceExtension || e.Source == core.SourceApiClient) && !excluded(e) {
			readFromGitLab = true
		}
		if e.Source == core.SourceByHand {
			byHand = append(byHand, *e)
		}
	}
	sort.SliceStable(byHand, func(i, j int) bool { return byHand[i].ReceivedAt < byHand[j].ReceivedAt })
	events := []timeline.TimelineEvent{}
	excludedEventIDs := []string{}
	for i := range stored {
		e := &stored[i]
		if e.TeamID != mr.TeamID {
			continue
		}
		if excluded(e) || (readFromGitLab && e.Source == core.SourceByHand) {
			excludedEventIDs = append(excludedEventIDs, e.ID)
		}
		if e.Source == core.SourceBaltoAction {
			events = append(events, timeline.TimelineEvent{ID: e.ID, Kind: timeline.EventAction, At: e.ReceivedAt, Actor: e.ReportedBy, Action: e.Action})
		} else {
			events = append(events, timeline.TimelineEvent{ID: e.ID, Kind: timeline.EventObservation, ReceivedAt: e.ReceivedAt, ReportedBy: e.ReportedBy, Observation: e.Observation})
		}
	}

	replayMembers := []timeline.ReplayMember{}
	for i := range members {
		m := &members[i]
		if m.Status != core.MemberActive {
			continue
		}
		// A member without a known GitLab username is still recognised in their own hand entries (UC-26).
		username := HandUsername(m.ID)
		if m.GitlabUsername != nil {
			username = *m.GitlabUsername
		}
		replayMembers = append(replayMembers, timeline.ReplayMember{ID: m.ID, GitlabUsername: &username, Name: fullName(m)})
	}
	nowISO := d.NowISO()
	result := timeline.BuildTimeline(timeline.ReplayInput{Events: events, Members: replayMembers, Hours: hours, Now: nowISO, ExcludedEventIDs: excludedEventIDs})
	latest := result.Latest
	if latest == nil {
		// Every observation was set aside: nothing is known about this MR any more.
		patch := map[string]any{"state": nil, "holder": nil, "timeline": []timeline.TimelineInterval{}, "open": false, "reviewers": []timeline.Person{}, "assignDueAt": nil, "noReviewer": nil}
		if err := d.Store.Update(ctx, core.CMergeRequests, mergeRequestID, patch); err != nil {
			return err
		}
		after, err := withPatch(mr, patch)
		if err != nil {
			return err
		}
		return ScheduleReminders(ctx, d, after, ScheduleContext{Hours: hours, Agreements: []core.PublishedAgreement{}})
	}

	firstApproval := ""
	if approvals := activityTimes(latest, timeline.ActivityApproved); len(approvals) > 0 {
		firstApproval = approvals[0]
	}
	var readyAt *string
	for _, i := range result.Intervals {
		if i.State != timeline.StateDraft {
			readyAt = ptr(i.StartedAt)
			break
		}
	}
	// An approval in the same moment as the request leaves no waiting interval, so fall back to the request.
	reviewStart := ""
	for _, i := range result.Intervals {
		if i.State == timeline.StateWaitingForReview {
			reviewStart = i.StartedAt
			break
		}
	}
	if reviewStart == "" {
		if requests := activityTimes(latest, timeline.ActivityReviewRequested); len(requests) > 0 {
			reviewStart = requests[0]
		}
	}
	othersCommented := false
	for _, a := range latest.Activity {
		if (a.Kind == timeline.ActivityCommented || a.Kind == timeline.ActivityReviewSubmitted || a.Kind == timeline.ActivityChangesRequested) && a.Actor.Username != latest.Author.Username && !a.Actor.IsBot {
			othersCommented = true
		}
	}

	// UC-05: an open MR that needs a reviewer is due for one when the grace period is over. A try
	// that found nobody keeps its own time for the next try, for as long as this wait lasts.
	waitsSince := ""
	if n := len(result.Intervals); n > 0 && latest.State == timeline.StatusOpened && result.State == timeline.StateNeedsReviewer {
		waitsSince = result.Intervals[n-1].StartedAt
	}
	triedAlready := waitsSince != "" && mr.NoReviewer != nil && mr.NoReviewer.Since == waitsSince

	// UC-07 A2: the latest snooze of each member. Private, and nothing on the timeline.
	snoozeUntil := map[string]string{}
	snoozeOrder := []string{}
	for i := range stored {
		e := &stored[i]
		if e.TeamID != mr.TeamID || e.Source != core.SourceBaltoAction || e.Action == nil || e.Action.Type != timeline.ActionSnooze {
			continue
		}
		before, ok := snoozeUntil[e.Action.Member]
		if !ok {
			snoozeOrder = append(snoozeOrder, e.Action.Member)
		}
		if !ok || before < e.Action.Until {
			snoozeUntil[e.Action.Member] = e.Action.Until
		}
	}
	snoozes := []core.Snooze{}
	for _, memberID := range snoozeOrder {
		snoozes = append(snoozes, core.Snooze{MemberID: memberID, Until: snoozeUntil[memberID]})
	}
	// UC-08: the author's nudges and the urgent mark, as stored.
	actions := []core.RawEventDoc{}
	for _, e := range stored {
		if e.TeamID == mr.TeamID && e.Source == core.SourceBaltoAction && e.Action != nil {
			actions = append(actions, e)
		}
	}
	sort.SliceStable(actions, func(i, j int) bool { return actions[i].ReceivedAt < actions[j].ReceivedAt })
	nudges := []core.Nudge{}
	var urgent *core.UrgentMark
	for _, e := range actions {
		switch e.Action.Type {
		case timeline.ActionNudge:
			nudges = append(nudges, core.Nudge{By: e.ReportedBy, At: e.ReceivedAt})
		case timeline.ActionMarkUrgent:
			if urgent == nil {
				var reason *timeline.UrgentReason
				if e.Action.Reason != nil {
					r := timeline.UrgentReason(*e.Action.Reason)
					reason = &r
				}
				urgent = &core.UrgentMark{By: e.ReportedBy, Reason: reason, At: e.ReceivedAt}
			}
		}
	}

	var jiraKey *string
	if len(latest.JiraKeys) > 0 {
		jiraKey = &latest.JiraKeys[0]
	}
	var aiFindings *core.MrAiFindings
	if latest.AiFindings != nil {
		aiFindings = &core.MrAiFindings{Open: latest.AiFindings.Open, Answered: latest.AiFindings.Answered}
	}
	authorName := latest.Author.Name
	if result.AccountableHuman != nil {
		authorName = result.AccountableHuman.Name
	}
	var mergedAt *string
	if merges := activityTimes(latest, timeline.ActivityMerged); len(merges) > 0 {
		mergedAt = &merges[0]
	} else if latest.State == timeline.StatusMerged {
		mergedAt = ptr(latest.GitlabUpdatedAt)
	}
	var enteredBy *string
	if !readFromGitLab && len(byHand) > 0 {
		enteredBy = ptr(byHand[0].ReportedBy)
	}
	gitlabReviewers := []string{}
	for _, r := range latest.Reviewers {
		if !r.User.IsBot {
			gitlabReviewers = append(gitlabReviewers, r.User.Username)
		}
	}
	// UC-09 A1, A2: the latest push or comment, as GitLab timed it.
	var lastActivityAt *string
	for _, a := range latest.Activity {
		if (a.Kind == timeline.ActivityPushed || a.Kind == timeline.ActivityCommented) && (lastActivityAt == nil || a.At > *lastActivityAt) {
			lastActivityAt = ptr(a.At)
		}
	}
	firstSeenAt := mr.FirstSeenAt
	if firstSeenAt == nil {
		earliest := ""
		for _, e := range stored {
			if earliest == "" || e.ReceivedAt < earliest {
				earliest = e.ReceivedAt
			}
		}
		if earliest == "" {
			earliest = nowISO
		}
		firstSeenAt = &earliest
	}
	var assignDueAt *string
	if waitsSince != "" {
		if triedAlready {
			assignDueAt = mr.AssignDueAt
		} else {
			assignDueAt = ptr(iso(parseISO(waitsSince).Add(GraceMinutes * time.Minute)))
		}
	}
	var noReviewer *core.NoReviewer
	if triedAlready {
		noReviewer = mr.NoReviewer
	}
	assigned, err := recordChosenInGitLab(ctx, d, mr, members, latest)
	if err != nil {
		return err
	}
	approvedWithinAMinute := firstApproval != "" && reviewStart != "" && parseISO(firstApproval).Sub(parseISO(reviewStart)) < time.Minute
	changedLines := 0
	if latest.ChangedLines != nil {
		changedLines = *latest.ChangedLines
	}
	state := result.State
	holder := result.Holder

	patch := map[string]any{
		"title":                latest.Title,
		"webUrl":               latest.WebURL,
		"open":                 latest.State == timeline.StatusOpened,
		"state":                &state,
		"holder":               &holder,
		"round":                result.Round,
		"timeline":             nonNilIntervals(result.Intervals),
		"accountable":          result.AccountableHuman,
		"authorName":           authorName,
		"agentAuthored":        result.AgentAuthored,
		"authorOutsideTeam":    result.AuthorOutsideTeam,
		"needsOwner":           latest.State == timeline.StatusOpened && result.AccountableHuman == nil,
		"draft":                latest.Draft,
		"pipeline":             latest.Pipeline,
		"changedLines":         latest.ChangedLines,
		"jiraKey":              jiraKey,
		"sourceBranch":         latest.SourceBranch,
		"targetBranch":         latest.TargetBranch,
		"aiFindings":           aiFindings,
		"firstResponseMinutes": result.FirstResponseMinutes,
		"timeInReviewMinutes":  result.TimeInReviewMinutes,
		"health": core.MrHealth{
			ApprovedWithoutComments: firstApproval != "" && !othersCommented && changedLines >= largerMrLines,
			ApprovedWithinAMinute:   approvedWithinAMinute,
		},
		"readyAt":         readyAt,
		"mergedAt":        mergedAt,
		"gitlabUpdatedAt": latest.GitlabUpdatedAt,
		"enteredBy":       enteredBy,
		"reviewers":       nonNilPeople(result.NamedReviewers),
		"gitlabReviewers": gitlabReviewers,
		"reviewStarted":   nonNilPeople(result.ReviewStarted),
		"commitments":     nonNil(result.Commitments),
		"handOffs":        nonNil(result.HandOffs),
		"snoozes":         snoozes,
		"answeredBy":      nonNilPeople(result.AnsweredBy),
		"nudges":          nudges,
		"urgent":          urgent,
		"lastActivityAt":  lastActivityAt,
		"firstSeenAt":     firstSeenAt,
		"assignDueAt":     assignDueAt,
		"noReviewer":      noReviewer,
		"assigned":        assigned,
	}
	// UC-25 step 5: the lead has chosen who reviews, so there is nothing to wait for. Read only when a wait begins.
	if waitsSince != "" && !triedAlready {
		after, err := withPatch(mr, patch)
		if err != nil {
			return err
		}
		chosen, err := hasChosenPlan(ctx, d, after)
		if err != nil {
			return err
		}
		if chosen {
			patch["assignDueAt"] = ptr(waitsSince)
		}
	}
	if err := d.Store.Update(ctx, core.CMergeRequests, mergeRequestID, patch); err != nil {
		return err
	}
	after, err := withPatch(mr, patch)
	if err != nil {
		return err
	}
	agreements, err := PublishedAgreements(ctx, d, mr.TeamID)
	if err != nil {
		return err
	}
	// UC-09: the reminders follow the state: scheduled for the new holder, cancelled for the old one.
	return ScheduleReminders(ctx, d, after, ScheduleContext{Hours: hours, Agreements: agreements})
}

func nonNil[T any](s []T) []T {
	if s == nil {
		return []T{}
	}
	return s
}

func nonNilPeople(s []timeline.Person) []timeline.Person { return nonNil(s) }

func nonNilIntervals(s []timeline.TimelineInterval) []timeline.TimelineInterval { return nonNil(s) }
