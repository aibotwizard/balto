package core

// The rules of the author's own actions on an MR they wrote or answer for (UC-08, UC-10): when a
// nudge, a reassignment, an urgent mark and a hand-back are allowed, and which one thing moves the
// MR next. Pure: the calendar, the agreement and the current time are handed in.

import (
	"math"

	"balto/internal/domain/clock"
	"balto/internal/domain/timeline"
)

// NextAction is the one thing that moves the MR, for its author.
type NextAction string

const (
	NextNudge         NextAction = "nudge"
	NextReassign      NextAction = "reassign"
	NextHandBack      NextAction = "hand_back"
	NextMergeInGitLab NextAction = "merge_in_gitlab"
	NextFixPipeline   NextAction = "fix_pipeline"
)

// NudgeRefusal is why the author cannot nudge. Empty: they can.
type NudgeRefusal string

const (
	NudgeNotAuthor       NudgeRefusal = "not_author"
	NudgeChanged         NudgeRefusal = "changed"
	NudgeTargetNotMissed NudgeRefusal = "target_not_missed"
	NudgeCommitted       NudgeRefusal = "committed"
	NudgeAlreadyNudged   NudgeRefusal = "already_nudged"
)

// ReassignRefusal is why the author cannot reassign. Empty: they can.
type ReassignRefusal string

const (
	ReassignNotAuthor ReassignRefusal = "not_author"
	ReassignChanged   ReassignRefusal = "changed"
	ReassignCommitted ReassignRefusal = "committed"
	ReassignTooEarly  ReassignRefusal = "too_early"
)

// AnswersFor: the author, or for an agent's MR the person who directs the agent. MemberID "" is nobody.
func AnswersFor(mr *MergeRequestDoc, memberID string) bool {
	return memberID != "" && isMember(mr.Accountable, memberID)
}

func waitingSince(mr *MergeRequestDoc) *string {
	if len(mr.Timeline) == 0 {
		return nil
	}
	at := mr.Timeline[len(mr.Timeline)-1].StartedAt
	return &at
}

// NudgeOfThisWait is the nudge of the current wait: one per reviewer interval (UC-08 step 2).
func NudgeOfThisWait(mr *MergeRequestDoc) *Nudge {
	since := waitingSince(mr)
	if !waitsForReview(mr) || since == nil {
		return nil
	}
	// The newest; of equal times, the last listed (as the legacy sort leaves them).
	var best *Nudge
	for i := range mr.Nudges {
		n := mr.Nudges[i]
		if n.At >= *since && (best == nil || n.At >= best.At) {
			best = &n
		}
	}
	return best
}

// UnreachedHolder is UC-09 E1: a reviewer who holds the MR and whom a reminder of this wait reached
// on no channel. "" with none.
func UnreachedHolder(mr *MergeRequestDoc) string {
	since := waitingSince(mr)
	if !waitsForReview(mr) || since == nil {
		return ""
	}
	for _, u := range mr.CouldNotReach {
		if u.At < *since {
			continue
		}
		for _, p := range mr.Holder.People {
			if p.MemberID != nil && *p.MemberID == u.MemberID {
				return u.MemberID
			}
		}
	}
	return ""
}

// promiseStands: a promise of the holder that has not passed yet: the author waits for it.
func promiseStands(mr *MergeRequestDoc, input ClockInput) bool {
	promise := StandingCommitment(mr)
	return promise != nil && promise.PromisedFor > clock.ToInstant(input.Now)
}

// NudgeRefusalFor is UC-08 step 2, A1: why the author cannot nudge now, or "" when they can. (Legacy nudgeRefusal.)
func NudgeRefusalFor(mr *MergeRequestDoc, memberID string, input ClockInput) NudgeRefusal {
	if !AnswersFor(mr, memberID) {
		return NudgeNotAuthor
	}
	if !waitsForReview(mr) {
		return NudgeChanged
	}
	left := ResponseMinutesLeft(mr, input, "")
	if left == nil || *left >= 0 {
		return NudgeTargetNotMissed
	}
	if promiseStands(mr, input) {
		return NudgeCommitted
	}
	if NudgeOfThisWait(mr) != nil {
		return NudgeAlreadyNudged
	}
	return ""
}

// ReassignRefusalFor is UC-08 step 3, UC-07 E3: the author may reassign once the holder missed a
// commitment, or once the escalation buffer has passed: after the target, or after the author's
// nudge. The buffer is the one of the agreement that governs this review, counted in the holder's
// working hours. (Legacy reassignRefusal.)
func ReassignRefusalFor(mr *MergeRequestDoc, memberID string, input ClockInput) ReassignRefusal {
	if !AnswersFor(mr, memberID) {
		return ReassignNotAuthor
	}
	if !waitsForReview(mr) {
		return ReassignChanged
	}
	// UC-09 E1: Balto could not reach the reviewer, so the author need not wait for the buffer.
	if UnreachedHolder(mr) != "" {
		return ""
	}
	if promise := StandingCommitment(mr); promise != nil {
		if promise.PromisedFor > clock.ToInstant(input.Now) {
			return ReassignCommitted
		}
		return ""
	}
	left := ResponseMinutesLeft(mr, input, "")
	agreement := AgreementAt(input.Agreements, ReviewRequestedAt(mr))
	if left == nil || agreement == nil {
		return ReassignTooEarly
	}
	buffer := agreement.Values.EscalationBufferMinutes
	if *left <= -buffer {
		return ""
	}
	nudge := NudgeOfThisWait(mr)
	if nudge == nil {
		return ReassignTooEarly
	}
	c := clock.CreateWorkingClock(input.Hours)
	now := clock.ToInstant(input.Now)
	sinceNudge := math.Inf(-1)
	for _, p := range mr.Holder.People {
		sinceNudge = math.Max(sinceNudge, c.WorkingMinutesBetween(memberOrOutside(p.MemberID), nudge.At, now))
	}
	if sinceNudge >= float64(buffer) {
		return ""
	}
	return ReassignTooEarly
}

// CanMarkUrgent is UC-08 A2: once per MR, on an MR that is open and ready.
func CanMarkUrgent(mr *MergeRequestDoc, memberID string) bool {
	return AnswersFor(mr, memberID) && mr.Open && !mr.Draft && mr.Urgent == nil
}

// CanHandBack is UC-10 step 3: a reviewer's answer waits on the author.
func CanHandBack(mr *MergeRequestDoc, memberID string) bool {
	return AnswersFor(mr, memberID) && mr.Open && mr.State != nil && *mr.State == timeline.StateWithAuthor && len(mr.AnsweredBy) > 0
}

// NextActionOf is R2: the one thing that moves the MR, for its author. "" when it is someone else's move and nothing is due.
func NextActionOf(mr *MergeRequestDoc, memberID string, input ClockInput) NextAction {
	if !AnswersFor(mr, memberID) || !mr.Open {
		return ""
	}
	if mr.State != nil && *mr.State == timeline.StateReadyToMerge {
		return NextMergeInGitLab
	}
	if mr.State != nil && *mr.State == timeline.StateWithAuthor {
		if CanHandBack(mr, memberID) {
			return NextHandBack
		}
		if mr.Pipeline == timeline.PipelineFailed {
			return NextFixPipeline
		}
		return ""
	}
	if ReassignRefusalFor(mr, memberID, input) == "" {
		return NextReassign
	}
	if NudgeRefusalFor(mr, memberID, input) == "" {
		return NextNudge
	}
	return ""
}
