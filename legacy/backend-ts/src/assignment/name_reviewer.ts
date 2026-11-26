// Names the reviewer of an MR that has had none for the grace period (UC-05). It gathers what
// the pure rule needs (the candidates with their calendar and load, the agreement), asks
// `chooseReviewers`, and records the outcome: an `assign_reviewer` event that the timeline engine
// reads, the assignment with its cause, and the audit entry. Run by the worker, every minute.
// The review plan that applies (UC-22) is handed to the rule as data.
import { backFirst, chooseReviewers, type AssignableMr, type Candidate } from '../core/assignment';
import { excludedFrom } from '../core/actions/respond';
import { loadCalendar, reviewAvailability, type CalendarData } from '../core/calendar/calendar';
import { localDateOfInstant } from '../core/calendar/days';
import { FAR_FUTURE } from '../core/clock';
import { C, type AssignedReviewer, type MemberDoc, type MergeRequestDoc, type NoReviewer, type RawEventDoc, type ReviewPlanDoc, type ReviewerAssignmentDoc } from '../core/model';
import { appliedPlan, planOf } from '../core/plans/plan_rules';
import { AlreadyExists, type Deps, type Stored } from '../core/ports';
import { publishedAgreements } from '../core/roster/agreement';
import { responseTargetFor, type PublishedAgreement } from '../core/roster/agreement_rules';
import { assignmentDocs, assignmentsSince, isOpenReviewOf, lastAssigned, LOAD_WINDOW_DAYS } from '../core/roster/review_load';
import { touchTeam } from '../core/teams/teams';
import { processMergeRequest } from '../intake/process';

/** How many MRs one run takes. The rest are still due at the next run, a minute later. */
const PER_RUN = 50;
/** With nobody eligible and nobody known to come back, the next try is this much later. */
const RETRY_MINUTES = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

export type TeamData = {
  members: Stored<MemberDoc>[];
  calendar: CalendarData;
  agreement: PublishedAgreement | null;
  open: Stored<MergeRequestDoc>[];
  plans: Stored<ReviewPlanDoc>[];
  recent: Pick<ReviewerAssignmentDoc, 'memberId' | 'assignedAt'>[];
};

export async function loadTeam(deps: Deps, teamId: string): Promise<TeamData> {
  const since = new Date(deps.now().getTime() - (LOAD_WINDOW_DAYS + 1) * DAY_MS).toISOString();
  const [members, agreements, open, recent, plans] = await Promise.all([
    deps.store.query<MemberDoc>(C.members, [['teamId', '==', teamId]]),
    publishedAgreements(deps, teamId),
    deps.store.query<MergeRequestDoc>(C.mergeRequests, [['teamId', '==', teamId], ['open', '==', true]]),
    assignmentsSince(deps, teamId, since),
    deps.store.query<ReviewPlanDoc>(C.reviewPlans, [['teamId', '==', teamId], ['status', '==', 'active']]),
  ]);
  // The rules of today decide who can be picked today: the version in force now.
  return { members, calendar: await loadCalendar(deps, teamId, members), agreement: agreements[0] ?? null, open, plans, recent };
}

/** UC-05 step 3: everyone allocated to the MR's project, with their calendar and their load right now. */
export function candidatesFor(mr: Stored<MergeRequestDoc>, team: TeamData, now: Date): Candidate[] {
  return team.members
    .filter((m) => m.status === 'active' && m.projectIds.includes(mr.projectId))
    .map((m) => {
      const calendar = reviewAvailability(m, team.calendar, now);
      const own = team.recent.filter((a) => a.memberId === m.id).map((a) => localDateOfInstant(a.assignedAt));
      const reviews = team.open.filter((other) => other.id !== mr.id && isOpenReviewOf(other, m.id));
      return {
        member: m.id,
        gitlabUsernameKnown: m.gitlabUsername !== null,
        flaggedCannotApprove: false, // set by a "wrong person" hand-off (UC-07 A3), which comes with the review actions
        atCapacity: Boolean(m.atCapacitySince),
        openReviews: reviews.length,
        openReviewsOnThisTicket: mr.jiraKey === null ? 0 : reviews.filter((other) => other.jiraKey === mr.jiraKey).length,
        assignedToday: own.filter((day) => day === calendar.today).length,
        assignedLastFiveWorkingDays: own.filter((day) => day >= calendar.fiveWorkingDaysFrom).length,
        lastAssignedAt: m.lastReviewAssignedAt ?? null,
        workingMinutesBeforeNextTimeOff: calendar.workingMinutesBeforeNextTimeOff,
        offUntil: calendar.offUntil,
        workingNow: calendar.workingNow,
      };
    });
}

/** Names the reviewer of one due MR, or records that nobody is eligible. True when something changed. */
async function nameReviewer(deps: Deps, mr: Stored<MergeRequestDoc>, team: TeamData): Promise<boolean> {
  const now = deps.now();
  const at = now.toISOString();
  const current = mr.timeline[mr.timeline.length - 1];
  if (!mr.open || mr.state !== 'needs_reviewer' || !current) {
    await deps.store.update(C.mergeRequests, mr.id, { assignDueAt: null, noReviewer: null });
    return false;
  }
  const since = current.startedAt;
  if (!team.agreement) {
    // UC-05 precondition: without a published agreement Balto names nobody. Publishing one asks again.
    const waiting: NoReviewer = { since, reason: 'no_agreement', backFirst: null, backAt: null };
    await deps.store.update(C.mergeRequests, mr.id, { assignDueAt: null, noReviewer: waiting });
    return false;
  }

  // UC-07 A3, E1: whoever said "wrong person" or returned this MR is not named for it again.
  const assignable: AssignableMr = { accountableHuman: mr.accountable, reviewers: [], excluded: excludedFrom(mr) };
  const candidates = candidatesFor(mr, team, now);
  const rules = { responseTargetMinutes: responseTargetFor(team.agreement.values, mr.projectId), openReviewLimit: team.agreement.values.openReviewLimit };
  // UC-05 step 1: the plan for this MR, otherwise its ticket's, otherwise the lead's general
  // sparring partner. With none, or while a plan cannot be followed yet, the mode is Anyone.
  const applied = appliedPlan(mr, team.plans, team.open, team.members, localDateOfInstant(at));
  const choice = chooseReviewers(assignable, applied?.rule ?? null, candidates, rules, at);

  if (!choice) {
    // UC-05 E1: the MR stays in "Needs reviewer". Try again when the first person is back.
    const back = backFirst(candidates.filter((c) => c.offUntil !== FAR_FUTURE), assignable);
    const retryAt = back && back.at > at ? back.at : new Date(now.getTime() + RETRY_MINUTES * 60_000).toISOString();
    const waiting: NoReviewer = { since, reason: 'nobody_eligible', backFirst: back?.member ?? null, backAt: back?.at ?? null };
    await deps.store.update(C.mergeRequests, mr.id, { assignDueAt: retryAt, noReviewer: waiting });
    const before = mr.noReviewer ?? null;
    return before?.reason !== waiting.reason || before.backFirst !== waiting.backFirst || before.backAt !== waiting.backAt;
  }

  // One reviewer, or every sparring partner when the lead asked for that (UC-22 A9).
  const reviewer = choice.reviewers[0];
  if (!reviewer || choice.picks.length !== choice.reviewers.length) return false;
  const followsPlan = applied !== null && (choice.route === 'sparring_partner' || choice.route === 'pool' || choice.route === 'stand_in');
  const via: AssignedReviewer['via'] = followsPlan
    ? { planId: applied.planId, general: applied.general, label: applied.label, leadId: applied.leadId, standInFor: choice.route === 'stand_in' ? (applied.partners[0] ?? null) : null }
    : undefined;
  const named = choice.picks.map((pick) => ({
    pick,
    member: team.members.find((m) => m.id === pick.member),
    docs: assignmentDocs(
      { teamId: mr.teamId, projectId: mr.projectId, mergeRequestId: mr.id, memberId: pick.member, route: choice.route, cause: 'auto_assigned', assignedAt: at, assignedToday: pick.assignedToday, assignedLastFiveWorkingDays: pick.assignedLastFiveWorkingDays },
      at,
    ),
  }));
  // One event per wait: a run that happens twice finds it there and names nobody again.
  const eventId = `assign_${mr.id}_${Date.parse(since)}`;
  const others = choice.reviewers.slice(1);
  const event: RawEventDoc = {
    teamId: mr.teamId,
    mergeRequestId: mr.id,
    reportedBy: 'balto',
    apiTokenId: null,
    receivedAt: at,
    source: 'balto_action',
    action: others.length > 0 ? { type: 'assign_reviewer', reviewer, others } : { type: 'assign_reviewer', reviewer },
  };
  const assigned: AssignedReviewer[] = [
    ...(mr.assigned ?? []).filter((a) => !choice.reviewers.includes(a.memberId)),
    ...named.map(({ pick }) => ({ memberId: pick.member, route: choice.route, assignedToday: pick.assignedToday, assignedLastFiveWorkingDays: pick.assignedLastFiveWorkingDays, ...(via ? { via } : {}) })),
  ];
  try {
    await deps.store.transaction(async (tx) => {
      // Assigned this MR before, by their own or the author's choice: that assignment stands and is not counted again.
      const before = await Promise.all(named.map(({ docs }) => tx.get<ReviewerAssignmentDoc>(C.reviewerAssignments, docs.id)));
      tx.create(C.rawEvents, eventId, event);
      named.forEach(({ pick, member, docs }, i) => {
        if (!before[i]) tx.create(C.reviewerAssignments, docs.id, docs.assignment);
        tx.create(C.audit, docs.auditId, docs.audit);
        tx.update(C.members, pick.member, { lastReviewAssignedAt: lastAssigned(member ?? {}, at) });
      });
      tx.update(C.mergeRequests, mr.id, { assignDueAt: null, noReviewer: null, assigned });
    });
  } catch (error) {
    if (!(error instanceof AlreadyExists)) throw error;
    await deps.store.update(C.mergeRequests, mr.id, { assignDueAt: null });
    return false;
  }
  // The next MR of this run sees these assignments in the load.
  for (const { pick, member } of named) {
    team.recent.push({ memberId: pick.member, assignedAt: at });
    if (member) member.lastReviewAssignedAt = lastAssigned(member, at);
  }
  const local = team.open.find((other) => other.id === mr.id);
  if (local) {
    local.state = 'waiting_for_review';
    local.reviewers = named.map(({ pick, member }) => ({ memberId: pick.member, gitlabUsername: member?.gitlabUsername ?? '', name: member ? `${member.firstName} ${member.lastName}` : '' }));
  }
  // Where a trigger processes each stored event, it rebuilds the timeline. Elsewhere it is done here.
  if (deps.config.processInline) await processMergeRequest(deps, mr.id);
  return true;
}

/** The worker's step for UC-05: every MR whose grace period is over gets its reviewer. Returns how many were named or newly found stuck. */
export async function nameDueReviewers(deps: Deps): Promise<number> {
  const due = await deps.store.query<MergeRequestDoc>(C.mergeRequests, [['assignDueAt', '<=', deps.now().toISOString()]], { orderBy: ['assignDueAt', 'asc'], limit: PER_RUN });
  const teams = new Map<string, TeamData>();
  const changedTeams = new Set<string>();
  for (const mr of due) {
    let team = teams.get(mr.teamId);
    if (!team) teams.set(mr.teamId, (team = await loadTeam(deps, mr.teamId)));
    if (await nameReviewer(deps, mr, team)) changedTeams.add(mr.teamId);
  }
  for (const teamId of changedTeams) await touchTeam(deps, teamId);
  return changedTeams.size;
}

/**
 * Something changed that may make someone eligible: an agreement was published, a member came
 * back, stopped being At capacity or joined a project. The MRs that found nobody are tried again
 * at the next run.
 */
export async function retryNaming(deps: Deps, teamId: string): Promise<void> {
  const open = await deps.store.query<MergeRequestDoc>(C.mergeRequests, [['teamId', '==', teamId], ['open', '==', true]]);
  const now = deps.now().toISOString();
  for (const mr of open) {
    if (mr.state === 'needs_reviewer' && mr.noReviewer && (mr.assignDueAt ?? FAR_FUTURE) > now) await deps.store.update(C.mergeRequests, mr.id, { assignDueAt: now });
  }
}

/**
 * UC-25 step 5: the lead has just chosen who reviews. The MRs of that choice which still wait out
 * the grace period are named at the next run.
 */
export async function nameChosenNow(deps: Deps, teamId: string): Promise<void> {
  const [plans, open] = await Promise.all([
    deps.store.query<ReviewPlanDoc>(C.reviewPlans, [['teamId', '==', teamId]]),
    deps.store.query<MergeRequestDoc>(C.mergeRequests, [['teamId', '==', teamId], ['open', '==', true]]),
  ]);
  const now = deps.now().toISOString();
  for (const mr of open) {
    if (mr.state === 'needs_reviewer' && !mr.noReviewer && (mr.assignDueAt ?? '') > now && planOf(mr, plans, open)) await deps.store.update(C.mergeRequests, mr.id, { assignDueAt: now });
  }
}
