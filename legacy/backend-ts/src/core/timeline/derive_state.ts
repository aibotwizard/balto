// The rule that decides the holder (C4 section 2). Pure: it reads nothing but its argument.

import type { Holder, MrSnapshot, MrState } from './types';

/** "Author" always means the accountable human; with none, the holder is nobody (UC-04 E5). */
function author(mr: MrSnapshot): Holder {
  return mr.accountableHuman ? { kind: 'author', person: mr.accountableHuman } : { kind: 'nobody' };
}

/**
 * Checks the eleven conditions of the C4 table in order. The first that matches decides.
 */
export function deriveState(mr: MrSnapshot): { state: MrState; holder: Holder } {
  const ai = mr.aiChecksEnabled && !mr.urgent;

  // 1. Merged in the Low lane with its verification still open.
  if (mr.status === 'merged' && mr.lane === 'low' && mr.verification?.open) {
    const verifier = mr.verification.verifier;
    return {
      state: 'awaiting_verification',
      holder: verifier ? { kind: 'reviewers', people: [verifier] } : { kind: 'nobody' },
    };
  }
  // 2. Merged.
  if (mr.status === 'merged') return { state: 'merged', holder: { kind: 'none' } };
  // 3. Closed.
  if (mr.status === 'closed') return { state: 'closed', holder: { kind: 'none' } };
  // 4. Draft.
  if (mr.draft) return { state: 'draft', holder: author(mr) };
  // 5. The pipeline or the AI review is running.
  if (mr.pipeline === 'running' || (ai && mr.aiReviewRunning)) {
    return { state: 'automated_checks', holder: { kind: 'automation' } };
  }
  // 6. The author has not answered the machine.
  if (mr.pipeline === 'failed' || mr.hasConflicts || (ai && (mr.aiFindingsOpen > 0 || !mr.hasEvidenceBlock))) {
    return { state: 'with_author', holder: author(mr) };
  }
  // 7. Low lane: no review before the merge.
  if (mr.lane === 'low') return { state: 'ready_to_merge', holder: author(mr) };
  // 8. Nobody is named.
  if (mr.reviewers.length === 0) return { state: 'needs_reviewer', holder: { kind: 'nobody' } };
  // 9. A reviewer answered and the author has not handed back since.
  if (mr.reviewers.some((r) => r.passedToAuthor)) return { state: 'with_author', holder: author(mr) };
  // 10. Every required approval is given.
  const allGiven =
    mr.approvalsStillRequired === null ? mr.reviewers.every((r) => r.approved) : mr.approvalsStillRequired <= 0;
  if (allGiven) return { state: 'ready_to_merge', holder: author(mr) };
  // 11. Otherwise: every reviewer whose approval is still required.
  const pending = mr.reviewers.filter((r) => !r.approved).map((r) => r.person);
  return {
    state: 'waiting_for_review',
    // GitLab still asks for an approval that no named reviewer can give: nobody holds the MR.
    holder: pending.length > 0 ? { kind: 'reviewers', people: pending } : { kind: 'nobody' },
  };
}
