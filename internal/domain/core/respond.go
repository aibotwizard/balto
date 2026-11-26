package core

// The rules of the reviewer's own answers to a review they hold (UC-07): the times they can commit
// to, which commitment stands, who was excluded from an MR, and when Balto stops reassigning.
// Pure: the calendar and the current time are handed in.

import (
	"slices"
	"sort"
	"time"

	"balto/internal/domain/clock"
	"balto/internal/domain/timeline"
)

// CommitChoice is a time a reviewer can commit to (UC-07 A1).
type CommitChoice string

const (
	CommitWithin1Hour     CommitChoice = "within_1_hour"
	CommitEndOfDay        CommitChoice = "end_of_day"
	CommitTomorrowMorning CommitChoice = "tomorrow_morning"
)

// AllCommitChoices are the choices, in the order of the screen (legacy COMMIT_CHOICES).
var AllCommitChoices = []CommitChoice{CommitWithin1Hour, CommitEndOfDay, CommitTomorrowMorning}

// MaxHandOffs is UC-07 E2: after this many hand-offs of one MR, Balto stops reassigning it.
const MaxHandOffs = 2

// CommitOption is a choice with the moment it means.
type CommitOption struct {
	Choice      CommitChoice  `json:"choice"`
	PromisedFor clock.Instant `json:"promisedFor"`
}

// CommitChoices is UC-07 A1: the times a reviewer can commit to, each as the moment it means in
// their own working hours. Never longer than one business day: within an hour of working time, by
// the end of today's work, or an hour into their next working day. A choice that means nothing
// today is left out.
func CommitChoices(hours clock.WorkingHoursLookup, memberID string, now time.Time) []CommitOption {
	c := clock.CreateWorkingClock(hours)
	at := clock.ToInstant(now)
	midnight := clock.InstantOfMs(clock.LocalToUtcMs(clock.BaltoZone, clock.AddDays(clock.LocalDateOf(clock.BaltoZone, now.UnixMilli()), 1), 0))
	leftToday := c.WorkingMinutesBetween(memberID, at, midnight)
	nextStart := c.NextDeliveryMoment(memberID, midnight, true)
	type offer struct {
		choice CommitChoice
		at     *string
	}
	within := c.InstantAfter(memberID, at, 60)
	offered := []offer{{CommitWithin1Hour, &within}, {CommitEndOfDay, nil}, {CommitTomorrowMorning, nil}}
	if leftToday > 60 {
		end := c.InstantAfter(memberID, at, leftToday)
		offered[1].at = &end
	}
	if nextStart != clock.FarFuture {
		morning := c.InstantAfter(memberID, nextStart, 60)
		offered[2].at = &morning
	}
	seen := map[string]bool{}
	out := []CommitOption{}
	for _, o := range offered {
		if o.at == nil || *o.at == clock.FarFuture || seen[*o.at] {
			continue
		}
		seen[*o.at] = true
		out = append(out, CommitOption{Choice: o.choice, PromisedFor: *o.at})
	}
	return out
}

// CommitmentOf is the member's commitment in the MR's current round: there is at most one (UC-07 A1).
func CommitmentOf(mr *MergeRequestDoc, memberID string) *timeline.Commitment {
	for _, c := range mr.Commitments {
		if c.MemberID == memberID && c.Round == mr.Round {
			found := c
			return &found
		}
	}
	return nil
}

// StandingCommitment is the commitment the MR's holders made in this round, the earliest promise first. Nil with none.
func StandingCommitment(mr *MergeRequestDoc) *timeline.Commitment {
	if !mr.Open || mr.State == nil || *mr.State != timeline.StateWaitingForReview || mr.Holder == nil || mr.Holder.Kind != timeline.HolderReviewers {
		return nil
	}
	holders := map[string]bool{}
	for _, p := range mr.Holder.People {
		if p.MemberID != nil {
			holders[*p.MemberID] = true
		}
	}
	list := []timeline.Commitment{}
	for _, c := range mr.Commitments {
		if c.Round == mr.Round && holders[c.MemberID] {
			list = append(list, c)
		}
	}
	sort.SliceStable(list, func(i, j int) bool { return list[i].PromisedFor < list[j].PromisedFor })
	if len(list) == 0 {
		return nil
	}
	return &list[0]
}

// ExcludedFrom is the members Balto does not name for this MR again: whoever said "wrong person"
// (UC-07 A3), and whoever returned it to "Needs reviewer" (E1), so it is not handed straight back to them.
func ExcludedFrom(mr *MergeRequestDoc) []string {
	out := []string{}
	for _, h := range mr.HandOffs {
		if (h.Reason != nil && *h.Reason == timeline.HandOffWrongPerson) || h.To == nil {
			if !slices.Contains(out, h.From) {
				out = append(out, h.From)
			}
		}
	}
	return out
}

// ReassigningStopped is UC-07 E2: handed off twice and still waiting for a review. Listed under "Needs attention".
func ReassigningStopped(mr *MergeRequestDoc) bool {
	return len(mr.HandOffs) >= MaxHandOffs
}
