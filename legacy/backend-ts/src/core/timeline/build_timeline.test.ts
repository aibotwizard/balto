import { describe, expect, it } from 'vitest';
import type { WorkingHours, WorkingPattern } from '../clock';
import { buildTimeline } from './index';
import type {
  ActivityKind,
  BaltoAction,
  GitLabUserRef,
  MrObservation,
  ReplayInput,
  ReplayResult,
  ReviewState,
  TimelineEvent,
} from './index';

// 2026-11-23 is a Monday. Clocks run in Bern time, at UTC+1 in November. Unless a test says
// otherwise everybody works 10:00–18:00 in Bern, which is 09:00–17:00 UTC, so the UTC times
// below read as the working day.
const day = '2026-11-23';
const t = (hhmm: string, date = day) => `${date}T${hhmm}:00.000Z`;

const user = (username: string, isBot = false): GitLabUserRef => ({
  username,
  name: username.charAt(0).toUpperCase() + username.slice(1),
  isBot,
});
const ana = user('ana');
const rok = user('rok');
const iva = user('iva');
const agent = user('agent-bot', true);

const members = [
  { id: 'm-ana', gitlabUsername: 'ana' },
  { id: 'm-rok', gitlabUsername: 'rok' },
  { id: 'm-iva', gitlabUsername: 'iva' },
  { id: 'm-new', gitlabUsername: null },
];
const person = (u: GitLabUserRef) => ({
  memberId: members.find((m) => m.gitlabUsername === u.username)?.id ?? null,
  gitlabUsername: u.username,
  name: u.name,
});

const weekdays = (from: string, to: string): WorkingPattern => ({
  mon: { from, to },
  tue: { from, to },
  wed: { from, to },
  thu: { from, to },
  fri: { from, to },
});
const utcHours: WorkingHours = { pattern: weekdays('10:00', '18:00'), timeOff: [], teamHolidays: [], reviewWindows: [] };
const hours = () => utcHours;

type Act = [kind: ActivityKind, actor: GitLabUserRef, at: string];
const acts = (list: Act[]) => list.map(([kind, actor, at]) => ({ kind, actor, at }));
const reviewers = (...list: [GitLabUserRef, ReviewState][]) => list.map(([u, state]) => ({ user: u, state }));

const obs = (over: Partial<MrObservation> = {}): MrObservation => ({
  gitlabUrl: 'https://gitlab.example.test',
  projectPath: 'team/shop',
  iid: 12,
  webUrl: 'https://gitlab.example.test/team/shop/-/merge_requests/12',
  title: 'Add basket totals',
  state: 'opened',
  draft: false,
  author: ana,
  assignees: [],
  reviewers: [],
  approvedBy: [],
  approvalsStillRequired: 1,
  pipeline: 'success',
  hasConflicts: false,
  labels: [],
  sourceBranch: 'basket-totals',
  targetBranch: 'main',
  changedLines: 40,
  changedPaths: null,
  jiraKeys: [],
  jiraUrl: null,
  aiFindings: null,
  hasEvidenceBlock: false,
  activity: [],
  gitlabUpdatedAt: t('09:00'),
  trigger: 'page_open',
  readerVersion: '1',
  gitlabVersion: null,
  ...over,
});

/** An observation event. `gitlabUpdatedAt` defaults to the newest activity time. */
const seen = (id: string, receivedAt: string, over: Partial<MrObservation> = {}): TimelineEvent => {
  const newest = (over.activity ?? []).map((a) => a.at).sort().pop();
  return {
    id,
    kind: 'observation',
    receivedAt,
    reportedBy: 'm-ana',
    observation: obs({ gitlabUpdatedAt: newest ?? receivedAt, ...over }),
  };
};
const act = (id: string, at: string, action: BaltoAction, actor = 'm-ana'): TimelineEvent => ({ id, kind: 'action', at, actor, action });

const replay = (events: TimelineEvent[], over: Partial<ReplayInput> = {}): ReplayResult =>
  buildTimeline({ events, members, hours, now: t('17:00'), ...over });

/** Intervals as short text: "state holder start–end rN". */
const shape = (result: ReplayResult): string[] =>
  result.intervals.map((i) => {
    const holder =
      i.holder.kind === 'author'
        ? i.holder.person.gitlabUsername
        : i.holder.kind === 'reviewers'
          ? i.holder.people.map((p) => p.gitlabUsername).join('+')
          : i.holder.kind;
    const hm = (at: string | null) => (at === null ? '…' : at.slice(11, 16));
    return `${i.state} ${holder} ${hm(i.startedAt)}–${hm(i.endedAt)} r${i.round}`;
  });

// One history, used by several tests.
const history: Act[] = [
  ['marked_ready', ana, t('09:00')],
  ['review_requested', ana, t('09:10')],
  ['changes_requested', rok, t('10:00')],
  ['pushed', ana, t('10:30')],
  ['review_requested', ana, t('10:40')],
  ['approved', rok, t('11:00')],
  ['pushed', ana, t('11:30')], // the project resets approvals on a push
  ['approved', rok, t('12:00')],
  ['merged', ana, t('12:30')],
];
const upTo = (n: number) => acts(history.slice(0, n));

/** The history seen a minute after each step. */
const promptEvents = (): TimelineEvent[] => [
  seen('p1', t('09:01'), { activity: upTo(1) }),
  seen('p2', t('09:11'), { activity: upTo(2), reviewers: reviewers([rok, 'unreviewed']) }),
  seen('p3', t('10:01'), { activity: upTo(3), reviewers: reviewers([rok, 'requested_changes']) }),
  seen('p4', t('10:31'), { activity: upTo(4), reviewers: reviewers([rok, 'requested_changes']) }),
  seen('p5', t('10:41'), { activity: upTo(5), reviewers: reviewers([rok, 'unreviewed']) }),
  seen('p6', t('11:01'), { activity: upTo(6), reviewers: reviewers([rok, 'approved']), approvedBy: [rok], approvalsStillRequired: 0 }),
  seen('p7', t('11:31'), { activity: upTo(7), reviewers: reviewers([rok, 'unreviewed']) }),
  seen('p8', t('12:01'), { activity: upTo(8), reviewers: reviewers([rok, 'approved']), approvedBy: [rok], approvalsStillRequired: 0 }),
  seen('p9', t('12:31'), {
    activity: upTo(9),
    state: 'merged',
    reviewers: reviewers([rok, 'approved']),
    approvedBy: [rok],
    approvalsStillRequired: 0,
  }),
];

const expectedShape = [
  'needs_reviewer nobody 09:00–09:10 r1',
  'waiting_for_review rok 09:10–10:00 r1',
  'with_author ana 10:00–10:40 r1',
  'waiting_for_review rok 10:40–11:00 r2',
  'ready_to_merge ana 11:00–11:30 r2',
  'waiting_for_review rok 11:30–12:00 r2',
  'ready_to_merge ana 12:00–12:30 r2',
  'merged none 12:30–… r2',
];

describe('UC-04 buildTimeline: times come from GitLab', () => {
  it('UC-04: the whole lifecycle becomes intervals, each with its holder and round', () => {
    const result = replay(promptEvents());
    expect(shape(result)).toEqual(expectedShape);
    expect(result.intervals.map((i) => i.workingMinutes)).toEqual([10, 50, 40, 20, 30, 30, 30, 0]);
    expect(result.state).toBe('merged');
    expect(result.holder).toEqual({ kind: 'none' });
    expect(result.round).toBe(2);
    expect(result.accountableHuman).toEqual(person(ana));
    expect(result.namedReviewers).toEqual([person(rok)]);
    expect(result.intervals[1]?.holder).toEqual({ kind: 'reviewers', people: [person(rok)] });
  });

  it('UC-04 A4 late-observation test: the same history observed promptly and observed hours late gives the same intervals', () => {
    const prompt = replay(promptEvents());
    const late = replay([
      seen('late', t('15:00'), {
        activity: upTo(9),
        state: 'merged',
        reviewers: reviewers([rok, 'approved']),
        approvedBy: [rok],
        approvalsStillRequired: 0,
      }),
    ]);
    expect(late.intervals).toEqual(prompt.intervals);
    expect(shape(late)).toEqual(expectedShape);
    expect(late.round).toBe(prompt.round);
    expect(late.firstResponseMinutes).toBe(prompt.firstResponseMinutes);
    expect(late.timeInReviewMinutes).toBe(prompt.timeInReviewMinutes);
  });

  it('UC-04 A4 late-observation test: seen partly on time and partly late also gives the same intervals', () => {
    const all = promptEvents();
    for (const kept of [[0, 8], [1, 4, 8], [2, 6, 8], [8, 0], [0, 3, 5, 7, 8]]) {
      const some = kept.map((i) => all[i]).filter((e): e is TimelineEvent => e !== undefined);
      expect(shape(replay(some))).toEqual(expectedShape);
    }
  });

  it('UC-04 A4: an approval given yesterday evening and seen this morning is placed at GitLab\'s time', () => {
    const friday = '2026-11-20'; // the working day before Monday the 23rd
    const result = replay([
      seen('a', t('16:00', friday), {
        activity: acts([['marked_ready', ana, t('15:00', friday)], ['review_requested', ana, t('15:30', friday)]]),
        reviewers: reviewers([rok, 'unreviewed']),
      }),
      seen('b', t('09:05'), {
        activity: acts([
          ['marked_ready', ana, t('15:00', friday)],
          ['review_requested', ana, t('15:30', friday)],
          ['approved', rok, t('16:45', friday)],
        ]),
        reviewers: reviewers([rok, 'approved']),
        approvedBy: [rok],
        approvalsStillRequired: 0,
      }),
    ]);
    const waiting = result.intervals.find((i) => i.state === 'waiting_for_review');
    expect(waiting?.endedAt).toBe(t('16:45', friday));
    expect(waiting?.workingMinutes).toBe(75);
    expect(result.state).toBe('ready_to_merge');
    expect(result.firstResponseMinutes).toBe(75);
  });

  it('UC-04: where GitLab gives no time for a change, the step is placed when the observation was received', () => {
    const activity = acts([['marked_ready', ana, t('09:00')], ['review_requested', ana, t('09:10')]]);
    const result = replay([
      seen('a', t('09:12'), { activity, reviewers: reviewers([rok, 'unreviewed']), gitlabUpdatedAt: t('09:10') }),
      // The pipeline fails: GitLab's activity has no entry for it.
      seen('b', t('09:40'), { activity, reviewers: reviewers([rok, 'unreviewed']), pipeline: 'failed', gitlabUpdatedAt: t('09:10') }),
      seen('c', t('10:20'), { activity, reviewers: reviewers([rok, 'unreviewed']), pipeline: 'running', gitlabUpdatedAt: t('09:10') }),
      seen('d', t('10:25'), { activity, reviewers: reviewers([rok, 'unreviewed']), pipeline: 'success', gitlabUpdatedAt: t('09:10') }),
    ]);
    expect(shape(result)).toEqual([
      'needs_reviewer nobody 09:00–09:10 r1',
      'waiting_for_review rok 09:10–09:40 r1',
      'with_author ana 09:40–10:20 r1',
      'automated_checks automation 10:20–10:25 r1',
      'waiting_for_review rok 10:25–… r1',
    ]);
    expect(result.intervals[3]?.workingMinutes).toBe(0);
  });

  it('UC-04: a reviewer, an approval and a merge without an activity entry are placed at the time received', () => {
    const result = replay([
      seen('a', t('09:05'), { activity: acts([['marked_ready', ana, t('09:00')]]) }),
      seen('b', t('09:30'), { reviewers: reviewers([rok, 'unreviewed']), gitlabUpdatedAt: t('09:29') }),
      seen('c', t('10:15'), { reviewers: reviewers([rok, 'approved']), approvedBy: [rok], approvalsStillRequired: 0, gitlabUpdatedAt: t('10:14') }),
      seen('d', t('11:00'), {
        state: 'merged',
        reviewers: reviewers([rok, 'approved']),
        approvedBy: [rok],
        approvalsStillRequired: 0,
        gitlabUpdatedAt: t('10:59'),
      }),
    ]);
    expect(shape(result)).toEqual([
      'needs_reviewer nobody 09:00–09:30 r1',
      'waiting_for_review rok 09:30–10:15 r1',
      'ready_to_merge ana 10:15–11:00 r1',
      'merged none 11:00–… r1',
    ]);
  });

  it('UC-04 A1: a draft is with the author until GitLab says it was marked ready', () => {
    const result = replay([
      seen('a', t('09:00'), { draft: true }),
      seen('b', t('11:00'), { activity: acts([['marked_ready', ana, t('10:00')]]) }),
    ]);
    expect(shape(result)).toEqual(['draft ana 09:00–10:00 r1', 'needs_reviewer nobody 10:00–… r1']);
    // Back to draft: the clocks stop.
    const again = replay([
      seen('a', t('09:00'), { draft: true }),
      seen('b', t('11:00'), { activity: acts([['marked_ready', ana, t('10:00')]]) }),
      seen('c', t('11:30'), { draft: true, activity: acts([['marked_ready', ana, t('10:00')], ['marked_draft', ana, t('11:20')]]) }),
    ]);
    expect(shape(again)).toEqual(['draft ana 09:00–10:00 r1', 'needs_reviewer nobody 10:00–11:20 r1', 'draft ana 11:20–… r1']);
  });

  it('UC-04: closing and reopening follow GitLab\'s times', () => {
    const activity = acts([['marked_ready', ana, t('09:00')], ['closed', ana, t('10:00')], ['reopened', ana, t('11:00')]]);
    expect(shape(replay([seen('a', t('12:00'), { activity })]))).toEqual([
      'needs_reviewer nobody 09:00–10:00 r1',
      'closed none 10:00–11:00 r1',
      'needs_reviewer nobody 11:00–… r1',
    ]);
  });

  it('UC-04: with no events there is no timeline', () => {
    const result = replay([]);
    expect(result.intervals).toEqual([]);
    expect(result.latest).toBeNull();
    expect(result.holder).toEqual({ kind: 'none' });
  });
});

describe('UC-04 buildTimeline: idempotent and ordered', () => {
  it('UC-04 E2: duplicate events and events given in any order change nothing', () => {
    const events = [...promptEvents(), act('h', t('10:35'), { type: 'hand_back' }), act('n', t('09:05'), { type: 'assign_reviewer', reviewer: 'm-rok' })];
    const straight = replay(events);
    const reversed = replay([...events].reverse());
    const shuffled = replay([3, 9, 0, 7, 10, 1, 5, 8, 2, 6, 4].map((i) => events[i]).filter((e): e is TimelineEvent => !!e));
    const doubled = replay([...events, ...events]);
    // The same observations sent again later under new ids, as a second browser would.
    const resent = replay([
      ...events,
      ...promptEvents().map((e) => (e.kind === 'observation' ? { ...e, id: `${e.id}-again`, receivedAt: t('14:00') } : e)),
    ]);
    for (const other of [reversed, shuffled, doubled]) expect(other).toEqual(straight);
    expect(resent.intervals).toEqual(straight.intervals);
    expect(shape(straight).slice(0, 4)).toEqual([
      'needs_reviewer nobody 09:00–09:05 r1',
      'waiting_for_review rok 09:05–10:00 r1',
      'with_author ana 10:00–10:35 r1',
      'waiting_for_review rok 10:35–11:00 r2',
    ]);
  });

  it('UC-04 E2: an older observation does not change the state', () => {
    const fresh = [
      seen('a', t('09:11'), { activity: upTo(2), reviewers: reviewers([rok, 'unreviewed']) }),
      seen('b', t('10:01'), { activity: upTo(3), reviewers: reviewers([rok, 'requested_changes']) }),
    ];
    // A tab that was open since 09:11 reports what it still shows, half an hour after the newer one.
    const stale = seen('stale', t('10:30'), {
      activity: upTo(2),
      reviewers: reviewers([rok, 'unreviewed']),
      pipeline: 'failed',
      gitlabUpdatedAt: t('09:10'),
    });
    const without = replay(fresh);
    const withStale = replay([...fresh, stale]);
    expect(withStale).toEqual(without);
    expect(withStale.state).toBe('with_author');
  });

  it('UC-04 E4: of two observations the newer gitlabUpdatedAt wins', () => {
    const older = seen('older', t('10:00'), { title: 'Older title', gitlabUpdatedAt: t('09:30'), reviewers: reviewers([rok, 'unreviewed']) });
    const newer = seen('newer', t('09:50'), { title: 'Newer title', gitlabUpdatedAt: t('09:45'), reviewers: reviewers([iva, 'unreviewed']) });
    for (const events of [[older, newer], [newer, older]]) {
      const result = replay(events);
      expect(result.latest?.title).toBe('Newer title');
      expect(result.namedReviewers).toEqual([person(iva)]);
    }
    // With the same GitLab update time, the one received later wins: GitLab does not move the
    // update time for a pipeline result.
    const same = replay([
      seen('x', t('10:00'), { gitlabUpdatedAt: t('09:30'), pipeline: 'running' }),
      seen('y', t('10:10'), { gitlabUpdatedAt: t('09:30'), pipeline: 'failed' }),
    ]);
    expect(same.latest?.pipeline).toBe('failed');
    expect(same.state).toBe('with_author');
  });

  it('UC-23 E5: excluded events are skipped', () => {
    const events = promptEvents();
    const excluded = replay(events, { excludedEventIds: ['p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9'] });
    expect(shape(excluded)).toEqual(['needs_reviewer nobody 09:00–09:10 r1', 'waiting_for_review rok 09:10–… r1']);
    expect(excluded).toEqual(replay(events.slice(0, 2)));
    // An excluded action is skipped too.
    const handBack = act('h', t('10:10'), { type: 'hand_back' });
    const three = events.slice(0, 3);
    expect(replay([...three, handBack]).state).toBe('waiting_for_review');
    expect(replay([...three, handBack], { excludedEventIds: ['h'] }).state).toBe('with_author');
  });
});

describe('UC-10 buildTimeline: rounds and hand-backs', () => {
  const three = () => promptEvents().slice(0, 3);

  it('UC-10: "Hand back" in Balto returns the MR to the same reviewer and starts a new round', () => {
    const result = replay([...three(), act('h', t('10:20'), { type: 'hand_back' })]);
    expect(shape(result).slice(-2)).toEqual(['with_author ana 10:00–10:20 r1', 'waiting_for_review rok 10:20–… r2']);
    expect(result.round).toBe(2);
    expect(result.holder).toEqual({ kind: 'reviewers', people: [person(rok)] });
  });

  it('UC-10 step 1: while a reviewer\'s answer waits on the author, the result names that reviewer; after the hand-back nobody', () => {
    const waiting = replay(promptEvents().slice(0, 3));
    expect(waiting.state).toBe('with_author');
    expect(waiting.answeredBy).toEqual([person(rok)]);
    const back = replay([...promptEvents().slice(0, 3), act('h', t('10:35'), { type: 'hand_back' })]);
    expect(back.answeredBy).toEqual([]);
  });

  it('UC-08 A2: an urgent mark carries its reason and changes neither holder nor round', () => {
    const plain = replay(promptEvents().slice(0, 2));
    const urgent = replay([...promptEvents().slice(0, 2), act('u', t('09:30'), { type: 'mark_urgent', reason: 'incident' })]);
    expect(shape(urgent)).toEqual(shape(plain));
  });

  it('UC-10: a later observation that still shows "requested changes" does not undo the hand-back', () => {
    const result = replay([
      ...three(),
      act('h', t('10:20'), { type: 'hand_back' }),
      seen('later', t('10:50'), { activity: upTo(4), reviewers: reviewers([rok, 'requested_changes']) }),
    ]);
    expect(result.state).toBe('waiting_for_review');
    expect(result.round).toBe(2);
  });

  it('UC-10: handing back twice, in Balto and in GitLab, starts one round', () => {
    const result = replay([
      ...three(),
      act('h', t('10:20'), { type: 'hand_back' }),
      act('h2', t('10:21'), { type: 'hand_back' }),
      seen('p5', t('10:41'), { activity: upTo(5), reviewers: reviewers([rok, 'unreviewed']) }),
    ]);
    expect(result.round).toBe(2);
    expect(shape(result).slice(-1)).toEqual(['waiting_for_review rok 10:20–… r2']);
  });

  it('UC-10: a hand-back with nothing to hand back changes nothing', () => {
    const two = promptEvents().slice(0, 2);
    expect(replay([...two, act('h', t('09:30'), { type: 'hand_back' })])).toEqual(replay(two));
  });

  it('UC-10 E2: a re-request in GitLab starts a new round at GitLab\'s time', () => {
    const result = replay(promptEvents().slice(0, 5));
    expect(shape(result).slice(-2)).toEqual(['with_author ana 10:00–10:40 r1', 'waiting_for_review rok 10:40–… r2']);
  });

  it('UC-10 E2: a re-request without an activity entry is placed when it was seen', () => {
    const result = replay([...three(), seen('x', t('10:45'), { activity: upTo(3), reviewers: reviewers([rok, 'unreviewed']), gitlabUpdatedAt: t('10:44') })]);
    expect(shape(result).slice(-2)).toEqual(['with_author ana 10:00–10:45 r1', 'waiting_for_review rok 10:45–… r2']);
  });

  it('UC-10: every hand-back starts a round', () => {
    const activity: Act[] = [
      ...history.slice(0, 5),
      ['review_submitted', rok, t('11:00')],
      ['review_requested', ana, t('11:20')],
    ];
    const result = replay([seen('a', t('12:00'), { activity: acts(activity), reviewers: reviewers([rok, 'unreviewed']) })]);
    expect(result.round).toBe(3);
    expect(shape(result).slice(-3)).toEqual([
      'waiting_for_review rok 10:40–11:00 r2',
      'with_author ana 11:00–11:20 r2',
      'waiting_for_review rok 11:20–… r3',
    ]);
  });

  it('UC-10 A1: a push without a hand-back leaves the MR with the author', () => {
    const result = replay(promptEvents().slice(0, 4));
    expect(result.state).toBe('with_author');
    expect(result.round).toBe(1);
  });

  it('UC-10 A2: approved with comments is ready to merge and starts no round', () => {
    const activity = acts([...history.slice(0, 2), ['review_submitted', rok, t('10:00')], ['approved', rok, t('10:00')]]);
    const result = replay([
      seen('a', t('10:05'), { activity, reviewers: reviewers([rok, 'approved']), approvedBy: [rok], approvalsStillRequired: 0 }),
    ]);
    expect(result.state).toBe('ready_to_merge');
    expect(result.round).toBe(1);
    // GitLab may record the comments a moment after the approval.
    const after = acts([...history.slice(0, 2), ['approved', rok, t('10:00')], ['review_submitted', rok, '2026-11-23T10:00:02.000Z']]);
    const later = replay([
      seen('a', t('10:05'), { activity: after, reviewers: reviewers([rok, 'approved']), approvedBy: [rok], approvalsStillRequired: 0 }),
    ]);
    expect(later.state).toBe('ready_to_merge');
    expect(later.round).toBe(1);
  });

  it('UC-10 E1: a push that removes approvals returns the MR to the approvers', () => {
    const result = replay(promptEvents().slice(0, 7));
    expect(shape(result).slice(-2)).toEqual(['ready_to_merge ana 11:00–11:30 r2', 'waiting_for_review rok 11:30–… r2']);
    expect(result.holder).toEqual({ kind: 'reviewers', people: [person(rok)] });
    // A push that leaves the approval in place changes nothing.
    const kept = replay([
      ...promptEvents().slice(0, 6),
      seen('k', t('11:31'), { activity: upTo(7), reviewers: reviewers([rok, 'approved']), approvedBy: [rok], approvalsStillRequired: 0 }),
    ]);
    expect(kept.state).toBe('ready_to_merge');
  });

  it('UC-10 E1: an approval removal that GitLab records is placed at its own time', () => {
    const activity = acts([...history.slice(0, 6), ['approval_removed', rok, t('11:10')]]);
    const result = replay([seen('a', t('13:00'), { activity, reviewers: reviewers([rok, 'unreviewed']) })]);
    expect(shape(result).slice(-2)).toEqual(['ready_to_merge ana 11:00–11:10 r2', 'waiting_for_review rok 11:10–… r2']);
  });
});

describe('UC-06 buildTimeline: the reviewer\'s answer', () => {
  const requested = acts(history.slice(0, 2));

  it('UC-06 A3: a review that is started but not submitted keeps the MR with the reviewer', () => {
    const result = replay([
      seen('a', t('09:11'), { activity: requested, reviewers: reviewers([rok, 'unreviewed']) }),
      seen('b', t('09:40'), { activity: requested, reviewers: reviewers([rok, 'review_started']), gitlabUpdatedAt: t('09:39') }),
    ]);
    expect(shape(result)).toEqual(['needs_reviewer nobody 09:00–09:10 r1', 'waiting_for_review rok 09:10–… r1']);
    // It does not count as a response.
    expect(result.firstResponseMinutes).toBeNull();
  });

  it('UC-06 A2: comments without approval pass the MR to the author', () => {
    const activity = acts([...history.slice(0, 2), ['review_submitted', rok, t('09:50')]]);
    const result = replay([seen('a', t('09:51'), { activity, reviewers: reviewers([rok, 'reviewed']) })]);
    expect(shape(result).slice(-1)).toEqual(['with_author ana 09:50–… r1']);
    expect(result.firstResponseMinutes).toBe(40);
    // The same seen as a reviewer state only, with no activity entry: placed when received.
    const untimed = replay([
      seen('a', t('09:11'), { activity: requested, reviewers: reviewers([rok, 'unreviewed']) }),
      seen('b', t('09:55'), { activity: requested, reviewers: reviewers([rok, 'reviewed']), gitlabUpdatedAt: t('09:54') }),
    ]);
    expect(shape(untimed).slice(-1)).toEqual(['with_author ana 09:55–… r1']);
    expect(untimed.firstResponseMinutes).toBe(45);
  });

  it('UC-06: a review submitted by someone who is not a named reviewer does not pass the MR to the author', () => {
    const activity = acts([...history.slice(0, 2), ['review_submitted', iva, t('09:50')], ['review_submitted', ana, t('09:55')]]);
    const result = replay([seen('a', t('10:00'), { activity, reviewers: reviewers([rok, 'unreviewed']) })]);
    expect(result.state).toBe('waiting_for_review');
    expect(result.firstResponseMinutes).toBeNull();
  });

  it('UC-06: first-response time and time in review are counted in working minutes', () => {
    const result = replay(promptEvents());
    expect(result.firstResponseMinutes).toBe(50); // 09:10 → 10:00
    expect(result.timeInReviewMinutes).toBe(100); // 50 + 20 + 30, across rounds
  });

  it('UC-06: two required approvals make each pending approver a holder', () => {
    const base = [...history.slice(0, 2)];
    const both = reviewers([rok, 'unreviewed'], [iva, 'unreviewed']);
    const result = replay([
      seen('a', t('09:11'), { activity: acts(base), reviewers: both, approvalsStillRequired: 2 }),
      seen('b', t('10:01'), {
        activity: acts([...base, ['approved', rok, t('10:00')]]),
        reviewers: reviewers([rok, 'approved'], [iva, 'unreviewed']),
        approvedBy: [rok],
        approvalsStillRequired: 1,
      }),
      seen('c', t('11:01'), {
        activity: acts([...base, ['approved', rok, t('10:00')], ['approved', iva, t('11:00')]]),
        reviewers: reviewers([rok, 'approved'], [iva, 'approved']),
        approvedBy: [rok, iva],
        approvalsStillRequired: 0,
      }),
    ]);
    expect(shape(result).slice(1)).toEqual([
      'waiting_for_review rok+iva 09:10–10:00 r1',
      'waiting_for_review iva 10:00–11:00 r1',
      'ready_to_merge ana 11:00–… r1',
    ]);
    expect(result.timeInReviewMinutes).toBe(110);
  });
});

describe('UC-05 buildTimeline: the named reviewer', () => {
  const ready = () => seen('a', t('09:01'), { activity: upTo(1) });

  it('UC-05: with no reviewer in Balto or GitLab the MR needs a reviewer and nobody holds it', () => {
    const result = replay([ready()]);
    expect(result.state).toBe('needs_reviewer');
    expect(result.holder).toEqual({ kind: 'nobody' });
    expect(result.namedReviewers).toEqual([]);
  });

  it('UC-05: a reviewer named in Balto holds the MR from the moment of the assignment', () => {
    const result = replay([ready(), act('n', t('09:05'), { type: 'assign_reviewer', reviewer: 'm-rok' }, 'm-ana')]);
    expect(shape(result)).toEqual(['needs_reviewer nobody 09:00–09:05 r1', 'waiting_for_review rok 09:05–… r1']);
    expect(result.namedReviewers).toEqual([{ memberId: 'm-rok', gitlabUsername: 'rok', name: '' }]);
    // Once GitLab shows the same person, nothing changes.
    const shown = replay([
      ready(),
      act('n', t('09:05'), { type: 'assign_reviewer', reviewer: 'm-rok' }),
      seen('b', t('09:20'), { activity: upTo(1), reviewers: reviewers([rok, 'unreviewed']), gitlabUpdatedAt: t('09:19') }),
    ]);
    expect(shape(shown)).toEqual(shape(result));
    expect(shown.namedReviewers).toEqual([person(rok)]);
  });

  it('UC-05: a reviewer Balto named, whom GitLab never showed on this MR, carries the name the team knows', () => {
    const named = [{ id: 'm-ana', gitlabUsername: 'ana' }, { id: 'm-rok', gitlabUsername: 'rok', name: 'Rok Novak' }];
    const result = replay([ready(), act('n', t('09:05'), { type: 'assign_reviewer', reviewer: 'm-rok' })], { members: named });
    expect(result.namedReviewers).toEqual([{ memberId: 'm-rok', gitlabUsername: 'rok', name: 'Rok Novak' }]);
  });

  it('UC-05: the approval of a reviewer named only in Balto counts', () => {
    const result = replay([
      ready(),
      act('n', t('09:05'), { type: 'assign_reviewer', reviewer: 'm-rok' }),
      seen('b', t('10:01'), { activity: acts([...history.slice(0, 1), ['approved', rok, t('10:00')]]), approvedBy: [rok], approvalsStillRequired: 0 }),
    ]);
    expect(shape(result).slice(-2)).toEqual(['waiting_for_review rok 09:05–10:00 r1', 'ready_to_merge ana 10:00–… r1']);
    expect(result.firstResponseMinutes).toBe(55);
  });

  it('UC-06 A5: a member who takes the MR over holds it although GitLab still shows the earlier reviewer', () => {
    const shown = { activity: upTo(1), reviewers: reviewers([iva, 'unreviewed']) };
    const result = replay([
      ready(),
      seen('b', t('09:10'), { ...shown, gitlabUpdatedAt: t('09:09') }),
      act('take', t('14:00'), { type: 'assign_reviewer', reviewer: 'm-rok' }, 'm-rok'),
      // GitLab's reviewer field has not changed: the take-over stands.
      seen('c', t('14:30'), { ...shown, gitlabUpdatedAt: t('14:29') }),
    ]);
    expect(shape(result)).toEqual([
      'needs_reviewer nobody 09:00–09:10 r1',
      'waiting_for_review iva 09:10–14:00 r1',
      'waiting_for_review rok 14:00–… r1',
    ]);
    expect(result.namedReviewers).toEqual([{ memberId: 'm-rok', gitlabUsername: 'rok', name: '' }]);
  });

  it('UC-06 A5, UC-05 E2: after a take-over, a reviewer GitLab shows later wins again', () => {
    const eva = user('eva');
    const result = replay([
      ready(),
      seen('b', t('09:10'), { activity: upTo(1), reviewers: reviewers([iva, 'unreviewed']), gitlabUpdatedAt: t('09:09') }),
      act('take', t('14:00'), { type: 'assign_reviewer', reviewer: 'm-rok' }, 'm-rok'),
      seen('c', t('15:00'), { activity: upTo(1), reviewers: reviewers([eva, 'unreviewed']), gitlabUpdatedAt: t('14:59') }),
    ]);
    expect(shape(result).slice(-2)).toEqual(['waiting_for_review rok 14:00–15:00 r1', 'waiting_for_review eva 15:00–… r1']);
  });

  const asked = () => seen('b', t('09:10'), { activity: upTo(1), reviewers: reviewers([iva, 'unreviewed']), gitlabUpdatedAt: t('09:09') });

  it('UC-07 A1: a commitment is the reviewer\'s first response, leaves the MR with them, and is reported with its round', () => {
    const result = replay([ready(), asked(), act('c', t('09:40'), { type: 'commit', reviewer: 'm-iva', promisedFor: t('15:00') }, 'm-iva')]);
    expect(shape(result).slice(-1)).toEqual(['waiting_for_review iva 09:10–… r1']);
    expect(result.firstResponseMinutes).toBe(30);
    expect(result.commitments).toEqual([{ memberId: 'm-iva', promisedFor: t('15:00'), round: 1, at: t('09:40') }]);
    expect(replay([ready()]).commitments).toEqual([]);
  });

  it('UC-07: a hand-off passes the MR to the new reviewer, who holds it from that moment, and counts as a response', () => {
    const result = replay([
      ready(),
      asked(),
      act('h', t('10:00'), { type: 'hand_off', from: 'm-iva', to: 'm-rok', reason: 'no_capacity' }, 'm-iva'),
      // GitLab's reviewer field still shows the earlier reviewer: the hand-off stands.
      seen('c', t('10:30'), { activity: upTo(1), reviewers: reviewers([iva, 'unreviewed']), gitlabUpdatedAt: t('10:29') }),
    ]);
    expect(shape(result).slice(-2)).toEqual(['waiting_for_review iva 09:10–10:00 r1', 'waiting_for_review rok 10:00–… r1']);
    expect(result.firstResponseMinutes).toBe(50);
    expect(result.handOffs).toEqual([{ from: 'm-iva', to: 'm-rok', reason: 'no_capacity', at: t('10:00') }]);
    // The time in review keeps running across the hand-off (UC-07 step 5).
    expect(result.timeInReviewMinutes).toBe(50 + 420);
  });

  it('UC-07 E1: a reviewer who returns the MR leaves it in "Needs reviewer", whatever GitLab still shows', () => {
    const result = replay([ready(), asked(), act('h', t('10:00'), { type: 'hand_off', from: 'm-iva', to: null, reason: null }, 'm-iva')]);
    expect(shape(result).slice(-2)).toEqual(['waiting_for_review iva 09:10–10:00 r1', 'needs_reviewer nobody 10:00–… r1']);
    expect(result.namedReviewers).toEqual([]);
  });

  it('UC-07: with two reviewers, the one who hands off is replaced and the other stays', () => {
    const result = replay([
      ready(),
      act('n', t('09:05'), { type: 'assign_reviewer', reviewer: 'm-iva', others: ['m-new'] }),
      act('h', t('10:00'), { type: 'hand_off', from: 'm-iva', to: 'm-rok', reason: 'wrong_person' }, 'm-iva'),
    ]);
    expect(result.namedReviewers.map((p) => p.memberId)).toEqual(['m-new', 'm-rok']);
  });

  it('UC-07 A2: a snooze is private and changes nothing on the timeline', () => {
    const plain = replay([ready(), asked()]);
    const snoozed = replay([ready(), asked(), act('s', t('09:30'), { type: 'snooze', member: 'm-iva', until: t('13:00') }, 'm-iva')]);
    expect(shape(snoozed)).toEqual(shape(plain));
    expect(snoozed.firstResponseMinutes).toBeNull();
  });

  it('UC-06 A3: a review started but not submitted leaves the MR with the reviewer, and the result says who started', () => {
    const result = replay([
      ready(),
      seen('b', t('09:10'), { activity: upTo(1), reviewers: reviewers([iva, 'review_started']), gitlabUpdatedAt: t('09:09') }),
    ]);
    expect(shape(result).slice(-1)).toEqual(['waiting_for_review iva 09:10–… r1']);
    expect(result.reviewStarted).toEqual([person(iva)]);
    expect(result.firstResponseMinutes).toBeNull();
    expect(replay([ready()]).reviewStarted).toEqual([]);
  });

  it('UC-05 E2: when GitLab shows another individual reviewer than Balto named, GitLab\'s wins', () => {
    const result = replay([
      ready(),
      act('n', t('09:05'), { type: 'assign_reviewer', reviewer: 'm-rok' }),
      seen('b', t('09:30'), { activity: upTo(1), reviewers: reviewers([iva, 'unreviewed']), gitlabUpdatedAt: t('09:29') }),
    ]);
    expect(shape(result)).toEqual([
      'needs_reviewer nobody 09:00–09:05 r1',
      'waiting_for_review rok 09:05–09:30 r1',
      'waiting_for_review iva 09:30–… r1',
    ]);
    expect(result.namedReviewers).toEqual([person(iva)]);
  });

  it('UC-05: a service account set as reviewer in GitLab is not a named reviewer', () => {
    const result = replay([seen('a', t('09:01'), { activity: upTo(1), reviewers: reviewers([user('ai-reviewer', true), 'reviewed']) })]);
    expect(result.state).toBe('needs_reviewer');
  });
});

describe('UC-04 buildTimeline: the accountable human', () => {
  it('UC-04 A2: for an MR opened by a service account the accountable human is the assignee', () => {
    const result = replay([seen('a', t('09:01'), { author: agent, assignees: [ana], draft: true })]);
    expect(result.agentAuthored).toBe(true);
    expect(result.accountableHuman).toEqual(person(ana));
    expect(result.holder).toEqual({ kind: 'author', person: person(ana) });
    expect(result.authorOutsideTeam).toBe(false);
  });

  it('UC-04 E5: a service account\'s MR with no assignee has holder nobody wherever the row says "author"', () => {
    const draft = replay([seen('a', t('09:01'), { author: agent, draft: true })]);
    expect(draft.accountableHuman).toBeNull();
    expect(draft.agentAuthored).toBe(true);
    expect(draft.state).toBe('draft');
    expect(draft.holder).toEqual({ kind: 'nobody' });
    expect(draft.intervals[0]?.workingMinutes).toBe(0);

    const failed = replay([seen('a', t('09:01'), { author: agent, pipeline: 'failed' })]);
    expect(failed.state).toBe('with_author');
    expect(failed.holder).toEqual({ kind: 'nobody' });

    // Once someone is assigned, they hold it.
    const owned = replay([
      seen('a', t('09:01'), { author: agent, pipeline: 'failed' }),
      seen('b', t('09:30'), { author: agent, pipeline: 'failed', assignees: [iva], gitlabUpdatedAt: t('09:29') }),
    ]);
    expect(shape(owned)).toEqual(['with_author nobody 09:01–09:30 r1', 'with_author iva 09:30–… r1']);
  });

  it('UC-04 A3: an author who is not a member of the team is tracked and flagged', () => {
    const guest = user('guest');
    const result = replay([seen('a', t('09:01'), { author: guest, draft: true })]);
    expect(result.accountableHuman).toEqual({ memberId: null, gitlabUsername: 'guest', name: 'Guest' });
    expect(result.authorOutsideTeam).toBe(true);
    expect(result.agentAuthored).toBe(false);
  });

  it('UC-04: GitLab usernames match members whatever their letter case', () => {
    const result = replay([seen('a', t('09:01'), { author: { username: 'Ana', name: 'Ana', isBot: false }, draft: true })]);
    expect(result.accountableHuman?.memberId).toBe('m-ana');
  });
});

describe('UC-04 buildTimeline: working minutes are counted in the holder\'s hours', () => {
  const withHours = (over: Partial<WorkingHours> = {}): WorkingHours => ({ ...utcHours, ...over });

  it('UC-04: each interval is counted in its own holder\'s working hours', () => {
    const byMember: Record<string, WorkingHours> = {
      'm-ana': withHours({ pattern: weekdays('09:00', '17:00') }), // 08:00–16:00 UTC in November
      'm-rok': withHours({ pattern: weekdays('15:00', '23:00') }), // 14:00–22:00 UTC in November
    };
    const activity = acts([
      ['marked_ready', ana, t('07:00')],
      ['review_requested', ana, t('09:00')],
      ['changes_requested', rok, t('15:00')],
    ]);
    const result = buildTimeline({
      events: [seen('a', t('15:01'), { activity, reviewers: reviewers([rok, 'requested_changes']) })],
      members,
      hours: (member) => byMember[member] ?? utcHours,
      now: t('18:00'),
    });
    expect(shape(result)).toEqual([
      'needs_reviewer nobody 07:00–09:00 r1',
      'waiting_for_review rok 09:00–15:00 r1',
      'with_author ana 15:00–… r1',
    ]);
    // Unowned time in the author's hours (08:00–09:00), review in Rok's (14:00–15:00),
    // and the open interval up to `now` in Ana's (15:00–16:00).
    expect(result.intervals.map((i) => i.workingMinutes)).toEqual([60, 60, 60]);
    expect(result.firstResponseMinutes).toBe(60);
    expect(result.timeInReviewMinutes).toBe(60);
  });

  it('UC-12: time off pauses the holder\'s clock', () => {
    const off = withHours({ timeOff: [{ startsAt: t('10:00'), endsAt: t('12:00') }] });
    const result = buildTimeline({
      events: promptEvents().slice(0, 2),
      members,
      hours: (member) => (member === 'm-rok' ? off : utcHours),
      now: t('13:00'),
    });
    expect(result.intervals[1]?.workingMinutes).toBe(110); // 09:10–10:00 and 12:00–13:00
  });

  it('UC-04 A3: someone outside the team is counted Monday to Friday, 09:00–17:00 Bern time, and never looked up', () => {
    const guest = user('guest');
    const asked: string[] = [];
    const result = buildTimeline({
      events: [seen('a', t('07:00'), { author: guest, draft: true })],
      members,
      hours: (member) => {
        asked.push(member);
        return utcHours;
      },
      now: t('10:30'),
    });
    // 09:00 in Bern is 08:00Z in November: 08:00Z–10:30Z.
    expect(result.intervals[0]?.workingMinutes).toBe(150);
    expect(asked).toEqual([]);
  });

  it('UC-04: the open interval is counted up to `now`, and `now` is only ever the argument', () => {
    const events = promptEvents().slice(0, 2);
    expect(replay(events, { now: t('09:40') }).intervals[1]?.workingMinutes).toBe(30);
    expect(replay(events, { now: t('16:10') }).intervals[1]?.workingMinutes).toBe(420);
    expect(replay(events, { now: t('08:00') }).intervals[1]?.workingMinutes).toBe(0);
    expect(replay(events, { now: t('16:10') }).intervals[1]?.endedAt).toBeNull();
  });
});

describe('UC-16 buildTimeline: lane and automated checks as inputs', () => {
  const findings = { open: 2, answered: 0, criticalDismissed: 0 };
  const ready = (over: Partial<MrObservation> = {}) =>
    seen('a', t('09:11'), { activity: upTo(2), reviewers: reviewers([rok, 'unreviewed']), ...over });

  it('UC-16: before Phase 2 the automated checks are the pipeline only', () => {
    const result = replay([ready({ aiFindings: findings, hasEvidenceBlock: false })]);
    expect(result.state).toBe('waiting_for_review');
  });

  it('UC-16: with AI checks on, an open finding or a missing evidence block keeps the MR with the author', () => {
    expect(replay([ready({ aiFindings: findings, hasEvidenceBlock: true })], { aiChecksEnabled: true }).state).toBe('with_author');
    expect(replay([ready({ hasEvidenceBlock: false })], { aiChecksEnabled: true }).state).toBe('with_author');
    expect(replay([ready({ hasEvidenceBlock: true })], { aiChecksEnabled: true }).state).toBe('waiting_for_review');
  });

  it('UC-16 A3: an MR marked urgent skips the AI parts from that moment', () => {
    const result = replay([ready({ aiFindings: findings }), act('u', t('09:30'), { type: 'mark_urgent' })], { aiChecksEnabled: true });
    expect(shape(result)).toEqual(['with_author ana 09:00–09:30 r1', 'waiting_for_review rok 09:30–… r1']);
  });

  it('UC-04: the lane is an input; in the Low lane a ready MR goes straight to ready to merge', () => {
    expect(replay([seen('a', t('09:01'), { activity: upTo(1) })], { lane: 'low' }).state).toBe('ready_to_merge');
    expect(replay([seen('a', t('09:01'), { activity: upTo(1) })], { lane: 'sensitive' }).state).toBe('needs_reviewer');
    expect(replay([seen('a', t('09:01'), { activity: upTo(1) })]).state).toBe('needs_reviewer');
  });
});
