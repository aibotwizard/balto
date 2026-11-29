// The rule that names the reviewer (C4 section 3, UC-05). Pure: it is given the MR, the review
// plan and the candidates with their calendar and load, and reads nothing else. It is not a
// recommender and nothing in it is random (decision D15): the same input gives the same person.

import type { Instant } from '../clock';
import type { Person } from '../timeline';

export type MemberId = string;

/** How the reviewer of an MR was chosen. Stored on the assignment and shown on the MR card. */
export type ReviewerRoute = 'chosen_by_author' | 'sparring_partner' | 'pool' | 'anyone' | 'stand_in';

export type ReviewMode = 'sparring' | 'pool' | 'anyone';
export type PlanMember = { member: MemberId; accepted: boolean };
/** The lead's choice of who reviews (UC-22), as far as this rule needs it. */
export type ReviewPlan = { mode: ReviewMode; everyPartnerReviews: boolean; members: PlanMember[] };

/** A member allocated to the MR's project, with their calendar and load at the moment of the pick. */
export type Candidate = {
  member: MemberId;
  gitlabUsernameKnown: boolean;
  /** Said so with a "wrong person" hand-off in this project. */
  flaggedCannotApprove: boolean;
  atCapacity: boolean;
  openReviews: number;
  openReviewsOnThisTicket: number;
  /** Reviews assigned in the member's current working day. Assigned, not finished. */
  assignedToday: number;
  assignedLastFiveWorkingDays: number;
  lastAssignedAt: Instant | null;
  /** From the working clock. Infinity when no time off is planned. */
  workingMinutesBeforeNextTimeOff: number;
  /** Set while on time off or a non-working day: when they are back. */
  offUntil: Instant | null;
  /** Inside their working hours at this moment (UC-05 A4). */
  workingNow: boolean;
};

/** What the rule needs of the MR. An `MrSnapshot` fits. */
export type AssignableMr = {
  accountableHuman: Person | null;
  /** The individual reviewers GitLab already shows. */
  reviewers: { person: Person }[];
  /** Members excluded from this MR: by a "wrong person" hand-off, or as its first reviewers when a second is picked. */
  excluded?: MemberId[];
};

/** The values of the working agreement the rule reads. */
export type AssignmentRules = { responseTargetMinutes: number; openReviewLimit: number };

export type Ineligible = 'username_unknown' | 'cannot_approve' | 'author' | 'excluded' | 'off' | 'time_off_soon' | 'at_capacity' | 'open_review_limit';

/** The load the pick was made on, so the MR card can explain it: "Ben: 0 reviews today, 3 this week". */
export type PickExplanation = { member: MemberId; assignedToday: number; assignedLastFiveWorkingDays: number };

export type Choice = { reviewers: MemberId[]; route: ReviewerRoute; picks: PickExplanation[] };

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Someone never assigned comes first, then whoever was assigned longest ago. */
function compareLastAssigned(a: Candidate, b: Candidate): number {
  if (a.lastAssignedAt === b.lastAssignedAt) return 0;
  if (a.lastAssignedAt === null) return -1;
  if (b.lastAssignedAt === null) return 1;
  return Date.parse(a.lastAssignedAt) - Date.parse(b.lastAssignedAt);
}

/** Conditions that hold whatever the moment: the person could never review this MR as it stands. */
function barred(candidate: Candidate, mr: AssignableMr): Ineligible | null {
  if (!candidate.gitlabUsernameKnown) return 'username_unknown';
  if (candidate.flaggedCannotApprove) return 'cannot_approve';
  if (mr.accountableHuman?.memberId === candidate.member) return 'author';
  if (mr.excluded?.includes(candidate.member)) return 'excluded';
  return null;
}

/** Why a candidate cannot be the next developer, or null when they can (UC-05 step 3). */
export function ineligibleBecause(candidate: Candidate, mr: AssignableMr, rules: AssignmentRules): Ineligible | null {
  const never = barred(candidate, mr);
  if (never) return never;
  if (candidate.offUntil !== null) return 'off';
  if (candidate.workingMinutesBeforeNextTimeOff < rules.responseTargetMinutes) return 'time_off_soon';
  if (candidate.atCapacity) return 'at_capacity';
  if (candidate.openReviews >= rules.openReviewLimit) return 'open_review_limit';
  return null;
}

/**
 * The next developer: the eligible candidate with the fewest reviews assigned today, then in the
 * last five working days, then someone working right now (UC-05 A4), then the one assigned
 * longest ago, then the lowest member ID.
 */
export function nextDeveloper(candidates: Candidate[], mr: AssignableMr, rules: AssignmentRules): Candidate | null {
  const eligible = candidates.filter((c) => ineligibleBecause(c, mr, rules) === null);
  eligible.sort(
    (a, b) =>
      a.assignedToday - b.assignedToday ||
      a.assignedLastFiveWorkingDays - b.assignedLastFiveWorkingDays ||
      Number(b.workingNow) - Number(a.workingNow) ||
      compareLastAssigned(a, b) ||
      compareText(a.member, b.member),
  );
  return eligible[0] ?? null;
}

const explain = (c: Candidate): PickExplanation => ({ member: c.member, assignedToday: c.assignedToday, assignedLastFiveWorkingDays: c.assignedLastFiveWorkingDays });

function chosen(route: ReviewerRoute, people: Candidate[]): Choice {
  return { reviewers: people.map((c) => c.member), route, picks: people.map(explain) };
}

/**
 * Checks the six conditions of the C4 table in order. The first that matches decides.
 * Null: nobody is eligible, and the MR stays in "Needs reviewer" (UC-05 E1).
 */
export function chooseReviewers(mr: AssignableMr, plan: ReviewPlan | null, candidates: Candidate[], agreement: AssignmentRules, now: Instant): Choice | null {
  // 1. The author already set an individual reviewer in GitLab.
  if (mr.reviewers.length > 0) {
    const members = mr.reviewers.flatMap((r) => (r.person.memberId === null ? [] : [r.person.memberId]));
    const known = new Map(candidates.map((c) => [c.member, c]));
    return { reviewers: members, route: 'chosen_by_author', picks: members.flatMap((m) => (known.has(m) ? [explain(known.get(m) as Candidate)] : [])) };
  }

  if (plan?.mode === 'sparring') {
    // Available: working, or back within the response target. At capacity and the limit of open
    // reviews do not apply to a sparring partner (UC-05 A8).
    const accepted = new Set(plan.members.filter((m) => m.accepted).map((m) => m.member));
    const backBy = Date.parse(now) + agreement.responseTargetMinutes * 60_000;
    const available = candidates
      .filter((c) => accepted.has(c.member) && barred(c, mr) === null && (c.offUntil === null || Date.parse(c.offUntil) <= backBy))
      .sort((a, b) => a.openReviewsOnThisTicket - b.openReviewsOnThisTicket || compareLastAssigned(a, b) || compareText(a.member, b.member));
    // 2. Every partner reviews.
    if (plan.everyPartnerReviews && available.length > 0) return chosen('sparring_partner', [...available].sort((a, b) => compareText(a.member, b.member)));
    // 3. One partner: the fewest open reviews on this ticket, then the one assigned longest ago.
    const partner = available[0];
    if (partner) return chosen('sparring_partner', [partner]);
  }

  if (plan?.mode === 'pool') {
    // 4. The next developer among the pool.
    const inPool = new Set(plan.members.map((m) => m.member));
    const next = nextDeveloper(candidates.filter((c) => inPool.has(c.member)), mr, agreement);
    if (next) return chosen('pool', [next]);
  }

  // 5. Sparring or Pool found nobody: a stand-in. 6. Anyone, or no plan.
  const next = nextDeveloper(candidates, mr, agreement);
  if (!next) return null;
  return chosen(plan?.mode === 'sparring' || plan?.mode === 'pool' ? 'stand_in' : 'anyone', [next]);
}

/**
 * UC-05 E1: who is back first, among those who could review this MR once they are back.
 * Null when nobody is away: then nothing says when someone becomes free.
 */
export function backFirst(candidates: Candidate[], mr: AssignableMr): { member: MemberId; at: Instant } | null {
  const away = candidates
    .filter((c) => barred(c, mr) === null && c.offUntil !== null && !Number.isNaN(Date.parse(c.offUntil)))
    .sort((a, b) => Date.parse(a.offUntil as Instant) - Date.parse(b.offUntil as Instant) || compareText(a.member, b.member));
  const first = away[0];
  return first ? { member: first.member, at: first.offUntil as Instant } : null;
}
