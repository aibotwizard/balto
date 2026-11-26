package app

// The notification dispatcher (C3): the only code that sends a notification (AGENTS.md rule 4).
// Each minute the worker hands it the reminders that are due. For each it checks that the ladder
// still calls for it (UC-09 E3), that the recipient is working or at a review window, that the MR
// was seen in the last 30 minutes (E2), that there was no recent activity (A2) and that the daily
// cap is not reached. It then takes the reminder in a transaction, so two runs cannot both send
// it, and sends through every channel. Urgent notifications skip the hours and the cap.
// Legacy dispatch/dispatcher.ts.

import (
	"context"
	"time"

	"balto/internal/domain/clock"
	"balto/internal/domain/core"
	"balto/internal/store"
)

const (
	// dispatchPerRun is how many reminders one run takes. The rest are still due at the next run, a minute later.
	dispatchPerRun = 50
	// QuietMinutes is UC-09 A2: a reminder is skipped when the MR had a comment or a push within this much working time.
	QuietMinutes = 2 * 60
	// DeliveryAttempts is UC-09 E1: a reminder no channel delivered is tried this many times, this far apart.
	DeliveryAttempts     = 3
	deliveryRetryMinutes = 5
	// staleHoldMinutes is UC-09 E2: how often a reminder held for a fresh look is looked at again.
	staleHoldMinutes = 5
	longAgo          = "1970-01-02T00:00:00.000Z"
)

// skippedOnActivity are the steps UC-09 A2 means by "the reminder".
var skippedOnActivity = []core.ReminderStep{core.StepTargetMissed, core.StepCommitmentMissed, core.StepUnmerged}

// Dispatched is what one run of the dispatcher did.
type Dispatched struct {
	Sent      int `json:"sent"`
	Held      int `json:"held"`
	Cancelled int `json:"cancelled"`
}

type dispatchTeam struct {
	members    []core.MemberDoc
	hours      clock.WorkingHoursLookup
	clock      clock.WorkingClock
	agreements []core.PublishedAgreement
	sentToday  map[string]int
	changed    bool
}

func laterBy(now time.Time, minutes int) string {
	return iso(now.Add(time.Duration(minutes) * time.Minute))
}

func loadDispatchTeam(ctx context.Context, d *Deps, teamID string) (*dispatchTeam, error) {
	members, err := store.Query[core.MemberDoc](ctx, d.Store, core.CMembers, []store.Filter{store.F("teamId", store.Eq, teamID)})
	if err != nil {
		return nil, err
	}
	agreements, err := PublishedAgreements(ctx, d, teamID)
	if err != nil {
		return nil, err
	}
	calendar, err := LoadCalendar(ctx, d, teamID, members)
	if err != nil {
		return nil, err
	}
	hours := HoursLookup(calendar)
	return &dispatchTeam{members: members, hours: hours, clock: clock.CreateWorkingClock(hours), agreements: agreements, sentToday: map[string]int{}}, nil
}

// countedToday are the notifications that count against the member's cap today: the urgent ones are counted apart.
func countedToday(ctx context.Context, d *Deps, team *dispatchTeam, memberID, day string) (int, error) {
	if known, ok := team.sentToday[memberID]; ok {
		return known, nil
	}
	today, err := store.Query[core.NotificationDoc](ctx, d.Store, core.CNotifications, []store.Filter{store.F("memberId", store.Eq, memberID), store.F("day", store.Eq, day)})
	if err != nil {
		return 0, err
	}
	count := 0
	for _, n := range today {
		if !n.Urgent && n.Status == "sent" {
			count++
		}
	}
	team.sentToday[memberID] = count
	return count, nil
}

// takeReminder is the attempt number when this run took the reminder: of two runs at the same moment, one does. 0 when not.
func takeReminder(ctx context.Context, d *Deps, id, at string) (int, error) {
	attempt := 0
	err := d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		fresh, err := store.Get[core.ReminderDoc](ctx, tx, core.CReminders, id)
		if err != nil || fresh == nil || fresh.Status != core.ReminderScheduled {
			return err
		}
		attempt = fresh.Attempts + 1
		return tx.Update(ctx, core.CReminders, id, map[string]any{"status": core.ReminderSending, "attempts": attempt, "updatedAt": at})
	})
	return attempt, err
}

func stepIn(step core.ReminderStep, steps []core.ReminderStep) bool {
	for _, s := range steps {
		if s == step {
			return true
		}
	}
	return false
}

// DispatchDue is the worker's step for UC-09: every reminder that is due is sent, held, skipped or cancelled.
func DispatchDue(ctx context.Context, d *Deps) (Dispatched, error) {
	now := d.Now()
	at := iso(now)
	day := core.LocalDateOfInstant(at)
	done := Dispatched{}
	due, err := store.Query[core.ReminderDoc](ctx, d.Store, core.CReminders,
		[]store.Filter{store.F("status", store.Eq, string(core.ReminderScheduled)), store.F("sendAt", store.Lte, at)},
		store.QueryOptions{OrderBy: "sendAt", Limit: dispatchPerRun})
	if err != nil {
		return done, err
	}
	teams := map[string]*dispatchTeam{}
	teamOrder := []string{}
	set := func(id string, patch map[string]any) error {
		patch["updatedAt"] = at
		return d.Store.Update(ctx, core.CReminders, id, patch)
	}
	hold := func(id string, held core.ReminderHold, sendAt string) error {
		done.Held++
		return set(id, map[string]any{"held": held, "sendAt": sendAt})
	}

	// First what the ladder still calls for. Of several for one person and MR, only the latest goes out.
	type live struct {
		reminder *core.ReminderDoc
		mr       *core.MergeRequestDoc
		team     *dispatchTeam
	}
	lives := []live{}
	for i := range due {
		reminder := &due[i]
		team := teams[reminder.TeamID]
		if team == nil {
			if team, err = loadDispatchTeam(ctx, d, reminder.TeamID); err != nil {
				return done, err
			}
			teams[reminder.TeamID] = team
			teamOrder = append(teamOrder, reminder.TeamID)
		}
		mr, err := store.Get[core.MergeRequestDoc](ctx, d.Store, core.CMergeRequests, reminder.MergeRequestID)
		if err != nil {
			return done, err
		}
		var plan *core.PlannedReminder
		if mr != nil {
			for _, p := range core.PlanReminders(mr, core.LadderInput{Hours: team.hours, Agreements: team.agreements, Since: longAgo}) {
				if p.Key == reminder.Key {
					p := p
					plan = &p
					break
				}
			}
		}
		recipient := memberIn(team.members, reminder.RecipientID)
		switch {
		case mr == nil || plan == nil || recipient == nil || recipient.Status != core.MemberActive:
			// UC-09 E3: merged, closed, or no longer this person's move.
			done.Cancelled++
			if err := set(reminder.ID, map[string]any{"status": core.ReminderCancelled, "held": nil}); err != nil {
				return done, err
			}
		case plan.DueAt > at:
			if err := set(reminder.ID, map[string]any{"dueAt": plan.DueAt, "sendAt": plan.DueAt, "held": nil}); err != nil {
				return done, err
			}
		default:
			lives = append(lives, live{reminder: reminder, mr: mr, team: team})
		}
	}
	latest := map[string]string{}
	for _, l := range lives {
		pair := l.reminder.MergeRequestID + "|" + l.reminder.RecipientID
		if l.reminder.Step != core.StepHolderAway && latest[pair] <= l.reminder.DueAt {
			latest[pair] = l.reminder.DueAt
		}
	}

	for _, l := range lives {
		reminder, mr, team := l.reminder, l.mr, l.team
		member := reminder.RecipientID
		if reminder.Step == core.StepHolderAway {
			// UC-09 A4: not a notification. The review is reassigned, and the ladder then tells the author.
			attempt, err := takeReminder(ctx, d, reminder.ID, at)
			if err != nil {
				return done, err
			}
			if attempt == 0 {
				continue
			}
			moved, err := ReassignFromAway(ctx, d, member, mr.ID)
			if err != nil {
				return done, err
			}
			if moved {
				team.changed = true
			}
			if err := set(reminder.ID, map[string]any{"status": core.ReminderDone, "held": nil}); err != nil {
				return done, err
			}
			continue
		}
		if reminder.DueAt < latest[reminder.MergeRequestID+"|"+member] {
			if err := set(reminder.ID, map[string]any{"status": core.ReminderSuperseded, "held": nil}); err != nil {
				return done, err
			}
			continue
		}
		// Working hours and review windows, in the recipient's own calendar. Urgent ones go out at once.
		if !reminder.Urgent {
			first := team.clock.NextDeliveryMoment(member, reminder.DueAt, false)
			moment := first
			if first <= at {
				if team.clock.IsWorkingAt(member, at) {
					moment = at
				} else {
					moment = team.clock.NextDeliveryMoment(member, at, false)
				}
			}
			if moment > at {
				var err error
				if moment == clock.FarFuture {
					err = set(reminder.ID, map[string]any{"status": core.ReminderCancelled, "held": nil})
				} else {
					err = hold(reminder.ID, core.HoldWorkingHours, moment)
				}
				if err != nil {
					return done, err
				}
				continue
			}
		}
		// UC-09 E2: no reminder on old data. An MR entered by hand is read by no browser: its steps are the members' own.
		if mr.EnteredBy == nil && !IsFreshEnough(mr.LastSeenAt, now) {
			look, err := store.Get[core.FreshLookDoc](ctx, d.Store, core.CFreshLooks, mr.ID)
			if err != nil {
				return done, err
			}
			if look == nil || look.AnsweredAt != nil {
				if err := AskFreshLook(ctx, d, mr, "before_reminder"); err != nil {
					return done, err
				}
			}
			if mr.ReminderHeldSince == nil {
				if err := d.Store.Update(ctx, core.CMergeRequests, mr.ID, map[string]any{"reminderHeldSince": at}); err != nil {
					return done, err
				}
				mr.ReminderHeldSince = ptr(at)
				team.changed = true
			}
			if err := hold(reminder.ID, core.HoldStale, laterBy(now, staleHoldMinutes)); err != nil {
				return done, err
			}
			continue
		}
		// UC-09 A2: recent activity. The reminder is skipped, not moved.
		if stepIn(reminder.Step, skippedOnActivity) && mr.LastActivityAt != nil && *mr.LastActivityAt <= at &&
			team.clock.WorkingMinutesBetween(member, *mr.LastActivityAt, at) < QuietMinutes {
			if err := set(reminder.ID, map[string]any{"status": core.ReminderSkipped, "held": nil}); err != nil {
				return done, err
			}
			continue
		}
		// The daily cap, per person. What is over it waits for the person's next working day.
		if !reminder.Urgent {
			capacity := agreementValuesOf(team.agreements).DailyReminderCap
			count, err := countedToday(ctx, d, team, member, day)
			if err != nil {
				return done, err
			}
			if count >= capacity {
				midnight := iso(time.UnixMilli(clock.LocalToUtcMs(clock.BaltoZone, clock.AddDays(clock.LocalDateOf(clock.BaltoZone, now.UnixMilli()), 1), 0)))
				next := team.clock.NextDeliveryMoment(member, midnight, false)
				if next == clock.FarFuture {
					err = set(reminder.ID, map[string]any{"status": core.ReminderCancelled, "held": nil})
				} else {
					err = hold(reminder.ID, core.HoldCap, next)
				}
				if err != nil {
					return done, err
				}
				continue
			}
		}

		attempt, err := takeReminder(ctx, d, reminder.ID, at)
		if err != nil {
			return done, err
		}
		if attempt == 0 {
			continue
		}
		message := MessageFor(reminder.Step, mr, team.members, d.Config.BaseURL, reminder.ID)
		delivered := []string{}
		for _, c := range d.Channels {
			res, err := c.Send(ctx, member, message)
			if err == nil && res.Delivered {
				delivered = append(delivered, c.Name())
			}
		}
		notification := func(status string) core.NotificationDoc {
			return core.NotificationDoc{TeamID: mr.TeamID, MemberID: member, ReminderID: reminder.ID, MergeRequestID: mr.ID, Step: reminder.Step,
				Urgent: reminder.Urgent, Channels: delivered, Status: status, SentAt: at, Day: day}
		}
		unreached := []core.CouldNotReach{}
		for _, u := range mr.CouldNotReach {
			if u.MemberID != member {
				unreached = append(unreached, u)
			}
		}
		switch {
		case len(d.Channels) == 0 || len(delivered) > 0:
			// With no channel yet, the notification waits in the app: the inbox reads it.
			if err := d.Store.Set(ctx, core.CNotifications, reminder.ID, notification("sent")); err != nil {
				return done, err
			}
			if err := set(reminder.ID, map[string]any{"status": core.ReminderSent, "held": nil}); err != nil {
				return done, err
			}
			if !reminder.Urgent {
				team.sentToday[member]++
			}
			if mr.ReminderHeldSince != nil || len(unreached) != len(mr.CouldNotReach) {
				if err := d.Store.Update(ctx, core.CMergeRequests, mr.ID, map[string]any{"reminderHeldSince": nil, "couldNotReach": unreached}); err != nil {
					return done, err
				}
				mr.ReminderHeldSince = nil
				mr.CouldNotReach = unreached
				team.changed = true
			}
			done.Sent++
		case attempt < DeliveryAttempts:
			if err := set(reminder.ID, map[string]any{"status": core.ReminderScheduled, "held": core.HoldRetry, "sendAt": laterBy(now, deliveryRetryMinutes)}); err != nil {
				return done, err
			}
			done.Held++
		default:
			// UC-09 E1: no channel reached them. The author sees it, with the offer to reassign.
			if err := d.Store.Set(ctx, core.CNotifications, reminder.ID, notification("undelivered")); err != nil {
				return done, err
			}
			if err := set(reminder.ID, map[string]any{"status": core.ReminderUndelivered, "held": nil}); err != nil {
				return done, err
			}
			mr.CouldNotReach = append(unreached, core.CouldNotReach{MemberID: member, At: at})
			if err := d.Store.Update(ctx, core.CMergeRequests, mr.ID, map[string]any{"couldNotReach": mr.CouldNotReach}); err != nil {
				return done, err
			}
			team.changed = true
		}
	}
	for _, teamID := range teamOrder {
		if teams[teamID].changed {
			if err := TouchTeam(ctx, d, teamID); err != nil {
				return done, err
			}
		}
	}
	return done, nil
}
