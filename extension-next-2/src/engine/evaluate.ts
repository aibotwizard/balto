// The evaluator (plan E1.5, E4.5): from what this browser read of GitLab and the team space, it
// works out each MR's holder, clock, allowed actions and the member's reminders. It is a
// function of its input and `now`: two browsers with the same data name the same people.
import { chooseReviewers, type Candidate } from '../core/assignment';
import { localDateOfInstant } from '../core/calendar/days';
import { createWorkingClock, FAR_FUTURE, type Instant, type WorkingHours, type WorkingPattern } from '../core/clock';
import { commitmentOf, responseTargetOf } from '../core/escalation/mr';
import { planReminders, type LadderMr } from '../core/escalation/ladder';
import type { AgreementValues, PublishedAgreement } from '../core/roster/agreement_rules';
import { buildTimeline, type MrObservation, type Person, type ReplayResult, type TimelineEvent } from '../core/timeline';
import { ticketOfBranch } from '../gitlab/jira_keys';
import { mrLinks, ticketLink } from '../gitlab/links';
import type { GitLabUser } from '../gitlab/port';
import { DEFAULT_HOURS, type MemberFile } from '../teamspace/schemas';
import { isDeveloper, type SpaceState } from '../teamspace/space';
import { agreementValues, urgentLabelOf } from './agreement';
import type { Board, Clock, Dismissal, Level, MrAction, MrView, OwnAgreement, PersonView, Planned, Suggestion } from './model';

export const mrKey = (projectPath: string, iid: number): string => `${projectPath}!${iid}`;
const EPOCH = '1970-01-01T00:00:00.000Z';
const DAY = 24 * 3600 * 1000;

export type EvalInput = {
  now: Instant;
  me: GitLabUser;
  observations: MrObservation[];
  mine: ReadonlySet<string>;
  space: SpaceState | null;
  /** The member's own file: from the team space, or kept in this browser when alone. */
  myFile: MemberFile;
  firstSeen: Record<string, Instant>;
  snoozes: Record<string, Instant>;
  /** UC-31: what the member dismissed in this browser, and what came back by itself. */
  dismissed?: Record<string, Dismissal>;
  returned?: Record<string, Instant>;
  /** The Jira address tickets open at: the member's, or the team's. Null: no ticket is a link. */
  jiraBase?: string | null;
  /** Only my merge requests: the member's own way of working. A team's agreement replaces it. */
  own?: OwnAgreement | null;
};

export { agreementValues };

export function hoursOfFile(file: MemberFile | null, holidays: string[]): WorkingHours {
  const pattern = (file?.workingHours ?? DEFAULT_HOURS) as WorkingPattern;
  const timeOff = (file?.timeOff ?? []).map((t) => ({ startsAt: t.from, endsAt: t.to }));
  // Away is time off for the clock: nothing is counted and nothing is sent.
  if (file?.availability.state === 'away') timeOff.push({ startsAt: EPOCH, endsAt: file.availability.until ?? '9999-12-31T00:00:00.000Z' });
  return { pattern, timeOff, teamHolidays: holidays, reviewWindows: [] };
}

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

/**
 * Rule 17: whether a member is off today: away, on time off, on a team holiday, or on a day they do
 * not work. The one test for both the suggestion (UC-05) and the write (UC-07 E4): nobody the write
 * would refuse is suggested.
 */
export function isOffToday(file: MemberFile | null, holidays: string[], now: Instant): boolean {
  if (!file) return false;
  if (file.availability.state === 'away') return true;
  if (file.timeOff.some((t) => t.from <= now && t.to > now)) return true;
  const day = localDateOfInstant(now);
  if (holidays.includes(day)) return true;
  const weekday = WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()] as (typeof WEEKDAYS)[number];
  return file.workingHours[weekday] === undefined;
}

type Context = {
  input: EvalInput;
  members: { id: string; gitlabUsername: string; name: string }[];
  files: Map<string, MemberFile | null>;
  hours: (member: string) => WorkingHours;
  agreements: PublishedAgreement[];
  values: AgreementValues;
  urgentLabel: string;
  team: boolean;
};

function contextOf(input: EvalInput): Context {
  const space = input.space;
  const team = space !== null;
  const files = new Map<string, MemberFile | null>();
  const members: Context['members'] = [];
  for (const m of space?.members ?? []) {
    if (!isDeveloper(m) && m.username !== input.me.username) continue;
    members.push({ id: m.username, gitlabUsername: m.username, name: m.name });
    files.set(m.username, m.file.value);
  }
  if (!files.has(input.me.username)) members.push({ id: input.me.username, gitlabUsername: input.me.username, name: input.me.name });
  files.set(input.me.username, input.myFile);
  const holidays = space?.team.value?.holidays ?? [];
  const cachedHours = new Map<string, WorkingHours>();
  const hours = (member: string): WorkingHours => {
    let h = cachedHours.get(member);
    if (!h) {
      h = hoursOfFile(files.get(member) ?? null, holidays);
      cachedHours.set(member, h);
    }
    return h;
  };
  const agreement = space?.team.value?.agreement ?? null;
  const own = team ? null : (input.own ?? null);
  const values = agreementValues(agreement, own);
  return { input, members, files, hours, agreements: [{ version: agreement?.version ?? 1, publishedAt: EPOCH, values }], values, urgentLabel: urgentLabelOf(agreement, own), team };
}

function commitEvents(ctx: Context, observation: MrObservation): TimelineEvent[] {
  const events: TimelineEvent[] = [];
  for (const [username, file] of ctx.files) {
    for (const c of file?.commitments ?? []) {
      if (c.project !== observation.projectPath || c.iid !== observation.iid) continue;
      events.push({ id: `commit-${username}-${c.made}`, kind: 'action', at: c.made, actor: username, action: { type: 'commit', reviewer: username, promisedFor: c.by } });
    }
  }
  return events;
}

function replay(ctx: Context, observation: MrObservation): ReplayResult {
  const events: TimelineEvent[] = [{ id: 'read', kind: 'observation', receivedAt: observation.gitlabUpdatedAt, reportedBy: ctx.input.me.username, observation }, ...commitEvents(ctx, observation)];
  return buildTimeline({ events, members: ctx.members, hours: ctx.hours, now: ctx.input.now });
}

function personView(ctx: Context, p: Person | { username: string; name: string }): PersonView {
  const username = 'gitlabUsername' in p ? p.gitlabUsername : p.username;
  const file = ctx.files.get(username);
  return { username, name: p.name, member: ctx.files.has(username), usesBalto: username === ctx.input.me.username || (file !== undefined && file !== null) };
}

/** Working minutes, in each reviewer's own hours, since they began to hold the MR. */
function clockOf(ctx: Context, result: ReplayResult, mr: LadderMr): Clock {
  const current = result.intervals[result.intervals.length - 1];
  if (!current || current.endedAt !== null) return { kind: 'none' };
  const clock = createWorkingClock(ctx.hours);
  const now = ctx.input.now;
  if (result.state === 'waiting_for_review' && result.holder.kind === 'reviewers') {
    const target = responseTargetOf(mr, ctx.agreements) ?? ctx.values.responseTargetMinutes;
    const people = result.holder.people;
    const me = people.find((p) => p.gitlabUsername === ctx.input.me.username);
    const lefts = (me ? [me] : people).map((p) => target - clock.workingMinutesBetween(p.memberId ?? `@${p.gitlabUsername}`, current.startedAt, now));
    const left = Math.round(Math.max(...lefts));
    return left >= 0 ? { kind: 'left', minutes: left } : { kind: 'late', minutes: -left };
  }
  const who = result.accountableHuman?.memberId ?? null;
  if (who && (result.state === 'needs_reviewer' || result.state === 'with_author' || result.state === 'ready_to_merge')) {
    return { kind: 'since', minutes: Math.round(clock.workingMinutesBetween(who, current.startedAt, now)) };
  }
  return { kind: 'none' };
}

/**
 * "Due soon" (extension-next, asked for on 28 November 2026): the last quarter of the response
 * target, at most one hour and at least five minutes. A 4-hour target is due soon in its last hour.
 */
export function soonWindow(targetMinutes: number): number {
  return Math.min(60, Math.max(5, Math.round(targetMinutes / 4)));
}

const LEVEL_ORDER: Level[] = ['none', 'ok', 'soon', 'late'];
export const worse = (a: Level, b: Level): Level => (LEVEL_ORDER.indexOf(a) >= LEVEL_ORDER.indexOf(b) ? a : b);

/** The colour of an MR's clock. A member's own commitment governs their review instead of the target (UC-07 A1). */
function levelOf(ctx: Context, clock: Clock, target: number, commitment: Instant | null): Level {
  const window = soonWindow(target);
  if (commitment) {
    if (commitment <= ctx.input.now) return 'late';
    const left = createWorkingClock(ctx.hours).workingMinutesBetween(ctx.input.me.username, ctx.input.now, commitment);
    return left <= window ? 'soon' : 'ok';
  }
  if (clock.kind === 'late') return 'late';
  if (clock.kind === 'left') return clock.minutes <= window ? 'soon' : 'ok';
  return 'none';
}

function ladderOf(ctx: Context, result: ReplayResult, observation: MrObservation): LadderMr {
  const me = ctx.input.me.username;
  const lastRequest = [...observation.activity].reverse().find((a) => a.kind === 'review_requested');
  const takenByMe = lastRequest?.actor.username === me && result.holder.kind === 'reviewers' && result.holder.people.some((p) => p.gitlabUsername === me);
  const urgentAt = result.intervals.find((i) => i.state === 'waiting_for_review' || i.state === 'needs_reviewer')?.startedAt ?? observation.gitlabUpdatedAt;
  return {
    open: observation.state === 'opened',
    draft: observation.draft,
    state: result.state,
    holder: result.holder,
    timeline: result.intervals,
    projectId: observation.projectPath,
    accountable: result.accountableHuman,
    round: result.round,
    commitments: result.commitments,
    nudges: [],
    urgent: observation.labels.some((l) => l.toLowerCase() === ctx.urgentLabel.toLowerCase()) ? { by: '', reason: null, at: urgentAt } : null,
    assigned: takenByMe ? [{ memberId: me, cause: 'taken' }] : [],
    handOffs: [],
    lastActivityAt: observation.activity.length > 0 ? (observation.activity[observation.activity.length - 1]?.at ?? null) : null,
  };
}

/** UC-05: who is next. Deterministic: counted from the team's open MRs, as every browser reads them. */
function candidatesOf(ctx: Context, replays: Map<string, ReplayResult>): Candidate[] {
  const now = ctx.input.now;
  const today = localDateOfInstant(now);
  const weekAgo = new Date(Date.parse(now) - 7 * DAY).toISOString();
  const clock = createWorkingClock(ctx.hours);
  const holidays = ctx.input.space?.team.value?.holidays ?? [];
  return ctx.members
    .filter((m) => ctx.input.space?.members.some((x) => x.username === m.id && isDeveloper(x)))
    .map((m) => {
      const file = ctx.files.get(m.id) ?? null;
      let openReviews = 0;
      let assignedToday = 0;
      let assignedWeek = 0;
      let lastAssignedAt: Instant | null = null;
      for (const result of replays.values()) {
        const holds = result.state === 'waiting_for_review' && result.holder.kind === 'reviewers' && result.holder.people.some((p) => p.memberId === m.id);
        if (holds) openReviews += 1;
        const since = result.intervals.find((i) => i.holder.kind === 'reviewers' && i.holder.people.some((p) => p.memberId === m.id))?.startedAt;
        if (!since) continue;
        if (localDateOfInstant(since) === today) assignedToday += 1;
        if (since >= weekAgo) assignedWeek += 1;
        if (lastAssignedAt === null || since > lastAssignedAt) lastAssignedAt = since;
      }
      const hours = ctx.hours(m.id);
      const current = hours.timeOff.find((t) => t.startsAt <= now && t.endsAt > now);
      // UC-05 E6: the same test as the write. Off today also means a team holiday or a day they do not work.
      const off = isOffToday(file, holidays, now);
      const next = hours.timeOff.filter((t) => t.startsAt > now).sort((a, b) => (a.startsAt < b.startsAt ? -1 : 1))[0];
      return {
        member: m.id,
        gitlabUsernameKnown: true,
        flaggedCannotApprove: false,
        atCapacity: file?.availability.state === 'at_capacity',
        openReviews,
        openReviewsOnThisTicket: 0,
        assignedToday,
        assignedLastFiveWorkingDays: assignedWeek,
        lastAssignedAt,
        workingMinutesBeforeNextTimeOff: next ? clock.workingMinutesBetween(m.id, now, next.startsAt) : Number.POSITIVE_INFINITY,
        offUntil: off ? (current?.endsAt ?? clock.nextDeliveryMoment(m.id, now, true)) : null,
        workingNow: clock.isWorkingAt(m.id, now),
      };
    });
}

function suggestionFor(ctx: Context, result: ReplayResult, observation: MrObservation, candidates: Candidate[], exclude: string[]): Suggestion | null {
  if (!ctx.team) return null;
  const declined = [...ctx.files.entries()].filter(([, f]) => f?.declined.some((d) => d.project === observation.projectPath && d.iid === observation.iid)).map(([u]) => u);
  const choice = chooseReviewers({ accountableHuman: result.accountableHuman, reviewers: [], excluded: [...exclude, ...declined] }, null, candidates, { responseTargetMinutes: ctx.values.responseTargetMinutes, openReviewLimit: ctx.values.openReviewLimit }, ctx.input.now);
  const pick = choice?.picks[0];
  if (!pick) return null;
  const name = ctx.members.find((m) => m.id === pick.member)?.name ?? pick.member;
  return { username: pick.member, name, today: pick.assignedToday, week: pick.assignedLastFiveWorkingDays };
}

/** Reminders the extension adds for the author beside the core's ladder (UX section 7). */
function authorMoments(me: string, result: ReplayResult, mr: LadderMr, key: string): Planned[] {
  const current = result.intervals[result.intervals.length - 1];
  if (!current || current.endedAt !== null || !mr.open || mr.draft || result.accountableHuman?.memberId !== me) return [];
  const anchor = Date.parse(current.startedAt);
  if (result.state === 'needs_reviewer') return [{ key: `needs_reviewer_${me}_${anchor}`, mr: key, step: 'needs_reviewer', dueAt: current.startedAt, urgent: false }];
  if (result.state === 'with_author' && result.answeredBy.length > 0) return [{ key: `changes_requested_${me}_${anchor}`, mr: key, step: 'changes_requested', dueAt: current.startedAt, urgent: false }];
  if (result.state === 'ready_to_merge') return [{ key: `approved_${me}_${anchor}`, mr: key, step: 'approved', dueAt: current.startedAt, urgent: false }];
  return [];
}

export function evaluate(input: EvalInput): Board {
  const ctx = contextOf(input);
  const me = input.me.username;
  const replays = new Map<string, ReplayResult>();
  const byKey = new Map<string, MrObservation>();
  for (const observation of input.observations) {
    if (observation.state !== 'opened') continue;
    const key = mrKey(observation.projectPath, observation.iid);
    byKey.set(key, observation);
    replays.set(key, replay(ctx, observation));
  }
  const candidates = ctx.team ? candidatesOf(ctx, replays) : [];
  const amDeveloper = !ctx.team || (input.space?.members.some((m) => m.username === me && isDeveloper(m)) ?? false);

  const views: MrView[] = [];
  const planned: Planned[] = [];
  const holdersByKey: Record<string, string> = {};
  const returnedKeys: string[] = [];
  for (const [key, result] of replays) {
    const observation = byKey.get(key) as MrObservation;
    const ladder = ladderOf(ctx, result, observation);
    const holders = result.holder.kind === 'reviewers' ? result.holder.people : result.holder.kind === 'author' ? [result.holder.person] : [];
    const onMe = holders.some((p) => p.gitlabUsername === me);
    const isAuthor = result.accountableHuman?.gitlabUsername === me;
    const isReviewer = result.namedReviewers.some((p) => p.gitlabUsername === me);
    const role = isReviewer ? 'reviewer' : isAuthor ? 'author' : 'other';
    const clock = clockOf(ctx, result, ladder);
    const current = result.intervals[result.intervals.length - 1];
    const heldMinutes = current && current.endedAt === null ? Math.round(current.workingMinutes) : 0;
    const commitment = commitmentOf(ladder, me)?.promisedFor ?? null;
    const target = responseTargetOf(ladder, ctx.agreements) ?? ctx.values.responseTargetMinutes;
    const level = result.state === 'waiting_for_review' ? levelOf(ctx, clock, target, onMe ? commitment : null) : 'none';
    const standing = result.holder.kind === 'reviewers' ? result.holder.people.some((p) => p.memberId !== null && commitmentOf(ladder, p.memberId) !== null) : false;
    const buffer = ctx.values.escalationBufferMinutes;

    let suggestion: Suggestion | null = null;
    const actions: MrAction[] = [];
    if (result.state === 'waiting_for_review' && onMe) {
      actions.push('review');
      if (!commitment) actions.push('commit');
      actions.push('cant_review', 'snooze');
      suggestion = suggestionFor(ctx, result, observation, candidates, holders.map((p) => p.gitlabUsername));
    } else if (isAuthor && result.state === 'needs_reviewer') {
      suggestion = suggestionFor(ctx, result, observation, candidates, []);
      if (suggestion) actions.push('set_reviewer');
      actions.push('open');
    } else if (isAuthor && result.state === 'waiting_for_review') {
      const committedLate = result.commitments.some((c) => c.round === result.round && c.promisedFor <= input.now);
      if ((clock.kind === 'late' && clock.minutes >= buffer && !standing) || committedLate) {
        suggestion = suggestionFor(ctx, result, observation, candidates, holders.map((p) => p.gitlabUsername));
        if (suggestion) actions.push('reassign');
      }
      actions.push('open');
    } else if (isAuthor && result.state === 'with_author') {
      actions.push('answer');
    } else if (isAuthor) {
      actions.push('open');
    } else if (ctx.team && amDeveloper && result.state === 'needs_reviewer') {
      actions.push('take');
    } else if (ctx.team && amDeveloper && result.state === 'waiting_for_review' && clock.kind === 'late' && !standing && !onMe && !isReviewer) {
      // UC-06 A5: a take-over only after the target is missed, and never while a commitment stands.
      // Not for someone who is a reviewer of it already and has answered: there is nothing for them to take.
      actions.push('take');
    }

    // UC-31: a dismissed MR is hidden until restored. A2: it returns by itself when it becomes the
    // member's move anew: they hold it and did not when dismissing, or a new round began.
    const dismissal = input.dismissed?.[key];
    const back = dismissal !== undefined && onMe && (!dismissal.held || result.round > dismissal.round);
    if (back) returnedKeys.push(key);
    const dismissedAt = dismissal && !back ? dismissal.at : null;
    if (dismissedAt) actions.splice(0, actions.length, 'restore');
    else actions.push('dismiss');

    // The ticket: the one the branch is named after, else the first the MR names.
    const ticket = ticketOfBranch(observation.sourceBranch) ?? observation.jiraKeys[0] ?? null;
    const view: MrView = {
      key,
      projectPath: observation.projectPath,
      iid: observation.iid,
      title: observation.title,
      webUrl: observation.webUrl,
      sourceBranch: observation.sourceBranch,
      targetBranch: observation.targetBranch,
      author: personView(ctx, result.accountableHuman ?? { username: observation.author.username, name: observation.author.name }),
      byAgent: observation.author.isBot,
      ticket,
      pipeline: observation.pipeline,
      draft: observation.draft,
      urgent: ladder.urgent !== null,
      state: result.state,
      holders: holders.map((p) => personView(ctx, p)),
      holderKind: result.holder.kind,
      answeredBy: result.answeredBy.map((p) => personView(ctx, p)),
      role,
      onMe,
      clock,
      heldMinutes,
      level,
      commitment,
      round: result.round,
      suggestion,
      snoozedUntil: input.snoozes[key] && input.snoozes[key] > input.now ? input.snoozes[key] : null,
      dismissedAt,
      returned: onMe && (back || input.returned?.[key] !== undefined),
      links: mrLinks(observation, ticketLink(ticket, input.jiraBase ?? null)),
      readAt: observation.gitlabUpdatedAt,
      actions,
    };
    views.push(view);
    holdersByKey[key] = `${result.state}:${holders.map((p) => p.gitlabUsername).join(',')}`;

    // UC-31 step 2: no reminder about a dismissed MR.
    if (!dismissedAt && (input.mine.has(key) || isAuthor || isReviewer)) {
      const since = input.firstSeen[key] ?? input.now;
      for (const p of planReminders(ladder, { hours: ctx.hours, agreements: ctx.agreements, since })) {
        if (p.recipient === me && p.step !== 'holder_away' && p.step !== 'away_reassigned') planned.push({ key: p.key, mr: key, step: p.step, dueAt: p.dueAt, urgent: p.urgent });
      }
      planned.push(...authorMoments(me, result, ladder, key));
      // Due soon: one reminder as the response target nears, to the reviewer who holds it and has not committed.
      if (onMe && result.state === 'waiting_for_review' && !commitment && current && current.endedAt === null) {
        const dueAt = createWorkingClock(ctx.hours).instantAfter(me, current.startedAt, target - soonWindow(target));
        if (dueAt < FAR_FUTURE) planned.push({ key: `${key}|${result.round}|${current.startedAt}|due_soon`, mr: key, step: 'due_soon', dueAt, urgent: false });
      }
    }
  }

  const shown = views.filter((v) => !v.dismissedAt);
  const snoozed = shown.filter((v) => v.snoozedUntil && v.onMe && v.role === 'reviewer' && v.state === 'waiting_for_review').sort((a, b) => ((a.snoozedUntil ?? '') < (b.snoozedUntil ?? '') ? -1 : 1));
  const watched = shown.filter((v) => (v.onMe && v.role === 'reviewer' && !(input.snoozes[v.key] && input.snoozes[v.key]! > input.now)) || (v.role === 'author' && v.state === 'waiting_for_review'));
  const alert = watched.reduce<Level>((worst, v) => worse(worst, v.level), 'none');
  const byClock = (a: MrView, b: MrView) => minutesLeft(a) - minutesLeft(b) || (a.key < b.key ? -1 : 1);
  const clock = createWorkingClock(ctx.hours);
  return {
    waiting: shown.filter((v) => v.onMe && v.role === 'reviewer' && v.state === 'waiting_for_review' && !v.snoozedUntil).sort(byClock),
    mine: shown.filter((v) => v.role === 'author').sort((a, b) => Number(b.onMe || b.state === 'needs_reviewer') - Number(a.onMe || a.state === 'needs_reviewer') || byClock(a, b)),
    needsReviewer: shown.filter((v) => v.state === 'needs_reviewer' && v.role !== 'author' && !snoozed.includes(v)).sort(byClock),
    // An MR without a reviewer is in "Needs reviewer", not in both lists. An MR the member reviews and does
    // not hold (they asked for changes, or approved while another approval is awaited) is not their move:
    // it is listed here, so it is counted once and can be found (UC-34).
    team: shown.filter((v) => v.state !== 'needs_reviewer' && (v.role === 'other' || (v.role === 'reviewer' && !v.onMe && v.author.username !== me))).sort(byClock),
    dismissed: views.filter((v) => v.dismissedAt).sort((a, b) => ((a.dismissedAt ?? '') > (b.dismissedAt ?? '') ? -1 : 1)),
    snoozed,
    returnedKeys,
    offUntil: clock.isWorkingAt(me, input.now) ? null : clock.nextDeliveryMoment(me, input.now, true),
    planned,
    holdersByKey,
    alert,
  };
}

function minutesLeft(v: MrView): number {
  if (v.clock.kind === 'left') return v.clock.minutes;
  if (v.clock.kind === 'late') return -v.clock.minutes;
  if (v.clock.kind === 'since') return -v.clock.minutes;
  return Number.MAX_SAFE_INTEGER;
}
