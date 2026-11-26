package app

// The escalation scheduler (C3): keeps the stored reminders of an MR in step with the ladder.
// Run whenever an MR is rebuilt and whenever the calendar changes, so a reminder is scheduled when
// its holder begins to hold the MR, moved when the hours change, and cancelled when the holder
// changes or the MR is merged (UC-09 E3). Running it twice changes nothing. It sends nothing:
// sending is the dispatcher's work. Legacy core/escalation/schedule.ts.

import (
	"context"
	"errors"

	"balto/internal/domain/clock"
	"balto/internal/domain/core"
	"balto/internal/store"
)

// ReminderID is a reminder's id: the MR and the reminder's key.
func ReminderID(mergeRequestID, key string) string { return mergeRequestID + "_" + key }

// ScheduleContext is what the ladder reads.
type ScheduleContext struct {
	Hours      clock.WorkingHoursLookup
	Agreements []core.PublishedAgreement
}

// ScheduleReminders brings the scheduled reminders of one MR in line with what the ladder plans for it now.
func ScheduleReminders(ctx context.Context, d *Deps, mr *core.MergeRequestDoc, sc ScheduleContext) error {
	since := mr.LastSeenAt
	if mr.FirstSeenAt != nil {
		since = *mr.FirstSeenAt
	}
	planned := core.PlanReminders(mr, core.LadderInput{Hours: sc.Hours, Agreements: sc.Agreements, Since: since})
	existing, err := store.Query[core.ReminderDoc](ctx, d.Store, core.CReminders, []store.Filter{store.F("mergeRequestId", store.Eq, mr.ID)})
	if err != nil {
		return err
	}
	at := d.NowISO()
	byID := map[string]*core.ReminderDoc{}
	order := []string{}
	for i := range existing {
		byID[existing[i].ID] = &existing[i]
		order = append(order, existing[i].ID)
	}
	for _, plan := range planned {
		id := ReminderID(mr.ID, plan.Key)
		stored := byID[id]
		delete(byID, id)
		if stored == nil {
			doc := core.ReminderDoc{TeamID: mr.TeamID, MergeRequestID: mr.ID, RecipientID: plan.Recipient, Step: plan.Step, Key: plan.Key, Urgent: plan.Urgent,
				DueAt: plan.DueAt, SendAt: plan.DueAt, Status: core.ReminderScheduled, CreatedAt: at, UpdatedAt: at}
			// Another run may have scheduled it in the same moment.
			if err := d.Store.Create(ctx, core.CReminders, id, doc); err != nil && !errors.Is(err, store.ErrAlreadyExists) {
				return err
			}
		} else if stored.Status == core.ReminderScheduled && stored.DueAt != plan.DueAt {
			// The hours changed, or the author was active again: the moment moved.
			if err := d.Store.Update(ctx, core.CReminders, id, map[string]any{"dueAt": plan.DueAt, "sendAt": plan.DueAt, "held": nil, "updatedAt": at}); err != nil {
				return err
			}
		}
	}
	// What the ladder no longer plans is cancelled, unless it already went out.
	for _, id := range order {
		if stale := byID[id]; stale != nil && stale.Status == core.ReminderScheduled {
			if err := d.Store.Update(ctx, core.CReminders, id, map[string]any{"status": core.ReminderCancelled, "held": nil, "updatedAt": at}); err != nil {
				return err
			}
		}
	}
	return nil
}

// RescheduleTeam plans every open MR of the team again with the new hours, after a change of the calendar.
func RescheduleTeam(ctx context.Context, d *Deps, teamID string) error {
	members, err := store.Query[core.MemberDoc](ctx, d.Store, core.CMembers, []store.Filter{store.F("teamId", store.Eq, teamID)})
	if err != nil {
		return err
	}
	agreements, err := PublishedAgreements(ctx, d, teamID)
	if err != nil {
		return err
	}
	open, err := TeamOpenMergeRequests(ctx, d, teamID)
	if err != nil {
		return err
	}
	calendar, err := LoadCalendar(ctx, d, teamID, members)
	if err != nil {
		return err
	}
	hours := HoursLookup(calendar)
	for i := range open {
		if err := ScheduleReminders(ctx, d, &open[i], ScheduleContext{Hours: hours, Agreements: agreements}); err != nil {
			return err
		}
	}
	return nil
}
