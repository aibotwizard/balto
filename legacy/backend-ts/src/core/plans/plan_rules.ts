// Which review plan applies to an MR, and what it asks of the reviewer rule (UC-22, UC-05 step 1).
// Pure: it is given the plans, the MRs and the members, and reads nothing else.
import type { ReviewMode, ReviewPlan as RulePlan } from '../assignment';
import type { MemberDoc, MergeRequestDoc, ReviewPlanDoc } from '../model';
import type { Stored } from '../ports';

/** A Jira key as GitLab's own Jira integration reads it: upper case only. */
export const JIRA_KEY = /^[A-Z][A-Z0-9_]+-[1-9][0-9]*$/;
/** How far "stacked on an MR of the ticket" is followed. */
const STACK_DEPTH = 5;

type Plan = Stored<ReviewPlanDoc>;
type Mr = Pick<Stored<MergeRequestDoc>, 'id' | 'projectId' | 'jiraKey' | 'accountable' | 'reviewPlanId' | 'sourceBranch' | 'targetBranch'>;
type Member = Pick<Stored<MemberDoc>, 'id' | 'status' | 'projectIds' | 'generalPartner'>;

/** The document that keeps "one active plan per ticket" and "one plan per MR" true (C4, section 5). */
export function planKeyId(plan: Pick<ReviewPlanDoc, 'projectId' | 'jiraKey' | 'mergeRequestId'>): string | null {
  if (plan.mergeRequestId !== null) return `mr:${plan.mergeRequestId}`;
  return plan.jiraKey === null ? null : `${plan.projectId}:${plan.jiraKey}`;
}

/**
 * UC-22 step 5: the ticket's plan an MR belongs to. It was attached by the lead, or carries the
 * Jira key, or is stacked on an open MR of the ticket.
 */
export function ticketPlanOf(mr: Mr, plans: Plan[], open: Mr[], depth = 0): Plan | null {
  const inProject = plans.filter((p) => p.status === 'active' && p.mergeRequestId === null && p.projectId === mr.projectId);
  const attached = inProject.find((p) => p.id === (mr.reviewPlanId ?? null));
  if (attached) return attached;
  const byKey = mr.jiraKey === null ? undefined : inProject.find((p) => p.jiraKey === mr.jiraKey);
  if (byKey) return byKey;
  if (depth >= STACK_DEPTH || !mr.targetBranch) return null;
  const below = open.find((other) => other.id !== mr.id && other.projectId === mr.projectId && other.sourceBranch === mr.targetBranch);
  return below ? ticketPlanOf(below, plans, open, depth + 1) : null;
}

/** UC-05 step 1: the plan for this MR, otherwise the plan of its ticket. */
export function planOf(mr: Mr, plans: Plan[], open: Mr[]): Plan | null {
  return plans.find((p) => p.status === 'active' && p.mergeRequestId === mr.id) ?? ticketPlanOf(mr, plans, open);
}

const isAccepted = (person: { acceptedAt: string | null; declinedAt: string | null }): boolean => person.acceptedAt !== null && person.declinedAt === null;

/** The people of a plan who can review in its project today: still allocated, and a stand-in only during their period. */
export function peopleInForce(plan: ReviewPlanDoc, members: Member[], today: string): ReviewPlanDoc['people'] {
  const allocated = new Set(members.filter((m) => m.status === 'active' && m.projectIds.includes(plan.projectId)).map((m) => m.id));
  return plan.people.filter((p) => allocated.has(p.memberId) && !(p.standInUntil && p.standInUntil < today));
}

/**
 * What the plan asks of `chooseReviewers`. Null when the plan cannot be followed yet and MRs are
 * assigned as in Anyone: no partner has accepted (UC-22 A2), or fewer than two people are left
 * in the pool (E3).
 */
export function ruleOf(plan: ReviewPlanDoc, members: Member[], today: string): RulePlan | null {
  if (plan.mode === 'anyone') return { mode: 'anyone', everyPartnerReviews: false, members: [] };
  const people = peopleInForce(plan, members, today);
  if (plan.mode === 'pool') {
    return people.length < 2 ? null : { mode: 'pool', everyPartnerReviews: false, members: people.map((p) => ({ member: p.memberId, accepted: true })) };
  }
  if (!people.some(isAccepted)) return null;
  return { mode: 'sparring', everyPartnerReviews: plan.everyPartnerReviews, members: people.map((p) => ({ member: p.memberId, accepted: isAccepted(p) })) };
}

/** The plan that decides who reviews an MR, as the assignment and the MR card need it. */
export type AppliedPlan = {
  /** Null for a general sparring partner: that is no plan of its own. */
  planId: string | null;
  general: boolean;
  /** The Jira key, or the title of work without one. Null for a plan of one MR and for a general partner. */
  label: string | null;
  leadId: string;
  mode: ReviewMode;
  rule: RulePlan | null;
  /** The accepted sparring partners, for "Standing in for Ana". */
  partners: string[];
};

/**
 * UC-05 step 1: the plan for this MR, otherwise the plan of its ticket, otherwise the lead's
 * general sparring partner (UC-22 A11). Null with none of these: the mode is Anyone.
 */
export function appliedPlan(mr: Mr, plans: Plan[], open: Mr[], members: Member[], today: string): AppliedPlan | null {
  const plan = planOf(mr, plans, open);
  if (plan) {
    const rule = ruleOf(plan, members, today);
    const partners = rule?.mode === 'sparring' ? rule.members.filter((m) => m.accepted).map((m) => m.member) : [];
    return { planId: plan.id, general: false, label: plan.jiraKey ?? plan.title, leadId: plan.leadId, mode: plan.mode, rule, partners };
  }
  const lead = members.find((m) => m.id === mr.accountable?.memberId);
  const general = lead?.generalPartner ?? null;
  if (!lead || !general || !isAccepted(general) || general.onlyWithSparring) return null;
  // A partner who is not allocated to the MR's project cannot review there (UC-22 E3).
  const partner = members.find((m) => m.id === general.memberId);
  if (!partner || partner.status !== 'active' || !partner.projectIds.includes(mr.projectId)) return null;
  const rule: RulePlan = { mode: 'sparring', everyPartnerReviews: false, members: [{ member: partner.id, accepted: true }] };
  return { planId: null, general: true, label: null, leadId: lead.id, mode: 'sparring', rule, partners: [partner.id] };
}

/** UC-22 E1: on how many tickets each member is an accepted sparring partner right now. */
export function ticketCounts(plans: ReviewPlanDoc[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const plan of plans) {
    if (plan.status !== 'active' || plan.mode !== 'sparring' || plan.mergeRequestId !== null) continue;
    for (const person of plan.people) if (isAccepted(person)) counts.set(person.memberId, (counts.get(person.memberId) ?? 0) + 1);
  }
  return counts;
}
