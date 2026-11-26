// The rules of the reviewer's own answers to a review they hold (UC-07): the times they can commit
// to, which commitment stands, who was excluded from an MR, and when Balto stops reassigning.
// Pure: the calendar and the current time are handed in.
import { createWorkingClock, FAR_FUTURE, type Instant, type WorkingHoursLookup } from '../clock';
import { BALTO_ZONE, addDays, localDateOf, localToUtcMs } from '../clock/zone';
import type { MergeRequestDoc } from '../model';
import type { Commitment } from '../timeline';

export type CommitChoice = 'within_1_hour' | 'end_of_day' | 'tomorrow_morning';
export const COMMIT_CHOICES: readonly CommitChoice[] = ['within_1_hour', 'end_of_day', 'tomorrow_morning'];

/** UC-07 E2: after this many hand-offs of one MR, Balto stops reassigning it. */
export const MAX_HAND_OFFS = 2;

/**
 * UC-07 A1: the times a reviewer can commit to, each as the moment it means in their own working
 * hours. Never longer than one business day: within an hour of working time, by the end of today's
 * work, or an hour into their next working day. A choice that means nothing today is left out.
 */
export function commitChoices(hours: WorkingHoursLookup, memberId: string, now: Date): { choice: CommitChoice; promisedFor: Instant }[] {
  const clock = createWorkingClock(hours);
  const at = now.toISOString();
  const midnight = new Date(localToUtcMs(BALTO_ZONE, addDays(localDateOf(BALTO_ZONE, now.getTime()), 1), 0)).toISOString();
  const leftToday = clock.workingMinutesBetween(memberId, at, midnight);
  const nextStart = clock.nextDeliveryMoment(memberId, midnight, true);
  const offered: [CommitChoice, Instant | null][] = [
    ['within_1_hour', clock.instantAfter(memberId, at, 60)],
    ['end_of_day', leftToday > 60 ? clock.instantAfter(memberId, at, leftToday) : null],
    ['tomorrow_morning', nextStart === FAR_FUTURE ? null : clock.instantAfter(memberId, nextStart, 60)],
  ];
  const seen = new Set<Instant>();
  return offered.flatMap(([choice, promisedFor]) => {
    if (promisedFor === null || promisedFor === FAR_FUTURE || seen.has(promisedFor)) return [];
    seen.add(promisedFor);
    return [{ choice, promisedFor }];
  });
}

type Answered = Pick<MergeRequestDoc, 'commitments' | 'handOffs' | 'round' | 'holder' | 'state' | 'open'>;

/** The member's commitment in the MR's current round: there is at most one (UC-07 A1). */
export function commitmentOf(mr: Pick<MergeRequestDoc, 'commitments' | 'round'>, memberId: string): Commitment | null {
  return (mr.commitments ?? []).find((c) => c.memberId === memberId && c.round === mr.round) ?? null;
}

/** The commitment the MR's holders made in this round, the earliest promise first. Null with none. */
export function standingCommitment(mr: Answered): Commitment | null {
  if (!mr.open || mr.state !== 'waiting_for_review' || mr.holder?.kind !== 'reviewers') return null;
  const holders = new Set(mr.holder.people.map((p) => p.memberId));
  return (mr.commitments ?? []).filter((c) => c.round === mr.round && holders.has(c.memberId)).sort((a, b) => (a.promisedFor < b.promisedFor ? -1 : 1))[0] ?? null;
}

/**
 * Members Balto does not name for this MR again: whoever said "wrong person" (UC-07 A3), and
 * whoever returned it to "Needs reviewer" (E1), so it is not handed straight back to them.
 */
export function excludedFrom(mr: Pick<MergeRequestDoc, 'handOffs'>): string[] {
  return [...new Set((mr.handOffs ?? []).filter((h) => h.reason === 'wrong_person' || h.to === null).map((h) => h.from))];
}

/** UC-07 E2: handed off twice and still waiting for a review. Listed under "Needs attention". */
export function reassigningStopped(mr: Pick<MergeRequestDoc, 'handOffs'>): boolean {
  return (mr.handOffs ?? []).length >= MAX_HAND_OFFS;
}
