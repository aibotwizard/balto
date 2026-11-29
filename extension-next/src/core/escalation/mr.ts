// What the reminder ladder needs to know of one MR. In extension-next it is built in the
// browser from GitLab's answer and the team space; nothing of it is stored on a server.
import type { Instant } from '../clock';
import { agreementAt, responseTargetFor, type PublishedAgreement } from '../roster/agreement_rules';
import type { Commitment, HandOff, Holder, MrState, Person, TimelineInterval } from '../timeline';

export type AssignmentCause = 'picked' | 'taken' | 'set_in_gitlab';

export type LadderMr = {
  open: boolean;
  draft: boolean;
  state: MrState;
  holder: Holder | null;
  timeline: TimelineInterval[];
  projectId: string;
  accountable: Person | null;
  round: number;
  commitments: Commitment[];
  nudges: { by: string; at: Instant }[];
  urgent: { by: string; reason: string | null; at: Instant } | null;
  assigned: { memberId: string; cause: AssignmentCause; [extra: string]: unknown }[];
  handOffs?: HandOff[];
  lastActivityAt: Instant | null;
};

/** The commitment a member made in the MR's current round. */
export function commitmentOf(mr: Pick<LadderMr, 'commitments' | 'round'>, memberId: string): Commitment | null {
  return (mr.commitments ?? []).find((c) => c.memberId === memberId && c.round === mr.round) ?? null;
}

/** When the review was first asked for: the start of the first "needs reviewer" or "waiting" interval. */
export function reviewRequestedAt(mr: Pick<LadderMr, 'timeline'>): Instant | null {
  return mr.timeline.find((i) => i.state === 'needs_reviewer' || i.state === 'waiting_for_review')?.startedAt ?? null;
}

/** The response target that governs this review: the agreement in force when it was requested (UC-03 step 4). */
export function responseTargetOf(mr: Pick<LadderMr, 'timeline' | 'projectId'>, agreements: PublishedAgreement[]): number | null {
  const agreement = agreementAt(agreements, reviewRequestedAt(mr));
  return agreement ? responseTargetFor(agreement.values, mr.projectId) : null;
}
