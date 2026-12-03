import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFileStore } from '../file_store';
import { createBridge, type BridgeRequest } from './bridge';
import { createSessions } from './conversation';
import { createPairing } from './pairing';

const ended = JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'ok', permission_denials: [] });
const said = (text: string) => JSON.stringify({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'text', text }] } });
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

async function setUp() {
  const dir = mkdtempSync(join(tmpdir(), 'balto-bridge-'));
  const store = createFileStore(dir);
  let n = 0;
  const pairing = createPairing({ store, random: () => `secret-${(n += 1)}` });
  /** Every turn that was started, with the Claude Code session it was started in. `finish` lets Claude answer and end. */
  const runs: { prompt: string; session: string; stopped: boolean; finish(): void }[] = [];
  const opened: string[] = [];
  let ids = 0;
  let seconds = 0;
  const sessions = createSessions({
    cwd: () => '/workspaces/app',
    newId: () => `id-${(ids += 1)}`,
    now: () => new Date(Date.UTC(2026, 11, 1, 9, 0, (seconds += 1))),
    settleMs: 0,
    run(o) {
      let finish: () => void = () => undefined;
      const done = new Promise<{ code: number | null; error: string | null }>((resolve) => (finish = () => (o.onLine(said(`You said: ${o.prompt}`)), o.onLine(ended), resolve({ code: 0, error: null }))));
      const record = { prompt: o.prompt, session: o.session, stopped: false, finish: () => finish() };
      runs.push(record);
      return { done, stop: () => ((record.stopped = true), finish()) };
    },
  });
  const state = { panel: true };
  const bridge = createBridge({ sessions, allowed: pairing.allowed, workspace: () => 'app', openInClaude: async (session) => (opened.push(session), state.panel), waitMs: 20 });
  const secret = await pairing.mint(47616);
  const ask = (method: string, target: string, over: Partial<BridgeRequest> & { secret?: string | null; json?: unknown } = {}) => {
    const [path = '', search = ''] = target.split('?');
    const { secret: given, json, ...rest } = over;
    const code = given === undefined ? secret : given;
    return bridge({ method, path, query: Object.fromEntries(new URLSearchParams(search)), headers: { host: '127.0.0.1:47616', origin: 'chrome-extension://abcdefghijklmnop', ...(code === null ? {} : { authorization: `Bearer ${code}` }), ...rest.headers }, body: json === undefined ? '' : JSON.stringify(json), ...('body' in rest ? { body: rest.body ?? '' } : {}) });
  };
  /** "New conversation": the id of the one that was added. */
  const fresh = async (): Promise<string> => ((await ask('POST', '/v1/new')).body as { session: string }).session;
  /** Claude answers and ends the last turn, or the one given. */
  const finish = async (run = runs[runs.length - 1]) => {
    run?.finish();
    await tick();
  };
  return { dir, store, pairing, secret, ask, fresh, runs, opened, state, finish, sessions };
}

describe('The bridge to Claude Code in VS Code (UC-37)', () => {
  it('UC-37 step 2: with the code, the bridge says what it is, which workspace it serves and which conversations it keeps', async () => {
    const { ask, fresh } = await setUp();
    expect(await ask('GET', '/v1/hello')).toEqual({ status: 200, body: { bridge: 'balto-claude', version: 3, workspace: 'app', project: null, sessions: [], open: [] } });
    const session = await fresh();
    expect((await ask('GET', '/v1/hello')).body).toEqual({ bridge: 'balto-claude', version: 3, workspace: 'app', project: null, open: [], sessions: [{ id: session, title: '', running: false, next: 0, startedAt: '2026-12-01T09:00:01.000Z', lastAt: '2026-12-01T09:00:01.000Z', project: null }] });
  });

  it('UC-37 steps 3 and 4: a prompt is taken at once, and its events are read afterwards', async () => {
    const { ask, fresh, runs, finish } = await setUp();
    const session = await fresh();
    const working = { id: session, title: 'Hello', running: true, next: 1, startedAt: '2026-12-01T09:00:01.000Z', lastAt: '2026-12-01T09:00:02.000Z', project: null };
    expect(await ask('POST', '/v1/prompt', { json: { session, text: 'Hello' } })).toEqual({ status: 202, body: { ok: true, next: 1, sessions: [working] } });
    expect(runs.map((r) => r.prompt)).toEqual(['Hello']);
    expect((await ask('GET', '/v1/hello')).body).toMatchObject({ sessions: [{ running: true, next: 1 }] });
    await finish();
    const done = { ...working, running: false, next: 3, lastAt: '2026-12-01T09:00:04.000Z', project: null };
    expect(await ask('GET', `/v1/events?session=${session}&from=0&wait=1`)).toEqual({
      status: 200,
      body: { events: [{ n: 0, kind: 'prompt', text: 'Hello' }, { n: 1, kind: 'text', text: 'You said: Hello' }, { n: 2, kind: 'done', outcome: 'ok', error: null }], first: 0, next: 3, running: false, sessions: [done], open: [] },
    });
    // Nothing new: the reader is held for the wait, then answered with nothing.
    expect(await ask('GET', `/v1/events?session=${session}&from=3&wait=1`)).toEqual({ status: 200, body: { events: [], first: 0, next: 3, running: false, sessions: [done], open: [] } });
  });

  it('UC-37 E3: without the code, with a wrong one and with a replaced one the answer is the same, and nothing runs', async () => {
    const { ask, fresh, runs, pairing, secret, sessions } = await setUp();
    const session = await fresh();
    const refused = { status: 401, body: { error: 'code_invalid' } };
    expect(await ask('GET', '/v1/hello', { secret: null })).toEqual(refused);
    expect(await ask('GET', '/v1/hello', { secret: 'wrong' })).toEqual(refused);
    expect(await ask('POST', '/v1/prompt', { secret: 'wrong', json: { session, text: 'rm -rf' } })).toEqual(refused);
    expect(await ask('GET', '/v1/hello', { headers: { authorization: secret } })).toEqual(refused);
    // The same before every route that came with several conversations: nothing is listed, added or closed.
    expect(await ask('GET', '/v1/sessions', { secret: null })).toEqual(refused);
    expect(await ask('GET', '/v1/sessions', { secret: 'wrong' })).toEqual(refused);
    expect(await ask('GET', `/v1/events?session=${session}`, { secret: 'wrong' })).toEqual(refused);
    expect(await ask('POST', '/v1/new', { secret: 'wrong' })).toEqual(refused);
    expect(await ask('POST', '/v1/close', { secret: 'wrong', json: { session } })).toEqual(refused);
    expect(sessions.list().map((s) => s.id)).toEqual([session]);
    // A new code replaces the old one.
    const second = await pairing.mint(47616);
    expect(await ask('GET', '/v1/hello')).toEqual(refused);
    expect(await ask('GET', '/v1/sessions')).toEqual(refused);
    expect((await ask('GET', '/v1/hello', { secret: second })).status).toBe(200);
    // "Stop sharing": no code is good any more.
    await pairing.forget();
    expect(await ask('GET', '/v1/hello', { secret: second })).toEqual(refused);
    expect(runs).toEqual([]);
  });

  it('rule 15: the code is not kept, only its hash', async () => {
    const { dir, secret, pairing } = await setUp();
    const kept = readdirSync(dir).filter((name) => name.endsWith('.json')).map((name) => readFileSync(join(dir, name), 'utf8')).join('\n');
    expect(kept).not.toContain(secret);
    expect(kept).toMatch(/"hash":"[0-9a-f]{64}"/);
    expect(await pairing.kept()).toEqual({ port: 47616 });
  });

  it('UC-37 E4: a web page cannot use the bridge, also with the code: not by its origin, and not by a name that is not this computer', async () => {
    const { ask, fresh, runs, sessions } = await setUp();
    const session = await fresh();
    const refused = { status: 403, body: { error: 'not_from_balto' } };
    expect(await ask('POST', '/v1/prompt', { headers: { origin: 'https://evil.example' }, json: { session, text: 'x' } })).toEqual(refused);
    expect(await ask('POST', '/v1/prompt', { headers: { origin: 'null' }, json: { session, text: 'x' } })).toEqual(refused);
    expect(await ask('POST', '/v1/prompt', { headers: { host: 'evil.example:47616' }, json: { session, text: 'x' } })).toEqual(refused);
    expect(await ask('POST', '/v1/prompt', { headers: { host: undefined }, json: { session, text: 'x' } })).toEqual(refused);
    expect(await ask('OPTIONS', '/v1/prompt', { headers: { origin: 'https://evil.example' } })).toEqual(refused);
    // The same before every route that came with several conversations.
    expect(await ask('GET', '/v1/sessions', { headers: { origin: 'https://evil.example' } })).toEqual(refused);
    expect(await ask('GET', '/v1/sessions', { headers: { host: 'evil.example:47616' } })).toEqual(refused);
    expect(await ask('POST', '/v1/new', { headers: { origin: 'https://evil.example' } })).toEqual(refused);
    expect(await ask('POST', '/v1/close', { headers: { origin: 'https://evil.example' }, json: { session } })).toEqual(refused);
    expect(await ask('POST', '/v1/close', { headers: { host: 'evil.example:47616' }, json: { session } })).toEqual(refused);
    expect(await ask('OPTIONS', '/v1/close', { headers: { origin: 'https://evil.example' } })).toEqual(refused);
    expect(runs).toEqual([]);
    expect(sessions.list().map((s) => s.id)).toEqual([session]);
    // The forwarded port on the member's computer may have another number, and "localhost" is this computer too.
    expect((await ask('GET', '/v1/hello', { headers: { host: 'localhost:53001' } })).status).toBe(200);
    expect((await ask('GET', '/v1/hello', { headers: { host: '[::1]:53001' } })).status).toBe(200);
  });

  it('UC-37 E5: what cannot be done is refused in one word', async () => {
    const { ask, fresh, finish } = await setUp();
    const session = await fresh();
    expect(await ask('POST', '/v1/prompt', { json: { session, text: '  ' } })).toEqual({ status: 400, body: { error: 'empty' } });
    expect(await ask('POST', '/v1/prompt', { json: { session, words: 'x' } })).toEqual({ status: 400, body: { error: 'empty' } });
    expect(await ask('POST', '/v1/prompt', { json: { session, text: 'x'.repeat(100_001) } })).toEqual({ status: 413, body: { error: 'too_long' } });
    await ask('POST', '/v1/prompt', { json: { session, text: 'First' } });
    expect(await ask('POST', '/v1/prompt', { json: { session, text: 'Second' } })).toEqual({ status: 409, body: { error: 'busy' } });
    await finish();
    expect(await ask('GET', '/v1/files')).toEqual({ status: 404, body: { error: 'not_found' } });
    expect(await ask('GET', '/v1/prompt')).toEqual({ status: 404, body: { error: 'not_found' } });
    expect(await ask('GET', '/v1/close')).toEqual({ status: 404, body: { error: 'not_found' } });
    expect(await ask('POST', '/v1/sessions')).toEqual({ status: 404, body: { error: 'not_found' } });
  });

  it('UC-37 A2 and A4: Stop ends the turn, and a new conversation is added with no events; the one before it is kept', async () => {
    const { ask, fresh, sessions } = await setUp();
    const session = await fresh();
    await ask('POST', '/v1/prompt', { json: { session, text: 'Long' } });
    expect(await ask('POST', '/v1/stop', { json: { session } })).toEqual({ status: 200, body: { ok: true } });
    await tick();
    expect(sessions.get(session)?.state().running).toBe(false);
    expect((await ask('GET', `/v1/events?session=${session}&from=2`)).body).toMatchObject({ events: [{ n: 2, kind: 'done', outcome: 'stopped', error: null }] });
    const added = await ask('POST', '/v1/new');
    // The one that was just added is the most recently active.
    expect(added).toMatchObject({ status: 200, body: { ok: true, session: 'id-2', sessions: [{ id: 'id-2', title: '' }, { id: session, title: 'Long' }] } });
    expect((await ask('GET', '/v1/events?session=id-2&from=0')).body).toMatchObject({ events: [], first: 0, next: 0, running: false });
    expect((await ask('GET', `/v1/events?session=${session}&from=0`)).body).toMatchObject({ next: 3, events: [{ kind: 'prompt' }, { kind: 'text' }, { kind: 'done' }] });
  });

  it('UC-37 A5: the conversation is opened in VS Code\'s own Claude Code, when there is one', async () => {
    const { ask, fresh, opened, state, finish } = await setUp();
    const session = await fresh();
    // Nothing was asked in it yet: Claude Code has no such session to show.
    expect(await ask('POST', '/v1/open', { json: { session } })).toEqual({ status: 409, body: { error: 'no_conversation' } });
    await ask('POST', '/v1/prompt', { json: { session, text: 'Hello' } });
    await finish();
    expect(await ask('POST', '/v1/open', { json: { session } })).toEqual({ status: 200, body: { ok: true } });
    expect(opened).toEqual([session]);
    state.panel = false;
    expect(await ask('POST', '/v1/open', { json: { session } })).toEqual({ status: 409, body: { error: 'no_claude_panel' } });
  });

  it('UC-37 A8: the bridge lists its conversations and says where Claude is working; a prompt, the events, Stop and "Open in VS Code" each go to the one they name', async () => {
    const { ask, fresh, runs, opened, finish } = await setUp();
    expect(await ask('GET', '/v1/sessions')).toEqual({ status: 200, body: { sessions: [], open: [] } });
    const one = await fresh();
    const two = await fresh();
    await ask('POST', '/v1/prompt', { json: { session: one, text: 'Fix the build\nIt fails on main.' } });
    // Claude is working in the first: the second takes a prompt all the same, and a third conversation can be added.
    expect((await ask('POST', '/v1/prompt', { json: { session: two, text: 'Explain the bridge' } })).status).toBe(202);
    expect((await ask('POST', '/v1/new')).status).toBe(200);
    expect(runs.map((r) => [r.session, r.prompt])).toEqual([[one, 'Fix the build\nIt fails on main.'], [two, 'Explain the bridge']]);
    expect((await ask('GET', '/v1/sessions')).body).toMatchObject({ sessions: [{ id: two, title: 'Explain the bridge', running: true, next: 1 }, { id: one, title: 'Fix the build', running: true, next: 1 }, { id: 'id-3', title: '', running: false, next: 0 }] });
    // The second ends: the list says where Claude is still working.
    await finish(runs[1]);
    const list = (await ask('GET', '/v1/sessions')).body as { sessions: { id: string; running: boolean }[] };
    expect(list.sessions.map((s) => [s.id, s.running])).toEqual([[one, true], [two, false], ['id-3', false]]);
    expect((await ask('GET', `/v1/events?session=${two}&from=0`)).body).toMatchObject({ running: false, next: 3, events: [{ kind: 'prompt', text: 'Explain the bridge' }, { kind: 'text', text: 'You said: Explain the bridge' }, { kind: 'done' }], sessions: [{ id: one, running: true }, { id: two, running: false }, { id: 'id-3' }] });
    expect((await ask('GET', `/v1/events?session=${one}&from=0`)).body).toMatchObject({ running: true, next: 1, events: [{ kind: 'prompt' }] });
    // Stop ends the turn of the conversation it names, and of no other.
    await ask('POST', '/v1/prompt', { json: { session: two, text: 'Again' } });
    expect(await ask('POST', '/v1/stop', { json: { session: one } })).toEqual({ status: 200, body: { ok: true } });
    await tick();
    expect(runs.map((r) => r.stopped)).toEqual([true, false, false]);
    expect(await ask('POST', '/v1/open', { json: { session: one } })).toEqual({ status: 200, body: { ok: true } });
    expect(opened).toEqual([one]);
  });

  it('UC-37 A8: a reader that waits on one conversation is answered when Claude starts or ends working in another', async () => {
    const { ask, fresh, finish } = await setUp();
    const one = await fresh();
    const two = await fresh();
    // The wait of this bridge is 20 ms: a reader answered within it was woken, not timed out.
    const waiting = ask('GET', `/v1/events?session=${one}&from=0&wait=1`);
    await ask('POST', '/v1/prompt', { json: { session: two, text: 'Go' } });
    expect((await waiting).body).toMatchObject({ events: [], running: false, sessions: [{ id: two, running: true }, { id: one, running: false }] });
    const again = ask('GET', `/v1/events?session=${one}&from=0&wait=1`);
    await finish();
    expect((await again).body).toMatchObject({ events: [], sessions: [{ id: two, running: false }, { id: one, running: false }] });
  });

  it('UC-37 E8: a conversation that is not there is refused in one word, whatever is asked of it, and nothing runs', async () => {
    const { ask, runs, opened } = await setUp();
    const refused = { status: 404, body: { error: 'no_conversation' } };
    for (const session of ['11111111-2222-4333-8444-555555555555', '', undefined, 7, null]) {
      expect(await ask('POST', '/v1/prompt', { json: { session, text: 'Hello' } }), String(session)).toEqual(refused);
      expect(await ask('POST', '/v1/stop', { json: { session } }), String(session)).toEqual(refused);
      expect(await ask('POST', '/v1/open', { json: { session } }), String(session)).toEqual(refused);
      expect(await ask('POST', '/v1/close', { json: { session } }), String(session)).toEqual(refused);
    }
    expect(await ask('POST', '/v1/prompt', { body: 'not json' })).toEqual(refused);
    expect(await ask('POST', '/v1/stop')).toEqual(refused);
    expect(await ask('GET', '/v1/events?session=11111111-2222-4333-8444-555555555555&from=0&wait=1')).toEqual(refused);
    expect(await ask('GET', '/v1/events?from=0')).toEqual(refused);
    expect(runs).toEqual([]);
    expect(opened).toEqual([]);
  });

  it('UC-37 A9: Close forgets one conversation; when Claude is working in it, the turn is stopped first, and the others are left alone', async () => {
    const { ask, fresh, runs } = await setUp();
    const one = await fresh();
    const two = await fresh();
    await ask('POST', '/v1/prompt', { json: { session: one, text: 'A long task' } });
    await ask('POST', '/v1/prompt', { json: { session: two, text: 'Another' } });
    const reading = ask('GET', `/v1/events?session=${one}&from=1&wait=1`);
    expect(await ask('POST', '/v1/close', { json: { session: one } })).toMatchObject({ status: 200, body: { ok: true, sessions: [{ id: two, running: true }] } });
    expect(runs.map((r) => r.stopped)).toEqual([true, false]);
    // Whoever was reading it is told that it is gone, and so is whoever asks for it afterwards.
    expect(await reading).toEqual({ status: 404, body: { error: 'no_conversation' } });
    expect(await ask('GET', `/v1/events?session=${one}&from=0`)).toEqual({ status: 404, body: { error: 'no_conversation' } });
    expect(await ask('POST', '/v1/close', { json: { session: one } })).toEqual({ status: 404, body: { error: 'no_conversation' } });
    expect((await ask('GET', '/v1/sessions')).body).toMatchObject({ sessions: [{ id: two, title: 'Another', running: true }] });
    // A conversation where nothing runs is closed the same way.
    const three = await fresh();
    expect((await ask('POST', '/v1/close', { json: { session: three } })).status).toBe(200);
    expect(runs).toHaveLength(2);
  });

  it('UC-37 E6: the ninth conversation is refused, in one word; after one is closed there is room for another', async () => {
    const { ask, fresh } = await setUp();
    const ids: string[] = [];
    for (let i = 0; i < 8; i += 1) ids.push(await fresh());
    expect(new Set(ids).size).toBe(8);
    expect(await ask('POST', '/v1/new')).toEqual({ status: 409, body: { error: 'too_many' } });
    expect(((await ask('GET', '/v1/sessions')).body as { sessions: unknown[] }).sessions).toHaveLength(8);
    await ask('POST', '/v1/close', { json: { session: ids[3] } });
    expect((await ask('POST', '/v1/new')).status).toBe(200);
    expect(await ask('POST', '/v1/new')).toEqual({ status: 409, body: { error: 'too_many' } });
  });

  it('UC-37 A11: the bridge lists the sessions open elsewhere and the workspace\'s project, reads one that is listed, and continues it only as a copy', async () => {
    const { pairing, secret } = await setUp();
    const open = { id: 'open-1', title: 'Fix the build', project: { name: 'payments-api', branch: 'main' }, where: 'terminal' as const, running: true, lastAt: '2026-12-03T09:00:00.000Z' };
    const copies: unknown[] = [];
    const sessions = createSessions({ cwd: () => '/w/app', newId: () => 'copy-1', run: () => ({ done: new Promise(() => undefined), stop: () => undefined }) });
    const bridge = createBridge({
      sessions: { ...sessions, add: (from) => (copies.push(from), sessions.add(from)) },
      allowed: pairing.allowed,
      workspace: () => 'app',
      openInClaude: async () => true,
      project: async () => ({ name: 'app', branch: 'feature/x' }),
      elsewhere: {
        list: async () => [open],
        find: async (id) => (id === 'open-1' ? { id, cwd: '/w/other', title: 'Fix the build' } : null),
        transcript: async (id) => (id === 'open-1' ? { events: [{ n: 0, kind: 'prompt', text: 'Fix the build' }], running: true } : null),
      },
    });
    const ask = (method: string, target: string, json?: unknown) => {
      const [path = '', search = ''] = target.split('?');
      return bridge({ method, path, query: Object.fromEntries(new URLSearchParams(search)), headers: { host: '127.0.0.1:47616', origin: 'chrome-extension://abc', authorization: `Bearer ${secret}` }, body: json === undefined ? '' : JSON.stringify(json) });
    };
    expect((await ask('GET', '/v1/hello')).body).toMatchObject({ version: 3, project: { name: 'app', branch: 'feature/x' }, open: [open] });
    expect((await ask('GET', '/v1/sessions')).body).toEqual({ sessions: [], open: [open] });
    expect(await ask('GET', '/v1/transcript?session=open-1')).toEqual({ status: 200, body: { events: [{ n: 0, kind: 'prompt', text: 'Fix the build' }], running: true, sessions: [], open: [open] } });
    // What is not listed now is not read, and is not copied.
    expect(await ask('GET', '/v1/transcript?session=other')).toEqual({ status: 404, body: { error: 'no_conversation' } });
    expect(await ask('POST', '/v1/copy', { from: 'other' })).toEqual({ status: 404, body: { error: 'no_conversation' } });
    expect(copies).toEqual([]);
    const copied = await ask('POST', '/v1/copy', { from: 'open-1' });
    expect(copied).toMatchObject({ status: 200, body: { ok: true, session: 'copy-1', sessions: [{ id: 'copy-1', title: 'Fix the build' }] } });
    expect(copies).toEqual([{ id: 'open-1', cwd: '/w/other', title: 'Fix the build' }]);
  });
});

