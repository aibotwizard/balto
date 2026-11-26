package app

// "Take it" (UC-06 A4, A5): a member makes themselves the reviewer of an MR that needs one, or
// whose reviewer missed the response target. Recorded like every assignment: an `assign_reviewer`
// event that the timeline engine reads, the assignment with its cause, and the audit entry.
// Telling the author and the previous reviewer is the notification dispatcher's work.
// Legacy assignment/take_over.ts.

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strings"

	"balto/internal/domain/core"
	"balto/internal/domain/timeline"
	"balto/internal/platform"
	"balto/internal/store"
)

// minutesText is "45 min", "2 h", "1 h 5 min": working time, for a sentence.
func minutesText(minutes float64) string {
	whole := int(math.Max(1, math.Ceil(minutes)))
	h := whole / 60
	min := whole % 60
	parts := []string{}
	if h > 0 {
		parts = append(parts, fmt.Sprintf("%d h", h))
	}
	if min > 0 {
		parts = append(parts, fmt.Sprintf("%d min", min))
	}
	return strings.Join(parts, " ")
}

// changedRefusal: the MR changed between the member's look and their action.
func changedRefusal() *core.Refused {
	return core.Refuse(409, "changed", "This merge request changed a moment ago. Nothing was changed.")
}

// mrNotFound is the same answer whether the MR does not exist or belongs to another team.
func mrNotFound() *core.Refused {
	return core.Refuse(404, "not_found", "You do not have access to this.")
}

// TakeOver is UC-06 A4, A5: "Take it".
func TakeOver(ctx context.Context, d *Deps, member *core.MemberDoc, mergeRequestID string) error {
	mr, err := store.Get[core.MergeRequestDoc](ctx, d.Store, core.CMergeRequests, mergeRequestID)
	if err != nil {
		return err
	}
	if mr == nil || mr.TeamID != member.TeamID || mr.State == nil {
		return mrNotFound()
	}
	members, err := store.Query[core.MemberDoc](ctx, d.Store, core.CMembers, []store.Filter{store.F("teamId", store.Eq, member.TeamID)})
	if err != nil {
		return err
	}
	agreements, err := PublishedAgreements(ctx, d, member.TeamID)
	if err != nil {
		return err
	}
	calendar, err := LoadCalendar(ctx, d, member.TeamID, members)
	if err != nil {
		return err
	}
	now := d.Now()
	at := iso(now)
	input := core.ClockInput{Hours: HoursLookup(calendar), Agreements: agreements, Now: now}
	taker := core.Taker{ID: member.ID, ProjectIDs: member.ProjectIDs, Off: ReviewAvailabilityOf(member, calendar, now).OffUntil != nil}

	if refusal := core.TakeRefusalFor(mr, taker, input); refusal != "" {
		text, err := takeRefusalText(ctx, d, refusal, mr, input, members)
		if err != nil {
			return err
		}
		return core.Refuse(409, string(refusal), text)
	}
	if len(mr.Timeline) == 0 {
		return changedRefusal()
	}
	current := mr.Timeline[len(mr.Timeline)-1]

	previous := personIDs(mr.Reviewers)
	docs := AssignmentDocs(NewAssignment{TeamID: mr.TeamID, ProjectID: mr.ProjectID, MergeRequestID: mr.ID, MemberID: member.ID,
		Route: core.RouteAnyone, Cause: core.CauseTaken, AssignedAt: at}, at)
	docs.Audit.Detail["previous"] = previous
	event := core.RawEventDoc{TeamID: mr.TeamID, MergeRequestID: mr.ID, ReportedBy: member.ID, ReceivedAt: at, Source: core.SourceBaltoAction,
		Action: &timeline.BaltoAction{Type: timeline.ActionAssignReviewer, Reviewer: member.ID}}
	assigned := []core.AssignedReviewer{}
	for _, a := range mr.Assigned {
		if a.MemberID != member.ID {
			assigned = append(assigned, a)
		}
	}
	assigned = append(assigned, core.AssignedReviewer{MemberID: member.ID, Route: core.RouteAnyone, Cause: ptr(core.AssignedTaken)})
	err = d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		before, err := store.Get[core.ReviewerAssignmentDoc](ctx, tx, core.CReviewerAssignments, docs.ID)
		if err != nil {
			return err
		}
		// One take per wait: of two members who take it in the same moment, the second is refused.
		if err := tx.Create(ctx, core.CRawEvents, fmt.Sprintf("take_%s_%d", mr.ID, platform.MustISO(current.StartedAt).UnixMilli()), event); err != nil {
			return err
		}
		// Assigned this MR before: that assignment stands and is not counted again.
		if before == nil {
			if err := tx.Create(ctx, core.CReviewerAssignments, docs.ID, docs.Assignment); err != nil {
				return err
			}
		}
		if err := tx.Create(ctx, core.CAudit, docs.AuditID, docs.Audit); err != nil {
			return err
		}
		if err := tx.Update(ctx, core.CMembers, member.ID, map[string]any{"lastReviewAssignedAt": LastAssigned(member, at)}); err != nil {
			return err
		}
		return tx.Update(ctx, core.CMergeRequests, mr.ID, map[string]any{"assignDueAt": nil, "noReviewer": nil, "assigned": assigned})
	})
	if err != nil {
		if errors.Is(err, store.ErrAlreadyExists) {
			return changedRefusal()
		}
		return err
	}
	// The member waits for the answer, which is the MR with its new reviewer.
	if err := ProcessMergeRequest(ctx, d, mr.ID); err != nil {
		return err
	}
	return TouchTeam(ctx, d, member.TeamID)
}

// reviewerFirstNames are the first names of the MR's named reviewers, as members or as GitLab names them.
func reviewerFirstNames(people []timeline.Person, members []core.MemberDoc) []string {
	names := []string{}
	for _, p := range people {
		if m := memberInP(members, p.MemberID); m != nil {
			names = append(names, m.FirstName)
		} else {
			names = append(names, p.Name)
		}
	}
	return names
}

func takeRefusalText(ctx context.Context, d *Deps, refusal core.TakeRefusal, mr *core.MergeRequestDoc, input core.ClockInput, members []core.MemberDoc) (string, error) {
	switch refusal {
	case core.TakeOwnMergeRequest:
		return "This is your own merge request. Someone else reviews it.", nil
	case core.TakeAlreadyReviewer:
		return "You are already a reviewer of this merge request.", nil
	case core.TakeNotInProject:
		project, err := store.Get[core.ProjectDoc](ctx, d.Store, core.CProjects, mr.ProjectID)
		if err != nil {
			return "", err
		}
		name := "this project"
		if project != nil {
			name = project.Name
		}
		return fmt.Sprintf("You are not allocated to %s. Members review only in their projects.", name), nil
	case core.TakeAway:
		return `You are away by your calendar, and no review is assigned to someone who is away. Say "I'm back" first.`, nil
	case core.TakeTargetNotMissed:
		left := core.ResponseMinutesLeft(mr, input, "")
		names := reviewerFirstNames(mr.Reviewers, members)
		who := "The reviewer"
		if len(names) > 0 {
			who = strings.Join(names, " and ")
		}
		has := "has"
		if len(names) > 1 {
			has = "have"
		}
		if left == nil {
			return fmt.Sprintf("%s %s no response target yet, so it cannot be missed.", who, has), nil
		}
		return fmt.Sprintf("%s %s %s left on the response target. You can take it after that.", who, has, minutesText(float64(*left))), nil
	case core.TakeCommitted:
		names := reviewerFirstNames(mr.Reviewers, members)
		first := "The reviewer"
		if len(names) > 0 {
			first = names[0]
		}
		return fmt.Sprintf("%s committed to a time, and it has not passed yet.", first), nil
	default:
		return "This merge request does not need a reviewer now. Nothing was changed.", nil
	}
}
