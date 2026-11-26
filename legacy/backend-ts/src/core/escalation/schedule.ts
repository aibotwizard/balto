// The escalation scheduler (C3): keeps the stored reminders of an MR in step with the ladder.
// Run whenever an MR is rebuilt and whenever the calendar changes, so a reminder is scheduled when
// its holder begins to hold the MR, moved when the hours change, and cancelled when the holder
// changes or the MR is merged (UC-09 E3). Running it twice changes nothing. It sends nothing:
// sending is the dispatcher's work.
import { hoursLookup, loadCalendar, type CalendarData } from '../calendar/calendar';
import type { WorkingHoursLookup } from '../clock';
import { C, type MemberDoc, type MergeRequestDoc, type ReminderDoc } from '../model';
import { AlreadyExists, type Deps, type Stored } from '../ports';
import { publishedAgreements } from '../roster/agreement';
import type { PublishedAgreement } from '../roster/agreement_rules';
import { planReminders } from './ladder';

export const reminderId = (mergeRequestId: string, key: string): string => `${mergeRequestId}_${key}`;

export type ScheduleContext = { hours: WorkingHoursLookup; agreements: PublishedAgreement[] };

/** Brings the scheduled reminders of one MR in line with what the ladder plans for it now. */
export async function scheduleReminders(deps: Deps, mr: Stored<MergeRequestDoc>, ctx: ScheduleContext): Promise<void> {
  const planned = planReminders(mr, { ...ctx, since: mr.firstSeenAt ?? mr.lastSeenAt });
  const existing = await deps.store.query<ReminderDoc>(C.reminders, [['mergeRequestId', '==', mr.id]]);
  const at = deps.now().toISOString();
  const byId = new Map(existing.map((r) => [r.id, r]));
  for (const plan of planned) {
    const id = reminderId(mr.id, plan.key);
    const stored = byId.get(id);
    byId.delete(id);
    if (!stored) {
      const doc: ReminderDoc = { teamId: mr.teamId, mergeRequestId: mr.id, recipientId: plan.recipient, step: plan.step, key: plan.key, urgent: plan.urgent, dueAt: plan.dueAt, sendAt: plan.dueAt, status: 'scheduled', held: null, attempts: 0, createdAt: at, updatedAt: at };
      try {
        await deps.store.create(C.reminders, id, doc);
      } catch (error) {
        if (!(error instanceof AlreadyExists)) throw error; // another run scheduled it in the same moment
      }
    } else if (stored.status === 'scheduled' && stored.dueAt !== plan.dueAt) {
      // The hours changed, or the author was active again: the moment moved.
      await deps.store.update(C.reminders, id, { dueAt: plan.dueAt, sendAt: plan.dueAt, held: null, updatedAt: at });
    }
  }
  // What the ladder no longer plans is cancelled, unless it already went out.
  for (const stale of byId.values()) {
    if (stale.status === 'scheduled') await deps.store.update(C.reminders, stale.id, { status: 'cancelled', held: null, updatedAt: at });
  }
}

/** After a change of the calendar: every open MR of the team is planned again with the new hours. */
export async function rescheduleTeam(deps: Deps, teamId: string, calendar?: CalendarData): Promise<void> {
  const [members, agreements, open] = await Promise.all([
    deps.store.query<MemberDoc>(C.members, [['teamId', '==', teamId]]),
    publishedAgreements(deps, teamId),
    deps.store.query<MergeRequestDoc>(C.mergeRequests, [['teamId', '==', teamId], ['open', '==', true]]),
  ]);
  const hours = hoursLookup(calendar ?? (await loadCalendar(deps, teamId, members)));
  for (const mr of open) await scheduleReminders(deps, mr, { hours, agreements });
}
