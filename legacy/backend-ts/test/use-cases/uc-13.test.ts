import { describe, expect, it } from 'vitest';
import { percentile } from '../../src/core/insights/percentiles';
import { importStateOf, weekStart } from '../../src/core/insights/baseline';
import { CLIENT, createHarness, observation, user } from '../support/harness';

type Harness = Awaited<ReturnType<typeof createHarness>>;

/** A merged MR: review requested, approved after `reviewHours` working hours, merged soon after. */
function merged(iid: number, day: string, reviewHours: number, extra: Parameters<typeof observation>[0] = {}) {
  const requested = new Date(`${day}T09:00:00.000Z`);
  const approved = new Date(requested.getTime() + reviewHours * 60 * 60 * 1000);
  const mergedAt = new Date(approved.getTime() + 10 * 60 * 1000);
  return observation({
    iid,
    state: 'merged',
    reviewers: [{ user: user('ana', 'Ana Member'), state: 'approved' }],
    approvedBy: [user('ana', 'Ana Member')],
    approvalsStillRequired: 0,
    gitlabUpdatedAt: mergedAt.toISOString(),
    trigger: 'history_import',
    activity: [
      { kind: 'review_requested', actor: user('teo'), at: requested.toISOString() },
      { kind: 'commented', actor: user('ana'), at: new Date(approved.getTime() - 60_000).toISOString() },
      { kind: 'approved', actor: user('ana'), at: approved.toISOString() },
      { kind: 'merged', actor: user('teo'), at: mergedAt.toISOString() },
    ],
    ...extra,
  });
}

async function teamWithHistory(count: number) {
  const h: Harness = await createHarness();
  const team = await h.teamWithProject();
  const ana = await h.join(team.invite, 'ana@company.com');
  await ana.agent.patch(`/api/app/members/${ana.memberId}`).set(CLIENT).send({ gitlabUsername: 'ana' }).expect(200);
  // Mondays to Fridays of the two weeks before "now" (Monday 23 November 2026).
  const days = ['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20'];
  const observations = Array.from({ length: count }, (_, i) => merged(i + 1, days[i % days.length] as string, 1 + (i % 5)));
  await h.send(team.token.secret, observations).expect(200);
  return { h, team };
}

describe('UC-13 Review team health: the baseline', () => {
  it('UC-13: percentiles use the nearest rank', () => {
    expect(percentile([], 75)).toBeNull();
    expect(percentile([10], 90)).toBe(10);
    expect(percentile([1, 2, 3, 4], 75)).toBe(3);
    expect(percentile([5, 1, 4, 2, 3, 6, 7, 8, 9, 10], 90)).toBe(9);
  });

  it('UC-13: a week starts on Monday', () => {
    expect(weekStart('2026-11-22T23:00:00.000Z')).toBe('2026-11-16'); // a Sunday
    expect(weekStart('2026-11-23T00:00:00.000Z')).toBe('2026-11-23');
  });

  it('UC-13: per week, first-response time and time in review at the 75th and 90th percentile, in working minutes', async () => {
    const { team } = await teamWithHistory(20);
    const baseline = (await team.agent.get('/api/app/insights/baseline').expect(200)).body;
    expect(baseline.mrCount).toBe(20);
    expect(baseline.enoughData).toBe(true);
    expect(baseline.weeks.map((w: { weekStart: string }) => w.weekStart)).toEqual(['2026-11-09', '2026-11-16']);
    const week = baseline.weeks[0];
    expect(week.mrCount).toBe(10);
    // Reviews took 1 to 5 working hours, two of each per week.
    expect(week.speed).toMatchObject({ firstResponseP75: 240, firstResponseP90: 300, timeInReviewP75: 240, timeInReviewP90: 300, shareOver24h: 0 });
    expect(baseline.whereTimeWent.reviewer).toBe(20 * 3 * 60);
  });

  it('UC-13: every speed number comes with its health checks (constitution article 6)', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const rushed = merged(1, '2026-11-17', 0, { changedLines: 800 });
    rushed.activity = rushed.activity.filter((a) => a.kind !== 'commented'); // approved at once, without a comment
    await h.send(team.token.secret, [rushed, merged(2, '2026-11-17', 2)]).expect(200);
    const baseline = (await team.agent.get('/api/app/insights/baseline').expect(200)).body;
    expect(baseline.weeks[0].health).toEqual({ approvalsWithoutComments: 1, approvalsWithinAMinute: 1 });
    for (const week of baseline.weeks) expect(week.health).toBeDefined();
  });

  it('UC-13 E1: with fewer than 20 MRs, counts and the MRs are returned instead of percentiles', async () => {
    const { team } = await teamWithHistory(19);
    const baseline = (await team.agent.get('/api/app/insights/baseline').expect(200)).body;
    expect(baseline.enoughData).toBe(false);
    expect(baseline.weeks.every((w: { speed: unknown; mrCount: number }) => w.speed === null && w.mrCount > 0)).toBe(true);
    expect(baseline.slowest.length).toBeGreaterThan(0);
  });

  it('UC-13 step 2: the slowest MRs come first', async () => {
    const { team } = await teamWithHistory(20);
    const baseline = (await team.agent.get('/api/app/insights/baseline').expect(200)).body;
    const minutes = baseline.slowest.map((mr: { timeInReviewMinutes: number }) => mr.timeInReviewMinutes);
    expect(minutes[0]).toBe(300);
    expect([...minutes].sort((a, b) => b - a)).toEqual(minutes);
    expect(baseline.slowest).toHaveLength(10);
  });

  it('UC-13 A2: the numbers can be split by agent-authored and human-authored', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    await h.send(team.token.secret, [merged(1, '2026-11-17', 1), merged(2, '2026-11-17', 2, { author: user('agent-bot', 'Agent', true), assignees: [user('teo', 'Teo Admin')] })]).expect(200);
    expect((await team.agent.get('/api/app/insights/baseline?authored=agent').expect(200)).body.mrCount).toBe(1);
    expect((await team.agent.get('/api/app/insights/baseline?authored=human').expect(200)).body.mrCount).toBe(1);
    expect((await team.agent.get('/api/app/insights/baseline').expect(200)).body.mrCount).toBe(2);
  });

  it('UC-13 A8: every number can be filtered to one project', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const web = await team.agent.post('/api/app/projects').set(CLIENT).send({ gitlabPath: 'payments/web' }).expect(200);
    await h.send(team.token.secret, [merged(1, '2026-11-17', 1), merged(2, '2026-11-17', 2, { projectPath: 'payments/web', webUrl: 'https://gitlab.company.com/payments/web/-/merge_requests/2' })]).expect(200);
    const filtered = (await team.agent.get(`/api/app/insights/baseline?projects=${web.body.id}`).expect(200)).body;
    expect(filtered.mrCount).toBe(1);
    expect(filtered.slowest[0].projectName).toBe('web');
  });

  it('UC-13 E3: the running week is marked partial', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    h.setNow('2026-11-25T12:00:00.000Z');
    await h.send(team.token.secret, [merged(1, '2026-11-17', 1), merged(2, '2026-11-24', 1)]).expect(200);
    const baseline = (await team.agent.get('/api/app/insights/baseline').expect(200)).body;
    expect(baseline.weeks.map((w: { partial: boolean }) => w.partial)).toEqual([false, true]);
  });

  it('UC-01 E7, UC-13 E3: while a history import runs the baseline is partial, with how far it has come', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    h.setNow('2026-11-25T12:00:00.000Z');
    await h.send(team.token.secret, [merged(1, '2026-11-17', 1)], { historyImport: { projectPath: 'payments/api', read: 60, total: 100, done: false } }).expect(200);
    const running = (await team.agent.get('/api/app/insights/baseline').expect(200)).body;
    expect(running.historyImport).toEqual({ percent: 60, done: false });
    expect(running.weeks.map((w: { partial: boolean }) => w.partial)).toEqual([true]);

    // Interrupted and continued later: the progress picks up where it stopped, and completes.
    await h.send(team.token.secret, [merged(2, '2026-11-18', 1)], { historyImport: { projectPath: 'payments/api', read: 100, total: 100, done: true } }).expect(200);
    const done = (await team.agent.get('/api/app/insights/baseline').expect(200)).body;
    expect(done.historyImport).toEqual({ percent: 100, done: true });
    expect(done.weeks.map((w: { partial: boolean }) => w.partial)).toEqual([false]);
  });

  it('UC-01 E7: without an import the baseline names none, and progress for an untracked project is ignored', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    await h.send(team.token.secret, [merged(1, '2026-11-17', 1)], { historyImport: { projectPath: 'other/project', read: 1, total: 2, done: false } }).expect(200);
    const baseline = (await team.agent.get('/api/app/insights/baseline').expect(200)).body;
    expect(baseline.historyImport).toBeNull();
  });

  it('UC-01 E7: the import percentage needs every total, and never shows 100 before it is done', () => {
    expect(importStateOf([])).toBeNull();
    expect(importStateOf([{ read: 5, total: null, done: false }])).toEqual({ percent: null, done: false });
    expect(importStateOf([{ read: 100, total: 100, done: false }])).toEqual({ percent: 99, done: false });
    expect(importStateOf([{ read: 10, total: 40, done: false }, { read: 30, total: 30, done: true }])).toEqual({ percent: 57, done: false });
  });

  it("UC-13: the baseline holds team numbers only: no person's name or speed", async () => {
    const { team } = await teamWithHistory(20);
    const text = JSON.stringify((await team.agent.get('/api/app/insights/baseline').expect(200)).body);
    expect(text).not.toMatch(/Ana|Teo|memberId|reviewer"\s*:\s*"/);
  });

  it("UC-13: another team's MRs are not counted", async () => {
    const { h } = await teamWithHistory(20);
    const other = await h.createTeam({ email: 'eve@other.com', name: 'Other', domains: [] });
    expect((await other.agent.get('/api/app/insights/baseline').expect(200)).body.mrCount).toBe(0);
  });
});
