// The service worker's part of the Claude tab: it keeps the connection and asks the bridge. The
// bridge is the real one of VS Code, reached through a `fetch` that hands it the request.
import { describe, expect, it } from 'vitest';
import { fakeChrome, type FakeChrome } from '../../test/fake_chrome';
import { harness } from '../../test/harness';
import { createBridge } from '../vscode/claude/bridge';
import type { Events, SessionInfo } from '../claude/protocol';
import { createSessions } from '../vscode/claude/conversation';
import { handleClaude, type ClaudeAnswer, type ClaudeMessage, type Link } from './claude';
import { NO_SETTINGS } from './model';

const BASE = 'http://127.0.0.1:47616';
const SECRET = 'good-secret';
const CODE = `${BASE}#${SECRET}`;
const said = (text: string) => JSON.stringify({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'text', text }] } });
const ended = JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: '', permission_denials: [] });

/** The member turned the Claude tab on in Settings (UC-37 A10), unless `on` is false: then nothing is stored, as after installing. */
function setUp(on = true, chrome: FakeChrome = fakeChrome()) {
  if (on) chrome.store.settings = { ...NO_SETTINGS, claudeTab: true };
  /** `old`: what answers is a Balto in VS Code of before it kept several conversations. `held`: Claude does not end its turns by itself. */
  const state = { secret: SECRET, up: true, allowed: [`http://127.0.0.1/*`], old: false, held: false, withOpen: false };
  chrome.permissions.contains = async ({ origins }) => origins.every((o) => state.allowed.includes(o));
  const turns: { session: string; prompt: string; copyOf?: string; cwd: string; end(): void }[] = [];
  let ids = 0;
  const sessions = createSessions({
    cwd: () => '/workspaces/app',
    newId: () => `id-${(ids += 1)}`,
    now: () => new Date('2026-12-01T09:00:00.000Z'),
    settleMs: 0,
    run(o) {
      let end: () => void = () => undefined;
      const done = new Promise<{ code: number | null; error: string | null }>((resolve) => (end = () => (o.onLine(said(`You said: ${o.prompt}`)), o.onLine(ended), resolve({ code: 0, error: null }))));
      turns.push({ session: o.session, prompt: o.prompt, ...(o.copyOf ? { copyOf: o.copyOf } : {}), cwd: o.cwd, end: () => end() });
      if (!state.held) void Promise.resolve().then(end);
      return { done, stop: () => end() };
    },
  });
  /** UC-37 A11: one Claude Code session open elsewhere, in a terminal. */
  const OPEN = { id: 'open-1', title: 'Fix the build', project: { name: 'other', branch: 'main' }, where: 'terminal' as const, running: false, lastAt: '2026-12-03T09:00:00.000Z' };
  const bridge = createBridge({
    sessions,
    allowed: async (secret) => secret === state.secret,
    workspace: () => 'app',
    openInClaude: async () => true,
    waitMs: 10,
    elsewhere: {
      list: async () => (state.withOpen ? [OPEN] : []),
      find: async (id) => (state.withOpen && id === OPEN.id ? { id, cwd: '/w/other', title: OPEN.title } : null),
      transcript: async (id) => (state.withOpen && id === OPEN.id ? { events: [{ n: 0, kind: 'prompt' as const, text: 'Fix the build' }], running: false } : null),
    },
  });
  const sent: { url: string; method: string; credentials: string | undefined }[] = [];
  const viaFetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    sent.push({ url: String(input), method: init.method ?? 'GET', credentials: init.credentials });
    if (!state.up || url.origin !== BASE) throw new TypeError('Failed to fetch');
    const headers = Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    const answer = state.old
      ? url.pathname === '/v1/hello'
        ? { status: 200, body: { bridge: 'balto-claude', version: 1, workspace: 'app', running: false, next: 0 } }
        : { status: 404, body: { error: 'not_found' } }
      : await bridge({ method: init.method ?? 'GET', path: url.pathname, query: Object.fromEntries(url.searchParams), headers: { ...headers, host: url.host, origin: 'chrome-extension://balto-test' }, body: typeof init.body === 'string' ? init.body : '' });
    return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  const send = (message: Parameters<typeof handleClaude>[1]): Promise<ClaudeAnswer> => handleClaude({ chrome, fetch: viaFetch }, message);
  const data = async <T>(message: Parameters<typeof handleClaude>[1]): Promise<T> => {
    const answer = await send(message);
    if (!answer.ok) throw new Error(answer.error);
    return answer.data as T;
  };
  /** "New conversation": its id. */
  const fresh = async (): Promise<string> => (await data<{ session: string }>({ type: 'claude:new' })).session;
  /** Where the requests went, without the address of this computer. */
  const asked = () => sent.map((request) => `${request.method} ${request.url.slice(BASE.length)}`);
  return { chrome, state, send, data, fresh, sent, asked, turns, sessions };
}

/** A conversation as the list names it, with the fixed time of these tests. */
const listed = (id: string, over: Partial<SessionInfo> = {}): SessionInfo => ({ id, title: '', running: false, next: 0, startedAt: '2026-12-01T09:00:00.000Z', lastAt: '2026-12-01T09:00:00.000Z', project: null, ...over });

describe('The Claude tab\'s connection, in the service worker (UC-37)', () => {
  it('UC-37 step 2: before a code is given there is no connection, and nothing is asked anywhere', async () => {
    const { send, sent } = setUp();
    expect(await send({ type: 'claude:state' })).toEqual({ ok: true, data: { state: 'none' } });
    expect(await send({ type: 'claude:prompt', session: null, text: 'Hello' })).toEqual({ ok: false, error: 'not_connected' });
    expect(await send({ type: 'claude:events', session: 'id-1', from: 0, wait: false })).toEqual({ ok: false, error: 'not_connected' });
    expect(await send({ type: 'claude:sessions' })).toEqual({ ok: false, error: 'not_connected' });
    expect(await send({ type: 'claude:new' })).toEqual({ ok: false, error: 'not_connected' });
    expect(await send({ type: 'claude:close', session: 'id-1' })).toEqual({ ok: false, error: 'not_connected' });
    expect(sent).toEqual([]);
  });

  it('UC-37 step 2: a code that the bridge accepts is kept, and the connection names the workspace and its conversations', async () => {
    const { send, chrome, sent, fresh } = setUp();
    const connected: Link = { state: 'connected', address: '127.0.0.1:47616', workspace: 'app', project: null, sessions: [], open: [] };
    expect(await send({ type: 'claude:connect', code: ` ${CODE} ` })).toEqual({ ok: true, data: connected });
    expect(chrome.store.claude).toEqual({ base: BASE, secret: SECRET, workspace: 'app' });
    expect(await send({ type: 'claude:state' })).toEqual({ ok: true, data: connected });
    // A panel that is opened later starts from the conversations that are there.
    const session = await fresh();
    expect(await send({ type: 'claude:state' })).toEqual({ ok: true, data: { ...connected, sessions: [listed(session)] } });
    // No cookie of the browser goes along.
    expect(sent.every((request) => request.credentials === 'omit' && request.url.startsWith(`${BASE}/v1/`))).toBe(true);
  });

  it('UC-37 E3: what is not a code, a code Chrome was not allowed to follow, and a code the bridge refuses are not kept', async () => {
    const { send, chrome, state, sent } = setUp();
    expect(await send({ type: 'claude:connect', code: 'http://example.test:47616#abc' })).toEqual({ ok: false, error: 'not_a_code' });
    expect(sent).toEqual([]);
    state.allowed = [];
    expect(await send({ type: 'claude:connect', code: CODE })).toEqual({ ok: false, error: 'not_allowed' });
    expect(sent).toEqual([]);
    state.allowed = ['http://127.0.0.1/*'];
    expect(await send({ type: 'claude:connect', code: `${BASE}#wrong` })).toEqual({ ok: false, error: 'code_invalid' });
    state.up = false;
    expect(await send({ type: 'claude:connect', code: CODE })).toEqual({ ok: false, error: 'unreachable' });
    expect(chrome.store.claude).toBeUndefined();
  });

  it('UC-37 steps 3 and 4: a prompt is sent and the events are read', async () => {
    const { send, data, fresh } = setUp();
    await send({ type: 'claude:connect', code: CODE });
    const session = await fresh();
    expect(await send({ type: 'claude:prompt', session, text: 'Hello' })).toEqual({ ok: true, data: { session, next: 1, sessions: [listed(session, { title: 'Hello', running: true, next: 1 })] } });
    const done = listed(session, { title: 'Hello', next: 3 });
    expect(await data({ type: 'claude:events', session, from: 0, wait: true })).toEqual({ events: [{ n: 0, kind: 'prompt', text: 'Hello' }, { n: 1, kind: 'text', text: 'You said: Hello' }, { n: 2, kind: 'done', outcome: 'ok', error: null }], first: 0, next: 3, running: false, sessions: [done], open: [] });
    expect(await send({ type: 'claude:stop', session })).toEqual({ ok: true, data: null });
    expect(await send({ type: 'claude:open', session })).toEqual({ ok: true, data: null });
    // UC-37 A4: a new conversation answers with its id; the one before it is kept.
    expect(await send({ type: 'claude:new' })).toEqual({ ok: true, data: { session: 'id-2', sessions: [listed('id-2'), done] } });
  });

  it('UC-37 step 3: a prompt when there is no conversation yet starts one, and says which', async () => {
    const { send, data, asked } = setUp();
    await send({ type: 'claude:connect', code: CODE });
    const before = asked().length;
    expect(await send({ type: 'claude:prompt', session: null, text: 'Hello' })).toEqual({ ok: true, data: { session: 'id-1', next: 1, sessions: [listed('id-1', { title: 'Hello', running: true, next: 1 })] } });
    expect(asked().slice(before)).toEqual(['POST /v1/new', 'POST /v1/prompt']);
    expect((await data<Events>({ type: 'claude:events', session: 'id-1', from: 0, wait: true })).events.map((e) => e.kind)).toEqual(['prompt', 'text', 'done']);
  });

  it('UC-37 A8: the tab is given the conversations with where Claude is working, and each message goes to the conversation it names', async () => {
    const { send, data, fresh, state, turns, asked } = setUp();
    await send({ type: 'claude:connect', code: CODE });
    expect(await send({ type: 'claude:sessions' })).toEqual({ ok: true, data: { sessions: [], open: [] } });
    const one = await fresh();
    const two = await fresh();
    state.held = true;
    await send({ type: 'claude:prompt', session: one, text: 'Fix the build' });
    // Claude is working in the first: the second takes its prompt.
    expect((await send({ type: 'claude:prompt', session: two, text: 'Explain the bridge' })).ok).toBe(true);
    expect(turns.map((t) => [t.session, t.prompt])).toEqual([[one, 'Fix the build'], [two, 'Explain the bridge']]);
    const working = [listed(one, { title: 'Fix the build', running: true, next: 1 }), listed(two, { title: 'Explain the bridge', running: true, next: 1 })];
    expect((await data<{ sessions: SessionInfo[] }>({ type: 'claude:sessions' })).sessions.sort((a, b) => a.id.localeCompare(b.id))).toEqual(working);
    turns[1]?.end();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await data({ type: 'claude:sessions' })).toEqual({ sessions: [working[0], listed(two, { title: 'Explain the bridge', next: 3 })], open: [] });
    // The events of the one that is shown come with the list, so the marks of the others follow.
    const read = await data<Events>({ type: 'claude:events', session: two, from: 0, wait: false });
    expect(read.events.map((e) => e.kind)).toEqual(['prompt', 'text', 'done']);
    expect(read.sessions.map((s) => [s.id, s.running])).toEqual([[one, true], [two, false]]);
    expect((await data<Events>({ type: 'claude:events', session: one, from: 0, wait: false })).events).toEqual([{ n: 0, kind: 'prompt', text: 'Fix the build' }]);
    // The id goes in the address as text, whatever it is.
    expect(asked().slice(-2)).toEqual([`GET /v1/events?session=${two}&from=0`, `GET /v1/events?session=${one}&from=0`]);
    expect(await send({ type: 'claude:events', session: 'a b&wait=1', from: 0, wait: false })).toEqual({ ok: false, error: 'no_conversation' });
    expect(asked().pop()).toBe('GET /v1/events?session=a%20b%26wait%3D1&from=0');
    // Stop ends the turn of the conversation it names.
    expect(await send({ type: 'claude:stop', session: one })).toEqual({ ok: true, data: null });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect((await data<{ sessions: SessionInfo[] }>({ type: 'claude:sessions' })).sessions.map((s) => s.running)).toEqual([false, false]);
  });

  it('UC-37 E8: a conversation that is not there, or a message that names none, is refused, and what names none is not asked anywhere', async () => {
    const { send, asked } = setUp();
    await send({ type: 'claude:connect', code: CODE });
    for (const type of ['claude:stop', 'claude:open', 'claude:close'] as const) expect(await send({ type, session: 'gone' }), type).toEqual({ ok: false, error: 'no_conversation' });
    expect(await send({ type: 'claude:prompt', session: 'gone', text: 'Hello' })).toEqual({ ok: false, error: 'no_conversation' });
    expect(await send({ type: 'claude:events', session: 'gone', from: 0, wait: true })).toEqual({ ok: false, error: 'no_conversation' });
    const before = asked().length;
    for (const session of [undefined, 7, '', {}] as unknown as string[]) {
      for (const type of ['claude:stop', 'claude:open', 'claude:close'] as const) expect(await send({ type, session }), type).toEqual({ ok: false, error: 'no_conversation' });
      expect(await send({ type: 'claude:events', session, from: 0, wait: true })).toEqual({ ok: false, error: 'no_conversation' });
    }
    expect(await send({ type: 'claude:prompt', session: 7 as unknown as string, text: 'Hello' })).toEqual({ ok: false, error: 'no_conversation' });
    expect(asked()).toHaveLength(before);
  });

  it('UC-37 A9: a conversation is closed, also while Claude is working in it; the answer is the list without it', async () => {
    const { send, fresh, state, sessions } = setUp();
    await send({ type: 'claude:connect', code: CODE });
    const one = await fresh();
    const two = await fresh();
    state.held = true;
    await send({ type: 'claude:prompt', session: one, text: 'A long task' });
    expect(await send({ type: 'claude:close', session: one })).toEqual({ ok: true, data: { sessions: [listed(two)] } });
    expect(sessions.get(one)).toBeNull();
    expect(await send({ type: 'claude:events', session: one, from: 0, wait: false })).toEqual({ ok: false, error: 'no_conversation' });
    expect(await send({ type: 'claude:close', session: two })).toEqual({ ok: true, data: { sessions: [] } });
  });

  it('UC-37 E6: the ninth conversation is refused, also when it would be started by a prompt', async () => {
    const { send, fresh, turns } = setUp();
    await send({ type: 'claude:connect', code: CODE });
    for (let i = 0; i < 8; i += 1) await fresh();
    expect(await send({ type: 'claude:new' })).toEqual({ ok: false, error: 'too_many' });
    expect(await send({ type: 'claude:prompt', session: null, text: 'Hello' })).toEqual({ ok: false, error: 'too_many' });
    expect(turns).toEqual([]);
  });

  it('UC-37 E7: a Balto in VS Code that keeps one conversation only is not connected to, and a connection to one says that it has to be updated', async () => {
    const { send, state, chrome, asked } = setUp();
    state.old = true;
    expect(await send({ type: 'claude:connect', code: CODE })).toEqual({ ok: false, error: 'bridge_old' });
    expect(chrome.store.claude).toBeUndefined();
    // Connected before, and VS Code now runs an older Balto: the connection is kept, and says why nothing can be asked.
    state.old = false;
    await send({ type: 'claude:connect', code: CODE });
    state.old = true;
    expect(await send({ type: 'claude:state' })).toEqual({ ok: true, data: { state: 'lost', reason: 'bridge_old', address: '127.0.0.1:47616', workspace: 'app' } });
    expect(asked().pop()).toBe('GET /v1/hello');
    expect(chrome.store.claude).toBeDefined();
  });

  it('UC-37 E1 and E3: when VS Code does not answer, or the code was replaced there, the connection says so and is kept for when it answers again', async () => {
    const { send, state, chrome } = setUp();
    await send({ type: 'claude:connect', code: CODE });
    state.up = false;
    expect(await send({ type: 'claude:state' })).toEqual({ ok: true, data: { state: 'lost', reason: 'unreachable', address: '127.0.0.1:47616', workspace: 'app' } });
    expect(await send({ type: 'claude:prompt', session: 'id-1', text: 'Hello' })).toEqual({ ok: false, error: 'unreachable' });
    expect(await send({ type: 'claude:prompt', session: null, text: 'Hello' })).toEqual({ ok: false, error: 'unreachable' });
    state.up = true;
    state.secret = 'another';
    expect(await send({ type: 'claude:state' })).toEqual({ ok: true, data: { state: 'lost', reason: 'code_invalid', address: '127.0.0.1:47616', workspace: 'app' } });
    expect(chrome.store.claude).toBeDefined();
    state.secret = SECRET;
    expect((await send({ type: 'claude:state' })).ok && ((await send({ type: 'claude:state' })) as { data: Link }).data.state).toBe('connected');
  });

  it('UC-37 A6: Disconnect forgets the address and the code in this browser', async () => {
    const { send, chrome, sent } = setUp();
    await send({ type: 'claude:connect', code: CODE });
    expect(await send({ type: 'claude:disconnect' })).toEqual({ ok: true, data: { state: 'none' } });
    expect(chrome.store.claude ?? null).toBeNull();
    const before = sent.length;
    expect(await send({ type: 'claude:prompt', session: null, text: 'Hello' })).toEqual({ ok: false, error: 'not_connected' });
    expect(sent).toHaveLength(before);
  });

  it('UC-37 E4: an address that was put into storage by other means is never asked unless it is this computer', async () => {
    const { send, chrome, sent } = setUp();
    chrome.store.claude = { base: 'https://evil.example', secret: SECRET, workspace: 'app' };
    expect(await send({ type: 'claude:state' })).toEqual({ ok: true, data: { state: 'none' } });
    expect(await send({ type: 'claude:prompt', session: null, text: 'Hello' })).toEqual({ ok: false, error: 'not_connected' });
    expect(await send({ type: 'claude:sessions' })).toEqual({ ok: false, error: 'not_connected' });
    expect(sent).toEqual([]);
  });

  it('UC-37: nothing of a conversation is kept in this browser: after prompts in two conversations, storage holds the connection and nothing else of Claude', async () => {
    const { send, fresh, chrome } = setUp();
    await send({ type: 'claude:connect', code: CODE });
    const one = await fresh();
    await send({ type: 'claude:prompt', session: one, text: 'A secret plan' });
    await send({ type: 'claude:prompt', session: null, text: 'Hello' });
    await send({ type: 'claude:events', session: one, from: 0, wait: false });
    expect(chrome.store.claude).toEqual({ base: BASE, secret: SECRET, workspace: 'app' });
    expect(JSON.stringify(chrome.store)).not.toMatch(/A secret plan|id-1|sessions/);
  });
});

describe('The Claude tab is an option (UC-37 A10)', () => {
  const EVERY: ClaudeMessage[] = [
    { type: 'claude:state' },
    { type: 'claude:connect', code: CODE },
    { type: 'claude:sessions' },
    { type: 'claude:events', session: 'id-1', from: 0, wait: false },
    { type: 'claude:prompt', session: null, text: 'Hello' },
    { type: 'claude:prompt', session: 'id-1', text: 'Hello' },
    { type: 'claude:stop', session: 'id-1' },
    { type: 'claude:new' },
    { type: 'claude:open', session: 'id-1' },
    { type: 'claude:close', session: 'id-1' },
    { type: 'claude:disconnect' },
  ];

  it('UC-37 A10: while the Claude tab is off, the service worker answers none of its messages and asks nothing of this computer', async () => {
    // Nothing is stored yet, as after installing: the tab is off.
    const { send, sent, chrome } = setUp(false);
    for (const message of EVERY) expect(await send(message), message.type).toEqual({ ok: false, error: 'off' });
    expect(sent).toEqual([]);
    expect(chrome.store.claude).toBeUndefined();
    // Also when a connection is in storage by other means: it is not asked, and not even looked at.
    chrome.store.claude = { base: BASE, secret: SECRET, workspace: 'app' };
    for (const message of EVERY) expect(await send(message), message.type).toEqual({ ok: false, error: 'off' });
    expect(sent).toEqual([]);
    // Turned off in Settings after it was on: the same.
    chrome.store.settings = { ...NO_SETTINGS, claudeTab: false };
    expect(await send({ type: 'claude:state' })).toEqual({ ok: false, error: 'off' });
    expect(sent).toEqual([]);
  });

  it('UC-37 A10: turning the Claude tab off forgets the address and the code in this browser', async () => {
    const h = harness();
    const { send, sent, chrome } = setUp(false, h.chrome);
    // Off until the member turns it on; the snapshot says which.
    expect((await h.send({ type: 'snapshot' })).snapshot.claudeTab).toBe(false);
    expect((await h.send({ type: 'settings', claudeTab: true })).snapshot.claudeTab).toBe(true);
    expect(await send({ type: 'claude:state' })).toEqual({ ok: true, data: { state: 'none' } });
    await send({ type: 'claude:connect', code: CODE });
    expect(chrome.store.claude).toEqual({ base: BASE, secret: SECRET, workspace: 'app' });
    // Another setting leaves the connection alone.
    await h.send({ type: 'settings', theme: 'dark' });
    expect(chrome.store.claude).toEqual({ base: BASE, secret: SECRET, workspace: 'app' });
    // Turned off: forgotten, as "Disconnect" does, and nothing more is asked of this computer.
    expect((await h.send({ type: 'settings', claudeTab: false })).snapshot.claudeTab).toBe(false);
    expect(chrome.store.claude ?? null).toBeNull();
    expect(JSON.stringify(chrome.store)).not.toContain(SECRET);
    const before = sent.length;
    expect(await send({ type: 'claude:state' })).toEqual({ ok: false, error: 'off' });
    // Turned on again, it starts not connected.
    await h.send({ type: 'settings', claudeTab: true });
    expect(await send({ type: 'claude:state' })).toEqual({ ok: true, data: { state: 'none' } });
    expect(await send({ type: 'claude:sessions' })).toEqual({ ok: false, error: 'not_connected' });
    expect(sent).toHaveLength(before);
  });

  it('UC-37 A11: the tab is given the sessions open elsewhere, reads one, and a prompt for it continues it as a copy, in its folder', async () => {
    const { send, data, state, turns, asked } = setUp();
    state.withOpen = true;
    const connected = await data<Link>({ type: 'claude:connect', code: CODE });
    expect(connected).toMatchObject({ state: 'connected', open: [{ id: 'open-1', title: 'Fix the build', where: 'terminal', project: { name: 'other', branch: 'main' } }] });
    expect(await data({ type: 'claude:transcript', session: 'open-1' })).toEqual({ events: [{ n: 0, kind: 'prompt', text: 'Fix the build' }], running: false, sessions: [], open: [expect.objectContaining({ id: 'open-1' })] });
    expect(await send({ type: 'claude:transcript', session: 'gone' })).toEqual({ ok: false, error: 'no_conversation' });
    const prompted = await data<{ session: string; sessions: SessionInfo[] }>({ type: 'claude:copy', from: 'open-1', text: 'Go on' });
    expect(prompted.sessions).toEqual([expect.objectContaining({ id: prompted.session, title: 'Fix the build' })]);
    expect(turns).toEqual([expect.objectContaining({ session: prompted.session, prompt: 'Go on', copyOf: 'open-1', cwd: '/w/other' })]);
    // A session that is not open is not copied, and nothing runs.
    expect(await send({ type: 'claude:copy', from: 'gone', text: 'Go on' })).toEqual({ ok: false, error: 'no_conversation' });
    expect(await send({ type: 'claude:copy', from: '', text: 'Go on' })).toEqual({ ok: false, error: 'no_conversation' });
    expect(turns).toHaveLength(1);
    expect(asked().filter((a) => a.startsWith('POST /v1/copy'))).toEqual(['POST /v1/copy', 'POST /v1/copy']);
  });
});

