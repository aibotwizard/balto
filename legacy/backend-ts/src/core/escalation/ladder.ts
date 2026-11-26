// The reminder ladder (UC-09, use cases section 5): which notifications an MR calls for, to whom
// and at which moment, worked out from the MR's derived state. Pure: the calendar and the
// agreements are handed in, and the current time is never read. Whether a planned reminder is
// really sent (freshness, working hours, the daily cap) is the dispatcher's decision.
import { commitmentOf } from '../actions/respond';
import { responseTargetOf } from '../actions/take';
import { createWorkingClock, FAR_FUTURE, type Instant, type WorkingHoursLookup } from '../clock';
import type { MergeRequestDoc } from '../model';
import { reviewRequestedAt } from '../roster/agreement';
import { agreementAt, type PublishedAgreement } from '../roster/agreement_rules';

export type ReminderStep =
  | 'assigned' // the ladder, "Reviewer assigned"; a later round reads "handed back"
  | 'urgent' // "Urgent MR": immediately, in place of "assigned"
  | 'target_missed' // UC-09 step 2
  | 'commitment_missed' // "Commitment missed", to the reviewer
  | 'nudged' // UC-08 step 2
  | 'reassign_offer' // UC-09 step 3, to the author
  | 'author_idle' // UC-09 A1
  | 'unmerged' // UC-09 A5
  | 'away_reassigned' // UC-09 A4, to the author: the review moved on because its holder is away
  | 'holder_away'; // UC-09 A4: not a notification. Balto reassigns at this moment.

export type PlannedReminder = {
  /** The same from run to run for the same wait, so a reminder is scheduled and sent once. */
  key: string;
  step: ReminderStep;
  /** The member it goes to. For `holder_away`, the reviewer whose time off starts. */
  recipient: string;
  /** The moment of the ladder, before working hours, freshness and the cap are applied. */
  dueAt: Instant;
  /** Exempt from working hours, review windows and the cap, and counted separately. */
  urgent: boolean;
};

export type LadderMr = Pick<
  MergeRequestDoc,
  'open' | 'draft' | 'state' | 'holder' | 'timeline' | 'projectId' | 'accountable' | 'round' | 'commitments' | 'nudges' | 'urgent' | 'assigned' | 'handOffs' | 'lastActivityAt'
>;

export type LadderInput = {
  hours: WorkingHoursLookup;
  agreements: PublishedAgreement[];
  /** When Balto first saw the MR. Nothing is planned for a moment more than a day before it. */
  since: Instant;
};

/** UC-09 A1, A5: the author is reminded after this much working time. */
export const AUTHOR_REMINDER_MINUTES = 24 * 60;
const DAY_MS = 24 * 60 * 60 * 1000;

const later = (a: Instant, b: Instant): Instant => (a > b ? a : b);

export function planReminders(mr: LadderMr, input: LadderInput): PlannedReminder[] {
  const current = mr.timeline[mr.timeline.length - 1];
  if (!mr.open || mr.draft || !current || current.endedAt !== null) return [];
  const clock = createWorkingClock(input.hours);
  const start = current.startedAt;
  const anchor = Date.parse(start);
  const author = mr.accountable?.memberId ?? null;
  const planned: PlannedReminder[] = [];
  const add = (step: ReminderStep, recipient: string, dueAt: Instant, key: string, urgent = false) => planned.push({ key, step, recipient, dueAt, urgent });

  // UC-09 A4: the author is told once of each review that moved on because its holder is away.
  for (const handOff of mr.handOffs ?? []) {
    if (author !== null && handOff.reason === 'away') add('away_reassigned', author, handOff.at, `away_reassigned_${author}_${Date.parse(handOff.at)}`);
  }

  if (mr.state === 'waiting_for_review' && mr.holder?.kind === 'reviewers') {
    const reviewers = mr.holder.people.flatMap((p) => (p.memberId === null ? [] : [p.memberId]));
    const target = responseTargetOf(mr, input.agreements);
    const buffer = agreementAt(input.agreements, reviewRequestedAt(mr))?.values.escalationBufferMinutes ?? 0;
    let offerAt = null as Instant | null;
    let offerKey = `reassign_offer_${author}_${anchor}`;
    let awayFrom = null as Instant | null;
    for (const reviewer of reviewers) {
      const own: PlannedReminder[] = [];
      const mine = (step: ReminderStep, dueAt: Instant, at: number = anchor, urgent = false) => own.push({ key: `${step}_${reviewer}_${at}`, step, recipient: reviewer, dueAt, urgent });
      if (mr.urgent) mine('urgent', later(mr.urgent.at, start), anchor, true);
      // UC-06 A4: whoever took the review knows that they hold it.
      else if (!(mr.assigned ?? []).some((a) => a.memberId === reviewer && a.cause === 'taken')) mine('assigned', start);

      const promise = commitmentOf(mr, reviewer);
      if (promise) {
        mine('commitment_missed', promise.promisedFor, Date.parse(promise.promisedFor));
        offerAt = later(offerAt ?? promise.promisedFor, promise.promisedFor);
        offerKey = `reassign_offer_${author}_${anchor}_c${Date.parse(promise.promisedFor)}`;
      } else if (target !== null) {
        mine('target_missed', clock.instantAfter(reviewer, start, target));
        const past = clock.instantAfter(reviewer, start, target + buffer);
        offerAt = later(offerAt ?? past, past);
      }
      for (const nudge of mr.nudges ?? []) {
        if (nudge.at >= start) mine('nudged', nudge.at, Date.parse(nudge.at));
      }
      // UC-09 A4: time off that begins while they hold the review. From then on Balto reassigns, and reminds nobody.
      const off = input.hours(reviewer).timeOff.filter((t) => t.startsAt > start).sort((a, b) => (a.startsAt < b.startsAt ? -1 : 1))[0];
      if (off) {
        mine('holder_away', off.startsAt, Date.parse(off.startsAt));
        awayFrom = awayFrom === null || off.startsAt < awayFrom ? off.startsAt : awayFrom;
      }
      planned.push(...own.filter((p) => p.step === 'holder_away' || !off || p.dueAt < off.startsAt));
    }
    if (author !== null && offerAt !== null && (awayFrom === null || offerAt < awayFrom)) add('reassign_offer', author, offerAt, offerKey);
  } else if (author !== null && mr.state === 'with_author') {
    const from = mr.lastActivityAt ? later(mr.lastActivityAt, start) : start;
    add('author_idle', author, clock.instantAfter(author, from, AUTHOR_REMINDER_MINUTES), `author_idle_${author}_${anchor}`);
  } else if (author !== null && mr.state === 'ready_to_merge') {
    add('unmerged', author, clock.instantAfter(author, start, AUTHOR_REMINDER_MINUTES), `unmerged_${author}_${anchor}`);
  }

  const earliest = new Date(Date.parse(input.since) - DAY_MS).toISOString();
  return planned.filter((p) => p.dueAt !== FAR_FUTURE && p.dueAt >= earliest);
}
