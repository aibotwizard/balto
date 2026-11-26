// The notification dispatcher (C3): the only code that sends a notification (constitution, rule 4
// of AGENTS.md). Each minute the worker hands it the reminders that are due. For each it checks
// that the ladder still calls for it (UC-09 E3), that the recipient is working or at a review
// window, that the MR was seen in the last 30 minutes (E2), that there was no recent activity (A2)
// and that the daily cap is not reached. It then takes the reminder in a transaction, so two runs
// cannot both send it, and sends through every channel. Urgent notifications skip the hours and the cap.
import { reassignFromAway } from '../assignment/review_actions';
import { hoursLookup, loadCalendar } from '../core/calendar/calendar';
import { localDateOfInstant } from '../core/calendar/days';
import { createWorkingClock, FAR_FUTURE, type WorkingClock, type WorkingHoursLookup } from '../core/clock';
import { BALTO_ZONE, addDays, localDateOf, localToUtcMs } from '../core/clock/zone';
import { planReminders, type ReminderStep } from '../core/escalation/ladder';
import { C, type FreshLookDoc, type MemberDoc, type MergeRequestDoc, type NotificationDoc, type ReminderDoc } from '../core/model';
import type { Deps, Stored } from '../core/ports';
import { publishedAgreements } from '../core/roster/agreement';
import { DEFAULT_AGREEMENT, type PublishedAgreement } from '../core/roster/agreement_rules';
import { touchTeam } from '../core/teams/teams';
import { askFreshLook, isFreshEnough } from '../freshness/freshness';
import { messageFor } from './messages';

/** How many reminders one run takes. The rest are still due at the next run, a minute later. */
const PER_RUN = 50;
/** UC-09 A2: a reminder is skipped when the MR had a comment or a push within this much working time. */
export const QUIET_MINUTES = 2 * 60;
/** UC-09 E1: a reminder no channel delivered is tried this many times, this far apart. */
export const DELIVERY_ATTEMPTS = 3;
const RETRY_MINUTES = 5;
/** UC-09 E2: how often a reminder held for a fresh look is looked at again. */
const HELD_MINUTES = 5;
const LONG_AGO = '1970-01-02T00:00:00.000Z';
/** The steps UC-09 A2 means by "the reminder". */
const SKIPPED_ON_ACTIVITY: ReminderStep[] = ['target_missed', 'commitment_missed', 'unmerged'];

type TeamContext = { members: Stored<MemberDoc>[]; hours: WorkingHoursLookup; clock: WorkingClock; agreements: PublishedAgreement[]; sentToday: Map<string, number>; changed: boolean };
export type Dispatched = { sent: number; held: number; cancelled: number };

const later = (now: Date, minutes: number): string => new Date(now.getTime() + minutes * 60_000).toISOString();

async function teamContext(deps: Deps, teamId: string): Promise<TeamContext> {
  const [members, agreements] = await Promise.all([deps.store.query<MemberDoc>(C.members, [['teamId', '==', teamId]]), publishedAgreements(deps, teamId)]);
  const hours = hoursLookup(await loadCalendar(deps, teamId, members));
  return { members, hours, clock: createWorkingClock(hours), agreements, sentToday: new Map(), changed: false };
}

/** The notifications that count against the member's cap today: the urgent ones are counted apart. */
async function countedToday(deps: Deps, team: TeamContext, memberId: string, day: string): Promise<number> {
  const known = team.sentToday.get(memberId);
  if (known !== undefined) return known;
  const today = await deps.store.query<NotificationDoc>(C.notifications, [['memberId', '==', memberId], ['day', '==', day]]);
  const count = today.filter((n) => !n.urgent && n.status === 'sent').length;
  team.sentToday.set(memberId, count);
  return count;
}

/** True when this run took the reminder: of two runs at the same moment, one does. */
async function take(deps: Deps, id: string, at: string): Promise<number | null> {
  return deps.store.transaction(async (tx) => {
    const fresh = await tx.get<ReminderDoc>(C.reminders, id);
    if (!fresh || fresh.status !== 'scheduled') return null;
    tx.update(C.reminders, id, { status: 'sending', attempts: fresh.attempts + 1, updatedAt: at });
    return fresh.attempts + 1;
  });
}

/** The worker's step for UC-09: every reminder that is due is sent, held, skipped or cancelled. */
export async function dispatchDue(deps: Deps): Promise<Dispatched> {
  const now = deps.now();
  const at = now.toISOString();
  const day = localDateOfInstant(at);
  const due = await deps.store.query<ReminderDoc>(C.reminders, [['status', '==', 'scheduled'], ['sendAt', '<=', at]], { orderBy: ['sendAt', 'asc'], limit: PER_RUN });
  const done: Dispatched = { sent: 0, held: 0, cancelled: 0 };
  const teams = new Map<string, TeamContext>();
  const set = (id: string, patch: Partial<ReminderDoc>) => deps.store.update(C.reminders, id, { ...patch, updatedAt: at });
  const hold = async (id: string, held: ReminderDoc['held'], sendAt: string) => {
    done.held += 1;
    await set(id, { held, sendAt });
  };

  // First what the ladder still calls for. Of several for one person and MR, only the latest goes out.
  const live: { reminder: Stored<ReminderDoc>; mr: Stored<MergeRequestDoc>; team: TeamContext }[] = [];
  for (const reminder of due) {
    let team = teams.get(reminder.teamId);
    if (!team) teams.set(reminder.teamId, (team = await teamContext(deps, reminder.teamId)));
    const mr = await deps.store.get<MergeRequestDoc>(C.mergeRequests, reminder.mergeRequestId);
    const plan = mr ? planReminders(mr, { hours: team.hours, agreements: team.agreements, since: LONG_AGO }).find((p) => p.key === reminder.key) : undefined;
    const recipient = team.members.find((m) => m.id === reminder.recipientId && m.status === 'active');
    if (!mr || !plan || !recipient) {
      // UC-09 E3: merged, closed, or no longer this person's move.
      done.cancelled += 1;
      await set(reminder.id, { status: 'cancelled', held: null });
    } else if (plan.dueAt > at) {
      await set(reminder.id, { dueAt: plan.dueAt, sendAt: plan.dueAt, held: null });
    } else {
      live.push({ reminder, mr, team });
    }
  }
  const latest = new Map<string, string>();
  for (const { reminder } of live) {
    const pair = `${reminder.mergeRequestId}|${reminder.recipientId}`;
    if (reminder.step !== 'holder_away' && (latest.get(pair) ?? '') <= reminder.dueAt) latest.set(pair, reminder.dueAt);
  }

  for (const { reminder, mr, team } of live) {
    const member = reminder.recipientId;
    if (reminder.step === 'holder_away') {
      // UC-09 A4: not a notification. The review is reassigned, and the ladder then tells the author.
      if ((await take(deps, reminder.id, at)) === null) continue;
      if (await reassignFromAway(deps, member, mr.id)) team.changed = true;
      await set(reminder.id, { status: 'done', held: null });
      continue;
    }
    if (reminder.dueAt < (latest.get(`${reminder.mergeRequestId}|${member}`) ?? '')) {
      await set(reminder.id, { status: 'superseded', held: null });
      continue;
    }
    // Working hours and review windows, in the recipient's own calendar. Urgent ones go out at once.
    if (!reminder.urgent) {
      const first = team.clock.nextDeliveryMoment(member, reminder.dueAt, false);
      const moment = first > at ? first : team.clock.isWorkingAt(member, at) ? at : team.clock.nextDeliveryMoment(member, at, false);
      if (moment > at) {
        if (moment === FAR_FUTURE) await set(reminder.id, { status: 'cancelled', held: null });
        else await hold(reminder.id, 'working_hours', moment);
        continue;
      }
    }
    // UC-09 E2: no reminder on old data. An MR entered by hand is read by no browser: its steps are the members' own.
    if (!mr.enteredBy && !isFreshEnough(mr.lastSeenAt, now)) {
      const look = await deps.store.get<FreshLookDoc>(C.freshLooks, mr.id);
      if (!look || look.answeredAt !== null) await askFreshLook(deps, mr, 'before_reminder');
      if (!mr.reminderHeldSince) {
        await deps.store.update(C.mergeRequests, mr.id, { reminderHeldSince: at });
        team.changed = true;
      }
      await hold(reminder.id, 'stale', later(now, HELD_MINUTES));
      continue;
    }
    // UC-09 A2: recent activity. The reminder is skipped, not moved.
    if (SKIPPED_ON_ACTIVITY.includes(reminder.step) && mr.lastActivityAt && mr.lastActivityAt <= at && team.clock.workingMinutesBetween(member, mr.lastActivityAt, at) < QUIET_MINUTES) {
      await set(reminder.id, { status: 'skipped', held: null });
      continue;
    }
    // The daily cap, per person. What is over it waits for the person's next working day.
    if (!reminder.urgent) {
      const cap = (team.agreements[0]?.values ?? DEFAULT_AGREEMENT).dailyReminderCap;
      if ((await countedToday(deps, team, member, day)) >= cap) {
        const midnight = new Date(localToUtcMs(BALTO_ZONE, addDays(localDateOf(BALTO_ZONE, now.getTime()), 1), 0)).toISOString();
        const next = team.clock.nextDeliveryMoment(member, midnight, false);
        if (next === FAR_FUTURE) await set(reminder.id, { status: 'cancelled', held: null });
        else await hold(reminder.id, 'cap', next);
        continue;
      }
    }

    const attempt = await take(deps, reminder.id, at);
    if (attempt === null) continue;
    const channels = deps.channels ?? [];
    const message = messageFor(reminder.step, mr, team.members, deps.config.baseUrl, reminder.id);
    const results = await Promise.all(channels.map((c) => c.send(member, message).then((r) => (r.delivered ? c.name : null), () => null)));
    const delivered = results.filter((name): name is string => name !== null);
    const notification = (status: NotificationDoc['status']): NotificationDoc => ({ teamId: mr.teamId, memberId: member, reminderId: reminder.id, mergeRequestId: mr.id, step: reminder.step, urgent: reminder.urgent, channels: delivered, status, sentAt: at, day });
    const unreached = (mr.couldNotReach ?? []).filter((u) => u.memberId !== member);
    if (channels.length === 0 || delivered.length > 0) {
      // With no channel yet, the notification waits in the app: the inbox reads it.
      await deps.store.set(C.notifications, reminder.id, notification('sent'));
      await set(reminder.id, { status: 'sent', held: null });
      if (!reminder.urgent) team.sentToday.set(member, (team.sentToday.get(member) ?? 0) + 1);
      if (mr.reminderHeldSince || unreached.length !== (mr.couldNotReach ?? []).length) {
        await deps.store.update(C.mergeRequests, mr.id, { reminderHeldSince: null, couldNotReach: unreached });
        mr.reminderHeldSince = null;
        mr.couldNotReach = unreached;
        team.changed = true;
      }
      done.sent += 1;
    } else if (attempt < DELIVERY_ATTEMPTS) {
      await set(reminder.id, { status: 'scheduled', held: 'retry', sendAt: later(now, RETRY_MINUTES) });
      done.held += 1;
    } else {
      // UC-09 E1: no channel reached them. The author sees it, with the offer to reassign.
      await deps.store.set(C.notifications, reminder.id, notification('undelivered'));
      await set(reminder.id, { status: 'undelivered', held: null });
      mr.couldNotReach = [...unreached, { memberId: member, at }];
      await deps.store.update(C.mergeRequests, mr.id, { couldNotReach: mr.couldNotReach });
      team.changed = true;
    }
  }
  for (const [teamId, team] of teams) if (team.changed) await touchTeam(deps, teamId);
  return done;
}
