// The reviewer's answers to a review they hold (UC-07): commit to a time, hand off ("Can't
// review"), and snooze. Each is stored as an event of the MR. The timeline engine reads the
// commitment and the hand-off; the snooze is private and changes nothing for anyone else.
// Telling the author, the new reviewer and the admins is the notification dispatcher's work.
import { COMMIT_CHOICES, commitChoices, commitmentOf, excludedFrom, reassigningStopped, type CommitChoice } from '../core/actions/respond';
import { chooseReviewers, ineligibleBecause, type AssignableMr, type Candidate, type Ineligible, type ReviewerRoute } from '../core/assignment';
import { audit } from '../core/audit/audit';
import { hoursLookup } from '../core/calendar/calendar';
import { localDateOfInstant } from '../core/calendar/days';
import { createWorkingClock, FAR_FUTURE } from '../core/clock';
import { C, type AssignedReviewer, type MemberDoc, type MergeRequestDoc, type RawEventDoc, type ReviewerAssignmentDoc } from '../core/model';
import { appliedPlan } from '../core/plans/plan_rules';
import { AlreadyExists, Refused, type Deps, type Stored } from '../core/ports';
import { DEFAULT_AGREEMENT, responseTargetFor } from '../core/roster/agreement_rules';
import { assignmentDocs, assignmentId, lastAssigned } from '../core/roster/review_load';
import { touchTeam } from '../core/teams/teams';
import type { BaltoAction, HandOffReason } from '../core/timeline';
import { processMergeRequest } from '../intake/process';
import { candidatesFor, loadTeam, type TeamData } from './name_reviewer';

export type ReviewOptions = {
  commit: { made: { promisedFor: string } | null; choices: { choice: CommitChoice; promisedFor: string }[] };
  handOff: {
    handOffs: number;
    /** UC-07 E2: handed off twice. Balto stopped reassigning. */
    stopped: boolean;
    proposed: PersonView | null;
    others: PersonView[];
    notEligible: { name: string; reason: Ineligible; offUntil: string | null }[];
    /** UC-07 E1: nobody else is eligible, so the reviewer may return the MR to "Needs reviewer". */
    canReturn: boolean;
    /** UC-07 A4: the ticket the reviewer is sparring partner on. The hand-off is for this MR only. */
    sparringOn: string | null;
  };
  snoozeUntil: string | null;
};

const NOT_FOUND = new Refused(404, 'not_found', 'You do not have access to this.');
const NOT_REVIEWER = new Refused(409, 'not_reviewer', 'This merge request is not waiting for your review. Nothing was changed.');
const CHANGED = new Refused(409, 'changed', 'This merge request changed a moment ago. Nothing was changed.');

/** The MR, as long as the member is a reviewer whose response it waits for. */
async function heldReview(deps: Deps, member: Stored<MemberDoc>, mergeRequestId: string): Promise<Stored<MergeRequestDoc>> {
  const mr = await deps.store.get<MergeRequestDoc>(C.mergeRequests, mergeRequestId);
  // The same answer whether the MR does not exist or belongs to another team.
  if (!mr || mr.teamId !== member.teamId || mr.state === null) throw NOT_FOUND;
  const holds = mr.open && mr.state === 'waiting_for_review' && mr.holder?.kind === 'reviewers' && mr.holder.people.some((p) => p.memberId === member.id);
  if (!holds) throw NOT_REVIEWER;
  return mr;
}

const fullName = (m: MemberDoc): string => `${m.firstName} ${m.lastName}`;

export type PersonView = { memberId: string; name: string; workingNow: boolean; assignedToday: number; assignedLastFiveWorkingDays: number };
export type ReviewerChoices = {
  proposed: PersonView | null;
  others: PersonView[];
  notEligible: { name: string; reason: Ineligible; offUntil: string | null }[];
  /** How the proposed person was found. */
  route: ReviewerRoute | null;
  applied: ReturnType<typeof appliedPlan>;
};

/**
 * Who could review this MR in place of the people who review it now, by the same rule that names
 * a reviewer: the proposed person, the other eligible people by name, and those who are not, with
 * the reason. Used by a hand-off (UC-07), a reassignment (UC-08) and a hand-back while the
 * reviewer is away (UC-10 A3).
 */
export function reviewerChoices(mr: Stored<MergeRequestDoc>, team: TeamData, now: Date): ReviewerChoices {
  const current = (mr.reviewers ?? []).flatMap((p) => (p.memberId ? [p.memberId] : []));
  const applied = appliedPlan(mr, team.plans, team.open, team.members, localDateOfInstant(now.toISOString()));
  const values = team.agreement?.values ?? DEFAULT_AGREEMENT;
  const rules = { responseTargetMinutes: responseTargetFor(values, mr.projectId), openReviewLimit: values.openReviewLimit };
  // The people who review it now, and whoever was excluded from this MR, are not offered.
  const assignable: AssignableMr = { accountableHuman: mr.accountable, reviewers: [], excluded: [...excludedFrom(mr), ...current] };
  const candidates = candidatesFor(mr, team, now);
  const choice = chooseReviewers(assignable, applied?.rule ?? null, candidates, rules, now.toISOString());
  const proposedId = choice?.reviewers[0] ?? null;

  const nameOf = (id: string): string => {
    const found = team.members.find((m) => m.id === id);
    return found ? fullName(found) : '';
  };
  const view = (c: Candidate): PersonView => ({ memberId: c.member, name: nameOf(c.member), workingNow: c.workingNow, assignedToday: c.assignedToday, assignedLastFiveWorkingDays: c.assignedLastFiveWorkingDays });
  const byName = (a: { name: string }, b: { name: string }): number => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  const rest = candidates.filter((c) => c.member !== proposedId && !current.includes(c.member));
  const proposed = candidates.find((c) => c.member === proposedId);
  const others = rest.filter((c) => ineligibleBecause(c, assignable, rules) === null).map(view).sort(byName);
  const notEligible = rest
    .flatMap((c) => {
      const reason = ineligibleBecause(c, assignable, rules);
      return reason === null ? [] : [{ name: nameOf(c.member), reason, offUntil: reason === 'off' && c.offUntil !== FAR_FUTURE ? c.offUntil : null }];
    })
    .sort(byName);
  return { proposed: proposed ? view(proposed) : null, others, notEligible, route: choice?.route ?? null, applied };
}

/** Who the MR can be handed to (UC-07 step 3, A3, A4, E1, E2). */
function handOffChoices(mr: Stored<MergeRequestDoc>, team: TeamData, member: Stored<MemberDoc>, now: Date): ReviewOptions['handOff'] & { route: ReviewerRoute | null } {
  const handOffs = (mr.handOffs ?? []).length;
  const { applied, ...choices } = reviewerChoices(mr, team, now);
  const sparringOn = applied !== null && !applied.general && applied.rule?.mode === 'sparring' && applied.partners.includes(member.id) ? applied.label : null;
  if (reassigningStopped(mr)) return { handOffs, stopped: true, proposed: null, others: [], notEligible: [], canReturn: false, sparringOn, route: null };
  return { handOffs, stopped: false, ...choices, canReturn: !choices.proposed && choices.others.length === 0, sparringOn };
}

/** UC-07 A2: the member's next review window, when they have any. */
function nextReviewWindow(team: TeamData, member: Stored<MemberDoc>, now: Date): string | null {
  const own = team.members.find((m) => m.id === member.id) ?? member;
  if ((own.reviewWindows ?? []).length === 0) return null;
  const at = createWorkingClock(hoursLookup(team.calendar)).nextDeliveryMoment(member.id, new Date(now.getTime() + 60_000).toISOString(), false);
  return at === FAR_FUTURE ? null : at;
}

/** What the sheets of R4 offer the reviewer: the times to commit to, whom to hand off to, and the snooze. */
export async function reviewOptions(deps: Deps, member: Stored<MemberDoc>, mergeRequestId: string): Promise<ReviewOptions> {
  const mr = await heldReview(deps, member, mergeRequestId);
  const team = await loadTeam(deps, member.teamId);
  const now = deps.now();
  const made = commitmentOf(mr, member.id);
  const { route: _route, ...handOff } = handOffChoices(mr, team, member, now);
  void _route;
  return {
    commit: { made: made ? { promisedFor: made.promisedFor } : null, choices: made ? [] : commitChoices(hoursLookup(team.calendar), member.id, now) },
    handOff,
    snoozeUntil: nextReviewWindow(team, member, now),
  };
}

function eventOf(mr: Stored<MergeRequestDoc>, member: Stored<MemberDoc>, at: string, action: BaltoAction): RawEventDoc {
  return { teamId: mr.teamId, mergeRequestId: mr.id, reportedBy: member.id, apiTokenId: null, receivedAt: at, source: 'balto_action', action };
}

/** The member waits for the answer, which is the MR: it is rebuilt here also where a trigger processes each stored event. */
async function recorded(deps: Deps, mr: Stored<MergeRequestDoc>): Promise<void> {
  await processMergeRequest(deps, mr.id);
  await touchTeam(deps, mr.teamId);
}

/** UC-07 A1: one commitment per round, to a time the API offered. */
export async function commitTo(deps: Deps, member: Stored<MemberDoc>, mergeRequestId: string, choice: string): Promise<void> {
  const mr = await heldReview(deps, member, mergeRequestId);
  const already = new Refused(409, 'already_committed', 'You already committed to a time in this round. One commitment per round.');
  if (commitmentOf(mr, member.id)) throw already;
  const team = await loadTeam(deps, member.teamId);
  const now = deps.now();
  const at = now.toISOString();
  const offered = (COMMIT_CHOICES as readonly string[]).includes(choice) ? commitChoices(hoursLookup(team.calendar), member.id, now).find((c) => c.choice === choice) : undefined;
  if (!offered) throw new Refused(409, 'not_offered', 'This time is not on offer now. Pick one of the times shown.');
  try {
    await deps.store.transaction(async (tx) => {
      const own = await tx.get<ReviewerAssignmentDoc>(C.reviewerAssignments, assignmentId(mr.id, member.id));
      // One event per member and round: a second commitment finds it there.
      tx.create(C.rawEvents, `commit_${mr.id}_${member.id}_r${mr.round}`, eventOf(mr, member, at, { type: 'commit', reviewer: member.id, promisedFor: offered.promisedFor }));
      if (own && own.firstResponseAt === null) tx.update(C.reviewerAssignments, assignmentId(mr.id, member.id), { firstResponseAt: at });
    });
  } catch (error) {
    if (error instanceof AlreadyExists) throw already;
    throw error;
  }
  await audit(deps, { teamId: mr.teamId, target: `mr:${mr.id}`, action: 'review_committed', cause: `member:${member.id}`, detail: { promisedFor: offered.promisedFor, round: mr.round } });
  await recorded(deps, mr);
}

/**
 * UC-07: "Can't review". The MR goes to the person the reviewer confirmed, who must be eligible
 * now. With nobody eligible it can be returned to "Needs reviewer" (E1). After two hand-offs Balto
 * stops reassigning (E2).
 */
export async function handOff(deps: Deps, member: Stored<MemberDoc>, mergeRequestId: string, input: { to: string | null; reason: HandOffReason | null }): Promise<void> {
  const mr = await heldReview(deps, member, mergeRequestId);
  const team = await loadTeam(deps, member.teamId);
  const now = deps.now();
  const at = now.toISOString();
  const choices = handOffChoices(mr, team, member, now);
  if (choices.stopped) {
    throw new Refused(409, 'handed_off_twice', 'This merge request was handed off twice, so Balto stopped reassigning it. It is listed for the admins under Needs attention.');
  }
  const offered = [...(choices.proposed ? [choices.proposed] : []), ...choices.others];
  const to = input.to === null ? null : offered.find((p) => p.memberId === input.to);
  if (input.to === null && !choices.canReturn) {
    throw new Refused(409, 'someone_is_eligible', `${offered[0]?.name.split(' ')[0] ?? 'Someone'} can take this review. Hand it off instead of returning it.`);
  }
  if (to === undefined) {
    const asked = team.members.find((m) => m.id === input.to);
    throw new Refused(409, 'not_eligible', `${asked?.firstName ?? 'This person'} cannot take this review now. Pick someone else.`);
  }

  const event = eventOf(mr, member, at, { type: 'hand_off', from: member.id, to: to?.memberId ?? null, reason: input.reason });
  const route: ReviewerRoute = to && to.memberId === choices.proposed?.memberId && choices.route ? choices.route : 'anyone';
  const applied = appliedPlan(mr, team.plans, team.open, team.members, localDateOfInstant(at));
  const followsPlan = applied !== null && (route === 'sparring_partner' || route === 'pool');
  const docs = to
    ? assignmentDocs({ teamId: mr.teamId, projectId: mr.projectId, mergeRequestId: mr.id, memberId: to.memberId, route, cause: 'handed_off', assignedAt: at, assignedToday: to.assignedToday, assignedLastFiveWorkingDays: to.assignedLastFiveWorkingDays }, at)
    : null;
  if (docs) {
    docs.audit.detail.from = member.id;
    if (input.reason) docs.audit.detail.reason = input.reason;
  }
  const receiver = to ? team.members.find((m) => m.id === to.memberId) : undefined;
  const assigned: AssignedReviewer[] = to
    ? [
        ...(mr.assigned ?? []).filter((a) => a.memberId !== to.memberId),
        {
          memberId: to.memberId,
          route,
          cause: 'handed_off',
          from: member.id,
          assignedToday: to.assignedToday,
          assignedLastFiveWorkingDays: to.assignedLastFiveWorkingDays,
          ...(followsPlan ? { via: { planId: applied.planId, general: applied.general, label: applied.label, leadId: applied.leadId, standInFor: null } } : {}),
        },
      ]
    : (mr.assigned ?? []);
  try {
    await deps.store.transaction(async (tx) => {
      const own = await tx.get<ReviewerAssignmentDoc>(C.reviewerAssignments, assignmentId(mr.id, member.id));
      const before = docs ? await tx.get<ReviewerAssignmentDoc>(C.reviewerAssignments, docs.id) : null;
      // One event per hand-off of the MR: of two at the same moment, the second is refused.
      tx.create(C.rawEvents, `handoff_${mr.id}_${choices.handOffs + 1}`, event);
      if (own) tx.update(C.reviewerAssignments, assignmentId(mr.id, member.id), { handOffCount: own.handOffCount + 1, firstResponseAt: own.firstResponseAt ?? at });
      if (docs && to) {
        // Assigned this MR before: that assignment stands and is not counted again.
        if (!before) tx.create(C.reviewerAssignments, docs.id, docs.assignment);
        tx.create(C.audit, docs.auditId, docs.audit);
        tx.update(C.members, to.memberId, { lastReviewAssignedAt: lastAssigned(receiver ?? {}, at) });
      }
      tx.update(C.mergeRequests, mr.id, { assigned });
    });
  } catch (error) {
    if (error instanceof AlreadyExists) throw CHANGED;
    throw error;
  }
  if (!to) await audit(deps, { teamId: mr.teamId, target: `mr:${mr.id}`, action: 'review_returned', cause: `member:${member.id}`, detail: input.reason ? { reason: input.reason } : {} });
  await recorded(deps, mr);
}

/** UC-07 A2: hidden from the member's own queue until their next review window. Nobody is told, and the clock runs on. */
export async function snooze(deps: Deps, member: Stored<MemberDoc>, mergeRequestId: string): Promise<void> {
  const mr = await heldReview(deps, member, mergeRequestId);
  const team = await loadTeam(deps, member.teamId);
  const now = deps.now();
  const until = nextReviewWindow(team, member, now);
  if (until === null) throw new Refused(409, 'no_review_window', 'You have no review windows to snooze to. Set them under Calendar.');
  try {
    await deps.store.create(C.rawEvents, `snooze_${mr.id}_${member.id}_${Date.parse(until)}`, eventOf(mr, member, now.toISOString(), { type: 'snooze', member: member.id, until }));
  } catch (error) {
    if (!(error instanceof AlreadyExists)) throw error; // snoozed to this window already
  }
  await processMergeRequest(deps, mr.id);
}

/**
 * UC-09 A4: the time off of a reviewer began while they held this review. Balto hands it off for
 * them, to the person the reviewer rule proposes, or returns it to "Needs reviewer" when nobody is
 * eligible. Nothing happens when the MR moved on meanwhile, or was handed off twice already (UC-07 E2).
 */
export async function reassignFromAway(deps: Deps, memberId: string, mergeRequestId: string): Promise<boolean> {
  const member = await deps.store.get<MemberDoc>(C.members, memberId);
  if (!member) return false;
  try {
    const mr = await heldReview(deps, member, mergeRequestId);
    const choices = handOffChoices(mr, await loadTeam(deps, member.teamId), member, deps.now());
    if (choices.stopped) return false;
    await handOff(deps, member, mergeRequestId, { to: (choices.proposed ?? choices.others[0])?.memberId ?? null, reason: 'away' });
    return true;
  } catch (error) {
    if (error instanceof Refused) return false;
    throw error;
  }
}
