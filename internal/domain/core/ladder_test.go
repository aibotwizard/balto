package core

import (
	"testing"

	"balto/internal/domain/clock"
	"balto/internal/domain/timeline"
)

// Monday 23 November 2026. Bern is one hour ahead of UTC: 09:00 to 17:00 there is 08:00 to 16:00 UTC.
func utc(day int, hhmm string) string {
	return "2026-11-" + itoa2(day) + "T" + hhmm + ":00.000Z"
}

func itoa2(n int) string { return string(rune('0'+n/10)) + string(rune('0'+n%10)) }

func ladderPerson(id string) timeline.Person {
	return timeline.Person{MemberID: sp(id), GitlabUsername: id, Name: id}
}

var (
	teo = ladderPerson("teo")
	ana = ladderPerson("ana")
	ben = ladderPerson("ben")
)

var worksWeekdays = clock.WorkingHours{Pattern: clock.DefaultPattern, TimeOff: []clock.TimeRange{}, TeamHolidays: []string{}, ReviewWindows: []string{}}

func hoursOf(special map[string]clock.WorkingHours) clock.WorkingHoursLookup {
	return func(member string) clock.WorkingHours {
		if h, ok := special[member]; ok {
			return h
		}
		return worksWeekdays
	}
}

// A target of 4 working hours and a buffer of 2.
var agreements = func() []PublishedAgreement {
	values := DefaultAgreement
	values.ResponseTargetMinutes = 240
	values.EscalationBufferMinutes = 120
	return []PublishedAgreement{{Version: 1, PublishedAt: utc(20, "08:00"), Values: values}}
}()

func interval(state timeline.MrState, startedAt string, endedAt ...string) timeline.TimelineInterval {
	i := timeline.TimelineInterval{State: state, Holder: timeline.Holder{Kind: timeline.HolderNone}, StartedAt: startedAt, Round: 1}
	if len(endedAt) > 0 {
		i.EndedAt = sp(endedAt[0])
	}
	return i
}

func stateP(s timeline.MrState) *timeline.MrState { return &s }

func waiting(over ...func(mr *MergeRequestDoc)) *MergeRequestDoc {
	mr := &MergeRequestDoc{
		Open:           true,
		Draft:          false,
		State:          stateP(timeline.StateWaitingForReview),
		Holder:         &timeline.Holder{Kind: timeline.HolderReviewers, People: []timeline.Person{ana}},
		Timeline:       []timeline.TimelineInterval{interval(timeline.StateWaitingForReview, utc(23, "09:00"))},
		ProjectID:      "p1",
		Accountable:    ptrTo(teo),
		Round:          1,
		Commitments:    []timeline.Commitment{},
		Nudges:         []Nudge{},
		Urgent:         nil,
		Assigned:       []AssignedReviewer{},
		LastActivityAt: nil,
	}
	for _, f := range over {
		f(mr)
	}
	return mr
}

func plan(mr *MergeRequestDoc, args ...any) []PlannedReminder {
	hours := hoursOf(nil)
	since := utc(23, "09:00")
	for _, a := range args {
		switch v := a.(type) {
		case clock.WorkingHoursLookup:
			hours = v
		case string:
			since = v
		}
	}
	return PlanReminders(mr, LadderInput{Hours: hours, Agreements: agreements, Since: since})
}

type stepRow struct {
	step      ReminderStep
	recipient string
	dueAt     string
}

func steps(planned []PlannedReminder) []stepRow {
	out := []stepRow{}
	for _, p := range planned {
		out = append(out, stepRow{p.Step, p.Recipient, p.DueAt})
	}
	return out
}

func stepNames(planned []PlannedReminder) []ReminderStep {
	out := []ReminderStep{}
	for _, p := range planned {
		out = append(out, p.Step)
	}
	return out
}

func findStep(planned []PlannedReminder, step ReminderStep) *PlannedReminder {
	for i := range planned {
		if planned[i].Step == step {
			return &planned[i]
		}
	}
	return nil
}

func TestReminderLadder(t *testing.T) {
	t.Run("The reminder ladder (UC-09)", func(t *testing.T) {
		t.Run("UC-09 steps 2 and 3: a waiting review tells the reviewer at once, reminds them at the target and offers the author a reassignment after the buffer", func(t *testing.T) {
			// Requested at 10:00 in Bern: 4 working hours end at 14:00, and 2 more at 16:00.
			eq(t, steps(plan(waiting())), []stepRow{
				{StepAssigned, "ana", utc(23, "09:00")},
				{StepTargetMissed, "ana", utc(23, "13:00")},
				{StepReassignOffer, "teo", utc(23, "15:00")},
			})
		})

		t.Run("UC-09 step 2: the target is counted in the holder's own working hours, over the night and the weekend", func(t *testing.T) {
			// Requested on Friday at 15:00 in Bern: 2 hours on Friday, 2 on Monday.
			mr := waiting(func(mr *MergeRequestDoc) {
				mr.Timeline = []timeline.TimelineInterval{interval(timeline.StateWaitingForReview, utc(27, "14:00"))}
			})
			planned := plan(mr, hoursOf(nil), utc(27, "14:00"))
			eq(t, findStep(planned, StepTargetMissed).DueAt, "2026-11-30T10:00:00.000Z")
			eq(t, findStep(planned, StepReassignOffer).DueAt, "2026-11-30T12:00:00.000Z")
		})

		t.Run(`The ladder, "Commitment missed": a commitment replaces the reminder at the target; when it passes, the reviewer is reminded and the author gets the offer`, func(t *testing.T) {
			commitment := []timeline.Commitment{{MemberID: "ana", Round: 1, PromisedFor: utc(24, "09:00"), At: utc(23, "10:00")}}
			mr := waiting(func(mr *MergeRequestDoc) { mr.Commitments = commitment })
			eq(t, steps(plan(mr)), []stepRow{
				{StepAssigned, "ana", utc(23, "09:00")},
				{StepCommitmentMissed, "ana", utc(24, "09:00")},
				{StepReassignOffer, "teo", utc(24, "09:00")},
			})
			// A commitment of an earlier round does not count.
			old := waiting(func(mr *MergeRequestDoc) { mr.Round, mr.Commitments = 2, commitment })
			eq(t, stepNames(plan(old)), []ReminderStep{StepAssigned, StepTargetMissed, StepReassignOffer})
		})

		t.Run(`The ladder, "Urgent MR": the reviewer is told immediately, in place of the usual notification`, func(t *testing.T) {
			incident := timeline.UrgentIncident
			marked := plan(waiting(func(mr *MergeRequestDoc) { mr.Urgent = &UrgentMark{By: "teo", Reason: &incident, At: utc(23, "09:30")} }))
			first := marked[0]
			eq(t, []any{first.Step, first.Recipient, first.DueAt, first.Urgent}, []any{StepUrgent, "ana", utc(23, "09:30"), true})
			eq(t, stepNames(marked), []ReminderStep{StepUrgent, StepTargetMissed, StepReassignOffer})
			// Marked before a reviewer was named: told when they are named.
			before := plan(waiting(func(mr *MergeRequestDoc) { mr.Urgent = &UrgentMark{By: "teo", Reason: nil, At: utc(23, "08:30")} }))
			eq(t, []any{before[0].Step, before[0].DueAt, before[0].Urgent}, []any{StepUrgent, utc(23, "09:00"), true})
			for _, p := range plan(waiting()) {
				if p.Urgent {
					t.Errorf("%s is urgent", p.Step)
				}
			}
		})

		t.Run("UC-08 step 2: a nudge reminds each reviewer once, and a nudge of an earlier wait does not", func(t *testing.T) {
			mr := waiting(func(mr *MergeRequestDoc) {
				mr.Nudges = []Nudge{{By: "teo", At: utc(23, "08:00")}, {By: "teo", At: utc(23, "13:30")}}
			})
			nudged := []stepRow{}
			for _, s := range steps(plan(mr)) {
				if s.step == StepNudged {
					nudged = append(nudged, s)
				}
			}
			eq(t, nudged, []stepRow{{StepNudged, "ana", utc(23, "13:30")}})
		})

		t.Run("UC-09 steps 2 and 3: with several reviewers each has their own reminders, and the author is offered a reassignment when the last of them is past the buffer", func(t *testing.T) {
			// Ben starts at 13:00 in Bern on Mondays.
			benHours := worksWeekdays
			benHours.Pattern = clock.WorkingPattern{}
			for k, v := range clock.DefaultPattern {
				benHours.Pattern[k] = v
			}
			benHours.Pattern[clock.Mon] = clock.DayHours{From: "13:00", To: "17:00"}
			planned := plan(waiting(func(mr *MergeRequestDoc) {
				mr.Holder = &timeline.Holder{Kind: timeline.HolderReviewers, People: []timeline.Person{ana, ben}}
			}), hoursOf(map[string]clock.WorkingHours{"ben": benHours}))
			eq(t, steps(planned), []stepRow{
				{StepAssigned, "ana", utc(23, "09:00")},
				{StepTargetMissed, "ana", utc(23, "13:00")},
				{StepAssigned, "ben", utc(23, "09:00")},
				{StepTargetMissed, "ben", utc(23, "16:00")},
				{StepReassignOffer, "teo", utc(24, "10:00")},
			})
		})

		t.Run("UC-06 A4: someone who took the review themselves is not told that it was assigned", func(t *testing.T) {
			taken := AssignedTaken
			mr := waiting(func(mr *MergeRequestDoc) {
				mr.Assigned = []AssignedReviewer{{MemberID: "ana", Route: RouteAnyone, AssignedToday: ip(0), AssignedLastFiveWorkingDays: ip(0), Cause: &taken}}
			})
			eq(t, stepNames(plan(mr)), []ReminderStep{StepTargetMissed, StepReassignOffer})
		})

		t.Run("UC-09 A1: while the author holds the MR, only the author is reminded, after 24 working hours without activity", func(t *testing.T) {
			mr := waiting(func(mr *MergeRequestDoc) {
				mr.State = stateP(timeline.StateWithAuthor)
				mr.Holder = &timeline.Holder{Kind: timeline.HolderAuthor, Person: ptrTo(teo)}
				mr.Timeline = []timeline.TimelineInterval{interval(timeline.StateWaitingForReview, utc(23, "08:00"), utc(23, "09:00")), interval(timeline.StateWithAuthor, utc(23, "09:00"))}
			})
			// 24 working hours are three working days: Thursday at 10:00 in Bern.
			eq(t, steps(plan(mr)), []stepRow{{StepAuthorIdle, "teo", utc(26, "09:00")}})
			// A push or a comment starts the count again.
			active := *mr
			active.LastActivityAt = sp(utc(24, "09:00"))
			eq(t, steps(plan(&active)), []stepRow{{StepAuthorIdle, "teo", utc(27, "09:00")}})
		})

		t.Run("UC-09 A5: an approved MR that sits unmerged for 24 working hours reminds its author", func(t *testing.T) {
			mr := waiting(func(mr *MergeRequestDoc) {
				mr.State = stateP(timeline.StateReadyToMerge)
				mr.Holder = &timeline.Holder{Kind: timeline.HolderAuthor, Person: ptrTo(teo)}
				mr.Timeline = []timeline.TimelineInterval{interval(timeline.StateReadyToMerge, utc(23, "09:00"))}
			})
			eq(t, steps(plan(mr)), []stepRow{{StepUnmerged, "teo", utc(26, "09:00")}})
		})

		t.Run("UC-09 A4: time off of the holder that starts after the assignment is a moment of its own, and no reminder is planned past it", func(t *testing.T) {
			anaHours := worksWeekdays
			anaHours.TimeOff = []clock.TimeRange{{StartsAt: utc(23, "11:00"), EndsAt: utc(25, "23:00")}}
			planned := plan(waiting(), hoursOf(map[string]clock.WorkingHours{"ana": anaHours}))
			eq(t, steps(planned), []stepRow{
				{StepAssigned, "ana", utc(23, "09:00")},
				{StepHolderAway, "ana", utc(23, "11:00")},
			})
			// Time off that was already running when the review was assigned is the assignment's concern, not the ladder's.
			before := worksWeekdays
			before.TimeOff = []clock.TimeRange{{StartsAt: utc(23, "08:30"), EndsAt: utc(23, "10:00")}}
			for _, s := range stepNames(plan(waiting(), hoursOf(map[string]clock.WorkingHours{"ana": before}))) {
				if s == StepHolderAway {
					t.Error("holder_away planned")
				}
			}
		})

		t.Run("UC-09 A4: the author is told once that a review moved on because its holder is away", func(t *testing.T) {
			away, noCapacity := timeline.HandOffAway, timeline.HandOffNoCapacity
			mr := waiting(func(mr *MergeRequestDoc) {
				mr.Holder = &timeline.Holder{Kind: timeline.HolderReviewers, People: []timeline.Person{ben}}
				mr.Timeline = []timeline.TimelineInterval{interval(timeline.StateWaitingForReview, utc(23, "11:00"))}
				mr.HandOffs = []timeline.HandOff{{From: "ana", To: sp("ben"), Reason: &away, At: utc(23, "11:00")}, {From: "x", To: sp("ana"), Reason: &noCapacity, At: utc(23, "10:00")}}
			})
			got := []stepRow{}
			for _, s := range steps(plan(mr)) {
				if s.step == StepAwayReassigned {
					got = append(got, s)
				}
			}
			eq(t, got, []stepRow{{StepAwayReassigned, "teo", utc(23, "11:00")}})
		})

		t.Run("UC-09 E3, UC-04 A1: nothing is planned for an MR that is merged, closed or a draft, or that nobody on the team answers for", func(t *testing.T) {
			eq(t, plan(waiting(func(mr *MergeRequestDoc) {
				mr.Open, mr.State, mr.Holder = false, stateP(timeline.StateMerged), &timeline.Holder{Kind: timeline.HolderNone}
			})), []PlannedReminder{})
			eq(t, plan(waiting(func(mr *MergeRequestDoc) {
				mr.Draft, mr.State, mr.Holder = true, stateP(timeline.StateDraft), &timeline.Holder{Kind: timeline.HolderAuthor, Person: ptrTo(teo)}
			})), []PlannedReminder{})
			outside := waiting(func(mr *MergeRequestDoc) {
				mr.Accountable = &timeline.Person{MemberID: nil, GitlabUsername: "ext", Name: "External"}
			})
			eq(t, stepNames(plan(outside)), []ReminderStep{StepAssigned, StepTargetMissed})
			stranger := waiting(func(mr *MergeRequestDoc) {
				mr.Holder = &timeline.Holder{Kind: timeline.HolderReviewers, People: []timeline.Person{{MemberID: nil, GitlabUsername: "x", Name: "X"}}}
			})
			eq(t, plan(stranger), []PlannedReminder{})
		})

		t.Run("UC-03 step 4: without an agreement in force when the review was requested there is no target, so only the assignment is told", func(t *testing.T) {
			mr := waiting(func(mr *MergeRequestDoc) {
				mr.Timeline = []timeline.TimelineInterval{interval(timeline.StateWaitingForReview, "2026-11-19T09:00:00.000Z")}
			})
			eq(t, stepNames(plan(mr, hoursOf(nil), "2026-11-19T09:00:00.000Z")), []ReminderStep{StepAssigned})
		})

		t.Run("Nothing is planned for a moment more than a day before Balto first saw the MR", func(t *testing.T) {
			// Requested on Monday; Balto first saw the MR on Wednesday afternoon.
			eq(t, plan(waiting(), hoursOf(nil), utc(25, "14:00")), []PlannedReminder{})
			// Seen on Tuesday morning: the assignment is older than a day, the missed target is not.
			eq(t, stepNames(plan(waiting(), hoursOf(nil), utc(24, "09:30"))), []ReminderStep{StepTargetMissed, StepReassignOffer})
		})

		t.Run("Each planned reminder has a key that stays the same from run to run and differs per wait", func(t *testing.T) {
			keys := func(planned []PlannedReminder) []string {
				out := []string{}
				for _, p := range planned {
					out = append(out, p.Key)
				}
				return out
			}
			first := plan(waiting())
			eq(t, keys(plan(waiting())), keys(first))
			unique := map[string]bool{}
			for _, k := range keys(first) {
				unique[k] = true
			}
			eq(t, len(unique), len(first))
			later := plan(waiting(func(mr *MergeRequestDoc) {
				mr.Timeline = []timeline.TimelineInterval{interval(timeline.StateWaitingForReview, utc(23, "10:00"))}
			}), hoursOf(nil), utc(23, "10:00"))
			if len(keys(later)) == len(keys(first)) {
				same := true
				for i, k := range keys(later) {
					if k != keys(first)[i] {
						same = false
					}
				}
				if same {
					t.Error("keys of another wait are the same")
				}
			}
		})
	})
}
