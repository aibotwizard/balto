package app

// The author's actions on an MR they wrote or answer for (UC-08, UC-10): nudge, reassign, mark
// urgent and hand back. Each is stored as an event of the MR. The rules are in core/author.go.
// A nudge and an urgent mark are recorded here; reminding the holder is the notification
// dispatcher's work, as is telling the reviewers about a reassignment. Legacy assignment/author_actions.ts.

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"balto/internal/domain/core"
	"balto/internal/domain/timeline"
	"balto/internal/platform"
	"balto/internal/store"
)

// ReassignOptions is the reassign part of AuthorOptions.
type ReassignOptions struct {
	// Current are the first names of the reviewers who hold the MR now.
	Current     []string          `json:"current"`
	Proposed    *PersonView       `json:"proposed"`
	Others      []PersonView      `json:"others"`
	NotEligible []NotEligibleView `json:"notEligible"`
}

// UrgentOptions is UC-08 A2: how often the team marked an MR urgent this month, so it stays rare.
type UrgentOptions struct {
	ThisMonth int `json:"thisMonth"`
}

// HandBackOptions is UC-10: whom the MR goes back to, and with them away, who is proposed in their place (A3).
type HandBackOptions struct {
	To       []string    `json:"to"`
	Away     bool        `json:"away"`
	Proposed *PersonView `json:"proposed"`
}

// AuthorOptions is what the author's sheets of R4 offer.
type AuthorOptions struct {
	Reassign ReassignOptions `json:"reassign"`
	Urgent   UrgentOptions   `json:"urgent"`
	HandBack HandBackOptions `json:"handBack"`
}

func notAuthor() *core.Refused {
	return core.Refuse(409, "not_author", "Only the author of a merge request, or the person who answers for it, can do this.")
}

type authoredMr struct {
	mr    *core.MergeRequestDoc
	team  *TeamData
	now   time.Time
	clock core.ClockInput
}

func authored(ctx context.Context, d *Deps, member *core.MemberDoc, mergeRequestID string) (*authoredMr, error) {
	mr, err := store.Get[core.MergeRequestDoc](ctx, d.Store, core.CMergeRequests, mergeRequestID)
	if err != nil {
		return nil, err
	}
	// The same answer whether the MR does not exist or belongs to another team.
	if mr == nil || mr.TeamID != member.TeamID || mr.State == nil {
		return nil, mrNotFound()
	}
	if !core.AnswersFor(mr, member.ID) {
		return nil, notAuthor()
	}
	team, err := LoadTeam(ctx, d, member.TeamID)
	if err != nil {
		return nil, err
	}
	agreements, err := PublishedAgreements(ctx, d, member.TeamID)
	if err != nil {
		return nil, err
	}
	now := d.Now()
	return &authoredMr{mr: mr, team: team, now: now, clock: core.ClockInput{Hours: HoursLookup(team.Calendar), Agreements: agreements, Now: now}}, nil
}

// changedFor is UC-08 E2: the MR is no longer as the author saw it. The new state, and that nothing was done.
func changedFor(mr *core.MergeRequestDoc, team *TeamData, nothingWas string) *core.Refused {
	what := "This merge request changed a moment ago."
	state := timeline.MrState("")
	if mr.State != nil {
		state = *mr.State
	}
	switch {
	case state == timeline.StateReadyToMerge:
		what = "Approved a moment ago."
	case state == timeline.StateMerged:
		what = "Merged a moment ago."
	case state == timeline.StateClosed:
		what = "Closed a moment ago."
	case state == timeline.StateWithAuthor && len(mr.AnsweredBy) > 0:
		what = reviewerFirstNames(mr.AnsweredBy, team.Members)[0] + " responded a moment ago."
	}
	return core.Refuse(409, "changed", fmt.Sprintf("%s Nothing was %s.", what, nothingWas))
}

// monthStart is the first day of the current month in Bern, as an instant that sorts before every moment of the month.
func monthStart(now time.Time) string {
	return core.LocalDateOfInstant(iso(now))[:7] + "-01T00:00:00.000Z"
}

func urgentThisMonth(ctx context.Context, d *Deps, teamID string, now time.Time) (int, error) {
	// The first hour of the month in Bern falls into the last UTC day of the month before: one day earlier covers it.
	since := iso(platform.MustISO(monthStart(now)).Add(-24 * time.Hour))
	entries, err := store.Query[core.AuditDoc](ctx, d.Store, core.CAudit, []store.Filter{store.F("teamId", store.Eq, teamID), store.F("at", store.Gte, since)})
	if err != nil {
		return 0, err
	}
	month := core.LocalDateOfInstant(iso(now))[:7]
	count := 0
	for _, e := range entries {
		if e.Action == "marked_urgent" && core.LocalDateOfInstant(e.At)[:7] == month {
			count++
		}
	}
	return count, nil
}

// reviewersAway is UC-10 A3: every reviewer the MR would go back to is on time off or a non-working day.
func reviewersAway(mr *core.MergeRequestDoc, team *TeamData, now time.Time) bool {
	back := []*core.MemberDoc{}
	for _, p := range mr.AnsweredBy {
		for i := range team.Members {
			if p.MemberID != nil && team.Members[i].ID == *p.MemberID {
				back = append(back, &team.Members[i])
			}
		}
	}
	if len(back) == 0 {
		return false
	}
	for _, m := range back {
		if ReviewAvailabilityOf(m, team.Calendar, now).OffUntil == nil {
			return false
		}
	}
	return true
}

// AuthorOptionsFor is what the author's sheets of R4 offer.
func AuthorOptionsFor(ctx context.Context, d *Deps, member *core.MemberDoc, mergeRequestID string) (AuthorOptions, error) {
	a, err := authored(ctx, d, member, mergeRequestID)
	if err != nil {
		return AuthorOptions{}, err
	}
	choices := ReviewerChoicesFor(a.mr, a.team, a.now)
	away := reviewersAway(a.mr, a.team, a.now)
	thisMonth, err := urgentThisMonth(ctx, d, a.mr.TeamID, a.now)
	if err != nil {
		return AuthorOptions{}, err
	}
	handBack := HandBackOptions{To: reviewerFirstNames(a.mr.AnsweredBy, a.team.Members), Away: away}
	if away {
		handBack.Proposed = choices.Proposed
	}
	return AuthorOptions{
		Reassign: ReassignOptions{Current: reviewerFirstNames(a.mr.Reviewers, a.team.Members), Proposed: choices.Proposed, Others: choices.Others, NotEligible: choices.NotEligible},
		Urgent:   UrgentOptions{ThisMonth: thisMonth},
		HandBack: handBack,
	}, nil
}

// Nudge is UC-08 step 2: one nudge per wait, after the target is missed.
func Nudge(ctx context.Context, d *Deps, member *core.MemberDoc, mergeRequestID string) error {
	a, err := authored(ctx, d, member, mergeRequestID)
	if err != nil {
		return err
	}
	mr := a.mr
	refusal := core.NudgeRefusalFor(mr, member.ID, a.clock)
	names := reviewerFirstNames(mr.Reviewers, a.team.Members)
	who := "The reviewer"
	if len(names) > 0 {
		who = strings.Join(names, " and ")
	}
	switch refusal {
	case core.NudgeChanged:
		return changedFor(mr, a.team, "sent")
	case core.NudgeTargetNotMissed:
		left := core.ResponseMinutesLeft(mr, a.clock, "")
		if left == nil {
			return core.Refuse(409, string(refusal), "This review has no response target, so it cannot be missed.")
		}
		has := "has"
		if len(names) > 1 {
			has = "have"
		}
		return core.Refuse(409, string(refusal), fmt.Sprintf("%s %s %s left on the response target.", who, has, minutesText(float64(*left))))
	case core.NudgeCommitted:
		first := "The reviewer"
		if len(names) > 0 {
			first = names[0]
		}
		return core.Refuse(409, string(refusal), first+" committed to a time, and it has not passed yet.")
	}
	were := "was"
	if len(names) > 1 {
		were = "were"
	}
	already := core.Refuse(409, "already_nudged", fmt.Sprintf("%s %s nudged already. One nudge per wait.", who, were))
	if refusal == core.NudgeAlreadyNudged {
		return already
	}
	if len(mr.Timeline) == 0 {
		return changedFor(mr, a.team, "sent")
	}
	current := mr.Timeline[len(mr.Timeline)-1]
	id := fmt.Sprintf("nudge_%s_%d", mr.ID, platform.MustISO(current.StartedAt).UnixMilli())
	if err := d.Store.Create(ctx, core.CRawEvents, id, actionEvent(mr, member, iso(a.now), timeline.BaltoAction{Type: timeline.ActionNudge})); err != nil {
		if errors.Is(err, store.ErrAlreadyExists) {
			return already
		}
		return err
	}
	if err := Audit(ctx, d, AuditInput{TeamID: mr.TeamID, Target: "mr:" + mr.ID, Action: "nudged", Cause: "member:" + member.ID,
		Detail: map[string]any{"holders": personIDs(mr.Reviewers)}}); err != nil {
		return err
	}
	return recorded(ctx, d, mr)
}

// nameByAuthor records the person an author named: the assignment, the audit entry, and why the card says so.
func nameByAuthor(ctx context.Context, tx store.Tx, mr *core.MergeRequestDoc, team *TeamData, author *core.MemberDoc, to PersonView, cause core.AssignmentCause, at string, before *core.ReviewerAssignmentDoc) error {
	docs := AssignmentDocs(NewAssignment{TeamID: mr.TeamID, ProjectID: mr.ProjectID, MergeRequestID: mr.ID, MemberID: to.MemberID, Route: core.RouteAnyone,
		Cause: cause, AssignedAt: at, AssignedToday: ptr(to.AssignedToday), AssignedLastFiveWorkingDays: ptr(to.AssignedLastFiveWorkingDays)}, at)
	docs.Audit.Detail["by"] = author.ID
	docs.Audit.Detail["previous"] = personIDs(mr.Reviewers)
	assigned := []core.AssignedReviewer{}
	for _, a := range mr.Assigned {
		if a.MemberID != to.MemberID {
			assigned = append(assigned, a)
		}
	}
	assigned = append(assigned, core.AssignedReviewer{MemberID: to.MemberID, Route: core.RouteAnyone, Cause: ptr(core.AssignedReassigned), From: ptr(author.ID),
		AssignedToday: ptr(to.AssignedToday), AssignedLastFiveWorkingDays: ptr(to.AssignedLastFiveWorkingDays)})
	// Assigned this MR before: that assignment stands and is not counted again.
	if before == nil {
		if err := tx.Create(ctx, core.CReviewerAssignments, docs.ID, docs.Assignment); err != nil {
			return err
		}
	}
	if err := tx.Create(ctx, core.CAudit, docs.AuditID, docs.Audit); err != nil {
		return err
	}
	last := at
	if m := memberIn(team.Members, to.MemberID); m != nil {
		last = LastAssigned(m, at)
	}
	if err := tx.Update(ctx, core.CMembers, to.MemberID, map[string]any{"lastReviewAssignedAt": last}); err != nil {
		return err
	}
	return tx.Update(ctx, core.CMergeRequests, mr.ID, map[string]any{"assigned": assigned})
}

func eligibleOf(choices ReviewerChoices, id string) *PersonView {
	if choices.Proposed != nil && choices.Proposed.MemberID == id {
		return choices.Proposed
	}
	for i := range choices.Others {
		if choices.Others[i].MemberID == id {
			return &choices.Others[i]
		}
	}
	return nil
}

func notEligible(team *TeamData, id string) *core.Refused {
	name := "This person"
	if m := memberIn(team.Members, id); m != nil {
		name = m.FirstName
	}
	return core.Refuse(409, "not_eligible", name+" cannot take this review now. Pick someone else.")
}

// Reassign is UC-08 steps 3 and 4: the author names another eligible reviewer in place of the ones who hold the MR.
func Reassign(ctx context.Context, d *Deps, member *core.MemberDoc, mergeRequestID, toID string) error {
	a, err := authored(ctx, d, member, mergeRequestID)
	if err != nil {
		return err
	}
	mr := a.mr
	switch refusal := core.ReassignRefusalFor(mr, member.ID, a.clock); refusal {
	case core.ReassignChanged:
		return changedFor(mr, a.team, "reassigned")
	case core.ReassignCommitted:
		first := "The reviewer"
		if names := reviewerFirstNames(mr.Reviewers, a.team.Members); len(names) > 0 {
			first = names[0]
		}
		return core.Refuse(409, string(refusal), first+" committed to a time, and it has not passed yet.")
	case core.ReassignTooEarly:
		return core.Refuse(409, string(refusal), "Reassigning is offered once the reviewer missed the target and the buffer after it, or after your nudge, has passed.")
	}
	to := eligibleOf(ReviewerChoicesFor(mr, a.team, a.now), toID)
	if to == nil {
		return notEligible(a.team, toID)
	}
	if len(mr.Timeline) == 0 {
		return changedFor(mr, a.team, "reassigned")
	}
	current := mr.Timeline[len(mr.Timeline)-1]
	at := iso(a.now)
	err = d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		before, err := store.Get[core.ReviewerAssignmentDoc](ctx, tx, core.CReviewerAssignments, AssignmentID(mr.ID, to.MemberID))
		if err != nil {
			return err
		}
		// One reassignment per wait: a second one in the same moment is refused.
		id := fmt.Sprintf("reassign_%s_%d", mr.ID, platform.MustISO(current.StartedAt).UnixMilli())
		if err := tx.Create(ctx, core.CRawEvents, id, actionEvent(mr, member, at, timeline.BaltoAction{Type: timeline.ActionAssignReviewer, Reviewer: to.MemberID})); err != nil {
			return err
		}
		return nameByAuthor(ctx, tx, mr, a.team, member, *to, core.CauseReassignedByAuthor, at, before)
	})
	if err != nil {
		if errors.Is(err, store.ErrAlreadyExists) {
			return changedFor(mr, a.team, "reassigned")
		}
		return err
	}
	return recorded(ctx, d, mr)
}

// MarkUrgent is UC-08 A2: once per MR, with a reason. Counted in the audit log.
func MarkUrgent(ctx context.Context, d *Deps, member *core.MemberDoc, mergeRequestID string, reason timeline.UrgentReason) error {
	a, err := authored(ctx, d, member, mergeRequestID)
	if err != nil {
		return err
	}
	mr := a.mr
	already := core.Refuse(409, "already_urgent", "This merge request is marked urgent already.")
	if mr.Urgent != nil {
		return already
	}
	if !core.CanMarkUrgent(mr, member.ID) {
		return changedFor(mr, a.team, "marked")
	}
	text := string(reason)
	if err := d.Store.Create(ctx, core.CRawEvents, "urgent_"+mr.ID, actionEvent(mr, member, d.NowISO(), timeline.BaltoAction{Type: timeline.ActionMarkUrgent, Reason: &text})); err != nil {
		if errors.Is(err, store.ErrAlreadyExists) {
			return already
		}
		return err
	}
	if err := Audit(ctx, d, AuditInput{TeamID: mr.TeamID, Target: "mr:" + mr.ID, Action: "marked_urgent", Cause: "member:" + member.ID, Detail: map[string]any{"reason": reason}}); err != nil {
		return err
	}
	return recorded(ctx, d, mr)
}

// HandBack is UC-10 step 3: the MR returns to the reviewer who answered, and a new round starts.
// With that reviewer away, the author may name the proposed person or another eligible one instead (A3).
func HandBack(ctx context.Context, d *Deps, member *core.MemberDoc, mergeRequestID string, toID *string) error {
	a, err := authored(ctx, d, member, mergeRequestID)
	if err != nil {
		return err
	}
	mr := a.mr
	if !core.CanHandBack(mr, member.ID) {
		return changedFor(mr, a.team, "handed back")
	}
	var to *PersonView
	if toID != nil {
		if !reviewersAway(mr, a.team, a.now) {
			first := "The reviewer"
			if names := reviewerFirstNames(mr.AnsweredBy, a.team.Members); len(names) > 0 {
				first = names[0]
			}
			return core.Refuse(409, "reviewer_is_here", first+" is not away. The merge request goes back to the reviewer who knows it.")
		}
		if to = eligibleOf(ReviewerChoicesFor(mr, a.team, a.now), *toID); to == nil {
			return notEligible(a.team, *toID)
		}
	}
	at := iso(a.now)
	err = d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		var before *core.ReviewerAssignmentDoc
		if to != nil {
			var err error
			if before, err = store.Get[core.ReviewerAssignmentDoc](ctx, tx, core.CReviewerAssignments, AssignmentID(mr.ID, to.MemberID)); err != nil {
				return err
			}
		}
		// One hand-back per round. The engine applies it before the new reviewer is named.
		if err := tx.Create(ctx, core.CRawEvents, fmt.Sprintf("handback_%s_r%d", mr.ID, mr.Round), actionEvent(mr, member, at, timeline.BaltoAction{Type: timeline.ActionHandBack})); err != nil {
			return err
		}
		if to == nil {
			return nil
		}
		if err := tx.Create(ctx, core.CRawEvents, fmt.Sprintf("handback_%s_r%d_to", mr.ID, mr.Round), actionEvent(mr, member, at, timeline.BaltoAction{Type: timeline.ActionAssignReviewer, Reviewer: to.MemberID})); err != nil {
			return err
		}
		return nameByAuthor(ctx, tx, mr, a.team, member, *to, core.CauseHolderWentAway, at, before)
	})
	if err != nil {
		if errors.Is(err, store.ErrAlreadyExists) {
			return changedFor(mr, a.team, "handed back")
		}
		return err
	}
	if err := Audit(ctx, d, AuditInput{TeamID: mr.TeamID, Target: "mr:" + mr.ID, Action: "handed_back", Cause: "member:" + member.ID, Detail: map[string]any{"round": mr.Round + 1}}); err != nil {
		return err
	}
	return recorded(ctx, d, mr)
}
