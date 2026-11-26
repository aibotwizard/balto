// Rebuilds one MR's state, holder and timeline from its stored events (UC-04 steps 4 and 5).
// Run by the onObservation function, and by the intake itself where no trigger runs.
// It derives everything again from the events, so running it twice changes nothing.
import { hoursLookup, loadCalendar } from '../core/calendar/calendar';
import { scheduleReminders } from '../core/escalation/schedule';
import { planOf } from '../core/plans/plan_rules';
import { publishedAgreements } from '../core/roster/agreement';
import { C, type AssignedReviewer, type MemberDoc, type MergeRequestDoc, type RawEventDoc, type ReviewPlanDoc, type ReviewerAssignmentDoc, type TokenExclusionDoc } from '../core/model';
import { AlreadyExists, type Deps, type Stored } from '../core/ports';
import { assignmentDocs, lastAssigned } from '../core/roster/review_load';
import { buildTimeline, type MrObservation, type TimelineEvent } from '../core/timeline';
import { handUsername } from './hand_user';

const LARGER_MR_LINES = 200; // an approval without comments is a health signal on MRs at least this large
/** UC-05: an MR that is ready may stay without a named reviewer this long before Balto names one. */
export const GRACE_MINUTES = 5;

/**
 * UC-05 A1, E2: a reviewer set in GitLab is an assignment like any other, recorded as the
 * author's choice. A person Balto named and who is then set in GitLab too is not recorded twice.
 * History imports are left out: their reviews were assigned long before Balto counted any.
 */
async function recordChosenInGitLab(
  deps: Deps,
  mr: Stored<MergeRequestDoc>,
  members: Stored<MemberDoc>[],
  latest: MrObservation,
): Promise<AssignedReviewer[]> {
  const assigned = [...(mr.assigned ?? [])];
  if (latest.trigger === 'history_import') return assigned;
  const now = deps.now().toISOString();
  // GitLab times the request for review: that is when the review was assigned.
  const requested = latest.activity.filter((a) => a.kind === 'review_requested' && a.at <= now).map((a) => a.at).sort().pop();
  for (const reviewer of latest.reviewers) {
    if (reviewer.user.isBot) continue;
    const member = members.find((m) => m.status === 'active' && m.gitlabUsername?.toLowerCase() === reviewer.user.username.toLowerCase());
    if (!member || assigned.some((a) => a.memberId === member.id)) continue;
    const assignedAt = requested ?? now;
    const docs = assignmentDocs(
      { teamId: mr.teamId, projectId: mr.projectId, mergeRequestId: mr.id, memberId: member.id, route: 'chosen_by_author', cause: 'author_chose', assignedAt, assignedToday: null, assignedLastFiveWorkingDays: null },
      now,
    );
    try {
      await deps.store.create(C.reviewerAssignments, docs.id, docs.assignment);
      await deps.store.create(C.audit, docs.auditId, docs.audit);
      await deps.store.update(C.members, member.id, { lastReviewAssignedAt: lastAssigned(member, assignedAt) });
      assigned.push({ memberId: member.id, route: 'chosen_by_author', assignedToday: null, assignedLastFiveWorkingDays: null });
    } catch (error) {
      if (!(error instanceof AlreadyExists)) throw error;
      // Assigned before, and this document did not know it yet: keep the route it was assigned by.
      const existing = await deps.store.get<ReviewerAssignmentDoc>(C.reviewerAssignments, docs.id);
      assigned.push({ memberId: member.id, route: existing?.route ?? 'chosen_by_author', assignedToday: null, assignedLastFiveWorkingDays: null });
    }
  }
  return assigned;
}

/** UC-25 step 5: a review plan of the MR or of its ticket applies. A general sparring partner is no choice made for this work. */
async function hasChosenPlan(deps: Deps, mr: Stored<MergeRequestDoc>): Promise<boolean> {
  const plans = await deps.store.query<ReviewPlanDoc>(C.reviewPlans, [['teamId', '==', mr.teamId]]);
  if (!plans.some((p) => p.status === 'active' && p.projectId === mr.projectId)) return false;
  const open = await deps.store.query<MergeRequestDoc>(C.mergeRequests, [['teamId', '==', mr.teamId], ['open', '==', true]]);
  return planOf(mr, plans, open) !== null;
}

export async function processMergeRequest(deps: Deps, mergeRequestId: string): Promise<void> {
  const mr = await deps.store.get<MergeRequestDoc>(C.mergeRequests, mergeRequestId);
  if (!mr) return;
  const [stored, members, exclusions] = await Promise.all([
    deps.store.query<RawEventDoc>(C.rawEvents, [['mergeRequestId', '==', mergeRequestId]]),
    deps.store.query<MemberDoc>(C.members, [['teamId', '==', mr.teamId]]),
    deps.store.query<TokenExclusionDoc>(C.tokenExclusions, [['teamId', '==', mr.teamId]]),
  ]);
  // Working days, time off and holidays from the calendar (UC-12, decision D16).
  const calendar = await loadCalendar(deps, mr.teamId, members);

  const hours = hoursLookup(calendar);

  const events: TimelineEvent[] = [];
  const excludedEventIds: string[] = [];
  const excluded = (event: RawEventDoc) => exclusions.some((x) => x.apiTokenId === event.apiTokenId && event.receivedAt >= x.excludedFrom);
  // UC-26 A3: once an extension has read the MR, its readings take precedence over hand entries.
  const readFromGitLab = stored.some((e) => e.teamId === mr.teamId && (e.source === 'extension' || e.source === 'api_client') && !excluded(e));
  const byHand = stored.filter((e) => e.teamId === mr.teamId && e.source === 'by_hand').sort((a, b) => (a.receivedAt < b.receivedAt ? -1 : a.receivedAt > b.receivedAt ? 1 : 0));
  for (const event of stored) {
    if (event.teamId !== mr.teamId) continue;
    if (excluded(event) || (readFromGitLab && event.source === 'by_hand')) excludedEventIds.push(event.id);
    if (event.source === 'balto_action') events.push({ id: event.id, kind: 'action', at: event.receivedAt, actor: event.reportedBy, action: event.action });
    else events.push({ id: event.id, kind: 'observation', receivedAt: event.receivedAt, reportedBy: event.reportedBy, observation: event.observation });
  }

  const result = buildTimeline({
    events,
    // A member without a known GitLab username is still recognised in their own hand entries (UC-26).
    members: members.filter((m) => m.status === 'active').map((m) => ({ id: m.id, gitlabUsername: m.gitlabUsername ?? handUsername(m.id), name: `${m.firstName} ${m.lastName}` })),
    hours,
    now: deps.now().toISOString(),
    excludedEventIds,
  });
  const latest = result.latest;
  if (!latest) {
    // Every observation was set aside: nothing is known about this MR any more.
    await deps.store.update(C.mergeRequests, mergeRequestId, { state: null, holder: null, timeline: [], open: false, reviewers: [], assignDueAt: null, noReviewer: null });
    await scheduleReminders(deps, { ...mr, state: null, holder: null, timeline: [], open: false }, { hours, agreements: [] });
    return;
  }

  const at = (kind: string) => latest.activity.filter((a) => a.kind === kind).map((a) => a.at).sort();
  const firstApproval = at('approved')[0] ?? null;
  const readyAt = result.intervals.find((i) => i.state !== 'draft')?.startedAt ?? null;
  // An approval in the same moment as the request leaves no waiting interval, so fall back to the request.
  const reviewStart = result.intervals.find((i) => i.state === 'waiting_for_review')?.startedAt ?? at('review_requested')[0] ?? null;
  const othersCommented = latest.activity.some(
    (a) => ['commented', 'review_submitted', 'changes_requested'].includes(a.kind) && a.actor.username !== latest.author.username && !a.actor.isBot,
  );

  // UC-05: an open MR that needs a reviewer is due for one when the grace period is over. A try
  // that found nobody keeps its own time for the next try, for as long as this wait lasts.
  const current = result.intervals[result.intervals.length - 1];
  const waitsSince = latest.state === 'opened' && result.state === 'needs_reviewer' && current ? current.startedAt : null;
  const triedAlready = waitsSince !== null && mr.noReviewer?.since === waitsSince;

  // UC-07 A2: the latest snooze of each member. Private, and nothing on the timeline.
  const snoozeUntil = new Map<string, string>();
  for (const event of stored) {
    if (event.teamId !== mr.teamId || event.source !== 'balto_action' || event.action.type !== 'snooze') continue;
    const before = snoozeUntil.get(event.action.member);
    if (before === undefined || before < event.action.until) snoozeUntil.set(event.action.member, event.action.until);
  }
  const snoozes = [...snoozeUntil].map(([memberId, until]) => ({ memberId, until }));
  // UC-08: the author's nudges and the urgent mark, as stored.
  const actions = stored.filter((e) => e.teamId === mr.teamId && e.source === 'balto_action').sort((a, b) => (a.receivedAt < b.receivedAt ? -1 : 1));
  const nudges = actions.flatMap((e) => (e.source === 'balto_action' && e.action.type === 'nudge' ? [{ by: e.reportedBy, at: e.receivedAt }] : []));
  const marked = actions.find((e) => e.source === 'balto_action' && e.action.type === 'mark_urgent');
  const urgent = marked && marked.source === 'balto_action' && marked.action.type === 'mark_urgent' ? { by: marked.reportedBy, reason: marked.action.reason ?? null, at: marked.receivedAt } : null;

  const patch: Partial<MergeRequestDoc> = {
    title: latest.title,
    webUrl: latest.webUrl,
    open: latest.state === 'opened',
    state: result.state,
    holder: result.holder,
    round: result.round,
    timeline: result.intervals,
    accountable: result.accountableHuman,
    authorName: result.accountableHuman?.name ?? latest.author.name,
    agentAuthored: result.agentAuthored,
    authorOutsideTeam: result.authorOutsideTeam,
    needsOwner: latest.state === 'opened' && result.accountableHuman === null,
    draft: latest.draft,
    pipeline: latest.pipeline,
    changedLines: latest.changedLines,
    jiraKey: latest.jiraKeys[0] ?? null,
    sourceBranch: latest.sourceBranch,
    targetBranch: latest.targetBranch,
    aiFindings: latest.aiFindings ? { open: latest.aiFindings.open, answered: latest.aiFindings.answered } : null,
    firstResponseMinutes: result.firstResponseMinutes,
    timeInReviewMinutes: result.timeInReviewMinutes,
    health: {
      approvedWithoutComments: firstApproval !== null && !othersCommented && (latest.changedLines ?? 0) >= LARGER_MR_LINES,
      approvedWithinAMinute: firstApproval !== null && reviewStart !== null && Date.parse(firstApproval) - Date.parse(reviewStart) < 60_000,
    },
    readyAt,
    mergedAt: at('merged')[0] ?? (latest.state === 'merged' ? latest.gitlabUpdatedAt : null),
    gitlabUpdatedAt: latest.gitlabUpdatedAt,
    enteredBy: readFromGitLab ? null : (byHand[0]?.reportedBy ?? null),
    reviewers: result.namedReviewers,
    gitlabReviewers: latest.reviewers.filter((r) => !r.user.isBot).map((r) => r.user.username),
    reviewStarted: result.reviewStarted,
    commitments: result.commitments,
    handOffs: result.handOffs,
    snoozes,
    answeredBy: result.answeredBy,
    nudges,
    urgent,
    // UC-09 A1, A2: the latest push or comment, as GitLab timed it.
    lastActivityAt: latest.activity.filter((a) => a.kind === 'pushed' || a.kind === 'commented').map((a) => a.at).sort().pop() ?? null,
    firstSeenAt: mr.firstSeenAt ?? stored.map((e) => e.receivedAt).sort()[0] ?? deps.now().toISOString(),
    assignDueAt: waitsSince === null ? null : triedAlready ? (mr.assignDueAt ?? null) : new Date(Date.parse(waitsSince) + GRACE_MINUTES * 60_000).toISOString(),
    noReviewer: triedAlready ? (mr.noReviewer ?? null) : null,
    assigned: await recordChosenInGitLab(deps, mr, members, latest),
  };
  // UC-25 step 5: the lead has chosen who reviews, so there is nothing to wait for. Read only when a wait begins.
  if (waitsSince !== null && !triedAlready && (await hasChosenPlan(deps, { ...mr, ...patch }))) patch.assignDueAt = waitsSince;
  await deps.store.update(C.mergeRequests, mergeRequestId, patch);
  // UC-09: the reminders follow the state: scheduled for the new holder, cancelled for the old one.
  await scheduleReminders(deps, { ...mr, ...patch }, { hours, agreements: await publishedAgreements(deps, mr.teamId) });
}
