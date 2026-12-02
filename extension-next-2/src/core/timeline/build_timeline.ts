// Replays an MR's events into its timeline (C4 section 2, UC-04). Pure: the current time is an
// argument, the working hours are data, and nothing is read from a database or a network.

import { createWorkingClock, DEFAULT_PATTERN } from '../clock';
import type { Instant, WorkingHours } from '../clock';
import { deriveState } from './derive_state';
import { accountableHuman, applyMutation, namedReviewers, newModel, toSnapshot, userKey } from './snapshot';
import type { Context, Env, Model, Mutation } from './snapshot';
import type {
  GitLabUserRef,
  Holder,
  MrObservation,
  MrState,
  Person,
  ReplayInput,
  ReplayResult,
  TimelineEvent,
  TimelineInterval,
} from './types';

type ObservationEvent = Extract<TimelineEvent, { kind: 'observation' }>;
type ActionEvent = Extract<TimelineEvent, { kind: 'action' }>;

type Step = { at: number; rank: number; key: string; seq: number; mutation: Mutation };
type Activity = { at: number; kind: MrObservation['activity'][number]['kind']; actor: GitLabUserRef };

/** Someone who is not a member of the team has no calendar in Balto: Monday to Friday, 09:00–17:00 Bern time. */
const OUTSIDE_TEAM_HOURS: WorkingHours = {
  pattern: DEFAULT_PATTERN,
  timeOff: [],
  teamHolidays: [],
  reviewWindows: [],
};

// Steps at the same time are applied in this order, so the result does not depend on which
// observation brought them.
const RANK = { context: 0, reviewers: 1, status: 2, activity: 3, approval: 4, reviewer_state: 5, action: 6 } as const;

const iso = (ms: number): Instant => new Date(ms).toISOString();

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function holderKey(holder: Holder): string {
  const person = (p: Person) => p.memberId ?? `@${userKey(p.gitlabUsername)}`;
  switch (holder.kind) {
    case 'author':
      return `author:${person(holder.person)}`;
    case 'reviewers':
      return `reviewers:${holder.people.map(person).join(',')}`;
    default:
      return holder.kind;
  }
}

/** Valid activity entries, oldest first. An entry without a readable time is "no time from GitLab". */
function activityOf(observation: MrObservation): Activity[] {
  const list: Activity[] = [];
  for (const entry of observation.activity) {
    const at = Date.parse(entry.at);
    if (!Number.isNaN(at)) list.push({ at, kind: entry.kind, actor: entry.actor });
  }
  return list.sort(
    (a, b) => a.at - b.at || compareText(a.kind, b.kind) || compareText(userKey(a.actor.username), userKey(b.actor.username)),
  );
}

function contextOf(observation: MrObservation, previousTotal: number | null): Context {
  const given = observation.approvedBy.length;
  const left = observation.approvalsStillRequired;
  let approvalsTotal: number | null;
  if (left === null) approvalsTotal = null;
  else if (left > 0) approvalsTotal = given + left;
  // Nothing is left: the rule asks for at most what is given. Keep what an earlier observation showed.
  else if (previousTotal !== null && previousTotal <= Math.max(1, given)) approvalsTotal = previousTotal;
  // At least one approval: a project that requires none still gets its review.
  else approvalsTotal = Math.max(1, given);
  return {
    author: observation.author,
    assignees: observation.assignees,
    pipeline: observation.pipeline,
    hasConflicts: observation.hasConflicts,
    aiFindingsOpen: observation.aiFindings?.open ?? 0,
    hasEvidenceBlock: observation.hasEvidenceBlock,
    approvalsTotal,
  };
}

/**
 * The observations that count, in the order they arrived. An observation whose GitLab update
 * time is older than one that arrived before it is kept in storage but changes nothing (UC-04 E2).
 */
function appliedObservations(events: ObservationEvent[]): { event: ObservationEvent; receivedAt: number; updatedAt: number }[] {
  const timed = events
    .map((event) => ({
      event,
      receivedAt: Date.parse(event.receivedAt),
      updatedAt: Date.parse(event.observation.gitlabUpdatedAt),
    }))
    .filter((o) => !Number.isNaN(o.receivedAt))
    .sort((a, b) => a.receivedAt - b.receivedAt || a.updatedAt - b.updatedAt || compareText(a.event.id, b.event.id));
  const applied: typeof timed = [];
  let newest = Number.NEGATIVE_INFINITY;
  for (const o of timed) {
    const updatedAt = Number.isNaN(o.updatedAt) ? newest : o.updatedAt;
    if (updatedAt < newest) continue;
    newest = updatedAt;
    applied.push(o);
  }
  return applied;
}

export function buildTimeline(input: ReplayInput): ReplayResult {
  const excluded = new Set(input.excludedEventIds ?? []);
  const seenIds = new Set<string>();
  const observationEvents: ObservationEvent[] = [];
  const actionEvents: ActionEvent[] = [];
  for (const event of input.events) {
    if (excluded.has(event.id) || seenIds.has(event.id)) continue;
    seenIds.add(event.id);
    if (event.kind === 'observation') observationEvents.push(event);
    else actionEvents.push(event);
  }

  const observations = appliedObservations(observationEvents);
  const first = observations[0];
  if (!first) {
    // Nothing has been observed: there is no MR to place on a timeline yet.
    return {
      state: 'draft',
      holder: { kind: 'none' },
      round: 1,
      intervals: [],
      accountableHuman: null,
      agentAuthored: false,
      authorOutsideTeam: false,
      namedReviewers: [],
      reviewStarted: [],
      answeredBy: [],
      commitments: [],
      handOffs: [],
      latest: null,
      firstResponseMinutes: null,
      timeInReviewMinutes: 0,
    };
  }

  // Who is who: GitLab usernames to members, and the names GitLab showed.
  const memberByUsername = new Map<string, string>();
  const usernameByMember = new Map<string, string>();
  const nameByMember = new Map<string, string>();
  for (const member of input.members) {
    if (member.name) nameByMember.set(member.id, member.name);
    if (member.gitlabUsername === null) continue;
    memberByUsername.set(userKey(member.gitlabUsername), member.id);
    usernameByMember.set(member.id, member.gitlabUsername);
  }
  const directory = new Map<string, GitLabUserRef>();
  const remember = (user: GitLabUserRef) => directory.set(userKey(user.username), user);
  for (const { event } of observations) {
    const o = event.observation;
    remember(o.author);
    o.assignees.forEach(remember);
    o.approvedBy.forEach(remember);
    o.reviewers.forEach((r) => remember(r.user));
    o.activity.forEach((a) => remember(a.actor));
  }
  const env: Env = {
    lane: input.lane ?? 'standard',
    aiChecksEnabled: input.aiChecksEnabled ?? false,
    resolve: (user) => ({
      memberId: memberByUsername.get(userKey(user.username)) ?? null,
      gitlabUsername: user.username,
      name: user.name,
    }),
    memberPerson: (memberId) => {
      const username = usernameByMember.get(memberId) ?? '';
      const known = directory.get(userKey(username));
      // A reviewer Balto named may never have appeared on this MR in GitLab: then the team's own name for them is used.
      return { memberId, gitlabUsername: known?.username ?? username, name: known?.name ?? nameByMember.get(memberId) ?? '' };
    },
  };

  // What the MR was before its first known step.
  const everything = observations.flatMap((o) => activityOf(o.event.observation)).sort((a, b) => a.at - b.at);
  const firstDraftStep = everything.find((a) => a.kind === 'marked_ready' || a.kind === 'marked_draft');
  const firstStatusStep = everything.find((a) => a.kind === 'merged' || a.kind === 'closed' || a.kind === 'reopened');
  const initialDraft = firstDraftStep ? firstDraftStep.kind === 'marked_ready' : first.event.observation.draft;
  const initialStatus = firstStatusStep?.kind === 'reopened' ? 'closed' : 'opened';
  const initialContext = contextOf(first.event.observation, null);
  const base = (): Model => newModel(initialContext, initialStatus, initialDraft);

  const steps: Step[] = [];
  const stepKeys = new Set<string>();
  const addStep = (at: number, mutation: Mutation, key: string): void => {
    const rank = RANK[mutation.type === 'draft' ? 'status' : mutation.type];
    const id = `${at}|${rank}|${mutation.type}|${key}`;
    if (stepKeys.has(id)) return;
    stepKeys.add(id);
    steps.push({ at, rank, key, seq: steps.length, mutation });
  };
  const sorted = (): Step[] =>
    [...steps].sort((a, b) => a.at - b.at || a.rank - b.rank || compareText(a.key, b.key) || a.seq - b.seq);
  const fold = (): Model => {
    const model = base();
    for (const step of sorted()) applyMutation(model, env, step.at, step.mutation);
    return model;
  };

  for (const action of [...actionEvents].sort((a, b) => compareText(a.at, b.at) || compareText(a.id, b.id))) {
    const at = Date.parse(action.at);
    if (!Number.isNaN(at)) addStep(at, { type: 'action', action: action.action }, action.id);
  }

  const knownActivity = new Set<string>();
  const pushes: number[] = [];
  let previousTotal: number | null = null;
  let start = first.receivedAt;

  for (const [index, { event, receivedAt }] of observations.entries()) {
    const observation = event.observation;

    // 1. What GitLab timed: every activity entry becomes a step at GitLab's own time.
    const activity = activityOf(observation);
    const fresh: Activity[] = [];
    for (const entry of activity) {
      const key = `${entry.kind}|${userKey(entry.actor.username)}`;
      if (knownActivity.has(`${entry.at}|${key}`)) continue;
      knownActivity.add(`${entry.at}|${key}`);
      fresh.push(entry);
      if (entry.kind === 'pushed') pushes.push(entry.at);
      // At the same time an approval is applied before the comments that came with it (UC-10 A2).
      addStep(entry.at, { type: 'activity', kind: entry.kind, actor: entry.actor }, `${entry.kind === 'approved' ? 0 : 1}|${key}`);
    }
    // Two approvals by one person with no removal between them: a push took the first away (UC-10 E1).
    const lastApproval = new Map<string, number>();
    for (const entry of activity) {
      const who = userKey(entry.actor.username);
      if (entry.kind === 'approval_removed') lastApproval.delete(who);
      if (entry.kind !== 'approved') continue;
      const earlier = lastApproval.get(who);
      if (earlier !== undefined) {
        const push = activity.filter((a) => a.kind === 'pushed' && a.at > earlier && a.at < entry.at).pop();
        if (push) addStep(push.at, { type: 'approval', user: entry.actor, value: false }, who);
      }
      lastApproval.set(who, entry.at);
    }

    // 2. What GitLab does not time: it holds from the first sight of the MR, and a later change
    //    is placed at the time the observation was received.
    const context = contextOf(observation, previousTotal);
    previousTotal = context.approvalsTotal;
    if (index > 0) addStep(receivedAt, { type: 'context', context }, '');

    // 3. Where the steps so far do not add up to what this observation shows, GitLab gave no
    //    time for the change: place it at the time the observation was received.
    let model = fold();
    if (model.status !== observation.state) addStep(receivedAt, { type: 'status', value: observation.state }, 'status');
    if (model.draft !== observation.draft) addStep(receivedAt, { type: 'draft', value: observation.draft }, 'draft');

    const shown = observation.reviewers.map((r) => r.user);
    const before = new Set(model.gitlabReviewers.map((u) => userKey(u.username)));
    const after = new Set(shown.map((u) => userKey(u.username)));
    const added = shown.some((u) => !before.has(userKey(u.username)));
    const removed = [...before].some((u) => !after.has(u));
    if (added || removed) {
      // GitLab times the request for review but not whom it asked: a new reviewer is placed at
      // the first request this observation brought.
      const request = added ? fresh.find((a) => a.kind === 'review_requested') : undefined;
      addStep(request?.at ?? receivedAt, { type: 'reviewers', users: shown }, '');
      model = fold();
    }

    const approved = new Map<string, GitLabUserRef>();
    for (const user of observation.approvedBy) approved.set(userKey(user.username), user);
    for (const r of observation.reviewers) if (r.state === 'approved') approved.set(userKey(r.user.username), r.user);
    let approvalsChanged = false;
    for (const [who, user] of approved) {
      if (model.approvers.has(who)) continue;
      addStep(receivedAt, { type: 'approval', user, value: true }, who);
      approvalsChanged = true;
    }
    for (const [who, approval] of model.approvers) {
      if (approved.has(who)) continue;
      // An approval that is gone without a recorded removal was reset by the push that followed it.
      const push = pushes.filter((at) => at > approval.at).sort((a, b) => a - b).pop();
      addStep(push ?? receivedAt, { type: 'approval', user: approval.user, value: false }, who);
      approvalsChanged = true;
    }
    if (approvalsChanged) model = fold();

    for (const reviewer of observation.reviewers) {
      const who = userKey(reviewer.user.username);
      if (approved.has(who)) continue;
      const known = model.review.get(who)?.state ?? 'unreviewed';
      if (known !== reviewer.state) {
        addStep(receivedAt, { type: 'reviewer_state', user: reviewer.user, state: reviewer.state }, who);
      }
    }
  }
  for (const step of steps) start = Math.min(start, step.at);

  // Replay: the MR after every moment at which something changed.
  const ordered = sorted();
  const model = base();
  const points: { at: number; state: MrState; holder: Holder; round: number }[] = [];
  const mark = (at: number): void => {
    const derived = deriveState(toSnapshot(model, env));
    points.push({ at, state: derived.state, holder: derived.holder, round: model.round });
  };
  if (ordered[0] === undefined || ordered[0].at > start) mark(start);
  for (let i = 0; i < ordered.length; i += 1) {
    const step = ordered[i];
    if (!step) continue;
    applyMutation(model, env, step.at, step.mutation);
    if (ordered[i + 1]?.at !== step.at) mark(step.at);
  }

  // A new interval starts whenever the state or the holder changes.
  const clock = createWorkingClock((key) => (key.startsWith('m:') ? input.hours(key.slice(2)) : OUTSIDE_TEAM_HOURS));
  const clockKey = (person: Person): string => (person.memberId === null ? 'x' : `m:${person.memberId}`);
  const owner = accountableHuman(model, env);
  const countedFor = (holder: Holder): Person | null => {
    if (holder.kind === 'author') return holder.person;
    if (holder.kind === 'reviewers') return holder.people[0] ?? null;
    // Unowned time is counted in the author's hours.
    if (holder.kind === 'nobody') return owner;
    return null;
  };
  const minutes = (person: Person | null, from: number, to: number): number =>
    person === null || to <= from ? 0 : Math.floor(clock.workingMinutesBetween(clockKey(person), iso(from), iso(to)));

  const now = Date.parse(input.now);
  const intervals: TimelineInterval[] = [];
  const starts: number[] = [];
  let openKey: string | null = null;
  for (const point of points) {
    const key = `${point.state}|${holderKey(point.holder)}`;
    if (key === openKey) continue;
    const previous = intervals[intervals.length - 1];
    const previousStart = starts[starts.length - 1];
    if (previous && previousStart !== undefined) {
      previous.endedAt = iso(point.at);
      previous.workingMinutes = minutes(countedFor(previous.holder), previousStart, point.at);
    }
    intervals.push({
      state: point.state,
      holder: point.holder,
      startedAt: iso(point.at),
      endedAt: null,
      workingMinutes: 0,
      round: point.round,
    });
    starts.push(point.at);
    openKey = key;
  }
  const open = intervals[intervals.length - 1];
  const openStart = starts[starts.length - 1];
  if (open && openStart !== undefined && !Number.isNaN(now)) {
    open.workingMinutes = minutes(countedFor(open.holder), openStart, now);
  }

  // First response: from the first wait for review to the first answer of a named reviewer.
  let firstResponseMinutes: number | null = null;
  const firstWait = intervals.findIndex((interval) => interval.state === 'waiting_for_review');
  const firstWaitStart = starts[firstWait];
  if (firstWaitStart !== undefined) {
    const response = model.responses.find((r) => r.at >= firstWaitStart);
    if (response) firstResponseMinutes = minutes(response.person, firstWaitStart, response.at);
  }

  let latest = first;
  for (const o of observations) if (!Number.isNaN(o.updatedAt)) latest = o;
  const last = points[points.length - 1];

  return {
    state: last?.state ?? 'draft',
    holder: last?.holder ?? { kind: 'none' },
    round: model.round,
    intervals,
    accountableHuman: owner,
    agentAuthored: model.context.author.isBot,
    authorOutsideTeam: owner !== null && owner.memberId === null,
    namedReviewers: namedReviewers(model, env),
    reviewStarted: toSnapshot(model, env).reviewers.filter((r) => r.reviewState === 'review_started' && !r.passedToAuthor).map((r) => r.person),
    answeredBy: toSnapshot(model, env).reviewers.filter((r) => r.passedToAuthor).map((r) => r.person),
    commitments: model.commitments,
    handOffs: model.handOffs,
    latest: latest.event.observation,
    firstResponseMinutes,
    timeInReviewMinutes: intervals
      .filter((interval) => interval.state === 'waiting_for_review')
      .reduce((sum, interval) => sum + interval.workingMinutes, 0),
  };
}
