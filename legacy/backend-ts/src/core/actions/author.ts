// The rules of the author's own actions on an MR they wrote or answer for (UC-08, UC-10): when a
// nudge, a reassignment, an urgent mark and a hand-back are allowed, and which one thing moves the
// MR next. Pure: the calendar, the agreement and the current time are handed in.
import { createWorkingClock, type WorkingHoursLookup } from '../clock';
import type { MergeRequestDoc } from '../model';
import { reviewRequestedAt } from '../roster/agreement';
import { agreementAt, type PublishedAgreement } from '../roster/agreement_rules';
import { standingCommitment } from './respond';
import { responseMinutesLeft } from './take';

type ClockInput = { hours: WorkingHoursLookup; agreements: PublishedAgreement[]; now: Date };
type Mr = Pick<MergeRequestDoc, 'open' | 'state' | 'holder' | 'timeline' | 'projectId' | 'accountable' | 'draft' | 'pipeline' | 'commitments' | 'round' | 'nudges' | 'urgent' | 'answeredBy' | 'couldNotReach'>;

export type NextAction = 'nudge' | 'reassign' | 'hand_back' | 'merge_in_gitlab' | 'fix_pipeline';
export type NudgeRefusal = 'not_author' | 'changed' | 'target_not_missed' | 'committed' | 'already_nudged';
export type ReassignRefusal = 'not_author' | 'changed' | 'committed' | 'too_early';

/** The author, or for an agent's MR the person who directs the agent. */
export const answersFor = (mr: Pick<MergeRequestDoc, 'accountable'>, memberId: string | undefined): boolean => memberId !== undefined && mr.accountable?.memberId === memberId;

const waitsForReview = (mr: Mr): boolean => mr.open && mr.state === 'waiting_for_review' && mr.holder?.kind === 'reviewers';
const waitingSince = (mr: Mr): string | null => mr.timeline[mr.timeline.length - 1]?.startedAt ?? null;

/** The nudge of the current wait: one per reviewer interval (UC-08 step 2). */
export function nudgeOfThisWait(mr: Mr): { by: string; at: string } | null {
  const since = waitingSince(mr);
  if (!waitsForReview(mr) || since === null) return null;
  return (mr.nudges ?? []).filter((n) => n.at >= since).sort((a, b) => (a.at < b.at ? 1 : -1))[0] ?? null;
}

/** UC-09 E1: a reviewer who holds the MR and whom a reminder of this wait reached on no channel. */
export function unreachedHolder(mr: Mr): string | null {
  const since = waitingSince(mr);
  if (!waitsForReview(mr) || mr.holder?.kind !== 'reviewers' || since === null) return null;
  const holders = mr.holder.people.map((p) => p.memberId);
  return (mr.couldNotReach ?? []).find((u) => u.at >= since && holders.includes(u.memberId))?.memberId ?? null;
}

/** A promise of the holder that has not passed yet: the author waits for it. */
function promiseStands(mr: Mr, now: Date): boolean {
  const promise = standingCommitment(mr);
  return promise !== null && promise.promisedFor > now.toISOString();
}

/** UC-08 step 2, A1: why the author cannot nudge now, or null when they can. */
export function nudgeRefusal(mr: Mr, memberId: string | undefined, input: ClockInput): NudgeRefusal | null {
  if (!answersFor(mr, memberId)) return 'not_author';
  if (!waitsForReview(mr)) return 'changed';
  const left = responseMinutesLeft(mr, input);
  if (left === null || left >= 0) return 'target_not_missed';
  if (promiseStands(mr, input.now)) return 'committed';
  return nudgeOfThisWait(mr) ? 'already_nudged' : null;
}

/**
 * UC-08 step 3, UC-07 E3: the author may reassign once the holder missed a commitment, or once the
 * escalation buffer has passed: after the target, or after the author's nudge. The buffer is the
 * one of the agreement that governs this review, counted in the holder's working hours.
 */
export function reassignRefusal(mr: Mr, memberId: string | undefined, input: ClockInput): ReassignRefusal | null {
  if (!answersFor(mr, memberId)) return 'not_author';
  if (!waitsForReview(mr) || mr.holder?.kind !== 'reviewers') return 'changed';
  // UC-09 E1: Balto could not reach the reviewer, so the author need not wait for the buffer.
  if (unreachedHolder(mr) !== null) return null;
  const promise = standingCommitment(mr);
  if (promise !== null) return promise.promisedFor > input.now.toISOString() ? 'committed' : null;
  const left = responseMinutesLeft(mr, input);
  const agreement = agreementAt(input.agreements, reviewRequestedAt(mr));
  if (left === null || agreement === null) return 'too_early';
  const buffer = agreement.values.escalationBufferMinutes;
  if (left <= -buffer) return null;
  const nudge = nudgeOfThisWait(mr);
  if (!nudge) return 'too_early';
  const clock = createWorkingClock(input.hours);
  const sinceNudge = Math.max(...mr.holder.people.map((p) => clock.workingMinutesBetween(p.memberId ?? 'outside', nudge.at, input.now.toISOString())));
  return sinceNudge >= buffer ? null : 'too_early';
}

/** UC-08 A2: once per MR, on an MR that is open and ready. */
export function canMarkUrgent(mr: Mr, memberId: string | undefined): boolean {
  return answersFor(mr, memberId) && mr.open && !mr.draft && !mr.urgent;
}

/** UC-10 step 3: a reviewer's answer waits on the author. */
export function canHandBack(mr: Mr, memberId: string | undefined): boolean {
  return answersFor(mr, memberId) && mr.open && mr.state === 'with_author' && (mr.answeredBy ?? []).length > 0;
}

/** R2: the one thing that moves the MR, for its author. Null when it is someone else's move and nothing is due. */
export function nextActionOf(mr: Mr, memberId: string | undefined, input: ClockInput): NextAction | null {
  if (!answersFor(mr, memberId) || !mr.open) return null;
  if (mr.state === 'ready_to_merge') return 'merge_in_gitlab';
  if (mr.state === 'with_author') return canHandBack(mr, memberId) ? 'hand_back' : mr.pipeline === 'failed' ? 'fix_pipeline' : null;
  if (reassignRefusal(mr, memberId, input) === null) return 'reassign';
  return nudgeRefusal(mr, memberId, input) === null ? 'nudge' : null;
}
