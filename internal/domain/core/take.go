package core

// The rules of the review queue's own actions (UC-06): how much of the response target is left,
// and who may take an MR. Pure: the calendar, the agreement and the current time are handed in.

import (
	"math"
	"slices"
	"time"

	"balto/internal/domain/clock"
	"balto/internal/domain/timeline"
)

// ClockInput is the calendar, the agreements and the moment the action rules read.
type ClockInput struct {
	Hours      clock.WorkingHoursLookup
	Agreements []PublishedAgreement
	Now        time.Time
}

// ResponseTargetOf is the response target that governs this review: the agreement in force when
// it was requested (UC-03 step 4). Nil when none was.
func ResponseTargetOf(mr *MergeRequestDoc, agreements []PublishedAgreement) *int {
	agreement := AgreementAt(agreements, ReviewRequestedAt(mr))
	if agreement == nil {
		return nil
	}
	target := ResponseTargetFor(agreement.Values, mr.ProjectID)
	return &target
}

func waitsForReview(mr *MergeRequestDoc) bool {
	return mr.Open && mr.State != nil && *mr.State == timeline.StateWaitingForReview && mr.Holder != nil && mr.Holder.Kind == timeline.HolderReviewers
}

func memberOrOutside(id *string) string {
	if id == nil {
		return "outside"
	}
	return *id
}

// ResponseMinutesLeft is the working minutes left on the response target while the MR waits for
// review; negative once the target is missed. Each reviewer's clock counts their own working hours
// from the moment they began to hold the MR. For a viewer who is one of the reviewers it is their
// own clock; for anyone else, the clock of the reviewer with the most time left. Nil when no clock
// runs. ViewerID "" is no viewer.
func ResponseMinutesLeft(mr *MergeRequestDoc, input ClockInput, viewerID string) *int {
	if len(mr.Timeline) == 0 || !waitsForReview(mr) {
		return nil
	}
	current := mr.Timeline[len(mr.Timeline)-1]
	if current.EndedAt != nil {
		return nil
	}
	target := ResponseTargetOf(mr, input.Agreements)
	if target == nil {
		return nil
	}
	c := clock.CreateWorkingClock(input.Hours)
	now := clock.ToInstant(input.Now)
	left := func(memberID *string) int {
		return *target - int(math.Floor(c.WorkingMinutesBetween(memberOrOutside(memberID), current.StartedAt, now)))
	}
	people := mr.Holder.People
	for _, p := range people {
		if p.MemberID != nil && viewerID != "" && *p.MemberID == viewerID {
			n := left(p.MemberID)
			return &n
		}
	}
	if len(people) == 0 {
		return nil
	}
	best := math.MinInt
	for _, p := range people {
		best = max(best, left(p.MemberID))
	}
	return &best
}

// TakeRefusal is why a member cannot take an MR. Empty: they can.
type TakeRefusal string

const (
	TakeNotOpen          TakeRefusal = "not_open"
	TakeOwnMergeRequest  TakeRefusal = "own_merge_request"
	TakeAlreadyReviewer  TakeRefusal = "already_reviewer"
	TakeNotInProject     TakeRefusal = "not_in_project"
	TakeAway             TakeRefusal = "away"
	TakeNoReviewerNeeded TakeRefusal = "no_reviewer_needed"
	TakeTargetNotMissed  TakeRefusal = "target_not_missed"
	TakeCommitted        TakeRefusal = "committed"
)

// Taker is the member who would take an MR.
type Taker struct {
	ID         string
	ProjectIDs []string
	// Off: on time off or a non-working day: no review is assigned then (constitution, rule 17).
	Off bool
}

func isMember(p *timeline.Person, id string) bool {
	return p != nil && p.MemberID != nil && *p.MemberID == id
}

// TakeRefusalFor is UC-06 A4, A5: why this member cannot take the MR, or "" when they can. An MR
// can be taken while it needs a reviewer, or once every reviewer who holds it has missed the
// response target and no commitment of theirs still stands. (Legacy takeRefusal.)
func TakeRefusalFor(mr *MergeRequestDoc, taker Taker, input ClockInput) TakeRefusal {
	if !mr.Open {
		return TakeNotOpen
	}
	if isMember(mr.Accountable, taker.ID) {
		return TakeOwnMergeRequest
	}
	for i := range mr.Reviewers {
		if isMember(&mr.Reviewers[i], taker.ID) {
			return TakeAlreadyReviewer
		}
	}
	if !slices.Contains(taker.ProjectIDs, mr.ProjectID) {
		return TakeNotInProject
	}
	if taker.Off {
		return TakeAway
	}
	if mr.State != nil && *mr.State == timeline.StateNeedsReviewer {
		return ""
	}
	if mr.State == nil || *mr.State != timeline.StateWaitingForReview {
		return TakeNoReviewerNeeded
	}
	left := ResponseMinutesLeft(mr, input, "")
	if left == nil || *left >= 0 {
		return TakeTargetNotMissed
	}
	// UC-07 A1: a reviewer who committed to a time keeps the MR until that time has passed.
	if promise := StandingCommitment(mr); promise != nil && promise.PromisedFor > clock.ToInstant(input.Now) {
		return TakeCommitted
	}
	return ""
}
