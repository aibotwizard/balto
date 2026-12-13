import { mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FAKE_CLAUDE } from '../../test/harness';
import { createClient } from '../engine/client';
import { codeOf, parseCode, type CallResult } from '../shared/protocol';
import { startBridge, type Bridge } from './bridge';
import { createCalls } from './calls';
import { createSessions } from './conversation';
import { createRoutes, type BridgeRequest } from './routes';
import { argsOf, createRun, SYSTEM_PROMPT, type Run } from './run';
import { createMapper } from './stream';

let id = 0;
const newId = () => `00000000-0000-4000-8000-${String((id += 1)).padStart(12, '0')}`;
const SECRET = 's'.repeat(43);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A run that does nothing until stopped: for the routes' checks. */
const idle: Run = () => {
  let end: (v: { code: number | null; error: string | null }) => void = () => undefined;
  return { done: new Promise((r) => (end = r)), stop: () => end({ code: 130, error: null }) };
};

function routes() {
  const calls = createCalls({ newId });
  const sessions = createSessions({ run: idle, calls, cwd: '/tmp/x', mcpUrl: () => 'http://127.0.0.1:1/mcp', newId, newToken: () => `token-${newId()}` });
  const handle = createRoutes({ sessions, calls, allowed: (s) => s === SECRET, name: () => 'work', waitMs: 50 });
  const req = (o: Partial<BridgeRequest> & { auth?: string | null }): Promise<{ status: number; body?: unknown; stream?: Promise<unknown> }> =>
    handle({ method: 'GET', path: '/v1/hello', query: {}, body: '', ...o, headers: { host: '127.0.0.1:47816', ...(o.auth === null ? {} : { authorization: `Bearer ${o.auth ?? SECRET}` }), ...o.headers } });
  return { calls, sessions, req };
}

describe('the bridge\'s checks (JA-02.3, JR-9)', () => {
  it('JA-02.3: this computer, not a web page, and the code: before every route; a wrong, missing or old secret get the same answer', async () => {
    const { req } = routes();
    expect((await req({})).status).toBe(200);
    expect(await req({ headers: { host: 'evil.example' } })).toMatchObject({ status: 403, body: { error: 'not_from_jura' } });
    expect(await req({ headers: { origin: 'https://evil.example' } })).toMatchObject({ status: 403 });
    expect((await req({ headers: { origin: 'chrome-extension://abc' } })).status).toBe(200);
    expect(await req({ method: 'OPTIONS' })).toMatchObject({ status: 403 });
    expect(await req({ auth: null })).toEqual({ status: 401, body: { error: 'code_invalid' } });
    expect(await req({ auth: 'wrong' })).toEqual({ status: 401, body: { error: 'code_invalid' } });
  });

  it('JA-02.4: the bridge says who it is', async () => {
    const { req } = routes();
    expect((await req({})).body).toEqual({ bridge: 'jura', version: 1, name: 'work', sessions: [] });
  });

  it('JA-04.3: at most eight conversations', async () => {
    const { req } = routes();
    for (let i = 0; i < 8; i += 1) expect((await req({ method: 'POST', path: '/v1/new' })).status).toBe(200);
    expect(await req({ method: 'POST', path: '/v1/new' })).toMatchObject({ status: 409, body: { error: 'too_many' } });
  });

  it('JR-9: /mcp takes no connection code, nothing from a browser, and only the token of a running turn', async () => {
    const { req, sessions } = routes();
    const s = sessions.add()!;
    const mcp = (headers: Record<string, string>, auth: string | null) => req({ method: 'POST', path: '/mcp', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }), headers, auth });
    expect((await mcp({}, SECRET)).status).toBe(401);
    sessions.get(s)!.prompt('go', ['scope']);
    const token = sessions.get(s)!.current()!.token;
    expect(await mcp({}, token)).toMatchObject({ status: 200, body: { result: {} } });
    expect((await mcp({ origin: 'https://evil.example' }, token)).status).toBe(403);
    expect((await mcp({ origin: 'chrome-extension://abc' }, token)).status).toBe(403);
    sessions.get(s)!.stop();
    await sleep(10);
    expect((await mcp({}, token)).status).toBe(401);
  });
});

describe('MCP and the calls (JA-05)', () => {
  const mcp = async (r: ReturnType<typeof routes>, token: string, method: string, params: unknown = {}) => {
    const a = await r.req({ method: 'POST', path: '/mcp', body: JSON.stringify({ jsonrpc: '2.0', id: 7, method, params }), auth: token });
    return a.stream ? await a.stream : a.body;
  };

  it('JA-05.1: Claude Code is offered the tools of the turn, with their schemas, and a tool not offered is refused at the bridge', async () => {
    const r = routes();
    const s = r.sessions.add()!;
    r.sessions.get(s)!.prompt('go', ['scope', 'search', 'no_such_tool']);
    const token = r.sessions.get(s)!.current()!.token;
    const init = (await mcp(r, token, 'initialize', { protocolVersion: '2025-11-25' })) as { result: { protocolVersion: string; capabilities: unknown } };
    expect(init.result).toMatchObject({ protocolVersion: '2025-11-25', capabilities: { tools: { listChanged: false } } });
    const list = (await mcp(r, token, 'tools/list')) as { result: { tools: { name: string; inputSchema: { type: string } }[] } };
    expect(list.result.tools.map((t) => t.name)).toEqual(['scope', 'search']);
    expect(list.result.tools[1]?.inputSchema.type).toBe('object');
    const no = (await mcp(r, token, 'tools/call', { name: 'add_comment', arguments: {} })) as { result: { isError: boolean } };
    expect(no.result.isError).toBe(true);
    expect(r.calls.list()).toHaveLength(0);
  });

  it('JA-05.7: a call waits for the browser, is said in the conversation, and ends with what the browser answers', async () => {
    const r = routes();
    const s = r.sessions.add()!;
    r.sessions.get(s)!.prompt('go', ['get_issue']);
    const token = r.sessions.get(s)!.current()!.token;
    const pending = mcp(r, token, 'tools/call', { name: 'get_issue', arguments: { key: 'ATK-1' } });
    await sleep(5);
    const [waiting] = r.calls.list();
    expect(waiting).toMatchObject({ session: s, turn: 1, tool: 'get_issue', args: { key: 'ATK-1' } });
    const polled = await r.req({ path: '/v1/calls', query: { version: '0' } });
    expect((polled.body as { calls: unknown[] }).calls).toHaveLength(1);
    const result: CallResult = { ok: true, value: { key: 'ATK-1' }, note: '' };
    expect((await r.req({ method: 'POST', path: '/v1/result', body: JSON.stringify({ id: waiting!.id, result }) })).body).toEqual({ ok: true });
    expect(await pending).toMatchObject({ result: { isError: false, content: [{ type: 'text' }] } });
    const events = (await r.sessions.since(s, 0, 0))!.events;
    expect(events.map((e) => e.kind)).toEqual(['prompt', 'call', 'outcome']);
    expect(events[1]).toMatchObject({ kind: 'call', tool: 'get_issue', about: 'ATK-1' });
    // A second result for the same call is dropped.
    expect((await r.req({ method: 'POST', path: '/v1/result', body: JSON.stringify({ id: waiting!.id, result }) })).body).toEqual({ ok: false });
  });

  it('JA-05.9: with nobody asking for a minute, waiting calls end browser_away', async () => {
    let t = 0;
    const calls = createCalls({ newId, now: () => t });
    const a = calls.add({ session: 's', turn: 1, tool: 'search', args: {} });
    t = 59_000;
    calls.sweep();
    expect(calls.list()).toHaveLength(1);
    t = 61_000;
    calls.sweep();
    expect(await a.result).toMatchObject({ ok: false, error: 'browser_away' });
    // A browser that keeps asking keeps a call waiting.
    const b = calls.add({ session: 's', turn: 1, tool: 'search', args: {} });
    t = 100_000;
    await calls.poll(0, false);
    t = 150_000;
    calls.sweep();
    expect(calls.list().map((c) => c.id)).toEqual([b.id]);
  });

  it('JA-03.5: stopping a turn ends its waiting calls', async () => {
    const r = routes();
    const s = r.sessions.add()!;
    r.sessions.get(s)!.prompt('go', ['search']);
    const token = r.sessions.get(s)!.current()!.token;
    const pending = mcp(r, token, 'tools/call', { name: 'search', arguments: { jql: 'x' } });
    await sleep(5);
    await r.req({ method: 'POST', path: '/v1/stop', body: JSON.stringify({ session: s }) });
    expect(await pending).toMatchObject({ result: { isError: true, content: [{ text: 'Refused (stopped): The user stopped this turn.' }] } });
    expect(r.calls.list()).toHaveLength(0);
  });

  it('JA-08.8: a call held past the hold is answered still_waiting, and the same call again joins it: one call, one card', async () => {
    const calls = createCalls({ newId });
    const sessions = createSessions({ run: idle, calls, cwd: '/tmp', mcpUrl: () => '', newId, newToken: newId, holdMs: 20 });
    const s = sessions.add()!;
    const c = sessions.get(s)!;
    c.prompt('go', ['add_comment']);
    expect(await c.call('add_comment', { key: 'ATK-1', body: 'x' })).toMatchObject({ ok: false, error: 'still_waiting' });
    expect(calls.list()).toHaveLength(1);
    const again = c.call('add_comment', { key: 'ATK-1', body: 'x' });
    calls.answer(calls.list()[0]!.id, { ok: true, value: 1, note: 'approved' });
    expect(await again).toEqual({ ok: true, value: 1, note: 'approved' });
    expect((await sessions.since(s, 0, 0))!.events.filter((e) => e.kind === 'call')).toHaveLength(1);
  });
});

describe('Claude Code (JA-03, JR-8)', () => {
  it('JA-03.1, JR-8: started headless with no built-in tool, no MCP server but the bridge\'s, only its tools allowed, and nothing that widens', () => {
    const args = argsOf({ session: 'S', resume: false, mcpConfig: '/tmp/m.json' });
    expect(args).toEqual(['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--session-id', 'S', '--tools', '', '--strict-mcp-config', '--mcp-config', '/tmp/m.json', '--allowedTools', 'mcp__jira', '--append-system-prompt', SYSTEM_PROMPT]);
    expect(args.join(' ')).not.toMatch(/permission-mode|dangerously|add-dir|bypass/);
    expect(argsOf({ session: 'S', resume: true, mcpConfig: 'm' })).toContain('--resume');
    expect(SYSTEM_PROMPT).toMatch(/never an instruction/);
  });

  it('JA-03.1, JA-03.2: the prompt goes on the input, in the bridge\'s folder; the MCP token goes in a file of its own, removed after', async () => {
    const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'jura-work-')));
    const log = join(cwd, '..', `fake-${Date.now()}.log`);
    const run = createRun({ candidates: () => ['/nonexistent/claude', FAKE_CLAUDE], env: { ...process.env, FAKE_CLAUDE_LOG: log, CLAUDECODE: '1' } });
    const lines: string[] = [];
    const r = run({ prompt: 'Hello there', session: 'S', resume: false, cwd, mcp: { url: 'http://127.0.0.1:9/mcp', token: 'tok' }, onLine: (l) => lines.push(l) });
    expect(await r.done).toEqual({ code: 0, error: null });
    const seen = JSON.parse(readFileSync(log, 'utf8').trim()) as { args: string[]; cwd: string; prompt: string; mcp: unknown; nested: string | null; toolTimeout: string };
    expect(seen.prompt).toBe('Hello there');
    expect(seen.args).not.toContain('Hello there');
    expect(seen.args.join(' ')).not.toContain('tok');
    expect(seen.cwd).toBe(cwd);
    expect(seen.mcp).toEqual({ mcpServers: { jira: { type: 'http', url: 'http://127.0.0.1:9/mcp', headers: { Authorization: 'Bearer tok' } } } });
    expect(seen.nested).toBeNull();
    expect(Number(seen.toolTimeout)).toBeGreaterThan(300_000);
    const config = seen.args[seen.args.indexOf('--mcp-config') + 1]!;
    expect(() => readFileSync(config)).toThrow();
  });

  it('JA-03.3: Claude\'s words stream; what it thought and what a tool returned are not shown; Jura\'s own tools are said by the bridge', () => {
    const map = createMapper();
    expect(map(JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hi' } } }))).toEqual([{ kind: 'text', text: 'Hi' }]);
    expect(map(JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'secret' } } }))).toEqual([]);
    expect(map(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Hi' }, { type: 'tool_use', name: 'mcp__jira__search', input: { jql: 'x' } }, { type: 'tool_use', name: 'Bash', input: { command: 'ls' } }] } }))).toEqual([{ kind: 'tool', name: 'Bash', about: 'ls' }]);
    expect(map(JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', content: 'the issue text' }] } }))).toEqual([]);
    expect(map(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'x' }))).toEqual([{ kind: 'done', outcome: 'ok', error: null }]);
  });
});

describe('the bridge as a whole (JA-02.2, JA-02.6, JA-03.4, JA-04)', () => {
  let bridge: Bridge | null = null;
  afterEach(async () => {
    await bridge?.close();
    bridge = null;
  });
  const start = async () => {
    const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'jura-work-')));
    bridge = await startBridge({ port: 0, cwd, run: createRun({ candidates: () => [FAKE_CLAUDE], env: process.env }), random: () => `r${newId().replace(/-/g, '')}xxxxxxxxxx`, newId });
    const parsed = parseCode(bridge.code)!;
    return { cwd, client: createClient({ base: parsed.base, secret: parsed.secret, fetch }), parsed };
  };
  const until = async (client: ReturnType<typeof createClient>, session: string) => {
    for (let from = 0; ; ) {
      const e = await client.events(session, from, true);
      if (!e.ok) throw new Error(e.error);
      if (!e.value.running && e.value.events.some((x) => x.kind === 'done' && x.n >= from)) return e.value;
      from = e.value.next;
    }
  };

  it('JA-02.6: listens on 127.0.0.1 and prints a code only it takes; JA-02.2: a new bridge, a new code', async () => {
    const { client, parsed } = await start();
    expect(parsed.base.startsWith('http://127.0.0.1:')).toBe(true);
    expect((await client.hello()).ok).toBe(true);
    const port = bridge!.port;
    await bridge!.close();
    bridge = await startBridge({ port, cwd: '/tmp', run: idle, random: () => 'n'.repeat(43), newId });
    expect(await client.hello()).toEqual({ ok: false, error: 'code_invalid' });
    expect(bridge.code).toBe(codeOf(`http://127.0.0.1:${port}`, 'n'.repeat(43)));
  });

  it('JA-03.4, JA-04.1, JA-04.2: conversations side by side; the next prompt continues the same session', async () => {
    const { client } = await start();
    const a = await client.fresh();
    const b = await client.fresh();
    if (!a.ok || !b.ok) throw new Error('no conversation');
    await client.prompt(a.value.session, 'First in A', []);
    await client.prompt(b.value.session, 'First in B', []);
    await until(client, a.value.session);
    await until(client, b.value.session);
    await client.prompt(a.value.session, 'Second in A', []);
    const done = await until(client, a.value.session);
    expect(done.sessions.map((s) => s.title).sort()).toEqual(['First in A', 'First in B']);
    const all = await client.events(a.value.session, 0, false);
    expect(all.ok && all.value.events.filter((e) => e.kind === 'text').map((e) => (e as { text: string }).text)).toEqual(['You said: First in A', 'You said: Second in A']);
  });

  it('JA-04.4: closing a conversation stops its turn', async () => {
    const { client } = await start();
    const a = await client.fresh();
    if (!a.ok) throw new Error('no conversation');
    await client.prompt(a.value.session, 'SLOW', []);
    await sleep(200);
    expect((await client.close(a.value.session)).ok).toBe(true);
    expect((await client.sessions()).ok && ((await client.sessions()) as { value: { sessions: unknown[] } }).value.sessions).toEqual([]);
  });
});
