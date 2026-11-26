package app

// The reviewer's answers to a review they hold (UC-07): commit to a time, hand off ("Can't
// review"), and snooze. Each is stored as an event of the MR. The timeline engine reads the
// commitment and the hand-off; the snooze is private and changes nothing for anyone else.
// Telling the author, the new reviewer and the admins is the notification dispatcher's work.
// Legacy assignment/review_actions.ts.

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"sort"
	"strings"
	"time"

	"balto/internal/domain/clock"
	"balto/internal/domain/core"
	"balto/internal/domain/timeline"
	"balto/internal/platform"
	"balto/internal/store"
)

// PersonView is someone the review can be handed to (HandOffPerson). The counts are reviews assigned, never a speed.
type PersonView struct {
	MemberID                    string `json:"memberId"`
	Name                        string `json:"name"`
	WorkingNow                  bool   `json:"workingNow"`
	AssignedToday               int    `json:"assignedToday"`
	AssignedLastFiveWorkingDays int    `json:"assignedLastFiveWorkingDays"`
}

// NotEligibleView is someone who cannot take the review now, with the reason. Never why they are off.
type NotEligibleView struct {
	Name     string          `json:"name"`
	Reason   core.Ineligible `json:"reason"`
	OffUntil *string         `json:"offUntil"`
}

// CommitMade is the caller's commitment in this round.
type CommitMade struct {
	PromisedFor string `json:"promisedFor"`
}

// CommitOptions is the commit part of ReviewOptions.
type CommitOptions struct {
	Made    *CommitMade         `json:"made"`
	Choices []core.CommitOption `json:"choices"`
}

// HandOffOptions is the hand-off part of ReviewOptions.
type HandOffOptions struct {
	HandOffs int `json:"handOffs"`
	// Stopped is UC-07 E2: handed off twice. Balto stopped reassigning.
	Stopped     bool              `json:"stopped"`
	Proposed    *PersonView       `json:"proposed"`
	Others      []PersonView      `json:"others"`
	NotEligible []NotEligibleView `json:"notEligible"`
	// CanReturn is UC-07 E1: nobody else is eligible, so the reviewer may return the MR to "Needs reviewer".
	CanReturn bool `json:"canReturn"`
	// SparringOn is UC-07 A4: the ticket the reviewer is sparring partner on. The hand-off is for this MR only.
	SparringOn *string `json:"sparringOn"`
}

// ReviewOptions is what the sheets of R4 offer the reviewer.
type ReviewOptions struct {
	Commit      CommitOptions  `json:"commit"`
	HandOff     HandOffOptions `json:"handOff"`
	SnoozeUntil *string        `json:"snoozeUntil"`
}

func notReviewer() *core.Refused {
	return core.Refuse(409, "not_reviewer", "This merge request is not waiting for your review. Nothing was changed.")
}

// holdsReview: the MR waits for this member's review.
func holdsReview(mr *core.MergeRequestDoc, memberID string) bool {
	if !mr.Open || mr.State == nil || *mr.State != timeline.StateWaitingForReview || mr.Holder == nil || mr.Holder.Kind != timeline.HolderReviewers {
		return false
	}
	for _, p := range mr.Holder.People {
		if p.MemberID != nil && *p.MemberID == memberID {
			return true
		}
	}
	return false
}

// heldReview is the MR, as long as the member is a reviewer whose response it waits for.
func heldReview(ctx context.Context, d *Deps, member *core.MemberDoc, mergeRequestID string) (*core.MergeRequestDoc, error) {
	mr, err := store.Get[core.MergeRequestDoc](ctx, d.Store, core.CMergeRequests, mergeRequestID)
	if err != nil {
		return nil, err
	}
	// The same answer whether the MR does not exist or belongs to another team.
	if mr == nil || mr.TeamID != member.TeamID || mr.State == nil {
		return nil, mrNotFound()
	}
	if !holdsReview(mr, member.ID) {
		return nil, notReviewer()
	}
	return mr, nil
}

// ReviewerChoices is who could review an MR in place of the people who review it now.
type ReviewerChoices struct {
	Proposed    *PersonView
	Others      []PersonView
	NotEligible []NotEligibleView
	// Route is how the proposed person was found; "" with none.
	Route   core.ReviewerRoute
	Applied *core.AppliedPlan
}

// ReviewerChoicesFor: who could review this MR in place of the people who review it now, by the
// same rule that names a reviewer: the proposed person, the other eligible people by name, and
// those who are not, with the reason. Used by a hand-off (UC-07), a reassignment (UC-08) and a
// hand-back while the reviewer is away (UC-10 A3).
func ReviewerChoicesFor(mr *core.MergeRequestDoc, team *TeamData, now time.Time) ReviewerChoices {
	current := personIDs(mr.Reviewers)
	applied := core.AppliedPlanOf(mr, team.Plans, team.Open, team.Members, core.LocalDateOfInstant(iso(now)))
	values := core.DefaultAgreement
	if team.Agreement != nil {
		values = team.Agreement.Values
	}
	rules := core.AssignmentRules{ResponseTargetMinutes: core.ResponseTargetFor(values, mr.ProjectID), OpenReviewLimit: values.OpenReviewLimit}
	// The people who review it now, and whoever was excluded from this MR, are not offered.
	assignable := core.AssignableMr{AccountableHuman: mr.Accountable, Reviewers: []timeline.Person{}, Excluded: append(core.ExcludedFrom(mr), current...)}
	candidates := CandidatesFor(mr, team, now)
	var rule *core.ReviewPlan
	if applied != nil {
		rule = applied.Rule
	}
	choice := core.ChooseReviewers(assignable, rule, candidates, rules, iso(now))
	proposedID := ""
	if choice != nil && len(choice.Reviewers) > 0 {
		proposedID = choice.Reviewers[0]
	}

	nameOf := func(id string) string {
		if found := memberIn(team.Members, id); found != nil {
			return memberName(found)
		}
		return ""
	}
	view := func(c core.Candidate) PersonView {
		return PersonView{MemberID: c.Member, Name: nameOf(c.Member), WorkingNow: c.WorkingNow, AssignedToday: c.AssignedToday, AssignedLastFiveWorkingDays: c.AssignedLastFiveWorkingDays}
	}
	out := ReviewerChoices{Others: []PersonView{}, NotEligible: []NotEligibleView{}, Applied: applied}
	if choice != nil {
		out.Route = choice.Route
	}
	for _, c := range candidates {
		if c.Member == proposedID && proposedID != "" {
			v := view(c)
			out.Proposed = &v
			continue
		}
		if slices.Contains(current, c.Member) {
			continue
		}
		reason := core.IneligibleBecause(c, assignable, rules)
		if reason == "" {
			out.Others = append(out.Others, view(c))
			continue
		}
		var offUntil *string
		if reason == core.IneligibleOff && c.OffUntil != nil && *c.OffUntil != clock.FarFuture {
			offUntil = c.OffUntil
		}
		out.NotEligible = append(out.NotEligible, NotEligibleView{Name: nameOf(c.Member), Reason: reason, OffUntil: offUntil})
	}
	sort.SliceStable(out.Others, func(i, j int) bool { return out.Others[i].Name < out.Others[j].Name })
	sort.SliceStable(out.NotEligible, func(i, j int) bool { return out.NotEligible[i].Name < out.NotEligible[j].Name })
	return out
}

// handOffChoices is who the MR can be handed to (UC-07 step 3, A3, A4, E1, E2).
func handOffChoices(mr *core.MergeRequestDoc, team *TeamData, member *core.MemberDoc, now time.Time) (HandOffOptions, core.ReviewerRoute) {
	handOffs := len(mr.HandOffs)
	choices := ReviewerChoicesFor(mr, team, now)
	applied := choices.Applied
	var sparringOn *string
	if applied != nil && !applied.General && applied.Rule != nil && applied.Rule.Mode == core.ModeSparring && slices.Contains(applied.Partners, member.ID) {
		sparringOn = applied.Label
	}
	if core.ReassigningStopped(mr) {
		return HandOffOptions{HandOffs: handOffs, Stopped: true, Others: []PersonView{}, NotEligible: []NotEligibleView{}, SparringOn: sparringOn}, ""
	}
	return HandOffOptions{HandOffs: handOffs, Proposed: choices.Proposed, Others: choices.Others, NotEligible: choices.NotEligible,
		CanReturn: choices.Proposed == nil && len(choices.Others) == 0, SparringOn: sparringOn}, choices.Route
}

// nextReviewWindow is UC-07 A2: the member's next review window, when they have any.
func nextReviewWindow(team *TeamData, member *core.MemberDoc, now time.Time) *string {
	own := memberIn(team.Members, member.ID)
	if own == nil {
		own = member
	}
	if len(own.ReviewWindows) == 0 {
		return nil
	}
	at := clock.CreateWorkingClock(HoursLookup(team.Calendar)).NextDeliveryMoment(member.ID, iso(now.Add(time.Minute)), false)
	if at == clock.FarFuture {
		return nil
	}
	return &at
}

// ReviewOptionsFor is what the sheets of R4 offer the reviewer: the times to commit to, whom to hand off to, and the snooze.
func ReviewOptionsFor(ctx context.Context, d *Deps, member *core.MemberDoc, mergeRequestID string) (ReviewOptions, error) {
	mr, err := heldReview(ctx, d, member, mergeRequestID)
	if err != nil {
		return ReviewOptions{}, err
	}
	team, err := LoadTeam(ctx, d, member.TeamID)
	if err != nil {
		return ReviewOptions{}, err
	}
	now := d.Now()
	commit := CommitOptions{Choices: []core.CommitOption{}}
	if made := core.CommitmentOf(mr, member.ID); made != nil {
		commit.Made = &CommitMade{PromisedFor: made.PromisedFor}
	} else {
		commit.Choices = append(commit.Choices, core.CommitChoices(HoursLookup(team.Calendar), member.ID, now)...)
	}
	handOff, _ := handOffChoices(mr, team, member, now)
	return ReviewOptions{Commit: commit, HandOff: handOff, SnoozeUntil: nextReviewWindow(team, member, now)}, nil
}

func actionEvent(mr *core.MergeRequestDoc, member *core.MemberDoc, at string, action timeline.BaltoAction) core.RawEventDoc {
	return core.RawEventDoc{TeamID: mr.TeamID, MergeRequestID: mr.ID, ReportedBy: member.ID, ReceivedAt: at, Source: core.SourceBaltoAction, Action: &action}
}

// recorded: the member waits for the answer, which is the MR: it is rebuilt here.
func recorded(ctx context.Context, d *Deps, mr *core.MergeRequestDoc) error {
	if err := ProcessMergeRequest(ctx, d, mr.ID); err != nil {
		return err
	}
	return TouchTeam(ctx, d, mr.TeamID)
}

// CommitTo is UC-07 A1: one commitment per round, to a time the API offered.
func CommitTo(ctx context.Context, d *Deps, member *core.MemberDoc, mergeRequestID string, choice string) error {
	mr, err := heldReview(ctx, d, member, mergeRequestID)
	if err != nil {
		return err
	}
	already := core.Refuse(409, "already_committed", "You already committed to a time in this round. One commitment per round.")
	if core.CommitmentOf(mr, member.ID) != nil {
		return already
	}
	team, err := LoadTeam(ctx, d, member.TeamID)
	if err != nil {
		return err
	}
	now := d.Now()
	at := iso(now)
	var offered *core.CommitOption
	for _, c := range core.AllCommitChoices {
		if string(c) != choice {
			continue
		}
		for _, o := range core.CommitChoices(HoursLookup(team.Calendar), member.ID, now) {
			if string(o.Choice) == choice {
				o := o
				offered = &o
				break
			}
		}
	}
	if offered == nil {
		return core.Refuse(409, "not_offered", "This time is not on offer now. Pick one of the times shown.")
	}
	ownID := AssignmentID(mr.ID, member.ID)
	err = d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		own, err := store.Get[core.ReviewerAssignmentDoc](ctx, tx, core.CReviewerAssignments, ownID)
		if err != nil {
			return err
		}
		// One event per member and round: a second commitment finds it there.
		if err := tx.Create(ctx, core.CRawEvents, fmt.Sprintf("commit_%s_%s_r%d", mr.ID, member.ID, mr.Round),
			actionEvent(mr, member, at, timeline.BaltoAction{Type: timeline.ActionCommit, Reviewer: member.ID, PromisedFor: offered.PromisedFor})); err != nil {
			return err
		}
		if own != nil && own.FirstResponseAt == nil {
			return tx.Update(ctx, core.CReviewerAssignments, ownID, map[string]any{"firstResponseAt": at})
		}
		return nil
	})
	if err != nil {
		if errors.Is(err, store.ErrAlreadyExists) {
			return already
		}
		return err
	}
	if err := Audit(ctx, d, AuditInput{TeamID: mr.TeamID, Target: "mr:" + mr.ID, Action: "review_committed", Cause: "member:" + member.ID,
		Detail: map[string]any{"promisedFor": offered.PromisedFor, "round": mr.Round}}); err != nil {
		return err
	}
	return recorded(ctx, d, mr)
}

// HandOffInput is the HandOffInput schema. To nil returns the MR to "Needs reviewer".
type HandOffInput struct {
	To     *string                 `json:"to"`
	Reason *timeline.HandOffReason `json:"reason"`
}

// HandOff is UC-07: "Can't review". The MR goes to the person the reviewer confirmed, who must be
// eligible now. With nobody eligible it can be returned to "Needs reviewer" (E1). After two
// hand-offs Balto stops reassigning (E2).
func HandOff(ctx context.Context, d *Deps, member *core.MemberDoc, mergeRequestID string, input HandOffInput) error {
	mr, err := heldReview(ctx, d, member, mergeRequestID)
	if err != nil {
		return err
	}
	team, err := LoadTeam(ctx, d, member.TeamID)
	if err != nil {
		return err
	}
	now := d.Now()
	at := iso(now)
	choices, choiceRoute := handOffChoices(mr, team, member, now)
	if choices.Stopped {
		return core.Refuse(409, "handed_off_twice", "This merge request was handed off twice, so Balto stopped reassigning it. It is listed for the admins under Needs attention.")
	}
	offered := []PersonView{}
	if choices.Proposed != nil {
		offered = append(offered, *choices.Proposed)
	}
	offered = append(offered, choices.Others...)
	var to *PersonView
	if input.To != nil {
		for i := range offered {
			if offered[i].MemberID == *input.To {
				to = &offered[i]
				break
			}
		}
	}
	if input.To == nil && !choices.CanReturn {
		first := "Someone"
		if len(offered) > 0 {
			first = strings.Split(offered[0].Name, " ")[0]
		}
		return core.Refuse(409, "someone_is_eligible", first+" can take this review. Hand it off instead of returning it.")
	}
	if input.To != nil && to == nil {
		name := "This person"
		if asked := memberIn(team.Members, *input.To); asked != nil {
			name = asked.FirstName
		}
		return core.Refuse(409, "not_eligible", name+" cannot take this review now. Pick someone else.")
	}

	var reason *string
	if input.Reason != nil {
		reason = ptr(string(*input.Reason))
	}
	var toID *string
	if to != nil {
		toID = ptr(to.MemberID)
	}
	event := actionEvent(mr, member, at, timeline.BaltoAction{Type: timeline.ActionHandOff, From: member.ID, To: toID, Reason: reason})
	route := core.RouteAnyone
	if to != nil && choices.Proposed != nil && to.MemberID == choices.Proposed.MemberID && choiceRoute != "" {
		route = choiceRoute
	}
	applied := core.AppliedPlanOf(mr, team.Plans, team.Open, team.Members, core.LocalDateOfInstant(at))
	followsPlan := applied != nil && (route == core.RouteSparringPartner || route == core.RoutePool)
	var docs *AssignmentDocuments
	if to != nil {
		built := AssignmentDocs(NewAssignment{TeamID: mr.TeamID, ProjectID: mr.ProjectID, MergeRequestID: mr.ID, MemberID: to.MemberID, Route: route,
			Cause: core.CauseHandedOff, AssignedAt: at, AssignedToday: ptr(to.AssignedToday), AssignedLastFiveWorkingDays: ptr(to.AssignedLastFiveWorkingDays)}, at)
		built.Audit.Detail["from"] = member.ID
		if input.Reason != nil {
			built.Audit.Detail["reason"] = *input.Reason
		}
		docs = &built
	}
	assigned := append([]core.AssignedReviewer{}, mr.Assigned...)
	var receiver *core.MemberDoc
	if to != nil {
		receiver = memberIn(team.Members, to.MemberID)
		assigned = []core.AssignedReviewer{}
		for _, a := range mr.Assigned {
			if a.MemberID != to.MemberID {
				assigned = append(assigned, a)
			}
		}
		entry := core.AssignedReviewer{MemberID: to.MemberID, Route: route, Cause: ptr(core.AssignedHandedOff), From: ptr(member.ID),
			AssignedToday: ptr(to.AssignedToday), AssignedLastFiveWorkingDays: ptr(to.AssignedLastFiveWorkingDays)}
		if followsPlan {
			entry.Via = &core.AssignedVia{PlanID: applied.PlanID, General: applied.General, Label: applied.Label, LeadID: applied.LeadID}
		}
		assigned = append(assigned, entry)
	}
	ownID := AssignmentID(mr.ID, member.ID)
	err = d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		own, err := store.Get[core.ReviewerAssignmentDoc](ctx, tx, core.CReviewerAssignments, ownID)
		if err != nil {
			return err
		}
		var before *core.ReviewerAssignmentDoc
		if docs != nil {
			if before, err = store.Get[core.ReviewerAssignmentDoc](ctx, tx, core.CReviewerAssignments, docs.ID); err != nil {
				return err
			}
		}
		// One event per hand-off of the MR: of two at the same moment, the second is refused.
		if err := tx.Create(ctx, core.CRawEvents, fmt.Sprintf("handoff_%s_%d", mr.ID, choices.HandOffs+1), event); err != nil {
			return err
		}
		if own != nil {
			first := at
			if own.FirstResponseAt != nil {
				first = *own.FirstResponseAt
			}
			if err := tx.Update(ctx, core.CReviewerAssignments, ownID, map[string]any{"handOffCount": own.HandOffCount + 1, "firstResponseAt": first}); err != nil {
				return err
			}
		}
		if docs != nil {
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
			if receiver != nil {
				last = LastAssigned(receiver, at)
			}
			if err := tx.Update(ctx, core.CMembers, to.MemberID, map[string]any{"lastReviewAssignedAt": last}); err != nil {
				return err
			}
		}
		return tx.Update(ctx, core.CMergeRequests, mr.ID, map[string]any{"assigned": assigned})
	})
	if err != nil {
		if errors.Is(err, store.ErrAlreadyExists) {
			return changedRefusal()
		}
		return err
	}
	if to == nil {
		detail := map[string]any{}
		if input.Reason != nil {
			detail["reason"] = *input.Reason
		}
		if err := Audit(ctx, d, AuditInput{TeamID: mr.TeamID, Target: "mr:" + mr.ID, Action: "review_returned", Cause: "member:" + member.ID, Detail: detail}); err != nil {
			return err
		}
	}
	return recorded(ctx, d, mr)
}

// Snooze is UC-07 A2: hidden from the member's own queue until their next review window. Nobody is told, and the clock runs on.
func Snooze(ctx context.Context, d *Deps, member *core.MemberDoc, mergeRequestID string) error {
	mr, err := heldReview(ctx, d, member, mergeRequestID)
	if err != nil {
		return err
	}
	team, err := LoadTeam(ctx, d, member.TeamID)
	if err != nil {
		return err
	}
	now := d.Now()
	until := nextReviewWindow(team, member, now)
	if until == nil {
		return core.Refuse(409, "no_review_window", "You have no review windows to snooze to. Set them under Calendar.")
	}
	id := fmt.Sprintf("snooze_%s_%s_%d", mr.ID, member.ID, platform.MustISO(*until).UnixMilli())
	err = d.Store.Create(ctx, core.CRawEvents, id, actionEvent(mr, member, iso(now), timeline.BaltoAction{Type: timeline.ActionSnooze, Member: member.ID, Until: *until}))
	if err != nil && !errors.Is(err, store.ErrAlreadyExists) { // snoozed to this window already
		return err
	}
	return ProcessMergeRequest(ctx, d, mr.ID)
}

// ReassignFromAway is UC-09 A4: the time off of a reviewer began while they held this review.
// Balto hands it off for them, to the person the reviewer rule proposes, or returns it to "Needs
// reviewer" when nobody is eligible. Nothing happens when the MR moved on meanwhile, or was handed
// off twice already (UC-07 E2).
func ReassignFromAway(ctx context.Context, d *Deps, memberID, mergeRequestID string) (bool, error) {
	member, err := store.Get[core.MemberDoc](ctx, d.Store, core.CMembers, memberID)
	if err != nil || member == nil {
		return false, err
	}
	refusedOr := func(err error) (bool, error) {
		var refused *core.Refused
		if errors.As(err, &refused) {
			return false, nil
		}
		return false, err
	}
	mr, err := heldReview(ctx, d, member, mergeRequestID)
	if err != nil {
		return refusedOr(err)
	}
	team, err := LoadTeam(ctx, d, member.TeamID)
	if err != nil {
		return false, err
	}
	choices, _ := handOffChoices(mr, team, member, d.Now())
	if choices.Stopped {
		return false, nil
	}
	var to *string
	if choices.Proposed != nil {
		to = ptr(choices.Proposed.MemberID)
	} else if len(choices.Others) > 0 {
		to = ptr(choices.Others[0].MemberID)
	}
	if err := HandOff(ctx, d, member, mergeRequestID, HandOffInput{To: to, Reason: ptr(timeline.HandOffAway)}); err != nil {
		return refusedOr(err)
	}
	return true, nil
}
