package core

// The reminder ladder (UC-09, use cases section 5): which notifications an MR calls for, to whom
// and at which moment, worked out from the MR's derived state. Pure: the calendar and the
// agreements are handed in, and the current time is never read. Whether a planned reminder is
// really sent (freshness, working hours, the daily cap) is the dispatcher's decision.

import (
	"strconv"

	"balto/internal/domain/clock"
	"balto/internal/domain/timeline"
)

// ReminderStep is a step of the ladder.
type ReminderStep string

const (
	StepAssigned         ReminderStep = "assigned"          // the ladder, "Reviewer assigned"; a later round reads "handed back"
	StepUrgent           ReminderStep = "urgent"            // "Urgent MR": immediately, in place of "assigned"
	StepTargetMissed     ReminderStep = "target_missed"     // UC-09 step 2
	StepCommitmentMissed ReminderStep = "commitment_missed" // "Commitment missed", to the reviewer
	StepNudged           ReminderStep = "nudged"            // UC-08 step 2
	StepReassignOffer    ReminderStep = "reassign_offer"    // UC-09 step 3, to the author
	StepAuthorIdle       ReminderStep = "author_idle"       // UC-09 A1
	StepUnmerged         ReminderStep = "unmerged"          // UC-09 A5
	StepAwayReassigned   ReminderStep = "away_reassigned"   // UC-09 A4, to the author: the review moved on because its holder is away
	StepHolderAway       ReminderStep = "holder_away"       // UC-09 A4: not a notification. Balto reassigns at this moment.
)

// PlannedReminder is one reminder the ladder calls for.
type PlannedReminder struct {
	// Key is the same from run to run for the same wait, so a reminder is scheduled and sent once.
	Key  string       `json:"key"`
	Step ReminderStep `json:"step"`
	// Recipient is the member it goes to. For holder_away, the reviewer whose time off starts.
	Recipient string `json:"recipient"`
	// DueAt is the moment of the ladder, before working hours, freshness and the cap are applied.
	DueAt clock.Instant `json:"dueAt"`
	// Urgent is exempt from working hours, review windows and the cap, and counted separately.
	Urgent bool `json:"urgent"`
}

// LadderInput is the calendar and agreements the ladder reads.
type LadderInput struct {
	Hours      clock.WorkingHoursLookup
	Agreements []PublishedAgreement
	// Since is when Balto first saw the MR. Nothing is planned for a moment more than a day before it.
	Since clock.Instant
}

// AuthorReminderMinutes is UC-09 A1, A5: the author is reminded after this much working time.
const AuthorReminderMinutes = 24 * 60

const dayMs = 24 * 60 * 60 * 1000

func later(a, b clock.Instant) clock.Instant {
	if a > b {
		return a
	}
	return b
}

func msText(instant string) string {
	ms, ok := clock.ParseInstantMs(instant)
	if !ok {
		return "NaN"
	}
	return strconv.FormatInt(ms, 10)
}

func nullableText(s *string) string {
	if s == nil {
		return "null"
	}
	return *s
}

// PlanReminders is the reminders the MR calls for now. The MR is read only for the fields of the
// legacy LadderMr: open, draft, state, holder, timeline, projectId, accountable, round,
// commitments, nudges, urgent, assigned, handOffs, lastActivityAt.
func PlanReminders(mr *MergeRequestDoc, input LadderInput) []PlannedReminder {
	planned := []PlannedReminder{}
	if !mr.Open || mr.Draft || len(mr.Timeline) == 0 {
		return planned
	}
	current := mr.Timeline[len(mr.Timeline)-1]
	if current.EndedAt != nil {
		return planned
	}
	c := clock.CreateWorkingClock(input.Hours)
	start := current.StartedAt
	anchor := msText(start)
	var author *string
	if mr.Accountable != nil {
		author = mr.Accountable.MemberID
	}
	add := func(step ReminderStep, recipient string, dueAt clock.Instant, key string, urgent bool) {
		planned = append(planned, PlannedReminder{Key: key, Step: step, Recipient: recipient, DueAt: dueAt, Urgent: urgent})
	}
	state := timeline.MrState("")
	if mr.State != nil {
		state = *mr.State
	}

	// UC-09 A4: the author is told once of each review that moved on because its holder is away.
	for _, handOff := range mr.HandOffs {
		if author != nil && handOff.Reason != nil && *handOff.Reason == timeline.HandOffAway {
			add(StepAwayReassigned, *author, handOff.At, "away_reassigned_"+*author+"_"+msText(handOff.At), false)
		}
	}

	switch {
	case state == timeline.StateWaitingForReview && mr.Holder != nil && mr.Holder.Kind == timeline.HolderReviewers:
		reviewers := []string{}
		for _, p := range mr.Holder.People {
			if p.MemberID != nil {
				reviewers = append(reviewers, *p.MemberID)
			}
		}
		target := ResponseTargetOf(mr, input.Agreements)
		buffer := 0
		if agreement := AgreementAt(input.Agreements, ReviewRequestedAt(mr)); agreement != nil {
			buffer = agreement.Values.EscalationBufferMinutes
		}
		var offerAt *clock.Instant
		offerKey := "reassign_offer_" + nullableText(author) + "_" + anchor
		var awayFrom *clock.Instant
		for _, reviewer := range reviewers {
			own := []PlannedReminder{}
			mine := func(step ReminderStep, dueAt clock.Instant, at string, urgent bool) {
				own = append(own, PlannedReminder{Key: string(step) + "_" + reviewer + "_" + at, Step: step, Recipient: reviewer, DueAt: dueAt, Urgent: urgent})
			}
			if mr.Urgent != nil {
				mine(StepUrgent, later(mr.Urgent.At, start), anchor, true)
			} else if !takenBy(mr, reviewer) {
				// UC-06 A4: whoever took the review knows that they hold it.
				mine(StepAssigned, start, anchor, false)
			}

			if promise := CommitmentOf(mr, reviewer); promise != nil {
				mine(StepCommitmentMissed, promise.PromisedFor, msText(promise.PromisedFor), false)
				next := promise.PromisedFor
				if offerAt != nil {
					next = later(*offerAt, promise.PromisedFor)
				}
				offerAt = &next
				offerKey = "reassign_offer_" + nullableText(author) + "_" + anchor + "_c" + msText(promise.PromisedFor)
			} else if target != nil {
				mine(StepTargetMissed, c.InstantAfter(reviewer, start, float64(*target)), anchor, false)
				past := c.InstantAfter(reviewer, start, float64(*target+buffer))
				next := past
				if offerAt != nil {
					next = later(*offerAt, past)
				}
				offerAt = &next
			}
			for _, nudge := range mr.Nudges {
				if nudge.At >= start {
					mine(StepNudged, nudge.At, msText(nudge.At), false)
				}
			}
			// UC-09 A4: time off that begins while they hold the review. From then on Balto reassigns, and reminds nobody.
			var off *clock.TimeRange
			for _, t := range input.Hours(reviewer).TimeOff {
				if t.StartsAt > start && (off == nil || t.StartsAt < off.StartsAt) {
					found := t
					off = &found
				}
			}
			if off != nil {
				mine(StepHolderAway, off.StartsAt, msText(off.StartsAt), false)
				if awayFrom == nil || off.StartsAt < *awayFrom {
					from := off.StartsAt
					awayFrom = &from
				}
			}
			for _, p := range own {
				if p.Step == StepHolderAway || off == nil || p.DueAt < off.StartsAt {
					planned = append(planned, p)
				}
			}
		}
		if author != nil && offerAt != nil && (awayFrom == nil || *offerAt < *awayFrom) {
			add(StepReassignOffer, *author, *offerAt, offerKey, false)
		}
	case author != nil && state == timeline.StateWithAuthor:
		from := start
		if mr.LastActivityAt != nil && *mr.LastActivityAt != "" {
			from = later(*mr.LastActivityAt, start)
		}
		add(StepAuthorIdle, *author, c.InstantAfter(*author, from, AuthorReminderMinutes), "author_idle_"+*author+"_"+anchor, false)
	case author != nil && state == timeline.StateReadyToMerge:
		add(StepUnmerged, *author, c.InstantAfter(*author, start, AuthorReminderMinutes), "unmerged_"+*author+"_"+anchor, false)
	}

	since, ok := clock.ParseInstantMs(input.Since)
	out := []PlannedReminder{}
	if !ok { // an unreadable start: the legacy code throws here
		panic("ladder: not an instant: " + input.Since)
	}
	earliest := clock.InstantOfMs(since - dayMs)
	for _, p := range planned {
		if p.DueAt != clock.FarFuture && p.DueAt >= earliest {
			out = append(out, p)
		}
	}
	return out
}

func takenBy(mr *MergeRequestDoc, memberID string) bool {
	for _, a := range mr.Assigned {
		if a.MemberID == memberID && a.Cause != nil && *a.Cause == AssignedTaken {
			return true
		}
	}
	return false
}
