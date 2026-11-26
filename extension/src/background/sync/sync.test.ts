import { describe, expect, it } from 'vitest';
import { fakeArea } from '../../../test/fake_chrome.js';
import { GITLAB, observation } from '../../../test/observation.js';
import { createService } from '../service.js';
import { createStatusStore, type Status } from '../status.js';
import { createTokenStore } from '../token/token_store.js';
import { createBaltoClient, type Fetch } from './client.js';
import { fingerprintOf } from './fingerprint.js';
import { createOutbox } from './outbox.js';

const TOKEN = 'balto_0123456789abcdefghij';
const BALTO = 'https://balto.test';
const ME = {
  member: { id: 'm1', firstName: 'Teo', lastName: 'E', role: 'member' },
  team: { id: 't1', name: 'Payments', gitlabUrl: GITLAB, jiraUrl: null, aiReviewerUsername: null },
  projects: [{ id: 'p1', gitlabPath: 'payments/api' }],
  rights: ['sync', 'read'],
};

type Body = { observations: { webUrl: string; iid: number; pipeline: string }[]; stillTheSame?: { webUrl: string; fingerprint: string; trigger: string }[]; complete?: boolean; historyImport?: unknown };

/** A fake Balto that holds the fingerprints it stored, like the backend's raw events. */
function setup() {
  const clock = { now: new Date('2026-11-23T09:00:00.000Z') };
  const held = new Set<string>();
  const posts: Body[] = [];
  const balto = { down: false, slow: false, forget: false };
  const fetchFn: Fetch = async (url, init) => {
    if (balto.down) throw new TypeError('Failed to fetch');
    if (url.endsWith('/me')) return { status: 200, json: async () => ME };
    if (balto.slow) return { status: 429, json: async () => ({ error: 'too_many_requests', message: 'x', retryAfterSeconds: 60 }) };
    const body = JSON.parse(init.body ?? '{}') as Body;
    posts.push(body);
    if (balto.forget) held.clear();
    const results: { webUrl: string; outcome: string }[] = [];
    for (const o of body.observations) {
      const f = await fingerprintOf(o as never);
      results.push({ webUrl: o.webUrl, outcome: held.has(f) ? 'unchanged' : 'stored' });
      held.add(f);
    }
    for (const s of body.stillTheSame ?? []) results.push({ webUrl: s.webUrl, outcome: held.has(s.fingerprint) ? 'unchanged' : 'send_in_full' });
    return { status: 200, json: async () => ({ results, freshLooks: [] }) };
  };
  const area = fakeArea();
  const shown: Status[] = [];
  const service = createService({
    tokens: createTokenStore(area),
    status: createStatusStore(area),
    client: createBaltoClient(fetchFn),
    outbox: createOutbox(area),
    now: () => clock.now,
    onStatus: async (s) => void shown.push(s),
  });
  const advance = (minutes: number) => (clock.now = new Date(clock.now.getTime() + minutes * 60_000));
  return { service, posts, balto, area, advance, shown };
}

describe('T0.24 AC1: an observation identical to the last sent goes as "still the same"', () => {
  it('UC-24 A8: the second identical read sends only the fingerprint', async () => {
    const { service, posts } = setup();
    await service.connect(BALTO, TOKEN);
    await service.sendObservations([observation()]);
    const outcome = await service.sendObservations([observation({ trigger: 'background' })]);
    expect(outcome).toEqual({ sent: 0, same: 1, dropped: 0, freshLooks: [] });
    expect(posts[1]?.observations).toEqual([]);
    expect(posts[1]?.stillTheSame).toEqual([{ gitlabUrl: GITLAB, projectPath: 'payments/api', iid: 12, webUrl: observation().webUrl, fingerprint: await fingerprintOf(observation()), trigger: 'background' }]);
  });

  it('UC-24 A8: anything seen differently goes in full', async () => {
    const { service, posts } = setup();
    await service.connect(BALTO, TOKEN);
    await service.sendObservations([observation()]);
    await service.sendObservations([observation({ pipeline: 'failed' })]);
    expect(posts[1]?.observations).toHaveLength(1);
    expect(posts[1]?.stillTheSame).toBeUndefined();
  });

  it('UC-24 A8: when Balto does not hold it, the observation is sent in full at once', async () => {
    const { service, posts, balto } = setup();
    await service.connect(BALTO, TOKEN);
    await service.sendObservations([observation()]);
    balto.forget = true;
    const outcome = await service.sendObservations([observation()]);
    balto.forget = false;
    expect(posts[1]?.stillTheSame).toHaveLength(1);
    expect(posts[2]?.observations).toHaveLength(1);
    expect(outcome).toMatchObject({ sent: 1, same: 0 });
  });

  it('UC-24 A8, E6: a complete snapshot may mix full observations and "still the same"', async () => {
    const { service, posts } = setup();
    await service.connect(BALTO, TOKEN);
    await service.sendObservations([observation({ iid: 1, webUrl: `${GITLAB}/payments/api/-/merge_requests/1` })]);
    await service.sendObservations([observation({ iid: 1, webUrl: `${GITLAB}/payments/api/-/merge_requests/1` }), observation({ iid: 2, webUrl: `${GITLAB}/payments/api/-/merge_requests/2` })], { complete: true, projectPath: 'payments/api' });
    expect(posts[1]).toMatchObject({ complete: true, observations: [{ iid: 2 }], stillTheSame: [{ webUrl: `${GITLAB}/payments/api/-/merge_requests/1` }] });
  });

  it('UC-24 E6: more MRs than one batch holds go in portions, and none is marked complete', async () => {
    const { service, posts } = setup();
    await service.connect(BALTO, TOKEN);
    const many = Array.from({ length: 250 }, (_, i) => observation({ iid: i + 1, webUrl: `${GITLAB}/payments/api/-/merge_requests/${i + 1}` }));
    const outcome = await service.sendObservations(many, { complete: true, projectPath: 'payments/api' });
    expect(posts.map((p) => p.observations.length)).toEqual([200, 50]);
    expect(posts.some((p) => p.complete)).toBe(false);
    expect(outcome).toMatchObject({ sent: 250 });
  });
});

describe('T0.24 AC2: while Balto cannot be reached, the latest observation per MR is kept for 24 hours', () => {
  it('UC-24 E3: kept, counted in the status, and sent when Balto is back', async () => {
    const { service, posts, balto } = setup();
    await service.connect(BALTO, TOKEN);
    balto.down = true;
    expect(await service.sendObservations([observation()])).toMatchObject({ blocked: 'unreachable' });
    expect((await service.status()).queued).toBe(1);
    balto.down = false;
    expect(await service.flushQueue()).toMatchObject({ sent: 1 });
    expect(posts.at(-1)?.observations).toHaveLength(1);
    expect((await service.status())).toMatchObject({ queued: 0, problem: null });
    expect(await service.flushQueue()).toBeNull();
  });

  it('UC-24 E3: only the latest observation of each MR is kept; an older one never replaces it', async () => {
    const { service, posts, balto } = setup();
    await service.connect(BALTO, TOKEN);
    balto.down = true;
    await service.sendObservations([observation({ pipeline: 'running', gitlabUpdatedAt: '2026-11-23T09:00:00.000Z' })]);
    await service.sendObservations([observation({ pipeline: 'success', gitlabUpdatedAt: '2026-11-23T09:05:00.000Z' })]);
    await service.sendObservations([observation({ pipeline: 'failed', gitlabUpdatedAt: '2026-11-23T08:00:00.000Z' })]);
    expect((await service.status()).queued).toBe(1);
    balto.down = false;
    await service.flushQueue();
    expect(posts.at(-1)?.observations.map((o) => o.pipeline)).toEqual(['success']);
  });

  it('UC-24 E3: after 24 hours what was kept is dropped, and failed retries do not extend it', async () => {
    const { service, posts, balto, advance } = setup();
    await service.connect(BALTO, TOKEN);
    balto.down = true;
    await service.sendObservations([observation()]);
    advance(12 * 60);
    await service.flushQueue(); // fails again; the 24 hours still run from the first try
    advance(12 * 60 + 1);
    balto.down = false;
    expect(await service.flushQueue()).toBeNull();
    expect(posts).toHaveLength(0);
  });

  it('UC-23 E3: a browser asked to slow down keeps what it read for later', async () => {
    const { service, balto } = setup();
    await service.connect(BALTO, TOKEN);
    balto.slow = true;
    expect(await service.sendObservations([observation()])).toMatchObject({ blocked: 'slowed_down' });
    expect((await service.status()).queued).toBe(1);
  });

  it('UC-24 E5: kept observations pass the guard again, so a project untracked meanwhile is not sent', async () => {
    const { service, posts, balto, area } = setup();
    await service.connect(BALTO, TOKEN);
    balto.down = true;
    await service.sendObservations([observation()]);
    balto.down = false;
    const status = await createStatusStore(area).get();
    await createStatusStore(area).set({ ...status, connection: { ...status.connection!, projectPaths: [] } });
    expect(await service.flushQueue()).toMatchObject({ sent: 0, dropped: 1 });
    expect(posts).toHaveLength(0);
  });
});

describe('T0.24: the sync line', () => {
  it('UC-24 step 5: a history portion with no MRs does not replace "Synced 1 MR"', async () => {
    const { service } = setup();
    await service.connect(BALTO, TOKEN);
    await service.sendObservations([observation()]);
    await service.sendObservations([], { historyImport: { projectPath: 'payments/api', read: 0, total: 0, done: true } });
    expect((await service.status()).lastSync).toEqual({ at: '2026-11-23T09:00:00.000Z', count: 1 });
  });
});
