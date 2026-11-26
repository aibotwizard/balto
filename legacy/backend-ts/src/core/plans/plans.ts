// Review plans (UC-22): the lead's choice of who reviews a ticket. A plan changes only who
// reviews; the response target, the reminders and the health checks stay the same. Balto does
// not decide which mode suits a ticket: the lead does.
import type { ReviewMode } from '../assignment';
import { auditInTx } from '../audit/audit';
import { hoursLookup, loadCalendar, reviewAvailability, type CalendarData } from '../calendar/calendar';
import { describeTimeOff, localDateOfInstant } from '../calendar/days';
import { createWorkingClock, FAR_FUTURE } from '../clock';
import { C, type GeneralPartner, type MemberDoc, type MergeRequestDoc, type PlanPerson, type ProjectDoc, type ReviewPlanDoc } from '../model';
import { AlreadyExists, Refused, type Deps, type Stored } from '../ports';
import { publishedAgreements } from '../roster/agreement';
import { DEFAULT_AGREEMENT, responseTargetFor, type PublishedAgreement } from '../roster/agreement_rules';
import { teamMembers, teamProjects } from '../roster/roster';
import { randomId } from '../secrets';
import { touchTeam } from '../teams/teams';
import { appliedPlan, JIRA_KEY, peopleInForce, planKeyId, planOf, ruleOf, ticketCounts, type AppliedPlan } from './plan_rules';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_PEOPLE = 20;
const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}$/;
// The same answer whether the thing does not exist or belongs to another team.
const NOT_FOUND = new Refused(404, 'not_found', 'You do not have access to this.');

type Plan = Stored<ReviewPlanDoc>;
type Member = Stored<MemberDoc>;
const fullName = (m: Pick<MemberDoc, 'firstName' | 'lastName'>): string => `${m.firstName} ${m.lastName}`;
const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export type PlanPersonInput = { memberId: string; standInFor?: string | null; standInUntil?: string | null };
export type PlanChange = { mode: ReviewMode; everyPartnerReviews?: boolean; people: PlanPersonInput[] };
export type PlanInput = PlanChange & { projectId: string; jiraKey?: string | null; title?: string | null; mergeRequestId?: string | null };

// ------------------------------------------------------------------------------------ data

/** Everything the plan screens are built from. One load per request. */
export type PlanData = {
  now: Date;
  members: Member[];
  projects: Stored<ProjectDoc>[];
  plans: Plan[];
  open: Stored<MergeRequestDoc>[];
  calendar: CalendarData;
  /** The version in force now, newest first. */
  agreements: PublishedAgreement[];
};

export async function loadPlanData(deps: Deps, teamId: string): Promise<PlanData> {
  const [members, projects, plans, open, agreements] = await Promise.all([
    teamMembers(deps, teamId),
    teamProjects(deps, teamId),
    deps.store.query<ReviewPlanDoc>(C.reviewPlans, [['teamId', '==', teamId]]),
    deps.store.query<MergeRequestDoc>(C.mergeRequests, [['teamId', '==', teamId], ['open', '==', true]]),
    publishedAgreements(deps, teamId),
  ]);
  return { now: deps.now(), members, projects, plans, open, calendar: await loadCalendar(deps, teamId, members), agreements };
}

const ticketLimit = (data: Pick<PlanData, 'agreements'>): number => (data.agreements[0]?.values ?? DEFAULT_AGREEMENT).sparringTicketLimit;

// ------------------------------------------------------------------------------- candidates

/** Someone the lead can name. Counts are tickets, never a speed; time off is dates, never a reason. */
export type PartnerCandidate = { memberId: string; name: string; ticketCount: number; atLimit: boolean; off: { from: string; until: string } | null; proposed: boolean };

/**
 * UC-22 step 3: everyone else allocated to the project, those on the fewest tickets first. The
 * one Balto proposes is the first who is below the limit of tickets (E1) and has no time off in
 * the next five working days, taken as the coming week.
 */
export function partnerCandidates(data: PlanData, leadId: string, projectId: string, skip: string[] = []): PartnerCandidate[] {
  const counts = ticketCounts(data.plans);
  const limit = ticketLimit(data);
  const at = data.now.toISOString();
  const horizon = new Date(data.now.getTime() + WEEK_MS).toISOString();
  const list = data.members
    .filter((m) => m.status === 'active' && m.id !== leadId && m.projectIds.includes(projectId))
    .map((m): PartnerCandidate => {
      const entry = data.calendar.timeOff.filter((t) => t.memberId === m.id && t.endsAt > at && t.startsAt < horizon).sort((a, b) => compareText(a.startsAt, b.startsAt))[0];
      const dates = entry ? describeTimeOff(entry) : null;
      const ticketCount = counts.get(m.id) ?? 0;
      return { memberId: m.id, name: fullName(m), ticketCount, atLimit: ticketCount >= limit, off: dates ? { from: dates.startDate, until: dates.endDate } : null, proposed: false };
    });
  const held = (c: PartnerCandidate): number => Number(c.atLimit || c.off !== null);
  list.sort((a, b) => held(a) - held(b) || a.ticketCount - b.ticketCount || compareText(a.name, b.name) || compareText(a.memberId, b.memberId));
  const first = list.find((c) => !c.atLimit && c.off === null && !skip.includes(c.memberId));
  if (first) first.proposed = true;
  return list;
}

// ------------------------------------------------------------------------------------ views

export type PlanAnswer = 'asked' | 'no_answer' | 'accepted' | 'declined' | 'not_asked';
export type PlanPersonView = { memberId: string; name: string; answer: PlanAnswer; askedAt: string; offUntil: string | null; standInForName: string | null; standInUntil: string | null };
export type PlanView = {
  id: string;
  projectId: string;
  projectName: string;
  jiraKey: string | null;
  title: string | null;
  /** What the plan is called on a screen: the Jira key, the title, or the MR's reference. */
  label: string;
  scope: 'ticket' | 'merge_request';
  mergeRequestId: string | null;
  lead: { memberId: string; name: string };
  mode: ReviewMode;
  everyPartnerReviews: boolean;
  people: PlanPersonView[];
  /** UC-22 E3: taken out because they left the project. */
  removed: { name: string; at: string }[];
  status: 'active' | 'ended';
  startedAt: string;
  endedAt: string | null;
  /** How MRs are assigned right now. Anyone while a Sparring plan waits for an answer or a pool is too small. */
  assignedAs: ReviewMode;
  /** UC-22 A2: whom Balto proposes after a partner declined or did not answer. */
  proposedNext: { memberId: string; name: string } | null;
  openMrs: number;
  myRole: 'lead' | 'partner' | 'pool' | null;
  myAnswer: PlanAnswer | null;
  canEdit: boolean;
};

const mayChange = (plan: ReviewPlanDoc, actor: Member): boolean => plan.leadId === actor.id || actor.role === 'admin';

function answerOf(plan: ReviewPlanDoc, person: PlanPerson, data: PlanData): PlanAnswer {
  if (plan.mode !== 'sparring') return 'not_asked';
  if (person.declinedAt !== null) return 'declined';
  if (person.acceptedAt !== null) return 'accepted';
  const agreement = data.agreements[0];
  if (plan.status !== 'active' || !agreement) return 'asked';
  // UC-22 A2: no answer within the response target, counted in the partner's own working hours.
  const waited = createWorkingClock(hoursLookup(data.calendar)).workingMinutesBetween(person.memberId, person.askedAt, data.now.toISOString());
  return waited >= responseTargetFor(agreement.values, plan.projectId) ? 'no_answer' : 'asked';
}

export function planView(plan: Plan, data: PlanData, viewer: Member): PlanView {
  const member = (id: string) => data.members.find((m) => m.id === id);
  const name = (id: string): string => {
    const found = member(id);
    return found ? fullName(found) : 'A former member';
  };
  const today = localDateOfInstant(data.now.toISOString());
  const people = plan.people.map((p): PlanPersonView => {
    const found = member(p.memberId);
    const offUntil = found && plan.status === 'active' ? reviewAvailability(found, data.calendar, data.now).offUntil : null;
    return {
      memberId: p.memberId,
      name: name(p.memberId),
      answer: answerOf(plan, p, data),
      askedAt: p.askedAt,
      offUntil: offUntil === FAR_FUTURE ? null : offUntil,
      standInForName: p.standInFor ? name(p.standInFor) : null,
      standInUntil: p.standInUntil,
    };
  });
  const rule = plan.status === 'active' ? ruleOf(plan, data.members, today) : null;
  const mine = people.find((p) => p.memberId === viewer.id) ?? null;
  const waiting = plan.status === 'active' && plan.mode === 'sparring' && rule === null && people.some((p) => p.answer === 'declined' || p.answer === 'no_answer');
  const next = waiting ? (partnerCandidates(data, plan.leadId, plan.projectId, plan.people.map((p) => p.memberId)).find((c) => c.proposed) ?? null) : null;
  const single = plan.mergeRequestId === null ? null : data.open.find((mr) => mr.id === plan.mergeRequestId);
  return {
    id: plan.id,
    projectId: plan.projectId,
    projectName: data.projects.find((p) => p.id === plan.projectId)?.name ?? '',
    jiraKey: plan.jiraKey,
    title: plan.title,
    label: plan.jiraKey ?? plan.title ?? (single ? `!${single.gitlabIid}` : 'One MR'),
    scope: plan.mergeRequestId === null ? 'ticket' : 'merge_request',
    mergeRequestId: plan.mergeRequestId,
    lead: { memberId: plan.leadId, name: name(plan.leadId) },
    mode: plan.mode,
    everyPartnerReviews: plan.everyPartnerReviews,
    people,
    removed: plan.removed.map((r) => ({ name: name(r.memberId), at: r.at })),
    status: plan.status,
    startedAt: plan.startedAt,
    endedAt: plan.endedAt,
    assignedAs: rule?.mode ?? 'anyone',
    proposedNext: next ? { memberId: next.memberId, name: next.name } : null,
    openMrs: plan.status === 'active' ? data.open.filter((mr) => planOf(mr, data.plans, data.open)?.id === plan.id).length : 0,
    myRole: plan.leadId === viewer.id ? 'lead' : mine === null ? null : plan.mode === 'pool' ? 'pool' : 'partner',
    myAnswer: mine?.answer ?? null,
    canEdit: plan.status === 'active' && mayChange(plan, viewer),
  };
}

/**
 * R6: the plans a member leads and those they are asked to spar on or spar on. Pool membership
 * is not listed: pool members hear from Balto only when they are picked (UC-22 step 4).
 */
export function plansOf(data: PlanData, viewer: Member): PlanView[] {
  return data.plans
    .filter((p) => p.leadId === viewer.id || (p.mode === 'sparring' && p.people.some((person) => person.memberId === viewer.id && person.declinedAt === null)))
    .sort((a, b) => compareText(a.status, b.status) || compareText(b.startedAt, a.startedAt) || compareText(a.id, b.id))
    .map((p) => planView(p, data, viewer));
}

export async function findPlan(deps: Deps, viewer: Member, id: string): Promise<Plan> {
  const plan = await deps.store.get<ReviewPlanDoc>(C.reviewPlans, id);
  if (!plan || plan.teamId !== viewer.teamId) throw NOT_FOUND;
  return plan;
}

/** R8: the MRs of a plan. The open ones are those the plan applies to now; the others carry its key or were attached. */
export async function mergeRequestsOfPlan(deps: Deps, plan: Plan, data: PlanData): Promise<{ open: Stored<MergeRequestDoc>[]; closed: Stored<MergeRequestDoc>[] }> {
  const open = plan.status === 'active' ? data.open.filter((mr) => planOf(mr, data.plans, data.open)?.id === plan.id) : [];
  const found = new Map<string, Stored<MergeRequestDoc>>();
  if (plan.mergeRequestId !== null) {
    const one = await deps.store.get<MergeRequestDoc>(C.mergeRequests, plan.mergeRequestId);
    if (one && one.teamId === plan.teamId) found.set(one.id, one);
  } else {
    const [byKey, attached] = await Promise.all([
      plan.jiraKey === null ? [] : deps.store.query<MergeRequestDoc>(C.mergeRequests, [['teamId', '==', plan.teamId], ['projectId', '==', plan.projectId], ['jiraKey', '==', plan.jiraKey]]),
      deps.store.query<MergeRequestDoc>(C.mergeRequests, [['teamId', '==', plan.teamId], ['reviewPlanId', '==', plan.id]]),
    ]);
    for (const mr of [...byKey, ...attached]) found.set(mr.id, mr);
  }
  const closed = [...found.values()].filter((mr) => !mr.open && mr.state !== null).sort((a, b) => compareText(b.mergedAt ?? b.gitlabUpdatedAt, a.mergedAt ?? a.gitlabUpdatedAt));
  return { open, closed };
}

/** What the MR card says about the plan, and whether to ask the lead for a sparring partner (UC-05 A9, UC-22 A8). */
export function planOnCard(mr: Stored<MergeRequestDoc>, data: PlanData, viewerId: string | null): { applied: AppliedPlan | null; suggestSparring: boolean } {
  const applied = appliedPlan(mr, data.plans, data.open, data.members, localDateOfInstant(data.now.toISOString()));
  if (applied !== null || !mr.open || viewerId === null || mr.accountable?.memberId !== viewerId) return { applied, suggestSparring: false };
  // Under Anyone with no plan: a larger MR, or the third open MR of the same ticket.
  const hint = (data.agreements[0]?.values ?? DEFAULT_AGREEMENT).sparringHintLines;
  const ofTicket = mr.jiraKey === null ? 0 : data.open.filter((other) => other.projectId === mr.projectId && other.jiraKey === mr.jiraKey).length;
  return { applied, suggestSparring: (mr.changedLines ?? 0) > hint || ofTicket >= 3 };
}

// ----------------------------------------------------------------------------------- writes

async function projectFor(deps: Deps, actor: Member, projectId: string): Promise<Stored<ProjectDoc>> {
  const project = await deps.store.get<ProjectDoc>(C.projects, projectId);
  if (!project || project.teamId !== actor.teamId || project.archivedAt !== null) throw new Refused(400, 'unknown_project', 'This project does not belong to your team.', { field: 'projectId' });
  return project;
}

/**
 * The people of a plan, checked: UC-22 step 3 (a pool needs two), E4 (not the lead, not the
 * accountable human), UC-25 E3 (allocated to the project). People who stay keep their answer.
 */
function checkedPeople(
  input: PlanChange,
  context: { project: Stored<ProjectDoc>; leadId: string; accountableId: string | null; members: Member[]; before: PlanPerson[]; beforeMode: ReviewMode | null; now: string },
): PlanPerson[] {
  const refuse = (code: string, message: string) => new Refused(400, code, message, { field: 'people' });
  const ids = input.people.map((p) => p.memberId);
  if (new Set(ids).size !== ids.length) throw refuse('person_twice', 'A person can be named once.');
  if (ids.length > MAX_PEOPLE) throw refuse('too_many_people', `A plan names at most ${MAX_PEOPLE} people.`);
  if (input.mode === 'anyone' && ids.length > 0) throw refuse('anyone_names_nobody', 'Anyone names nobody: each MR goes to the next developer.');
  if (input.mode === 'sparring' && ids.length === 0) throw refuse('partner_missing', 'Name at least one sparring partner.');
  if (input.mode === 'pool' && ids.length < 2) throw refuse('pool_too_small', 'A pool needs at least two people.');
  if (input.everyPartnerReviews && input.mode !== 'sparring') throw new Refused(400, 'sparring_only', 'Only sparring partners can all review each MR.', { field: 'everyPartnerReviews' });
  return input.people.map((p): PlanPerson => {
    if (p.memberId === context.leadId || p.memberId === context.accountableId) throw refuse('lead_cannot_review', 'The lead cannot review their own ticket.');
    const member = context.members.find((m) => m.id === p.memberId && m.status === 'active');
    if (!member) throw refuse('unknown_member', 'One of the people is not a member of this team.');
    if (!member.projectIds.includes(context.project.id)) throw refuse('not_in_project', `${fullName(member)} is not allocated to ${context.project.name}.`);
    const standInFor = p.standInFor ?? null;
    const standInUntil = p.standInUntil ?? null;
    if ((standInFor === null) !== (standInUntil === null)) throw refuse('stand_in_incomplete', 'A stand-in needs the partner they cover and the last day.');
    if (standInFor !== null && (input.mode !== 'sparring' || standInFor === p.memberId || !ids.includes(standInFor))) throw refuse('stand_in_for_unknown', 'A stand-in covers a sparring partner of this plan.');
    if (standInUntil !== null && !LOCAL_DATE.test(standInUntil)) throw refuse('stand_in_until_invalid', 'Give the last day of the stand-in as a date.');
    const kept = context.beforeMode === input.mode ? context.before.find((b) => b.memberId === p.memberId) : undefined;
    return { memberId: p.memberId, askedAt: kept?.askedAt ?? context.now, acceptedAt: kept?.acceptedAt ?? null, declinedAt: kept?.declinedAt ?? null, standInFor, standInUntil };
  });
}

/**
 * UC-22 main flow, A3, A5. The member who makes the plan is its lead. When the ticket already
 * has a plan, that plan is returned and nothing changes (E2).
 */
export async function createPlan(deps: Deps, lead: Member, input: PlanInput): Promise<{ created: boolean; id: string }> {
  const project = await projectFor(deps, lead, input.projectId);
  if (!lead.projectIds.includes(project.id)) throw new Refused(403, 'not_in_project', `You are not allocated to ${project.name}.`);
  const members = await teamMembers(deps, lead.teamId);

  let jiraKey: string | null = null;
  let title: string | null = null;
  let accountableId: string | null = null;
  const mergeRequestId = input.mergeRequestId ?? null;
  if (mergeRequestId !== null) {
    // A3: a plan for one MR only, made by the person accountable for it.
    const mr = await deps.store.get<MergeRequestDoc>(C.mergeRequests, mergeRequestId);
    if (!mr || mr.teamId !== lead.teamId || mr.projectId !== project.id || !mr.open) throw new Refused(400, 'unknown_merge_request', 'There is no such open MR in this project.', { field: 'mergeRequestId' });
    if (mr.accountable?.memberId !== lead.id) throw new Refused(403, 'lead_only', 'Only the author of an MR can plan its review.');
    accountableId = lead.id;
  } else {
    jiraKey = input.jiraKey?.trim().toUpperCase() || null;
    title = jiraKey === null ? input.title?.trim() || null : null;
    if (jiraKey !== null && !JIRA_KEY.test(jiraKey)) throw new Refused(400, 'jira_key_invalid', 'Enter the Jira key as in Jira, for example PAY-123.', { field: 'jiraKey' });
    if (jiraKey === null && title === null) throw new Refused(400, 'ticket_missing', 'Enter the Jira key of the ticket, or a title for work without one.', { field: 'jiraKey' });
  }

  const keyId = planKeyId({ projectId: project.id, jiraKey, mergeRequestId });
  const existing = keyId === null ? null : await deps.store.get<{ planId: string }>(C.reviewPlanKeys, keyId);
  if (existing) return { created: false, id: existing.planId };

  // E5: with nobody else in the project there is nobody to name, and the next developer does not exist either.
  if (!members.some((m) => m.status === 'active' && m.id !== lead.id && m.projectIds.includes(project.id))) {
    throw new Refused(409, 'nobody_else_in_project', `Nobody else is allocated to ${project.name}. No plan can be made.`);
  }
  const now = deps.now().toISOString();
  const people = checkedPeople(input, { project, leadId: lead.id, accountableId, members, before: [], beforeMode: null, now });
  const id = randomId();
  const plan: ReviewPlanDoc = {
    teamId: lead.teamId,
    projectId: project.id,
    jiraKey,
    title,
    mergeRequestId,
    leadId: lead.id,
    mode: input.mode,
    everyPartnerReviews: input.everyPartnerReviews ?? false,
    people,
    removed: [],
    status: 'active',
    startedAt: now,
    endedAt: null,
    endedBy: null,
  };
  try {
    await deps.store.transaction(async (tx) => {
      if (keyId !== null) tx.create(C.reviewPlanKeys, keyId, { teamId: lead.teamId, planId: id });
      tx.create(C.reviewPlans, id, plan);
      auditInTx(tx, deps, { teamId: lead.teamId, target: `plan:${id}`, action: 'plan_created', cause: `member:${lead.id}`, detail: { mode: plan.mode, people: people.map((p) => p.memberId) } });
    });
  } catch (error) {
    if (!(error instanceof AlreadyExists) || keyId === null) throw error;
    // Two members planned the same ticket in the same moment: the first plan stands.
    const first = await deps.store.get<{ planId: string }>(C.reviewPlanKeys, keyId);
    if (!first) throw error;
    return { created: false, id: first.planId };
  }
  await touchTeam(deps, lead.teamId);
  return { created: true, id };
}

function requireChange(plan: Plan, actor: Member, members: Member[]): void {
  if (plan.status !== 'active') throw new Refused(409, 'plan_ended', 'This plan has ended. It stays as history.');
  if (mayChange(plan, actor)) return;
  const lead = members.find((m) => m.id === plan.leadId)?.firstName ?? 'Its lead';
  throw new Refused(403, 'lead_only', `${lead} leads this plan. Only ${lead} or an admin can change it.`);
}

/** UC-22 A6: the lead changes the mode or the people. It applies to MRs not yet under review. */
export async function changePlan(deps: Deps, actor: Member, id: string, input: PlanChange): Promise<void> {
  const plan = await findPlan(deps, actor, id);
  const members = await teamMembers(deps, actor.teamId);
  requireChange(plan, actor, members);
  const project = await projectFor(deps, actor, plan.projectId);
  // A plan for one MR was made by the person accountable for it (E4).
  const accountableId = plan.mergeRequestId === null ? null : plan.leadId;
  const people = checkedPeople(input, { project, leadId: plan.leadId, accountableId, members, before: plan.people, beforeMode: plan.mode, now: deps.now().toISOString() });
  await deps.store.transaction(async (tx) => {
    tx.update(C.reviewPlans, id, { mode: input.mode, everyPartnerReviews: input.everyPartnerReviews ?? false, people });
    auditInTx(tx, deps, { teamId: plan.teamId, target: `plan:${id}`, action: 'plan_changed', cause: `member:${actor.id}`, detail: { mode: input.mode, people: people.map((p) => p.memberId) } });
  });
  await touchTeam(deps, plan.teamId);
}

/** UC-22 step 4 and A6: a sparring partner accepts or declines; declining after accepting is stepping down. */
export async function answerPlan(deps: Deps, partner: Member, id: string, accept: boolean): Promise<void> {
  const plan = await findPlan(deps, partner, id);
  if (plan.status !== 'active') throw new Refused(409, 'plan_ended', 'This plan has ended. It stays as history.');
  if (plan.mode !== 'sparring' || !plan.people.some((p) => p.memberId === partner.id)) throw new Refused(409, 'not_asked', 'You were not asked to be a sparring partner on this plan.');
  const now = deps.now().toISOString();
  await deps.store.transaction(async (tx) => {
    const fresh = await tx.get<ReviewPlanDoc>(C.reviewPlans, id);
    if (!fresh) throw NOT_FOUND;
    const people = fresh.people.map((p) => (p.memberId === partner.id ? { ...p, acceptedAt: accept ? (p.acceptedAt ?? now) : null, declinedAt: accept ? null : now } : p));
    tx.update(C.reviewPlans, id, { people });
    auditInTx(tx, deps, { teamId: plan.teamId, target: `plan:${id}`, action: accept ? 'partner_accepted' : 'partner_declined', cause: `member:${partner.id}` });
  });
  await touchTeam(deps, plan.teamId);
}

/** UC-22 step 6: the lead ends the plan. It stays as history, and the ticket can be planned again. */
export async function endPlan(deps: Deps, actor: Member, id: string): Promise<void> {
  const plan = await findPlan(deps, actor, id);
  requireChange(plan, actor, await teamMembers(deps, actor.teamId));
  const keyId = planKeyId(plan);
  await deps.store.transaction(async (tx) => {
    tx.update(C.reviewPlans, id, { status: 'ended', endedAt: deps.now().toISOString(), endedBy: actor.id });
    if (keyId !== null) tx.delete(C.reviewPlanKeys, keyId);
    auditInTx(tx, deps, { teamId: plan.teamId, target: `plan:${id}`, action: 'plan_ended', cause: `member:${actor.id}` });
  });
  await touchTeam(deps, plan.teamId);
}

/** UC-22 step 5: the lead attaches one of their MRs to the ticket's plan, or takes it out again with null. */
export async function attachMergeRequest(deps: Deps, actor: Member, mergeRequestId: string, planId: string | null): Promise<void> {
  const mr = await deps.store.get<MergeRequestDoc>(C.mergeRequests, mergeRequestId);
  if (!mr || mr.teamId !== actor.teamId || mr.state === null) throw NOT_FOUND;
  const members = await teamMembers(deps, actor.teamId);
  const current = mr.reviewPlanId ? await deps.store.get<ReviewPlanDoc>(C.reviewPlans, mr.reviewPlanId) : null;
  if (planId === null) {
    if (current && current.status === 'active') requireChange(current, actor, members);
  } else {
    const plan = await findPlan(deps, actor, planId);
    requireChange(plan, actor, members);
    if (plan.mergeRequestId !== null || plan.projectId !== mr.projectId) throw new Refused(409, 'plan_of_another_project', 'An MR can be attached to a ticket plan of its own project.');
    if (mr.accountable?.memberId !== plan.leadId) throw new Refused(409, 'not_the_leads_mr', 'Only an MR of the plan\'s lead can be attached.');
  }
  await deps.store.transaction(async (tx) => {
    tx.update(C.mergeRequests, mergeRequestId, { reviewPlanId: planId });
    auditInTx(tx, deps, { teamId: mr.teamId, target: `mr:${mergeRequestId}`, action: planId === null ? 'plan_detached' : 'plan_attached', cause: `member:${actor.id}`, detail: { planId: planId ?? mr.reviewPlanId ?? null } });
  });
  await touchTeam(deps, mr.teamId);
}

/**
 * UC-22 E3: a member who is no longer allocated to a project is taken out of its plans. With no
 * partner left, or fewer than two people in a pool, MRs are assigned as in Anyone until the lead
 * repairs the plan. Returns how many plans changed.
 */
export async function leavePlansOutsideProjects(deps: Deps, member: Pick<Member, 'id' | 'teamId'>, projectIds: string[], cause: string): Promise<number> {
  const plans = await deps.store.query<ReviewPlanDoc>(C.reviewPlans, [['teamId', '==', member.teamId]]);
  const affected = plans.filter((p) => p.status === 'active' && !projectIds.includes(p.projectId) && p.people.some((person) => person.memberId === member.id));
  const now = deps.now().toISOString();
  for (const plan of affected) {
    await deps.store.transaction(async (tx) => {
      const fresh = await tx.get<ReviewPlanDoc>(C.reviewPlans, plan.id);
      if (!fresh) return;
      const people = fresh.people.filter((p) => p.memberId !== member.id).map((p) => (p.standInFor === member.id ? { ...p, standInFor: null, standInUntil: null } : p));
      tx.update(C.reviewPlans, plan.id, { people, removed: [...fresh.removed, { memberId: member.id, at: now }] });
      auditInTx(tx, deps, { teamId: plan.teamId, target: `plan:${plan.id}`, action: 'person_removed_from_plan', cause, detail: { memberId: member.id } });
    });
  }
  return affected.length;
}

// --------------------------------------------------------------- general sparring partner

export type GeneralPartnerView = {
  partner: { memberId: string; name: string; answer: 'asked' | 'accepted' | 'declined' | 'unavailable'; askedAt: string; ticketCount: number; offUntil: string | null } | null;
  onlyWithSparring: boolean;
  /** Whom the member can name: everyone who shares a project with them. Never the member. */
  candidates: { memberId: string; name: string }[];
  /** Members who asked the viewer to be their general sparring partner and wait for the answer. */
  requests: { memberId: string; name: string; askedAt: string }[];
};

const sharesProject = (a: Pick<MemberDoc, 'projectIds'>, b: Pick<MemberDoc, 'projectIds'>): boolean => a.projectIds.some((id) => b.projectIds.includes(id));

/** S4, and the requests of R6 (UC-22 A11). */
export function generalPartnerView(data: PlanData, viewer: Member): GeneralPartnerView {
  const general = viewer.generalPartner ?? null;
  const partner = general ? data.members.find((m) => m.id === general.memberId) : undefined;
  const usable = partner !== undefined && partner.status === 'active' && sharesProject(partner, viewer);
  const offUntil = partner && usable ? reviewAvailability(partner, data.calendar, data.now).offUntil : null;
  return {
    partner: general
      ? {
          memberId: general.memberId,
          name: partner ? fullName(partner) : 'A former member',
          // E3: the partner left the team or shares no project with the member any more.
          answer: !usable ? 'unavailable' : general.declinedAt !== null ? 'declined' : general.acceptedAt !== null ? 'accepted' : 'asked',
          askedAt: general.askedAt,
          ticketCount: ticketCounts(data.plans).get(general.memberId) ?? 0,
          offUntil: offUntil === FAR_FUTURE ? null : offUntil,
        }
      : null,
    onlyWithSparring: general?.onlyWithSparring ?? false,
    candidates: data.members.filter((m) => m.status === 'active' && m.id !== viewer.id && sharesProject(m, viewer)).map((m) => ({ memberId: m.id, name: fullName(m) })),
    requests: data.members
      .filter((m) => m.status === 'active' && m.generalPartner?.memberId === viewer.id && m.generalPartner.acceptedAt === null && m.generalPartner.declinedAt === null)
      .map((m) => ({ memberId: m.id, name: fullName(m), askedAt: m.generalPartner?.askedAt ?? '' })),
  };
}

/** UC-22 A11: name, change or remove the general sparring partner, and narrow what it is used for. */
export async function setGeneralPartner(deps: Deps, member: Member, input: { memberId: string | null; onlyWithSparring?: boolean }): Promise<void> {
  const before = member.generalPartner ?? null;
  let next: GeneralPartner | null = null;
  if (input.memberId !== null) {
    if (input.memberId === member.id) throw new Refused(400, 'lead_cannot_review', 'You cannot be your own sparring partner.', { field: 'memberId' });
    const partner = await deps.store.get<MemberDoc>(C.members, input.memberId);
    if (!partner || partner.teamId !== member.teamId || partner.status !== 'active') throw new Refused(400, 'unknown_member', 'This person is not a member of your team.', { field: 'memberId' });
    if (!sharesProject(partner, member)) throw new Refused(400, 'not_in_project', `${fullName(partner)} is not allocated to any of your projects.`, { field: 'memberId' });
    const same = before?.memberId === input.memberId ? before : null;
    next = {
      memberId: input.memberId,
      askedAt: same?.askedAt ?? deps.now().toISOString(),
      acceptedAt: same?.acceptedAt ?? null,
      declinedAt: same?.declinedAt ?? null,
      onlyWithSparring: input.onlyWithSparring ?? same?.onlyWithSparring ?? false,
    };
  }
  await deps.store.transaction(async (tx) => {
    tx.update(C.members, member.id, { generalPartner: next });
    auditInTx(tx, deps, { teamId: member.teamId, target: `member:${member.id}`, action: 'general_partner_set', cause: `member:${member.id}`, detail: { memberId: next?.memberId ?? null } });
  });
  await touchTeam(deps, member.teamId);
}

/** UC-22 A11: the partner accepts once, or declines. */
export async function answerGeneralPartner(deps: Deps, partner: Member, askedBy: string, accept: boolean): Promise<void> {
  const now = deps.now().toISOString();
  await deps.store.transaction(async (tx) => {
    const asker = await tx.get<MemberDoc>(C.members, askedBy);
    const general = asker?.generalPartner ?? null;
    if (!asker || asker.teamId !== partner.teamId || general?.memberId !== partner.id) throw new Refused(409, 'not_asked', 'This person did not ask you to be their general sparring partner.');
    tx.update(C.members, askedBy, { generalPartner: { ...general, acceptedAt: accept ? (general.acceptedAt ?? now) : null, declinedAt: accept ? null : now } });
    auditInTx(tx, deps, { teamId: partner.teamId, target: `member:${askedBy}`, action: accept ? 'general_partner_accepted' : 'general_partner_declined', cause: `member:${partner.id}` });
  });
  await touchTeam(deps, partner.teamId);
}

export { peopleInForce };

// ------------------------------------------------------------------- the panel on GitLab's page

export type PanelPlan = { label: string | null; mode: ReviewMode; general: boolean; people: string[] };
export type PanelPlanChoice = {
  scope: 'ticket' | 'merge_request';
  jiraKey: string | null;
  projectPath: string;
  prefilled: { mode: ReviewMode; people: string[] };
  candidates: { username: string; name: string; proposed: boolean; atLimit: boolean; off: { from: string; until: string } | null }[];
};

/** The people a plan names for an MR today: those of the plan in force, or the general sparring partner. */
function peopleOfApplied(mr: Stored<MergeRequestDoc>, applied: AppliedPlan, data: PlanData): Member[] {
  const plan = data.plans.find((p) => p.id === applied.planId);
  const ids = plan ? peopleInForce(plan, data.members, localDateOfInstant(data.now.toISOString())).map((p) => p.memberId) : applied.partners;
  return ids.flatMap((id) => data.members.filter((m) => m.id === id && m.status === 'active'));
}

/** UC-25 step 1: the review plan as the panel's one line. */
export function panelPlan(mr: Stored<MergeRequestDoc>, applied: AppliedPlan | null, data: PlanData): PanelPlan | null {
  if (!applied) return null;
  const label = applied.general ? null : (applied.label ?? `!${mr.gitlabIid}`);
  return { label, mode: applied.mode, general: applied.general, people: peopleOfApplied(mr, applied, data).map((m) => m.firstName) };
}

/**
 * UC-25 steps 2 and 3, A1, E4, E6: the choice of who reviews, offered to the person accountable
 * for the MR and to nobody else. A ticket without a plan gets a plan of the ticket; a ticket with
 * one, and an MR without a Jira key, get a plan for this MR only.
 */
export function panelPlanChoice(mr: Stored<MergeRequestDoc>, applied: AppliedPlan | null, data: PlanData, viewer: Member): PanelPlanChoice | null {
  const project = data.projects.find((p) => p.id === mr.projectId);
  if (!mr.open || !project || mr.accountable?.memberId !== viewer.id) return null;
  const nameable = (m: Member | undefined): m is Member & { gitlabUsername: string } => m !== undefined && m.status === 'active' && m.projectIds.includes(mr.projectId) && Boolean(m.gitlabUsername);
  const chosen = applied !== null && !applied.general;
  const general = viewer.generalPartner ?? null;
  const partner = general && general.declinedAt === null ? data.members.find((m) => m.id === general.memberId) : undefined;
  const prefilled = chosen
    ? { mode: applied.mode, people: peopleOfApplied(mr, applied, data).filter(nameable).map((m) => m.gitlabUsername) }
    : nameable(partner)
      ? { mode: 'sparring' as const, people: [partner.gitlabUsername] }
      : { mode: 'anyone' as const, people: [] };
  const candidates = partnerCandidates(data, viewer.id, mr.projectId).flatMap((c) => {
    const member = data.members.find((m) => m.id === c.memberId);
    return nameable(member) ? [{ username: member.gitlabUsername, name: c.name, proposed: c.proposed, atLimit: c.atLimit, off: c.off }] : [];
  });
  return { scope: chosen || mr.jiraKey === null ? 'merge_request' : 'ticket', jiraKey: mr.jiraKey, projectPath: project.gitlabPath, prefilled, candidates };
}
