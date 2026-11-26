// Turns stored documents into what the API returns. Nothing here decides anything:
// the state, the holder and the working minutes were worked out by the core.
import { answersFor, canHandBack, canMarkUrgent, nextActionOf, nudgeOfThisWait, nudgeRefusal, reassignRefusal, unreachedHolder } from '../core/actions/author';
import { commitmentOf, standingCommitment } from '../core/actions/respond';
import { responseMinutesLeft, responseTargetOf, takeRefusal } from '../core/actions/take';
import { createWorkingClock, type WorkingHoursLookup } from '../core/clock';
import type { MemberDoc, MergeRequestDoc, ProjectDoc, TeamDoc } from '../core/model';
import type { AppliedPlan } from '../core/plans/plan_rules';
import type { Stored } from '../core/ports';
import type { PublishedAgreement } from '../core/roster/agreement_rules';
import type { Holder } from '../core/timeline';
import { isFreshEnough } from '../freshness/freshness';
import { stepsAllowed } from '../intake/by_hand';
import type { Schemas } from './validate';

/** `hours` comes from the calendar: every clock counts the holder's own working hours. */
export type ViewContext = {
  now: Date;
  members: Stored<MemberDoc>[];
  projects: Stored<ProjectDoc>[];
  hours: WorkingHoursLookup;
  agreements: PublishedAgreement[];
  viewerId?: string;
  /** What decides the viewer's own actions (UC-06): their projects, and whether they are on time off or a non-working day. */
  viewer?: { projectIds: string[]; off: boolean; reviewWindows: boolean };
  /** UC-06 E3: the MRs a member asked to have looked at again in the last two minutes. */
  checking?: Set<string>;
};

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/**
 * UC-05 step 5 and notes: why the named reviewer has this MR, in one sentence. The numbers are
 * the reviews assigned when the pick was made, never how fast anyone reviews.
 */
function reviewerReason(mr: MergeRequestDoc, ctx: ViewContext): string | null {
  if (!mr.open) return null;
  const named = (mr.reviewers ?? []).filter((p) => p.memberId !== null);
  // With every partner reviewing, a partner reads their own reason.
  const reviewer = named.find((p) => p.memberId === ctx.viewerId) ?? named[0];
  const how = reviewer ? (mr.assigned ?? []).find((a) => a.memberId === reviewer.memberId) : undefined;
  if (!reviewer || !how) return null;
  const you = reviewer.memberId === ctx.viewerId;
  const first = (id: string | null | undefined): string | null => ctx.members.find((m) => m.id === id)?.firstName ?? null;
  const name = first(reviewer.memberId) ?? reviewer.name;
  const load = `${count(how.assignedToday ?? 0, 'review', 'reviews')} today, ${how.assignedLastFiveWorkingDays ?? 0} this week`;
  if (how.cause === 'taken') return you ? 'You took it.' : `${name} took it.`;
  if (how.cause === 'reassigned') return `${first(how.from) ?? 'The author'} reassigned it to ${you ? 'you' : name}.`;
  if (how.cause === 'handed_off') return `${first(how.from) ?? 'The earlier reviewer'} handed it off to ${you ? 'you' : name}.`;
  if (how.route === 'chosen_by_author') return you ? 'You were set as reviewer in GitLab.' : `${name} was set as reviewer in GitLab.`;
  if (how.route === 'anyone') return you ? 'You are next.' : `${name}: ${load}`;
  const via = how.via;
  if (!via) return null;
  if (how.route === 'sparring_partner') {
    const whose = via.leadId === ctx.viewerId ? 'your' : `${first(via.leadId) ?? 'the lead'}'s`;
    const role = via.general ? 'general sparring partner' : via.label ? `sparring partner on ${via.label}` : 'sparring partner for this MR';
    return `${you ? 'You are' : `${name} is`} ${whose} ${role}.`;
  }
  if (how.route === 'pool') return `${you ? 'You are' : `${name} is`} in the pool for ${via.label ?? 'this MR'}.`;
  // A stand-in: the next developer covers this MR, and the plan keeps its people (UC-05 A7, A11).
  const covers = first(via.standInFor);
  const why = covers ? `standing in for ${covers}` : 'standing in: nobody in the pool was free';
  return you ? `You are ${why}${covers ? ' on this MR' : ''}. You are next: ${load}.` : `${name} is ${why}. ${name}: ${load}`;
}

/** UC-05 E1: who is back first and when, while nobody is eligible. */
function nobodyEligible(mr: MergeRequestDoc, ctx: ViewContext): Schemas['MrSummary']['nobodyEligible'] {
  if (!mr.open || mr.state !== 'needs_reviewer' || mr.noReviewer?.reason !== 'nobody_eligible') return null;
  const back = ctx.members.find((m) => m.id === mr.noReviewer?.backFirst);
  return { backFirstName: back?.firstName ?? null, backAt: back ? mr.noReviewer.backAt : null };
}

function holderView(holder: Holder | null): Schemas['HolderView'] {
  if (!holder || holder.kind === 'none') return { kind: 'none', names: [], memberIds: [] };
  if (holder.kind === 'author') return { kind: 'author', names: [holder.person.name], memberIds: holder.person.memberId ? [holder.person.memberId] : [] };
  if (holder.kind === 'reviewers') {
    return { kind: 'reviewers', names: holder.people.map((p) => p.name), memberIds: holder.people.flatMap((p) => (p.memberId ? [p.memberId] : [])) };
  }
  return { kind: holder.kind, names: [], memberIds: [] };
}

export function holderLabel(holder: Holder): string {
  if (holder.kind === 'author') return holder.person.name;
  if (holder.kind === 'reviewers') return holder.people.map((p) => p.name).join(', ');
  if (holder.kind === 'automation') return 'Pipeline';
  if (holder.kind === 'nobody') return 'Nobody';
  return '';
}

/** How long the current holder has held the MR, in their working minutes, up to now. */
function heldMinutes(mr: MergeRequestDoc, ctx: ViewContext): number | null {
  const current = mr.timeline[mr.timeline.length - 1];
  if (!current || current.endedAt !== null || !mr.holder) return null;
  const holderId = mr.holder.kind === 'author' ? mr.holder.person.memberId : mr.holder.kind === 'reviewers' ? (mr.holder.people[0]?.memberId ?? null) : null;
  if (mr.holder.kind !== 'author' && mr.holder.kind !== 'reviewers') return null;
  const clock = createWorkingClock(ctx.hours);
  return Math.floor(clock.workingMinutesBetween(holderId ?? 'outside', current.startedAt, ctx.now.toISOString()));
}

/**
 * The actions the viewer may take on the MR. The app shows these and decides nothing: the steps of
 * an MR entered by hand (UC-26), and the review queue's own actions (UC-06).
 */
function allowedActions(mr: Stored<MergeRequestDoc>, ctx: ViewContext, stale: boolean): string[] {
  const actions = stepsAllowed({ enteredBy: mr.enteredBy ?? null, open: mr.open, draft: mr.draft, state: mr.state }).map((step) => `step:${step}`);
  if (!mr.open || !ctx.viewerId) return actions;
  const holds = mr.state === 'waiting_for_review' && mr.holder?.kind === 'reviewers' && mr.holder.people.some((p) => p.memberId === ctx.viewerId);
  // UC-06 steps 3 and E3: the review happens in GitLab; "I reviewed it" asks for a fresh look.
  if (holds) {
    actions.push('review_in_gitlab');
    // UC-07: one commitment per round; "Can't review"; and a snooze for a member with review windows.
    if (commitmentOf(mr, ctx.viewerId) === null) actions.push('commit');
    actions.push('cant_review');
    if (ctx.viewer?.reviewWindows && snoozedUntil(mr, ctx) === null) actions.push('snooze');
  }
  // A fresh look is asked of the extensions. An MR entered by hand is read by none: its steps are recorded on the card (UC-26).
  if (holds && !mr.enteredBy) actions.push('i_reviewed_it');
  if (stale && !mr.enteredBy) actions.push('check_now'); // UC-04 E3
  if (ctx.viewer && takeRefusal(mr, { id: ctx.viewerId, ...ctx.viewer }, ctx) === null) actions.push('take'); // UC-06 A4, A5
  // UC-08, UC-10: the author's own actions.
  if (answersFor(mr, ctx.viewerId)) {
    if (nudgeRefusal(mr, ctx.viewerId, ctx) === null) actions.push('nudge');
    if (reassignRefusal(mr, ctx.viewerId, ctx) === null) actions.push('reassign');
    if (canMarkUrgent(mr, ctx.viewerId)) actions.push('mark_urgent');
    if (canHandBack(mr, ctx.viewerId)) actions.push('hand_back');
  }
  return actions;
}

/** UC-07 A2: until when the viewer hid this MR from their own queue. Nobody else is told. */
function snoozedUntil(mr: MergeRequestDoc, ctx: ViewContext): string | null {
  const holds = mr.open && mr.state === 'waiting_for_review' && mr.holder?.kind === 'reviewers' && mr.holder.people.some((p) => p.memberId === ctx.viewerId);
  const own = holds ? (mr.snoozes ?? []).find((s) => s.memberId === ctx.viewerId) : undefined;
  return own && own.until > ctx.now.toISOString() ? own.until : null;
}

export function mrSummary(mr: Stored<MergeRequestDoc>, ctx: ViewContext): Schemas['MrSummary'] {
  const stale = mr.open && !isFreshEnough(mr.lastSeenAt, ctx.now);
  const first = (id: string | null, name: string): string => ctx.members.find((m) => m.id === id)?.firstName ?? name;
  const promise = standingCommitment(mr);
  const seenBy = ctx.members.find((m) => m.id === mr.lastSeenBy);
  const enteredBy = mr.enteredBy ? ctx.members.find((m) => m.id === mr.enteredBy) : undefined;
  return {
    id: mr.id,
    projectId: mr.projectId,
    projectName: ctx.projects.find((p) => p.id === mr.projectId)?.name ?? '',
    reference: `!${mr.gitlabIid}`,
    title: mr.title,
    webUrl: mr.webUrl,
    state: mr.state ?? 'draft',
    holder: holderView(mr.holder),
    heldWorkingMinutes: heldMinutes(mr, ctx),
    // UC-03 step 4: the version in force when the review was requested, not today's.
    responseTargetMinutes: responseTargetOf(mr, ctx.agreements),
    responseMinutesLeft: responseMinutesLeft(mr, ctx, ctx.viewerId),
    reviewStartedBy: mr.open && mr.state === 'waiting_for_review' ? (mr.reviewStarted ?? []).map((p) => first(p.memberId, p.name)) : [],
    authorName: mr.authorName,
    agentAuthored: mr.agentAuthored,
    draft: mr.draft,
    pipeline: mr.pipeline,
    changedLines: mr.changedLines,
    jiraKey: mr.jiraKey,
    // UC-07 A1: the author sees the commitment. A promise, not a speed.
    commitment: promise ? { by: first(promise.memberId, 'The reviewer'), promisedFor: promise.promisedFor, mine: promise.memberId === ctx.viewerId } : null,
    snoozedUntil: snoozedUntil(mr, ctx),
    handOffs: (mr.handOffs ?? []).length,
    // UC-08, UC-10: for the author, whose move it is and the one thing that moves it.
    mine: answersFor(mr, ctx.viewerId),
    nextAction: nextActionOf(mr, ctx.viewerId, ctx),
    nudgedAt: nudgeOfThisWait(mr)?.at ?? null,
    // UC-09 E2: a reminder waits for a fresh look. UC-09 E1: for the author, the reviewer no channel reached.
    reminderHeld: stale && Boolean(mr.reminderHeldSince),
    couldNotReach: answersFor(mr, ctx.viewerId) && unreachedHolder(mr) !== null ? first(unreachedHolder(mr), 'The reviewer') : null,
    urgent: mr.open && mr.urgent ? { reason: mr.urgent.reason } : null,
    answeredBy: mr.open && mr.state === 'with_author' ? (mr.answeredBy ?? []).map((p) => first(p.memberId, p.name)) : [],
    gitlabUpdatedAt: mr.gitlabUpdatedAt,
    lastSeenAt: mr.lastSeenAt,
    checking: mr.open && !mr.enteredBy && (ctx.checking?.has(mr.id) ?? false),
    lastSeenBy: seenBy ? `${seenBy.firstName} ${seenBy.lastName}` : null,
    stale,
    enteredByHand: enteredBy ? `${enteredBy.firstName} ${enteredBy.lastName}` : null,
    reviewerReason: reviewerReason(mr, ctx),
    nobodyEligible: nobodyEligible(mr, ctx),
    allowedActions: allowedActions(mr, ctx, stale),
  };
}

/** What the MR card says about the review plan (UC-22). Worked out by the review plans component. */
export type CardPlan = { applied: AppliedPlan | null; suggestSparring: boolean };

export function mrDetail(mr: Stored<MergeRequestDoc>, ctx: ViewContext, plan: CardPlan): Schemas['MergeRequest'] {
  return {
    summary: mrSummary(mr, ctx),
    reviewPlan: plan.applied ? { id: plan.applied.planId, label: plan.applied.label, mode: plan.applied.mode, general: plan.applied.general, assignedAs: plan.applied.rule?.mode ?? 'anyone' } : null,
    suggestSparring: plan.suggestSparring,
    round: mr.round,
    needsOwner: mr.needsOwner,
    authorOutsideTeam: mr.authorOutsideTeam,
    aiFindings: mr.aiFindings, // counts only, never the findings
    timeline: mr.timeline.map((i) => ({
      state: i.state,
      holderLabel: holderLabel(i.holder),
      startedAt: i.startedAt,
      endedAt: i.endedAt,
      workingMinutes: i.workingMinutes,
      round: i.round,
    })),
  };
}

export function teamView(
  team: Stored<TeamDoc>,
  invite: { expiresAt: string; defaultProjectIds: string[] | null } | null,
  members: Stored<MemberDoc>[],
  forAdmin: boolean,
): Schemas['Team'] {
  const proposer = team.addressProposal ? members.find((m) => m.id === team.addressProposal?.proposedBy) : undefined;
  const view: Schemas['Team'] = {
    id: team.id,
    name: team.name,
    allowedEmailDomains: team.allowedEmailDomains,
    gitlabUrl: team.gitlabUrl,
    jiraUrl: team.jiraUrl,
    aiReviewerUsername: team.aiReviewerUsername,
    whoMayAddProjects: team.whoMayAddProjects,
    addressProposal: team.addressProposal
      ? { kind: team.addressProposal.kind, address: team.addressProposal.address, proposedBy: proposer ? `${proposer.firstName} ${proposer.lastName}` : 'A member' }
      : null,
    inviteLink: invite,
  };
  if (forAdmin && team.allowedEmailDomains.length > 0) {
    // UC-18 A4: who no longer matches after a domain was removed. They keep their access.
    view.domainMismatches = members
      .filter((m) => m.status === 'active' && !team.allowedEmailDomains.includes(m.email.slice(m.email.lastIndexOf('@') + 1)))
      .map((m) => `${m.firstName} ${m.lastName}`);
  }
  return view;
}
