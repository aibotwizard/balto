// The assignments of MRs to reviewers (C4, REVIEWER_ASSIGNMENT) and the load counted from them.
// Reviews assigned are counted, never reviews finished: a fast reviewer is not given more work
// for being fast (UC-05 notes). Each assignment is also written to the audit log with its cause.
import type { ReviewerRoute } from '../assignment';
import { C, type AssignmentCause, type AuditDoc, type MemberDoc, type MergeRequestDoc, type ReviewerAssignmentDoc } from '../model';
import type { Deps, Doc, Stored } from '../ports';
import { randomId } from '../secrets';

/** The load of the last five working days never reaches further back than this. */
export const LOAD_WINDOW_DAYS = 14;

export type NewAssignment = {
  teamId: string;
  projectId: string;
  mergeRequestId: string;
  memberId: string;
  route: ReviewerRoute;
  cause: AssignmentCause;
  assignedAt: string;
  /** The load the pick was made on. Null when a person chose. */
  assignedToday: number | null;
  assignedLastFiveWorkingDays: number | null;
};

/** One assignment per MR and person: naming the same person again is the same assignment. */
export function assignmentId(mergeRequestId: string, memberId: string): string {
  return `${mergeRequestId}:${memberId}`;
}

/** The documents one assignment writes: the assignment itself and its audit entry. */
export function assignmentDocs(input: NewAssignment, recordedAt: string): { id: string; assignment: ReviewerAssignmentDoc; auditId: string; audit: AuditDoc } {
  const detail: Doc = { memberId: input.memberId, route: input.route };
  if (input.assignedToday !== null) detail.assignedToday = input.assignedToday;
  if (input.assignedLastFiveWorkingDays !== null) detail.assignedLastFiveWorkingDays = input.assignedLastFiveWorkingDays;
  return {
    id: assignmentId(input.mergeRequestId, input.memberId),
    assignment: {
      teamId: input.teamId,
      projectId: input.projectId,
      mergeRequestId: input.mergeRequestId,
      memberId: input.memberId,
      route: input.route,
      cause: input.cause,
      assignedAt: input.assignedAt,
      firstResponseAt: null,
      handOffCount: 0,
    },
    auditId: randomId(),
    audit: { teamId: input.teamId, target: `mr:${input.mergeRequestId}`, action: 'reviewer_named', cause: input.cause, detail, at: recordedAt },
  };
}

/** The later of the two: when a review was last assigned to the member. */
export function lastAssigned(member: Pick<MemberDoc, 'lastReviewAssignedAt'>, assignedAt: string): string {
  const before = member.lastReviewAssignedAt ?? null;
  return before !== null && before > assignedAt ? before : assignedAt;
}

/** The team's assignments since a moment, for the counts of today and of the last five working days. */
export async function assignmentsSince(deps: Deps, teamId: string, since: string): Promise<Stored<ReviewerAssignmentDoc>[]> {
  return deps.store.query<ReviewerAssignmentDoc>(C.reviewerAssignments, [['teamId', '==', teamId], ['assignedAt', '>=', since]]);
}

/** An open review: the member is a named reviewer of an MR that waits for review or is back with its author. */
export function isOpenReviewOf(mr: Pick<MergeRequestDoc, 'open' | 'state' | 'reviewers'>, memberId: string): boolean {
  return mr.open && (mr.state === 'waiting_for_review' || mr.state === 'with_author') && (mr.reviewers ?? []).some((p) => p.memberId === memberId);
}
