package app

// What each notification of the ladder says (UX, notifications 4.2). Data only: a channel decides
// how it looks. Nothing here but the MR's title and reference comes from GitLab: never a diff, a
// comment or a description (constitution article 12). Legacy dispatch/messages.ts.

import (
	"fmt"
	"sort"
	"strings"

	"balto/internal/domain/clock"
	"balto/internal/domain/core"
	"balto/internal/domain/timeline"
	"balto/internal/platform"
)

var urgentReasons = map[timeline.UrgentReason]string{
	timeline.UrgentIncident:      "Production incident",
	timeline.UrgentBlocksSeveral: "Blocks several people",
}

// MessageFor is what the notification of a step says about an MR.
func MessageFor(step core.ReminderStep, mr *core.MergeRequestDoc, members []core.MemberDoc, baseURL, id string) NotificationMessage {
	first := func(memberID *string, fallback string) string {
		if m := memberInP(members, memberID); m != nil {
			return m.FirstName
		}
		return fallback
	}
	var accountable *string
	if mr.Accountable != nil {
		accountable = mr.Accountable.MemberID
	}
	author := first(accountable, mr.AuthorName)
	reviewers := "The reviewer"
	if mr.Holder != nil && mr.Holder.Kind == timeline.HolderReviewers {
		names := []string{}
		for _, p := range mr.Holder.People {
			names = append(names, first(p.MemberID, p.Name))
		}
		reviewers = strings.Join(names, " and ")
	}
	promises := []string{}
	for _, c := range mr.Commitments {
		if c.Round == mr.Round {
			promises = append(promises, c.PromisedFor)
		}
	}
	sort.Strings(promises)
	var away *timeline.HandOff
	for i := range mr.HandOffs {
		if h := &mr.HandOffs[i]; h.Reason != nil && *h.Reason == timeline.HandOffAway {
			away = h
		}
	}
	size := ""
	if mr.ChangedLines != nil {
		size = fmt.Sprintf(" · %d lines", *mr.ChangedLines)
	}
	var title, body string
	shown := step
	if step == core.StepHolderAway {
		shown = core.StepAssigned
	}
	switch shown {
	case core.StepAssigned:
		if mr.Round > 1 {
			title, body = fmt.Sprintf("Round %d: %s", mr.Round, mr.Title), author+" handed back."
		} else {
			title, body = "Review: "+mr.Title, author+size
		}
	case core.StepUrgent:
		reason := ""
		if mr.Urgent != nil && mr.Urgent.Reason != nil {
			reason = ": " + urgentReasons[*mr.Urgent.Reason]
		}
		title, body = "Urgent: "+mr.Title, author+reason+size
	case core.StepTargetMissed:
		title, body = "Past target: "+mr.Title, author+" is waiting for your review."
	case core.StepCommitmentMissed:
		at := "a time"
		if len(promises) > 0 {
			at = clock.LocalTimeOf(clock.BaltoZone, platform.MustISO(promises[0]).UnixMilli())
		}
		title, body = fmt.Sprintf("You committed to %s: %s", at, mr.Title), author+" is still waiting."
	case core.StepNudged:
		title, body = "Past target: "+mr.Title, author+" nudged you."
	case core.StepReassignOffer:
		title, body = "Still waiting: "+mr.Title, reviewers+" has not responded. You can reassign the review."
	case core.StepAuthorIdle:
		title, body = "Your move: "+mr.Title, "It has waited on you for 24 working hours."
	case core.StepUnmerged:
		title, body = "Ready to merge: "+mr.Title, "Approved, and not merged for 24 working hours."
	case core.StepAwayReassigned:
		var from, to *string
		if away != nil {
			from = &away.From
			to = away.To
		}
		next := "It needs a reviewer."
		if to != nil {
			next = first(to, "Someone else") + " reviews it now."
		}
		title, body = "Reassigned: "+mr.Title, first(from, "The reviewer")+" is away. "+next
	}
	return NotificationMessage{ID: id, Step: string(step), Urgent: step == core.StepUrgent, Title: title, Body: body, Link: baseURL + "/merge-requests/" + mr.ID}
}
