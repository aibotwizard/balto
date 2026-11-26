// The author's actions on an MR they wrote or answer for (UC-08, UC-10): nudge, reassign, mark
// urgent and hand back. Each is stored as an event of the MR. The rules are in core/actions/author.ts.
// A nudge and an urgent mark are recorded here; reminding the holder is the notification
// dispatcher's work, as is telling the reviewers about a reassignment.
import { answersFor, canHandBack, canMarkUrgent, nudgeRefusal, reassignRefusal } from '../core/actions/author';
import { responseMinutesLeft } from '../core/actions/take';
import { audit } from '../core/audit/audit';
import { hoursLookup, reviewAvailability } from '../core/calendar/calendar';
import { localDateOfInstant } from '../core/calendar/days';
import { C, type AssignedReviewer, type AssignmentCause, type AuditDoc, type MemberDoc, type MergeRequestDoc, type RawEventDoc, type ReviewerAssignmentDoc } from '../core/model';
import { AlreadyExists, Refused, type Deps, type Stored, type Tx } from '../core/ports';
import { publishedAgreements } from '../core/roster/agreement';
import { assignmentDocs, lastAssigned } from '../core/roster/review_load';
import { touchTeam } from '../core/teams/teams';
import type { BaltoAction, UrgentReason } from '../core/timeline';
import { processMergeRequest } from '../intake/process';
import { loadTeam, type TeamData } from './name_reviewer';
import { reviewerChoices, type PersonView, type ReviewerChoices } from './review_actions';

export type AuthorOptions = {
  reassign: { current: string[] } & Pick<ReviewerChoices, 'proposed' | 'others' | 'notEligible'>;
  /** UC-08 A2: how often the team marked an MR urgent this month, so it stays rare. */
  urgent: { thisMonth: number };
  /** UC-10: whom the MR goes back to, and with them away, who is proposed in their place (A3). */
  handBack: { to: string[]; away: boolean; proposed: PersonView | null };
};

const NOT_FOUND = new Refused(404, 'not_found', 'You do not have access to this.');
const NOT_AUTHOR = new Refused(409, 'not_author', 'Only the author of a merge request, or the person who answers for it, can do this.');

const minutesText = (minutes: number): string => {
  const whole = Math.max(1, Math.ceil(minutes));
  return [whole >= 60 ? `${Math.floor(whole / 60)} h` : '', whole % 60 > 0 ? `${whole % 60} min` : ''].filter(Boolean).join(' ');
};

type Loaded = { mr: Stored<MergeRequestDoc>; team: TeamData; now: Date; clock: Parameters<typeof nudgeRefusal>[2] };

async function authored(deps: Deps, member: Stored<MemberDoc>, mergeRequestId: string): Promise<Loaded> {
  const mr = await deps.store.get<MergeRequestDoc>(C.mergeRequests, mergeRequestId);
  // The same answer whether the MR does not exist or belongs to another team.
  if (!mr || mr.teamId !== member.teamId || mr.state === null) throw NOT_FOUND;
  if (!answersFor(mr, member.id)) throw NOT_AUTHOR;
  const [team, agreements] = await Promise.all([loadTeam(deps, member.teamId), publishedAgreements(deps, member.teamId)]);
  const now = deps.now();
  return { mr, team, now, clock: { hours: hoursLookup(team.calendar), agreements, now } };
}

const firstNames = (mr: MergeRequestDoc, team: TeamData, people = mr.reviewers ?? []): string[] => people.map((p) => team.members.find((m) => m.id === p.memberId)?.firstName ?? p.name);

/** UC-08 E2: the MR is no longer as the author saw it. The new state, and that nothing was done. */
function changed(mr: MergeRequestDoc, team: TeamData, nothingWas: string): Refused {
  const what =
    mr.state === 'ready_to_merge' ? 'Approved a moment ago.'
    : mr.state === 'merged' ? 'Merged a moment ago.'
    : mr.state === 'closed' ? 'Closed a moment ago.'
    : mr.state === 'with_author' && (mr.answeredBy ?? []).length > 0 ? `${firstNames(mr, team, mr.answeredBy)[0]} responded a moment ago.`
    : 'This merge request changed a moment ago.';
  return new Refused(409, 'changed', `${what} Nothing was ${nothingWas}.`);
}

function eventOf(mr: Stored<MergeRequestDoc>, member: Stored<MemberDoc>, at: string, action: BaltoAction): RawEventDoc {
  return { teamId: mr.teamId, mergeRequestId: mr.id, reportedBy: member.id, apiTokenId: null, receivedAt: at, source: 'balto_action', action };
}

/** The member waits for the answer, which is the MR: it is rebuilt here also where a trigger processes each stored event. */
async function recorded(deps: Deps, mr: Stored<MergeRequestDoc>): Promise<void> {
  await processMergeRequest(deps, mr.id);
  await touchTeam(deps, mr.teamId);
}

/** The first day of the current month in Bern, as an instant that sorts before every moment of the month. */
const monthStart = (now: Date): string => `${localDateOfInstant(now.toISOString()).slice(0, 7)}-01T00:00:00.000Z`;

async function urgentThisMonth(deps: Deps, teamId: string, now: Date): Promise<number> {
  // The first hour of the month in Bern falls into the last UTC day of the month before: one day earlier covers it.
  const since = new Date(Date.parse(monthStart(now)) - 24 * 60 * 60 * 1000).toISOString();
  const entries = await deps.store.query<AuditDoc>(C.audit, [['teamId', '==', teamId], ['at', '>=', since]]);
  const month = localDateOfInstant(now.toISOString()).slice(0, 7);
  return entries.filter((e) => e.action === 'marked_urgent' && localDateOfInstant(e.at).slice(0, 7) === month).length;
}

/** UC-10 A3: every reviewer the MR would go back to is on time off or a non-working day. */
function reviewersAway(mr: MergeRequestDoc, team: TeamData, now: Date): boolean {
  const back = (mr.answeredBy ?? []).flatMap((p) => team.members.filter((m) => m.id === p.memberId));
  return back.length > 0 && back.every((m) => reviewAvailability(m, team.calendar, now).offUntil !== null);
}

/** What the author's sheets of R4 offer. */
export async function authorOptions(deps: Deps, member: Stored<MemberDoc>, mergeRequestId: string): Promise<AuthorOptions> {
  const { mr, team, now } = await authored(deps, member, mergeRequestId);
  const { proposed, others, notEligible } = reviewerChoices(mr, team, now);
  const away = reviewersAway(mr, team, now);
  return {
    reassign: { current: firstNames(mr, team), proposed, others, notEligible },
    urgent: { thisMonth: await urgentThisMonth(deps, mr.teamId, now) },
    handBack: { to: firstNames(mr, team, mr.answeredBy ?? []), away, proposed: away ? proposed : null },
  };
}

/** UC-08 step 2: one nudge per wait, after the target is missed. */
export async function nudge(deps: Deps, member: Stored<MemberDoc>, mergeRequestId: string): Promise<void> {
  const { mr, team, now, clock } = await authored(deps, member, mergeRequestId);
  const refusal = nudgeRefusal(mr, member.id, clock);
  const names = firstNames(mr, team);
  const who = names.length === 0 ? 'The reviewer' : names.join(' and ');
  if (refusal === 'changed') throw changed(mr, team, 'sent');
  if (refusal === 'target_not_missed') {
    const left = responseMinutesLeft(mr, clock);
    throw new Refused(409, refusal, left === null ? 'This review has no response target, so it cannot be missed.' : `${who} ${names.length > 1 ? 'have' : 'has'} ${minutesText(left)} left on the response target.`);
  }
  if (refusal === 'committed') throw new Refused(409, refusal, `${names[0] ?? 'The reviewer'} committed to a time, and it has not passed yet.`);
  const already = new Refused(409, 'already_nudged', `${who} ${names.length > 1 ? 'were' : 'was'} nudged already. One nudge per wait.`);
  if (refusal === 'already_nudged') throw already;
  const current = mr.timeline[mr.timeline.length - 1];
  if (!current) throw changed(mr, team, 'sent');
  try {
    await deps.store.create(C.rawEvents, `nudge_${mr.id}_${Date.parse(current.startedAt)}`, eventOf(mr, member, now.toISOString(), { type: 'nudge' }));
  } catch (error) {
    if (error instanceof AlreadyExists) throw already;
    throw error;
  }
  await audit(deps, { teamId: mr.teamId, target: `mr:${mr.id}`, action: 'nudged', cause: `member:${member.id}`, detail: { holders: (mr.reviewers ?? []).flatMap((p) => (p.memberId ? [p.memberId] : [])) } });
  await recorded(deps, mr);
}

/** Records the person an author named: the assignment, the audit entry, and why the card says so. */
function nameByAuthor(tx: Tx, mr: Stored<MergeRequestDoc>, team: TeamData, author: Stored<MemberDoc>, to: PersonView, cause: AssignmentCause, at: string, before: ReviewerAssignmentDoc | null): void {
  const previous = (mr.reviewers ?? []).flatMap((p) => (p.memberId ? [p.memberId] : []));
  const docs = assignmentDocs(
    { teamId: mr.teamId, projectId: mr.projectId, mergeRequestId: mr.id, memberId: to.memberId, route: 'anyone', cause, assignedAt: at, assignedToday: to.assignedToday, assignedLastFiveWorkingDays: to.assignedLastFiveWorkingDays },
    at,
  );
  docs.audit.detail.by = author.id;
  docs.audit.detail.previous = previous;
  const assigned: AssignedReviewer[] = [
    ...(mr.assigned ?? []).filter((a) => a.memberId !== to.memberId),
    { memberId: to.memberId, route: 'anyone', cause: 'reassigned', from: author.id, assignedToday: to.assignedToday, assignedLastFiveWorkingDays: to.assignedLastFiveWorkingDays },
  ];
  // Assigned this MR before: that assignment stands and is not counted again.
  if (!before) tx.create(C.reviewerAssignments, docs.id, docs.assignment);
  tx.create(C.audit, docs.auditId, docs.audit);
  tx.update(C.members, to.memberId, { lastReviewAssignedAt: lastAssigned(team.members.find((m) => m.id === to.memberId) ?? {}, at) });
  tx.update(C.mergeRequests, mr.id, { assigned });
}

const assignmentKey = (mr: Stored<MergeRequestDoc>, memberId: string): string => `${mr.id}:${memberId}`;

/** UC-08 steps 3 and 4: the author names another eligible reviewer in place of the ones who hold the MR. */
export async function reassign(deps: Deps, member: Stored<MemberDoc>, mergeRequestId: string, toId: string): Promise<void> {
  const { mr, team, now, clock } = await authored(deps, member, mergeRequestId);
  const refusal = reassignRefusal(mr, member.id, clock);
  if (refusal === 'changed') throw changed(mr, team, 'reassigned');
  if (refusal === 'committed') throw new Refused(409, refusal, `${firstNames(mr, team)[0] ?? 'The reviewer'} committed to a time, and it has not passed yet.`);
  if (refusal === 'too_early') throw new Refused(409, refusal, 'Reassigning is offered once the reviewer missed the target and the buffer after it, or after your nudge, has passed.');
  const choices = reviewerChoices(mr, team, now);
  const to = [...(choices.proposed ? [choices.proposed] : []), ...choices.others].find((p) => p.memberId === toId);
  if (!to) throw new Refused(409, 'not_eligible', `${team.members.find((m) => m.id === toId)?.firstName ?? 'This person'} cannot take this review now. Pick someone else.`);
  const current = mr.timeline[mr.timeline.length - 1];
  if (!current) throw changed(mr, team, 'reassigned');
  const at = now.toISOString();
  try {
    await deps.store.transaction(async (tx) => {
      const before = await tx.get<ReviewerAssignmentDoc>(C.reviewerAssignments, assignmentKey(mr, to.memberId));
      // One reassignment per wait: a second one in the same moment is refused.
      tx.create(C.rawEvents, `reassign_${mr.id}_${Date.parse(current.startedAt)}`, eventOf(mr, member, at, { type: 'assign_reviewer', reviewer: to.memberId }));
      nameByAuthor(tx, mr, team, member, to, 'reassigned_by_author', at, before);
    });
  } catch (error) {
    if (error instanceof AlreadyExists) throw changed(mr, team, 'reassigned');
    throw error;
  }
  await recorded(deps, mr);
}

/** UC-08 A2: once per MR, with a reason. Counted in the audit log. */
export async function markUrgent(deps: Deps, member: Stored<MemberDoc>, mergeRequestId: string, reason: UrgentReason): Promise<void> {
  const { mr, team } = await authored(deps, member, mergeRequestId);
  const already = new Refused(409, 'already_urgent', 'This merge request is marked urgent already.');
  if (mr.urgent) throw already;
  if (!canMarkUrgent(mr, member.id)) throw changed(mr, team, 'marked');
  try {
    await deps.store.create(C.rawEvents, `urgent_${mr.id}`, eventOf(mr, member, deps.now().toISOString(), { type: 'mark_urgent', reason }));
  } catch (error) {
    if (error instanceof AlreadyExists) throw already;
    throw error;
  }
  await audit(deps, { teamId: mr.teamId, target: `mr:${mr.id}`, action: 'marked_urgent', cause: `member:${member.id}`, detail: { reason } });
  await recorded(deps, mr);
}

/**
 * UC-10 step 3: the MR returns to the reviewer who answered, and a new round starts. With that
 * reviewer away, the author may name the proposed person or another eligible one instead (A3).
 */
export async function handBack(deps: Deps, member: Stored<MemberDoc>, mergeRequestId: string, toId: string | null): Promise<void> {
  const { mr, team, now } = await authored(deps, member, mergeRequestId);
  if (!canHandBack(mr, member.id)) throw changed(mr, team, 'handed back');
  let to: PersonView | undefined;
  if (toId !== null) {
    if (!reviewersAway(mr, team, now)) throw new Refused(409, 'reviewer_is_here', `${firstNames(mr, team, mr.answeredBy ?? [])[0] ?? 'The reviewer'} is not away. The merge request goes back to the reviewer who knows it.`);
    const choices = reviewerChoices(mr, team, now);
    to = [...(choices.proposed ? [choices.proposed] : []), ...choices.others].find((p) => p.memberId === toId);
    if (!to) throw new Refused(409, 'not_eligible', `${team.members.find((m) => m.id === toId)?.firstName ?? 'This person'} cannot take this review now. Pick someone else.`);
  }
  const at = now.toISOString();
  const named = to;
  try {
    await deps.store.transaction(async (tx) => {
      const before = named ? await tx.get<ReviewerAssignmentDoc>(C.reviewerAssignments, assignmentKey(mr, named.memberId)) : null;
      // One hand-back per round. The engine applies it before the new reviewer is named.
      tx.create(C.rawEvents, `handback_${mr.id}_r${mr.round}`, eventOf(mr, member, at, { type: 'hand_back' }));
      if (named) {
        tx.create(C.rawEvents, `handback_${mr.id}_r${mr.round}_to`, eventOf(mr, member, at, { type: 'assign_reviewer', reviewer: named.memberId }));
        nameByAuthor(tx, mr, team, member, named, 'holder_went_away', at, before);
      }
    });
  } catch (error) {
    if (error instanceof AlreadyExists) throw changed(mr, team, 'handed back');
    throw error;
  }
  await audit(deps, { teamId: mr.teamId, target: `mr:${mr.id}`, action: 'handed_back', cause: `member:${member.id}`, detail: { round: mr.round + 1 } });
  await recorded(deps, mr);
}
