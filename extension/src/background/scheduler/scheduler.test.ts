import { describe, expect, it } from 'vitest';
import { fakeArea } from '../../../test/fake_chrome.js';
import { GITLAB, observation } from '../../../test/observation.js';
import type { GitLabReader, MergedPortion, ReaderFailure } from '../../content/readers/gitlab_reader.js';
import type { MrObservation } from '../guard/guard.js';
import type { FreshLook } from '../sync/client.js';
import type { SendOptions } from '../service.js';
import { NOT_CONNECTED, type GitLabProblem, type HistoryProgress, type Status } from '../status.js';
import { createHistoryImport } from './history.js';
import { ALARMS, CLICK_WAITS_MS, createScheduler } from './scheduler.js';

const CONNECTED: Status = {
  connection: { memberFirstName: 'Teo', teamName: 'Payments', isAdmin: false, gitlabUrl: GITLAB, jiraUrl: null, projectPaths: ['payments/api'] },
  problem: null,
  lastSync: null,
};
const mr = (iid: number, over: Partial<MrObservation> = {}) => observation({ iid, webUrl: `${GITLAB}/payments/api/-/merge_requests/${iid}`, ...over });

type Sent = { observations: unknown[]; options: SendOptions };

/** A fake GitLab reader over a set of MRs, recording what it was asked. */
function fakeReader(over: { shape?: (iid: number) => Partial<MrObservation>; open?: number[]; failure?: ReaderFailure | null; merged?: (page: number) => MergedPortion | ReaderFailure; failOn?: (iid: number) => ReaderFailure | null } = {}) {
  const asked: string[] = [];
  const reader: GitLabReader = {
    version: 'rest-test',
    currentUser: async () => ({ username: 'teo', name: 'Teo', isBot: false }),
    gitlabVersion: async () => '19.6.0',
    async readMergeRequest(projectPath, iid, trigger) {
      asked.push(`mr ${projectPath}!${iid} ${trigger}`);
      if (over.failure) return over.failure;
      return over.failOn?.(iid) ?? mr(iid, { ...over.shape?.(iid), trigger });
    },
    async readOverview(projectPath, options = {}) {
      asked.push(`overview ${projectPath} ${options.trigger}`);
      if (over.failure) return over.failure;
      const open = over.open ?? [1, 2];
      return { observations: open.map((iid) => mr(iid, { trigger: options.trigger ?? 'overview' })), complete: true, failures: [] };
    },
    async listMerged(projectPath, since, page) {
      asked.push(`merged ${projectPath} ${since} ${page}`);
      return over.merged?.(page) ?? { iids: [], total: 0, nextPage: null };
    },
  };
  return { reader, asked };
}

function setup(readerOver: Parameters<typeof fakeReader>[0] = {}, status: Status = CONNECTED) {
  const clock = { now: new Date('2026-11-23T09:00:00.000Z') };
  const { reader, asked } = fakeReader(readerOver);
  const state = { status: structuredClone(status) };
  const sent: Sent[] = [];
  const problems: (GitLabProblem | null)[] = [];
  const calls: string[] = [];
  const answer = { freshLooks: [] as FreshLook[], wanted: [] as FreshLook[], blocked: false };
  const service = {
    status: async () => state.status,
    async sendObservations(observations: readonly unknown[], options: SendOptions = {}) {
      sent.push({ observations: [...observations], options });
      if (answer.blocked) return { sent: 0 as const, same: 0 as const, dropped: observations.length, freshLooks: [] as [], blocked: 'unreachable' as const };
      const looks = answer.freshLooks;
      answer.freshLooks = [];
      return { sent: observations.length, same: 0, dropped: 0, freshLooks: looks };
    },
    flushQueue: async () => (calls.push('flush'), null),
    freshLooksWanted: async () => (calls.push('fresh'), answer.wanted.splice(0)),
    gitlabProblem: async (p: GitLabProblem | null) => void problems.push(p),
    reading: async () => undefined,
    history: async (h: HistoryProgress[]) => void (state.status = { ...state.status, history: h }),
  };
  const tabs: { url?: string }[] = [];
  const area = fakeArea();
  const history = createHistoryImport({ area, service, reader: async () => reader, now: () => clock.now });
  const waits: number[] = [];
  const scheduler = createScheduler({ service, reader: async (s) => (s.connection?.gitlabUrl ? reader : null), openTabs: async () => tabs, history, now: () => clock.now, wait: async (ms) => void waits.push(ms) });
  const advance = (minutes: number) => (clock.now = new Date(clock.now.getTime() + minutes * 60_000));
  return { scheduler, history, asked, sent, problems, calls, answer, tabs, advance, state, area, service, reader, waits };
}

describe('T0.24: reading when a page of the team\'s GitLab opens', () => {
  it('UC-24 A1: an MR page is read and sent at once, with who is signed in to GitLab', async () => {
    const { scheduler, asked, sent } = setup();
    await scheduler.pageOpened(`${GITLAB}/payments/api/-/merge_requests/12`);
    expect(asked).toEqual(['mr payments/api!12 page_open']);
    expect(sent[0]?.options.gitlabUser).toEqual({ username: 'teo', name: 'Teo', isBot: false });
  });

  it('UC-24 step 1 to 3: the MR overview is read in full and sent as a complete snapshot', async () => {
    const { scheduler, asked, sent } = setup();
    await scheduler.pageOpened(`${GITLAB}/payments/api/-/merge_requests`);
    expect(asked).toEqual(['overview payments/api overview']);
    expect(sent[0]?.options).toMatchObject({ complete: true, projectPath: 'payments/api' });
  });

  it('UC-24 step 4: the MRs Balto asks about in its answer are read and sent', async () => {
    const { scheduler, asked, sent, answer } = setup();
    answer.freshLooks = [{ webUrl: `${GITLAB}/payments/api/-/merge_requests/9`, projectPath: 'payments/api', iid: 9, reason: 'missing_from_snapshot' }];
    await scheduler.pageOpened(`${GITLAB}/payments/api/-/merge_requests`);
    expect(asked).toContain('mr payments/api!9 fresh_look');
    expect(sent).toHaveLength(2);
  });

  it('UC-24 A6, E5: an untracked project, another address and other pages are not read at all', async () => {
    const { scheduler, asked } = setup();
    await scheduler.pageOpened(`${GITLAB}/infra/x/-/merge_requests/1`);
    await scheduler.pageOpened('https://gitlab.other.test/payments/api/-/merge_requests/1');
    await scheduler.pageOpened(`${GITLAB}/payments/api/-/issues/1`);
    expect(asked).toEqual([]);
  });

  it('nothing is read while not connected', async () => {
    const { scheduler, asked } = setup({}, NOT_CONNECTED);
    await scheduler.pageOpened(`${GITLAB}/payments/api/-/merge_requests/12`);
    await scheduler.minute();
    await scheduler.refresh();
    expect(asked).toEqual([]);
  });

  it('UC-24 E1: not signed in to GitLab is shown, and nothing is sent', async () => {
    const { scheduler, sent, problems } = setup({ failure: { kind: 'not_signed_in', detail: 'x' } });
    await scheduler.pageOpened(`${GITLAB}/payments/api/-/merge_requests/12`);
    expect(problems).toEqual([{ kind: 'not_signed_in' }]);
    expect(sent).toEqual([]);
  });

  it('UC-24 E2: "reader out of date" is reported with the GitLab version; a clean read clears it', async () => {
    const { scheduler, problems } = setup({ failOn: (iid) => (iid === 12 ? { kind: 'reader_out_of_date', detail: 'Cannot find the pipeline.' } : null) });
    await scheduler.pageOpened(`${GITLAB}/payments/api/-/merge_requests/12`);
    expect(problems).toEqual([{ kind: 'reader_out_of_date', detail: 'Cannot find the pipeline.', gitlabVersion: '19.6.0' }]);
    await scheduler.pageOpened(`${GITLAB}/payments/api/-/merge_requests/13`);
    expect(problems.at(-1)).toBeNull();
  });

  it('UC-24 E7: an MR the member cannot see is left out quietly', async () => {
    const { scheduler, sent, problems } = setup({ failure: { kind: 'not_visible', detail: 'x' } });
    await scheduler.pageOpened(`${GITLAB}/payments/api/-/merge_requests/12`);
    expect(sent).toEqual([]);
    expect(problems).toEqual([]);
  });
});

describe('T0.24 AC3: fresh looks about once a minute, background refresh every ten minutes', () => {
  it('UC-24 A4: each minute the MRs Balto wants seen are read as fresh looks', async () => {
    const { scheduler, asked, answer, calls } = setup();
    answer.wanted.push({ webUrl: `${GITLAB}/payments/api/-/merge_requests/5`, projectPath: 'payments/api', iid: 5, reason: 'before_reminder' });
    await scheduler.alarm(ALARMS.minute);
    expect(calls).toEqual(['flush', 'fresh']);
    expect(asked).toEqual(['mr payments/api!5 fresh_look']);
  });

  it('UC-24 E3: each minute, what was kept while Balto was out of reach is sent', async () => {
    const { scheduler, calls } = setup();
    await scheduler.minute();
    expect(calls[0]).toBe('flush');
  });

  it('UC-24 A3: an MR page left open is read again after five minutes, not before', async () => {
    const { scheduler, asked, tabs, advance } = setup();
    tabs.push({ url: `${GITLAB}/payments/api/-/merge_requests/12` }, { url: 'https://example.test/' });
    await scheduler.pageOpened(`${GITLAB}/payments/api/-/merge_requests/12`);
    advance(4);
    await scheduler.minute();
    expect(asked).toHaveLength(1);
    advance(1);
    await scheduler.minute();
    expect(asked).toEqual(['mr payments/api!12 page_open', 'mr payments/api!12 page_open']);
  });

  it('UC-24 A3: a tab shown again is read, unless it was read in the last minute', async () => {
    const { scheduler, asked, advance } = setup();
    const link = `${GITLAB}/payments/api/-/merge_requests/12`;
    await scheduler.pageOpened(link);
    await scheduler.tabShown(link);
    expect(asked).toHaveLength(1);
    advance(2);
    await scheduler.tabShown(link);
    expect(asked).toHaveLength(2);
  });

  it('UC-24 A5: every ten minutes the open MRs of every tracked project are read, with no tab open', async () => {
    const { scheduler, asked, sent } = setup();
    await scheduler.alarm(ALARMS.refresh);
    expect(asked).toEqual(['overview payments/api background']);
    expect(sent[0]?.options).toMatchObject({ complete: true, projectPath: 'payments/api' });
  });

  it('UC-24 A5: a member who switched background refresh off gets none', async () => {
    const { scheduler, asked } = setup({}, { ...CONNECTED, backgroundRefresh: false });
    await scheduler.alarm(ALARMS.refresh);
    expect(asked).toEqual([]);
  });

  it('a run still going is not started twice', async () => {
    const { scheduler, asked } = setup();
    await Promise.all([scheduler.refresh(), scheduler.refresh()]);
    expect(asked).toHaveLength(1);
  });
});

describe('T0.24 AC4: the history import reads 90 days in portions and continues after an interruption', () => {
  const portions: Record<number, MergedPortion> = {
    1: { iids: [1, 2], total: 5, nextPage: 2 },
    2: { iids: [3, 4], total: 5, nextPage: 3 },
    3: { iids: [5], total: 5, nextPage: null },
  };

  it('UC-01 step 8: reads the merged MRs since 90 days ago, sends each portion with its progress', async () => {
    const { history, asked, sent, state } = setup({ merged: (page) => portions[page]! });
    await history.start('payments/api');
    expect(asked[0]).toBe('merged payments/api 2026-08-25T09:00:00.000Z 1');
    expect(asked.filter((a) => a.startsWith('mr')).every((a) => a.endsWith('history_import'))).toBe(true);
    expect(sent.map((s) => s.options.historyImport)).toEqual([
      { projectPath: 'payments/api', read: 2, total: 5, done: false },
      { projectPath: 'payments/api', read: 4, total: 5, done: false },
      { projectPath: 'payments/api', read: 5, total: 5, done: true },
    ]);
    expect(state.status.history).toEqual([{ projectPath: 'payments/api', read: 5, total: 5, done: true, stopped: null }]);
  });

  it('UC-01 E7: interrupted by GitLab slowing down, it continues from the next portion later', async () => {
    let slow = false;
    const first = setup({ merged: (page) => (slow && page === 2 ? { kind: 'gitlab_unavailable', detail: '429' } : portions[page]!) });
    slow = true;
    await first.history.start('payments/api');
    expect(first.state.status.history?.[0]).toMatchObject({ read: 2, done: false, stopped: 'GitLab is slow or out of reach. Continuing later.' });
    // Chrome restarted: a new import over the same storage picks up at portion 2.
    slow = false;
    const again = createHistoryImport({ area: first.area, service: first.service, reader: async () => first.reader, now: () => new Date('2026-11-23T10:00:00.000Z') });
    await again.continueAll();
    expect(first.asked.filter((a) => a.startsWith('merged')).map((a) => a.split(' ').pop())).toEqual(['1', '2', '2', '3']);
    expect(first.state.status.history?.[0]).toMatchObject({ read: 5, done: true, stopped: null });
  });

  it('UC-01 E7: with Balto out of reach the portion is read again later, not skipped', async () => {
    const { history, answer, asked, state } = setup({ merged: (page) => portions[page]! });
    answer.blocked = true;
    await history.start('payments/api');
    expect(state.status.history?.[0]).toMatchObject({ read: 0, stopped: 'Balto cannot be reached. Continuing later.' });
    answer.blocked = false;
    await history.continueAll();
    expect(asked.filter((a) => a.startsWith('merged')).map((a) => a.split(' ').pop())).toEqual(['1', '1', '2', '3']);
  });

  it('UC-01 E8: a project the member cannot see is not imported and not tried again', async () => {
    const { history, asked, state } = setup({ merged: () => ({ kind: 'not_visible', detail: '404' }) });
    await history.start('payments/api');
    await history.continueAll();
    expect(asked).toHaveLength(1);
    expect(state.status.history?.[0]).toMatchObject({ done: true, stopped: 'You cannot see this project in GitLab, so its history is not imported.' });
  });

  it('UC-24 E7: a merged MR the member cannot see is left out; the import goes on', async () => {
    const { history, sent } = setup({ merged: (page) => portions[page]!, failOn: (iid) => (iid === 2 ? { kind: 'not_visible', detail: '404' } : null) });
    await history.start('payments/api');
    expect(sent[0]?.observations).toHaveLength(1);
    expect(sent.at(-1)?.options.historyImport).toMatchObject({ done: true });
  });

  it('the minute alarm continues an unfinished import', async () => {
    let calls = 0;
    const { history, scheduler, state } = setup({ merged: (page) => (calls++ === 1 ? { kind: 'gitlab_unavailable', detail: '429' } : portions[page]!) });
    await history.start('payments/api');
    expect(state.status.history?.[0]?.done).toBe(false);
    await scheduler.minute();
    expect(state.status.history?.[0]).toMatchObject({ read: 5, done: true });
  });
});

describe('T1.14: a click on one of GitLab\'s own controls', () => {
  const link = `${GITLAB}/payments/api/-/merge_requests/12`;

  it('UC-24 A2: after a click the MR is read again until GitLab shows the change, and that is sent at once', async () => {
    let reads = 0;
    // GitLab shows the MR as ready from the fourth read on: the page read, then two reads too early.
    const { scheduler, asked, sent, waits } = setup({ shape: () => ({ draft: (reads += 1) < 4 }) });
    await scheduler.pageOpened(link);
    expect(await scheduler.clicked(link)).toBe(true);
    expect(asked).toEqual(['mr payments/api!12 page_open', 'mr payments/api!12 click', 'mr payments/api!12 click', 'mr payments/api!12 click']);
    expect(waits).toEqual(CLICK_WAITS_MS.slice(0, 3));
    expect(sent).toHaveLength(2);
    expect(sent[1]?.observations).toMatchObject([{ iid: 12, draft: false, trigger: 'click' }]);
  });

  it('UC-25 E1: a click that did not take effect in GitLab reports nothing', async () => {
    const { scheduler, asked, sent } = setup({ shape: () => ({ draft: true }) });
    await scheduler.pageOpened(link);
    expect(await scheduler.clicked(link)).toBe(false);
    expect(asked.filter((a) => a.endsWith('click'))).toHaveLength(CLICK_WAITS_MS.length);
    expect(sent).toHaveLength(1);
  });

  it('UC-24 A2: with no earlier read to compare with, what GitLab shows after the click is sent once', async () => {
    const { scheduler, asked, sent } = setup();
    expect(await scheduler.clicked(link)).toBe(true);
    expect(asked).toEqual(['mr payments/api!12 click']);
    expect(sent).toHaveLength(1);
  });

  it('UC-24 A2: a second click while the first is still followed starts no second round of reads', async () => {
    const { scheduler, asked, sent } = setup({ shape: () => ({ draft: true }) });
    await scheduler.pageOpened(link);
    const [first, second] = await Promise.all([scheduler.clicked(link), scheduler.clicked(link)]);
    expect([first, second]).toEqual([false, false]);
    expect(asked.filter((a) => a.endsWith('click'))).toHaveLength(CLICK_WAITS_MS.length);
    expect(sent).toHaveLength(1);
  });

  it('UC-24 E5: a click on a page outside the tracked projects reads nothing', async () => {
    const { scheduler, asked, waits } = setup();
    expect(await scheduler.clicked(`${GITLAB}/infra/x/-/merge_requests/1`)).toBe(false);
    expect(await scheduler.clicked(`${GITLAB}/payments/api/-/merge_requests`)).toBe(false);
    expect(asked).toEqual([]);
    expect(waits).toEqual([]);
  });
});
