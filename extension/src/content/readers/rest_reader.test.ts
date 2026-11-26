import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { guardObservation } from '../../background/guard/guard.js';
import { isFailure, type GitLabReader } from './gitlab_reader.js';
import { createRestReader, type GitLabGet } from './rest_reader.js';

const api = join(__dirname, '..', '..', '..', 'test', 'fixtures', 'gitlab-latest', 'api');
const load = (file: string): unknown => JSON.parse(readFileSync(join(api, file), 'utf8'));
const BASE = 'https://gitlab.com';
const PROJECT = 'gitlab-org/gitlab-runner';
const MR = `/api/v4/projects/${encodeURIComponent(PROJECT)}/merge_requests`;
const BOTS = new Set([21826781]);

type Answer = { status: number; body?: unknown; next?: string };
type Route = (path: string) => Answer | undefined;

/** A fake GitLab answering from the recorded fixtures. Records every path asked for. */
function fakeGitLab(over: Route = () => undefined, signedIn = true) {
  const asked: string[] = [];
  const get: GitLabGet = async (path) => {
    asked.push(path);
    const route: Answer = over(path) ?? ((): Answer => {
      const bare = path.split('?')[0] ?? '';
      if (!signedIn) return { status: 401, body: { message: '401 Unauthorized' } };
      if (bare === '/api/v4/user') return { status: 200, body: { id: 1, username: 'teo', name: 'Teo' } };
      if (bare === '/api/v4/version') return { status: 200, body: { version: '19.6.0', revision: 'x' } };
      const user = /^\/api\/v4\/users\/(\d+)$/.exec(bare);
      if (user) return { status: 200, body: { id: Number(user[1]), username: 'x', name: 'x', bot: BOTS.has(Number(user[1])) } };
      if (bare === MR) return { status: 200, body: load('merge_requests.opened.json') };
      if (bare === `${MR}/7900`) return { status: 200, body: load('merge_request.json') };
      if (/\/merge_requests\/\d+$/.test(bare)) {
        const iid = Number(bare.split('/').pop());
        const listed = (load('merge_requests.opened.json') as { iid: number }[]).find((m) => m.iid === iid);
        return listed ? { status: 200, body: listed } : { status: 404, body: { message: '404 Not found' } };
      }
      if (bare.endsWith('/reviewers')) return { status: 200, body: load('reviewers.json') };
      if (bare.endsWith('/approvals')) return { status: 200, body: load('approvals.json') };
      if (bare.endsWith('/notes')) return { status: 200, body: load('notes.json') };
      return { status: 404, body: { message: '404 Not found' } };
    })();
    return { status: route.status, header: (name) => (name === 'x-next-page' ? (route.next ?? null) : null), json: async () => route.body };
  };
  return { get, asked };
}

const reader = (gitlab = fakeGitLab()): GitLabReader => createRestReader({ get: gitlab.get, base: BASE, jiraBase: 'https://jira.company.test' });

describe('T0.23 AC2: readMergeRequest fills every field, with GitLab\'s own times', () => {
  it('UC-24 A1: reads MR 7900 of the latest GitLab', async () => {
    const observation = await reader().readMergeRequest(PROJECT, 7900, 'page_open');
    if (isFailure(observation)) throw new Error(observation.detail);
    expect(observation).toMatchObject({
      gitlabUrl: BASE,
      projectPath: PROJECT,
      iid: 7900,
      webUrl: 'https://gitlab.com/gitlab-org/gitlab-runner/-/merge_requests/7900',
      state: 'opened',
      draft: false,
      pipeline: 'success',
      hasConflicts: false,
      approvalsStillRequired: 1,
      sourceBranch: 'fix/issue-40241-retry-stable-gitlab-release',
      targetBranch: 'main',
      gitlabUpdatedAt: '2026-11-22T08:10:37.238Z',
      trigger: 'page_open',
      readerVersion: 'rest-1',
      gitlabVersion: '19.6.0',
      aiFindings: null,
    });
    expect(observation.author).toEqual({ username: 'abdulmoizx97', name: 'Abdul Moiz', isBot: false });
    expect(observation.reviewers).toEqual([
      { user: { username: 'GitLabDuo', name: 'GitLab Duo', isBot: true }, state: 'approved' },
      { user: { username: 'lachie-gitlab', name: 'Lachlan Grant', isBot: false }, state: 'unreviewed' },
    ]);
    expect(observation.approvedBy.map((u) => u.username)).toEqual(['GitLabDuo']);
    expect(observation.labels).toContain('workflow::ready for review');
  });

  it('UC-04: places each step at the time GitLab recorded it', async () => {
    const observation = await reader().readMergeRequest(PROJECT, 7900, 'page_open');
    if (isFailure(observation)) throw new Error(observation.detail);
    expect(observation.activity.map((a) => `${a.kind} ${a.actor.username} ${a.at}`)).toEqual([
      'marked_ready abdulmoizx97 2026-11-22T07:16:00.000Z',
      'review_requested abdulmoizx97 2026-11-22T07:20:47.251Z',
      'commented GitLabDuo 2026-11-22T07:30:00.000Z',
      'pushed abdulmoizx97 2026-11-22T07:34:05.000Z',
      'approved GitLabDuo 2026-11-22T07:38:44.305Z',
      'review_requested abdulmoizx97 2026-11-22T08:10:37.000Z',
    ]);
  });

  it('constitution article 12: the observation passes the scope guard of a team that tracks the project', async () => {
    const observation = await reader().readMergeRequest(PROJECT, 7900, 'page_open');
    expect(guardObservation(observation, { gitlabUrl: BASE, projectPaths: [PROJECT] }).ok).toBe(true);
  });

  it('only reads: every request is a GET to /api/v4', async () => {
    const gitlab = fakeGitLab();
    await reader(gitlab).readMergeRequest(PROJECT, 7900, 'page_open');
    expect(gitlab.asked.every((p) => p.startsWith('/api/v4/'))).toBe(true);
  });
});

describe('T0.23 AC6: from the description only the Jira keys and the evidence flag leave the reader', () => {
  it('UC-24: no description text and no comment text is in the observation', async () => {
    const observation = await reader().readMergeRequest(PROJECT, 7900, 'page_open');
    const sent = JSON.stringify(observation);
    expect(sent).not.toContain('What does this MR do');
    expect(sent).not.toContain('SECRET');
    expect(sent).not.toContain('changed the description');
  });

  it('UC-14: finds the Jira key and links it when the team has a Jira address', async () => {
    const gitlab = fakeGitLab((path) => (path.split('?')[0] === `${MR}/7900`
      ? { status: 200, body: { ...(load('merge_request.json') as object), title: 'PAY-123: basket totals', description: 'Purpose: totals\nTests run: npm test\nProof it works: screenshot' } }
      : undefined));
    const observation = await reader(gitlab).readMergeRequest(PROJECT, 7900, 'page_open');
    expect(observation).toMatchObject({ jiraKeys: ['PAY-123'], jiraUrl: 'https://jira.company.test/browse/PAY-123', hasEvidenceBlock: true });
  });
});

describe('T0.23 AC3: a missing field gives reader_out_of_date, never a guessed value', () => {
  it('UC-24 E2: a pipeline status the reader does not know', async () => {
    const gitlab = fakeGitLab((path) => (path.split('?')[0] === `${MR}/7900`
      ? { status: 200, body: { ...(load('merge_request.json') as object), head_pipeline: { status: 'teleporting' } } }
      : undefined));
    expect(await reader(gitlab).readMergeRequest(PROJECT, 7900, 'page_open')).toEqual({ kind: 'reader_out_of_date', detail: 'Cannot find the pipeline status "teleporting".' });
  });

  it('UC-24 E2: a user record without the bot flag', async () => {
    const gitlab = fakeGitLab((path) => (/\/users\/\d+$/.test(path) ? { status: 200, body: { id: 1, username: 'x', name: 'x' } } : undefined));
    expect(await reader(gitlab).readMergeRequest(PROJECT, 7900, 'page_open')).toMatchObject({ kind: 'reader_out_of_date', detail: "Cannot find the user's bot flag." });
  });

  it('UC-24 E2: an MR without its draft flag', async () => {
    const { draft: _d, work_in_progress: _w, ...rest } = load('merge_request.json') as Record<string, unknown>;
    const gitlab = fakeGitLab((path) => (path.split('?')[0] === `${MR}/7900` ? { status: 200, body: rest } : undefined));
    expect(await reader(gitlab).readMergeRequest(PROJECT, 7900, 'page_open')).toMatchObject({ kind: 'reader_out_of_date' });
  });

  it('a system note the reader does not know is left out, not guessed', async () => {
    const observation = await reader().readMergeRequest(PROJECT, 7900, 'page_open');
    if (isFailure(observation)) throw new Error(observation.detail);
    expect(observation.activity.some((a) => a.at === '2026-11-22T08:11:00.000Z')).toBe(false);
  });
});

describe('T0.23 AC4: not signed in', () => {
  it('UC-24 E1: gives not_signed_in, and currentUser is null', async () => {
    const r = reader(fakeGitLab(undefined, false));
    expect(await r.readMergeRequest(PROJECT, 7900, 'page_open')).toMatchObject({ kind: 'not_signed_in' });
    expect(await r.currentUser()).toBeNull();
  });

  it('UC-23 step 4: who is signed in to GitLab', async () => {
    expect(await reader().currentUser()).toEqual({ username: 'teo', name: 'Teo', isBot: false });
  });

  it('UC-24 E7: an MR the member cannot see gives not_visible', async () => {
    expect(await reader().readMergeRequest(PROJECT, 1, 'page_open')).toMatchObject({ kind: 'not_visible' });
  });
});

describe('T0.23 AC1: readOverview', () => {
  it('UC-24 main flow: reads every open MR across pages, and is complete only when all were read', async () => {
    const listed = load('merge_requests.opened.json') as { iid: number }[];
    const [first, ...rest] = listed;
    const gitlab = fakeGitLab((path) => {
      if (path.split('?')[0] !== MR) return undefined;
      return /[?&]page=1$/.test(path) ? { status: 200, body: [first], next: '2' } : { status: 200, body: rest };
    });
    const progress: string[] = [];
    const result = await reader(gitlab).readOverview(PROJECT, { onProgress: (read, total) => progress.push(`${read}/${total}`) });
    if (isFailure(result)) throw new Error(result.detail);
    expect(result.complete).toBe(true);
    expect(result.observations.map((o) => o.iid)).toEqual(listed.map((m) => m.iid));
    expect(result.observations.every((o) => o.trigger === 'overview')).toBe(true);
    expect(progress[progress.length - 1]).toBe(`${listed.length}/${listed.length}`);
  });

  it('UC-24 E6: one MR that cannot be read leaves the snapshot incomplete', async () => {
    const listed = load('merge_requests.opened.json') as { iid: number }[];
    const broken = listed[1]?.iid;
    const gitlab = fakeGitLab((path) => (path.split('?')[0] === `${MR}/${broken}` ? { status: 200, body: { iid: broken } } : undefined));
    const result = await reader(gitlab).readOverview(PROJECT);
    if (isFailure(result)) throw new Error(result.detail);
    expect(result.complete).toBe(false);
    expect(result.failures).toEqual([{ iid: broken, failure: expect.objectContaining({ kind: 'reader_out_of_date' }) }]);
    expect(result.observations).toHaveLength(listed.length - 1);
  });

  it('UC-24 A8: an MR unchanged since its last read is not read again', async () => {
    const gitlab = fakeGitLab();
    const r = reader(gitlab);
    const first = await r.readMergeRequest(PROJECT, 7900, 'page_open');
    if (isFailure(first)) throw new Error(first.detail);
    gitlab.asked.length = 0;
    const result = await r.readOverview(PROJECT, { reuse: (iid, at) => (iid === 7900 && at === first.gitlabUpdatedAt ? first : null) });
    expect(gitlab.asked.some((p) => p.startsWith(`${MR}/7900`))).toBe(false);
    expect(isFailure(result) ? [] : result.observations.find((o) => o.iid === 7900)?.trigger).toBe('overview');
  });
});

describe('T0.23 AC5: the reader cannot change GitLab', () => {
  it('constitution article 4: its methods are reads only', () => {
    const methods = Object.keys(reader()).sort();
    expect(methods).toEqual(['currentUser', 'gitlabVersion', 'listMerged', 'readMergeRequest', 'readOverview', 'version']);
    for (const verb of ['approve', 'merge', 'close', 'comment', 'push', 'post', 'put', 'delete', 'set']) {
      expect(methods.some((m) => m.toLowerCase().startsWith(verb))).toBe(false);
    }
  });
});

describe('T0.24: the merged MRs for the history import (UC-01 step 8)', () => {
  const SINCE = '2026-08-24T18:52:43.000Z';
  function merged(answer: Partial<{ status: number; next: string | null; total: string | null; body: unknown }> = {}) {
    const asked: string[] = [];
    const get: GitLabGet = async (path) => {
      asked.push(path);
      const status = answer.status ?? 200;
      const headers: Record<string, string | null> = { 'x-next-page': answer.next === undefined ? '2' : answer.next, 'x-total': answer.total === undefined ? '475' : answer.total };
      return { status, header: (name) => headers[name] ?? null, json: async () => answer.body ?? load('merge_requests.merged.page1.json') };
    };
    return { reader: createRestReader({ get, base: BASE, jiraBase: null }), asked };
  }

  it('UC-01 step 8: lists one portion of merged MRs, oldest first, with GitLab\'s count and the next page', async () => {
    const { reader: r, asked } = merged();
    const portion = await r.listMerged(PROJECT, SINCE, 1);
    expect(portion).toEqual({ iids: [6383, 6557, 6651, 6911, 6931, 6957, 6972, 6978, 6979, 6995, 7018, 7040], total: 475, nextPage: 2 });
    expect(asked[0]).toBe(`${MR}?state=merged&updated_after=${encodeURIComponent(SINCE)}&order_by=created_at&sort=asc&per_page=20&page=1`);
  });

  it('UC-01 step 8: an MR merged before the 90 days, or with no merge time, is left out, never guessed in', async () => {
    const { reader: r } = merged();
    const portion = await r.listMerged(PROJECT, SINCE, 1);
    if (isFailure(portion)) throw new Error(portion.detail);
    expect(portion.iids).not.toContain(1); // merged_at null in the recording
    expect(portion.iids).not.toContain(6467); // merged in February, updated since
  });

  it('UC-01 E6: the last portion has no next page; a count GitLab leaves out stays unknown', async () => {
    const { reader: r } = merged({ next: null, total: null, body: [] });
    expect(await r.listMerged(PROJECT, SINCE, 24)).toEqual({ iids: [], total: null, nextPage: null });
  });

  it('UC-01 E7, E8: GitLab slowing down and a project the member cannot see come back as failures', async () => {
    expect(await merged({ status: 429 }).reader.listMerged(PROJECT, SINCE, 3)).toMatchObject({ kind: 'gitlab_unavailable' });
    expect(await merged({ status: 404 }).reader.listMerged(PROJECT, SINCE, 1)).toMatchObject({ kind: 'not_visible' });
  });

  it('UC-24 E2: a list entry without its merge time field is "reader out of date"', async () => {
    const { reader: r } = merged({ body: [{ iid: 3, state: 'merged' }] });
    expect(await r.listMerged(PROJECT, SINCE, 1)).toMatchObject({ kind: 'reader_out_of_date' });
  });
});
