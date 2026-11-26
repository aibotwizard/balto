// "Take it" (UC-06 A4, A5): a member makes themselves the reviewer of an MR that needs one, or
// whose reviewer missed the response target. Recorded like every assignment: an `assign_reviewer`
// event that the timeline engine reads, the assignment with its cause, and the audit entry.
// Telling the author and the previous reviewer is the notification dispatcher's work.
import { takeRefusal, responseMinutesLeft, type TakeRefusal } from '../core/actions/take';
import { hoursLookup, loadCalendar, reviewAvailability } from '../core/calendar/calendar';
import { C, type AssignedReviewer, type MemberDoc, type MergeRequestDoc, type ProjectDoc, type RawEventDoc, type ReviewerAssignmentDoc } from '../core/model';
import { AlreadyExists, Refused, type Deps, type Stored } from '../core/ports';
import { publishedAgreements } from '../core/roster/agreement';
import { assignmentDocs, lastAssigned } from '../core/roster/review_load';
import { touchTeam } from '../core/teams/teams';
import { processMergeRequest } from '../intake/process';

/** "45 min", "2 h", "1 h 5 min": working time, for a sentence. */
function minutesText(minutes: number): string {
  const whole = Math.max(1, Math.ceil(minutes));
  const h = Math.floor(whole / 60);
  const min = whole % 60;
  return [h > 0 ? `${h} h` : '', min > 0 ? `${min} min` : ''].filter(Boolean).join(' ');
}

const CHANGED = new Refused(409, 'changed', 'This merge request changed a moment ago. Nothing was changed.');

export async function takeOver(deps: Deps, member: Stored<MemberDoc>, mergeRequestId: string): Promise<void> {
  const mr = await deps.store.get<MergeRequestDoc>(C.mergeRequests, mergeRequestId);
  // The same answer whether the MR does not exist or belongs to another team.
  if (!mr || mr.teamId !== member.teamId || mr.state === null) throw new Refused(404, 'not_found', 'You do not have access to this.');
  const [members, agreements] = await Promise.all([deps.store.query<MemberDoc>(C.members, [['teamId', '==', member.teamId]]), publishedAgreements(deps, member.teamId)]);
  const calendar = await loadCalendar(deps, member.teamId, members);
  const now = deps.now();
  const at = now.toISOString();
  const clock = { hours: hoursLookup(calendar), agreements, now };
  const taker = { id: member.id, projectIds: member.projectIds, off: reviewAvailability(member, calendar, now).offUntil !== null };

  const refusal = takeRefusal(mr, taker, clock);
  if (refusal) throw new Refused(409, refusal, await refusalText(deps, refusal, mr, clock, members));
  const current = mr.timeline[mr.timeline.length - 1];
  if (!current) throw CHANGED;

  const previous = (mr.reviewers ?? []).flatMap((p) => (p.memberId ? [p.memberId] : []));
  const docs = assignmentDocs(
    { teamId: mr.teamId, projectId: mr.projectId, mergeRequestId: mr.id, memberId: member.id, route: 'anyone', cause: 'taken', assignedAt: at, assignedToday: null, assignedLastFiveWorkingDays: null },
    at,
  );
  docs.audit.detail.previous = previous;
  const event: RawEventDoc = {
    teamId: mr.teamId,
    mergeRequestId: mr.id,
    reportedBy: member.id,
    apiTokenId: null,
    receivedAt: at,
    source: 'balto_action',
    action: { type: 'assign_reviewer', reviewer: member.id },
  };
  const assigned: AssignedReviewer[] = [
    ...(mr.assigned ?? []).filter((a) => a.memberId !== member.id),
    { memberId: member.id, route: 'anyone', cause: 'taken', assignedToday: null, assignedLastFiveWorkingDays: null },
  ];
  try {
    await deps.store.transaction(async (tx) => {
      const before = await tx.get<ReviewerAssignmentDoc>(C.reviewerAssignments, docs.id);
      // One take per wait: of two members who take it in the same moment, the second is refused.
      tx.create(C.rawEvents, `take_${mr.id}_${Date.parse(current.startedAt)}`, event);
      // Assigned this MR before: that assignment stands and is not counted again.
      if (!before) tx.create(C.reviewerAssignments, docs.id, docs.assignment);
      tx.create(C.audit, docs.auditId, docs.audit);
      tx.update(C.members, member.id, { lastReviewAssignedAt: lastAssigned(member, at) });
      tx.update(C.mergeRequests, mr.id, { assignDueAt: null, noReviewer: null, assigned });
    });
  } catch (error) {
    if (error instanceof AlreadyExists) throw CHANGED;
    throw error;
  }
  // The member waits for the answer, which is the MR with its new reviewer: it is rebuilt here also
  // where a trigger processes each stored event. The trigger rebuilds it once more, which changes nothing.
  await processMergeRequest(deps, mr.id);
  await touchTeam(deps, member.teamId);
}

async function refusalText(
  deps: Deps,
  refusal: TakeRefusal,
  mr: Stored<MergeRequestDoc>,
  clock: Parameters<typeof responseMinutesLeft>[1],
  members: Stored<MemberDoc>[],
): Promise<string> {
  switch (refusal) {
    case 'own_merge_request':
      return 'This is your own merge request. Someone else reviews it.';
    case 'already_reviewer':
      return 'You are already a reviewer of this merge request.';
    case 'not_in_project': {
      const project = await deps.store.get<ProjectDoc>(C.projects, mr.projectId);
      return `You are not allocated to ${project?.name ?? 'this project'}. Members review only in their projects.`;
    }
    case 'away':
      return 'You are away by your calendar, and no review is assigned to someone who is away. Say "I\'m back" first.';
    case 'target_not_missed': {
      const left = responseMinutesLeft(mr, clock);
      const names = (mr.reviewers ?? []).map((p) => members.find((m) => m.id === p.memberId)?.firstName ?? p.name);
      const who = names.length === 0 ? 'The reviewer' : names.join(' and ');
      const has = names.length > 1 ? 'have' : 'has';
      return left === null ? `${who} ${has} no response target yet, so it cannot be missed.` : `${who} ${has} ${minutesText(left)} left on the response target. You can take it after that.`;
    }
    case 'committed': {
      const names = (mr.reviewers ?? []).map((p) => members.find((m) => m.id === p.memberId)?.firstName ?? p.name);
      return `${names[0] ?? 'The reviewer'} committed to a time, and it has not passed yet.`;
    }
    default:
      return 'This merge request does not need a reviewer now. Nothing was changed.';
  }
}
