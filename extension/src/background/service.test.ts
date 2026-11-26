import { describe, expect, it } from 'vitest';
import { fakeArea } from '../../test/fake_chrome.js';
import { GITLAB, observation } from '../../test/observation.js';
import { createService, isPopupMessage, isTrustedSender, TOKEN_NOT_ACCEPTED } from './service.js';
import { badgeOf, createStatusStore, type Status } from './status.js';
import { createBaltoClient, type Fetch } from './sync/client.js';
import { createOutbox } from './sync/outbox.js';
import { createTokenStore } from './token/token_store.js';

const TOKEN = 'balto_0123456789abcdefghij';
const BALTO = 'https://balto.test';
const ME = {
  member: { id: 'm1', firstName: 'Teo', lastName: 'E', role: 'member' },
  team: { id: 't1', name: 'Payments', gitlabUrl: GITLAB, jiraUrl: null, aiReviewerUsername: null },
  projects: [{ id: 'p1', gitlabPath: 'payments/api' }],
  rights: ['sync', 'read'],
};

type Call = { url: string; method: string; headers: Record<string, string>; body?: string };

function setup(answer: (call: Call) => { status: number; body?: unknown } | 'network_error') {
  const calls: Call[] = [];
  const fetchFn: Fetch = async (url, init) => {
    const call = { url, ...init };
    calls.push(call);
    const a = answer(call);
    if (a === 'network_error') throw new TypeError('Failed to fetch');
    return { status: a.status, json: async () => a.body ?? null };
  };
  const area = fakeArea();
  const shown: Status[] = [];
  const service = createService({
    tokens: createTokenStore(area),
    status: createStatusStore(area),
    client: createBaltoClient(fetchFn),
    outbox: createOutbox(area),
    now: () => new Date('2026-11-23T09:00:00.000Z'),
    onStatus: async (s) => void shown.push(s),
  });
  return { service, calls, area, shown };
}

/** Balto as it answers: /me, and one result per observation and per "still the same". */
function stored(call: Call, outcome: (webUrl: string, same: boolean) => string = () => 'stored') {
  const body = JSON.parse(call.body ?? '{}') as { observations?: { webUrl: string }[]; stillTheSame?: { webUrl: string }[] };
  const results = [
    ...(body.observations ?? []).map((o) => ({ webUrl: o.webUrl, outcome: outcome(o.webUrl, false) })),
    ...(body.stillTheSame ?? []).map((o) => ({ webUrl: o.webUrl, outcome: outcome(o.webUrl, true) === 'stored' ? 'unchanged' : outcome(o.webUrl, true) })),
  ];
  return { status: 200, body: { results, freshLooks: [] } };
}
const okMe = (call: Call) => (call.url.endsWith('/me') ? { status: 200, body: ME } : stored(call));

describe('T0.21: connecting with a token', () => {
  it('UC-23 step 4: a pasted token is checked with Balto, which answers whose it is', async () => {
    const { service, calls } = setup(okMe);
    const answer = await service.connect(BALTO, ` ${TOKEN} `);
    expect(answer).toMatchObject({ ok: true, status: { connection: { memberFirstName: 'Teo', teamName: 'Payments', gitlabUrl: GITLAB, projectPaths: ['payments/api'] } } });
    expect(calls[0]?.headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(calls[0]?.url).toBe('https://balto.test/api/v1/me');
  });

  it('UC-23 E2: a wrong token and an unknown one get the same words, and nothing is stored', async () => {
    const { service, area } = setup(() => ({ status: 401, body: { error: 'token_refused', message: 'x' } }));
    expect(await service.connect(BALTO, TOKEN)).toEqual({ ok: false, message: TOKEN_NOT_ACCEPTED });
    expect(await service.connect(BALTO, 'not-a-token')).toEqual({ ok: false, message: TOKEN_NOT_ACCEPTED });
    expect(area.data.has('balto.tokens')).toBe(false);
    expect(area.data.has('balto.server')).toBe(false);
  });

  it('no answer the popup gets contains the token', async () => {
    const { service } = setup(okMe);
    const answers = [await service.handle({ type: 'connect', server: BALTO, token: TOKEN }), await service.handle({ type: 'status' })];
    expect(JSON.stringify(answers)).not.toContain(TOKEN);
  });

  it('Disconnect clears the token and the connection, and keeps Balto\'s address for the next connect', async () => {
    const { service, area } = setup(okMe);
    await service.connect(BALTO, TOKEN);
    expect(await service.disconnect()).toEqual({ connection: null, problem: null, lastSync: null, baltoUrl: BALTO });
    expect(area.data.get('balto.tokens')).toEqual({});
    expect(JSON.stringify([...area.data.values()])).not.toContain(TOKEN);
  });
});

describe('ROADMAP R13: the Balto server the member set', () => {
  it('UC-23 step 4: the address is tidied, and every call goes to it', async () => {
    const { service, calls } = setup(okMe);
    const answer = await service.connect('  HTTPS://Balto.Company.Internal:8443/tools/balto/  ', TOKEN);
    expect(answer).toMatchObject({ ok: true, status: { baltoUrl: 'https://balto.company.internal:8443/tools/balto' } });
    await service.sendObservations([observation()]);
    await service.freshLooksWanted();
    expect(calls.map((c) => c.url)).toEqual([
      'https://balto.company.internal:8443/tools/balto/api/v1/me',
      'https://balto.company.internal:8443/tools/balto/api/v1/observations',
      'https://balto.company.internal:8443/tools/balto/api/v1/fresh-looks',
    ]);
    expect((await service.status()).baltoUrl).toBe('https://balto.company.internal:8443/tools/balto');
  });

  it('without an address nothing is called, and the status says so', async () => {
    const { service, calls } = setup(okMe);
    expect(await service.connect('', TOKEN)).toMatchObject({ ok: false });
    expect(await service.connect('ftp://balto.test', TOKEN)).toMatchObject({ ok: false });
    expect(await service.sendObservations([observation()])).toMatchObject({ blocked: 'not_connected' });
    expect(await service.freshLooksWanted()).toEqual([]);
    expect(await service.refreshScope()).toMatchObject({ connection: null });
    expect(calls).toHaveLength(0);
    expect((await service.status()).baltoUrl).toBeNull();
  });

  it('an http:// address off this computer needs the member to accept that it is unprotected', async () => {
    const { service, calls } = setup(okMe);
    expect(await service.connect('http://balto.lan', TOKEN)).toMatchObject({ ok: false, needs: 'accept_unprotected' });
    expect(calls).toHaveLength(0);
    expect(await service.connect('http://balto.lan', TOKEN, true)).toMatchObject({ ok: true });
    expect(calls[0]?.url).toBe('http://balto.lan/api/v1/me');
    // This computer is not a network: a local Balto needs no warning.
    expect(await service.connect('http://127.0.0.1:5005', TOKEN)).toMatchObject({ ok: true, status: { baltoUrl: 'http://127.0.0.1:5005' } });
  });

  it('tokens are kept by server, and switching to another Balto forgets what was sent to the last one', async () => {
    const { service, calls, area } = setup(okMe);
    await service.connect(BALTO, TOKEN);
    await service.sendObservations([observation()]);
    const other = 'balto_otherotherotherother';
    await service.connect('https://balto.other.test', other);
    expect(area.data.get('balto.tokens')).toEqual({ [BALTO]: TOKEN, 'https://balto.other.test': other });
    expect((await service.status()).lastSync).toBeNull();
    // The same MR goes in full to the new server, with its token, not as "still the same".
    await service.sendObservations([observation()]);
    const last = calls[calls.length - 1]!;
    expect(last.url).toBe('https://balto.other.test/api/v1/observations');
    expect(last.headers.Authorization).toBe(`Bearer ${other}`);
    expect(JSON.parse(last.body ?? '{}')).toMatchObject({ observations: [{ iid: 12 }] });
  });

  it('a Balto that cannot be reached at the given address stores nothing', async () => {
    const { service, area } = setup(() => 'network_error');
    expect(await service.connect(BALTO, TOKEN)).toMatchObject({ ok: false, message: expect.stringContaining('cannot be reached') });
    expect(area.data.has('balto.tokens')).toBe(false);
  });
});

describe('T0.21: sending through the guard', () => {
  it('UC-24 A1: sends a tracked observation and records the sync', async () => {
    const { service, calls } = setup(okMe);
    await service.connect(BALTO, TOKEN);
    expect(await service.sendObservations([observation()])).toEqual({ sent: 1, same: 0, dropped: 0, freshLooks: [] });
    const body = JSON.parse(calls[1]?.body ?? '{}') as { observations: unknown[]; extensionVersion: string };
    expect(body.observations).toHaveLength(1);
    expect(body.extensionVersion).toBe('0.1.0');
    expect((await service.status()).lastSync).toEqual({ at: '2026-11-23T09:00:00.000Z', count: 1 });
  });

  it('UC-24 E5: what the guard drops is never sent', async () => {
    const { service, calls } = setup(okMe);
    await service.connect(BALTO, TOKEN);
    const outcome = await service.sendObservations([{ ...observation(), description: 'secret' }, observation({ projectPath: 'infra/x' })]);
    expect(outcome).toEqual({ sent: 0, same: 0, dropped: 2, freshLooks: [] });
    expect(calls).toHaveLength(1); // only /me
  });

  it('UC-24 E6: a project snapshot is marked complete only when nothing was dropped', async () => {
    const { service, calls } = setup(okMe);
    await service.connect(BALTO, TOKEN);
    await service.sendObservations([observation()], { complete: true, projectPath: 'payments/api' });
    expect(JSON.parse(calls[1]?.body ?? '{}')).toMatchObject({ complete: true, projectPath: 'payments/api' });
    await service.sendObservations([observation(), { ...observation(), description: 'x' }], { complete: true, projectPath: 'payments/api' });
    expect(JSON.parse(calls[2]?.body ?? '{}')).not.toHaveProperty('complete');
  });

  it('UC-23 E1, UC-24 E4: after a refused token, the popup shows Reconnect and nothing more is sent', async () => {
    let refuse = false;
    const { service, calls } = setup((call) => (refuse && !call.url.endsWith('/me') ? { status: 401, body: { error: 'token_refused', message: 'x' } } : okMe(call)));
    await service.connect(BALTO, TOKEN);
    refuse = true;
    expect(await service.sendObservations([observation()])).toMatchObject({ sent: 0, blocked: 'token_refused' });
    expect((await service.status()).problem).toEqual({ kind: 'token_refused' });
    const before = calls.length;
    expect(await service.sendObservations([observation()])).toMatchObject({ sent: 0, blocked: 'token_refused' });
    expect(calls.length).toBe(before);
    // Reconnecting clears the problem.
    refuse = false;
    expect((await service.connect(BALTO, TOKEN)).ok).toBe(true);
    expect((await service.status()).problem).toBeNull();
  });

  it('UC-23 E3: a slowed-down browser waits until Balto said', async () => {
    const { service } = setup((call) => (call.url.endsWith('/me') ? okMe(call) : { status: 429, body: { error: 'too_many_requests', message: 'x', retryAfterSeconds: 120 } }));
    await service.connect(BALTO, TOKEN);
    expect(await service.sendObservations([observation()])).toMatchObject({ blocked: 'slowed_down' });
    expect((await service.status()).problem).toEqual({ kind: 'slowed_down', until: '2026-11-23T09:02:00.000Z' });
  });

  it('UC-24 E3: Balto out of reach is recorded, and the icon shows "!"', async () => {
    let down = false;
    const { service, shown } = setup((call) => (down ? 'network_error' : okMe(call)));
    await service.connect(BALTO, TOKEN);
    down = true;
    expect(await service.sendObservations([observation()])).toMatchObject({ blocked: 'unreachable' });
    const last = shown[shown.length - 1];
    expect(last?.problem?.kind).toBe('unreachable');
    expect(badgeOf(last!).text).toBe('!');
  });

  it('sends nothing while not connected', async () => {
    const { service, calls } = setup(okMe);
    expect(await service.sendObservations([observation()])).toMatchObject({ sent: 0, blocked: 'not_connected' });
    expect(calls).toHaveLength(0);
  });
});

describe('T0.21: who may talk to the background', () => {
  it('AGENTS.md rule 20: a content script, which reports the web page\'s address, is not answered', () => {
    expect(isTrustedSender({ id: 'ext', url: 'chrome-extension://ext/popup/popup.html' }, 'ext')).toBe(true);
    // The popup opened in a tab, or the options page, is still the extension's own page.
    expect(isTrustedSender({ id: 'ext', url: 'chrome-extension://ext/popup/popup.html', tab: { id: 4 } }, 'ext')).toBe(true);
    expect(isTrustedSender({ id: 'ext', url: 'https://gitlab.company.test/payments/api', tab: { id: 4 } }, 'ext')).toBe(false);
    expect(isTrustedSender({ id: 'ext' }, 'ext')).toBe(false);
    expect(isTrustedSender({ id: 'other', url: 'chrome-extension://other/popup.html' }, 'ext')).toBe(false);
  });
  it('only known messages are handled', () => {
    expect(isPopupMessage({ type: 'status' })).toBe(true);
    expect(isPopupMessage({ type: 'connect', server: 'https://balto.test', token: 'x' })).toBe(true);
    expect(isPopupMessage({ type: 'connect', server: 'http://balto.lan', token: 'x', acceptUnprotected: true })).toBe(true);
    expect(isPopupMessage({ type: 'connect', token: 'x' })).toBe(false);
    expect(isPopupMessage({ type: 'connect', server: 'https://balto.test', token: 'x', acceptUnprotected: 'yes' })).toBe(false);
    expect(isPopupMessage({ type: 'get_token' })).toBe(false);
    expect(isPopupMessage(null)).toBe(false);
    expect(isPopupMessage({ type: 'set_background_refresh', on: false })).toBe(true);
    expect(isPopupMessage({ type: 'set_background_refresh', on: 'no' })).toBe(false);
    expect(isPopupMessage({ type: 'import_history', projectPath: 'payments/api' })).toBe(true);
    expect(isPopupMessage({ type: 'import_history' })).toBe(false);
  });

  it('UC-01 A5: the history import starts only for a project the team tracks', async () => {
    const started: string[] = [];
    const area = fakeArea();
    const service = createService({
      tokens: createTokenStore(area),
      status: createStatusStore(area),
      client: createBaltoClient(async (url, init) => ({ status: 200, json: async () => (url.endsWith('/me') ? ME : stored({ url, ...init })) })),
      outbox: createOutbox(area),
      now: () => new Date('2026-11-23T09:00:00.000Z'),
      onStatus: async () => undefined,
      onImportRequested: async (path) => void started.push(path),
    });
    await service.connect(BALTO, TOKEN);
    await service.handle({ type: 'import_history', projectPath: 'infra/x' });
    await service.handle({ type: 'import_history', projectPath: 'payments/api' });
    expect(started).toEqual(['payments/api']);
  });

  it('UC-24 A5: the background refresh switch is kept', async () => {
    const { service } = setup(okMe);
    await service.connect(BALTO, TOKEN);
    expect(await service.handle({ type: 'set_background_refresh', on: false })).toMatchObject({ backgroundRefresh: false });
    expect((await service.status()).backgroundRefresh).toBe(false);
  });

  it('UC-24 E2: "reader out of date" is reported to Balto once, with the GitLab version and no page text', async () => {
    const { service, calls } = setup(okMe);
    await service.connect(BALTO, TOKEN);
    const problem = { kind: 'reader_out_of_date', detail: 'Cannot find the pipeline.', gitlabVersion: '19.6.0' } as const;
    await service.gitlabProblem(problem);
    await service.gitlabProblem(problem);
    const reports = calls.filter((c) => c.url.endsWith('/reader-reports'));
    expect(reports).toHaveLength(1);
    expect(JSON.parse(reports[0]?.body ?? '{}')).toEqual({ gitlabVersion: '19.6.0', readerVersion: 'rest-1', detail: 'Cannot find the pipeline.' });
    expect(badgeOf(await service.status()).text).toBe('!');
  });
});

describe('T0.22: saving an address taken from a page', () => {
  it('UC-01 step 5: sends the GitLab address and reads the team again', async () => {
    let address: string | null = null;
    const { service, calls } = setup((call) => {
      if (call.method === 'PUT') {
        address = (JSON.parse(call.body ?? '{}') as { gitlabUrl: string }).gitlabUrl;
        return { status: 200, body: { outcome: 'saved', gitlabUrl: address, jiraUrl: null } };
      }
      return { status: 200, body: { ...ME, team: { ...ME.team, gitlabUrl: address } } };
    });
    await service.connect(BALTO, TOKEN);
    const answer = await service.setAddress('gitlab', 'https://gitlab.new.test');
    expect(calls.find((c) => c.method === 'PUT')?.url).toBe('https://balto.test/api/v1/team/addresses');
    expect(answer).toMatchObject({ ok: true, outcome: 'saved', status: { connection: { gitlabUrl: 'https://gitlab.new.test' } } });
  });

  it('UC-01 A3: a member\'s address comes back as a proposal', async () => {
    const { service } = setup((call) => (call.method === 'PUT' ? { status: 200, body: { outcome: 'proposed', gitlabUrl: null, jiraUrl: null } } : okMe(call)));
    await service.connect(BALTO, TOKEN);
    expect(await service.setAddress('jira', 'https://jira.company.test')).toMatchObject({ ok: true, outcome: 'proposed' });
  });

  it('UC-01 E4: an http:// address needs the member to accept that it is unprotected', async () => {
    const { service, calls } = setup((call) => {
      if (call.method !== 'PUT') return okMe(call);
      const body = JSON.parse(call.body ?? '{}') as { acceptUnprotected?: boolean };
      return body.acceptUnprotected
        ? { status: 200, body: { outcome: 'saved', gitlabUrl: 'http://gitlab.lan', jiraUrl: null } }
        : { status: 409, body: { error: 'unprotected_address', message: 'x' } };
    });
    await service.connect(BALTO, TOKEN);
    expect(await service.setAddress('gitlab', 'http://gitlab.lan')).toMatchObject({ ok: false, needs: 'accept_unprotected' });
    expect(await service.setAddress('gitlab', 'http://gitlab.lan', true)).toMatchObject({ ok: true });
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(2);
  });

  it('accepts set_address only with a known kind', () => {
    expect(isPopupMessage({ type: 'set_address', kind: 'gitlab', base: 'https://x' })).toBe(true);
    expect(isPopupMessage({ type: 'set_address', kind: 'github', base: 'https://x' })).toBe(false);
  });
});

