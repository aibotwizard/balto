// The rules of the review queue's own actions (UC-06): how much of the response target is left,
// and who may take an MR. Pure: the calendar, the agreement and the current time are handed in.
import { createWorkingClock, type WorkingHoursLookup } from '../clock';
import type { MergeRequestDoc } from '../model';
import { reviewRequestedAt } from '../roster/agreement';
import { standingCommitment } from './respond';
import { agreementAt, responseTargetFor, type PublishedAgreement } from '../roster/agreement_rules';

type ClockInput = { hours: WorkingHoursLookup; agreements: PublishedAgreement[]; now: Date };
type WaitingMr = Pick<MergeRequestDoc, 'open' | 'state' | 'holder' | 'timeline' | 'projectId'>;

/** The response target that governs this review: the agreement in force when it was requested (UC-03 step 4). */
export function responseTargetOf(mr: Pick<MergeRequestDoc, 'timeline' | 'projectId'>, agreements: PublishedAgreement[]): number | null {
  const agreement = agreementAt(agreements, reviewRequestedAt(mr));
  return agreement ? responseTargetFor(agreement.values, mr.projectId) : null;
}

/**
 * Working minutes left on the response target while the MR waits for review; negative once the
 * target is missed. Each reviewer's clock counts their own working hours from the moment they
 * began to hold the MR. For a viewer who is one of the reviewers it is their own clock; for
 * anyone else, the clock of the reviewer with the most time left. Null when no clock runs.
 */
export function responseMinutesLeft(mr: WaitingMr, input: ClockInput, viewerId?: string): number | null {
  const current = mr.timeline[mr.timeline.length - 1];
  if (!mr.open || mr.state !== 'waiting_for_review' || mr.holder?.kind !== 'reviewers' || !current || current.endedAt !== null) return null;
  const target = responseTargetOf(mr, input.agreements);
  if (target === null) return null;
  const clock = createWorkingClock(input.hours);
  const left = (memberId: string | null): number => target - Math.floor(clock.workingMinutesBetween(memberId ?? 'outside', current.startedAt, input.now.toISOString()));
  const people = mr.holder.people;
  const own = people.find((p) => p.memberId !== null && p.memberId === viewerId);
  if (own) return left(own.memberId);
  return people.length === 0 ? null : Math.max(...people.map((p) => left(p.memberId)));
}

export type TakeRefusal = 'not_open' | 'own_merge_request' | 'already_reviewer' | 'not_in_project' | 'away' | 'no_reviewer_needed' | 'target_not_missed' | 'committed';

export type Taker = { id: string; projectIds: string[]; /** On time off or a non-working day: no review is assigned then (constitution, rule 17). */ off: boolean };

/**
 * UC-06 A4, A5: why this member cannot take the MR, or null when they can. An MR can be taken
 * while it needs a reviewer, or once every reviewer who holds it has missed the response target
 * and no commitment of theirs still stands.
 */
export function takeRefusal(mr: WaitingMr & Pick<MergeRequestDoc, 'accountable' | 'reviewers' | 'commitments' | 'round'>, taker: Taker, input: ClockInput): TakeRefusal | null {
  if (!mr.open) return 'not_open';
  if (mr.accountable?.memberId === taker.id) return 'own_merge_request';
  if ((mr.reviewers ?? []).some((p) => p.memberId === taker.id)) return 'already_reviewer';
  if (!taker.projectIds.includes(mr.projectId)) return 'not_in_project';
  if (taker.off) return 'away';
  if (mr.state === 'needs_reviewer') return null;
  if (mr.state !== 'waiting_for_review') return 'no_reviewer_needed';
  const left = responseMinutesLeft(mr, input);
  if (left === null || left >= 0) return 'target_not_missed';
  // UC-07 A1: a reviewer who committed to a time keeps the MR until that time has passed.
  const promise = standingCommitment(mr);
  return promise !== null && promise.promisedFor > input.now.toISOString() ? 'committed' : null;
}
