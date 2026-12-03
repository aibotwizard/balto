// Chrome's side and VS Code's side together, over a real socket on the loopback address, with
// Claude Code played by test/fixtures/claude/fake-claude.mjs.
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createBridge } from '../vscode/claude/bridge';
import { createSessions } from '../vscode/claude/conversation';
import { createRun } from '../vscode/claude/run';
import { listen } from '../vscode/claude/server';
import { createClient } from './client';
import type { BridgeEvent } from './protocol';

const FAKE = join(__dirname, '..', '..', 'test', 'fixtures', 'claude', 'fake-claude.mjs');
const SECRET = 'the-secret';
const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

async function setUp() {
  // The folder by its real name, as Claude Code names its files (on a Mac the temporary folder is a link).
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'balto-client-')));
  const sessions = createSessions({ run: createRun({ candidates: () => [FAKE], env: process.env }), cwd: () => cwd, newId: () => crypto.randomUUID() });
  const server = await listen({ port: 0, handle: createBridge({ sessions, allowed: async (secret) => secret === SECRET, workspace: () => 'app', openInClaude: async () => true, waitMs: 2000 }) });
  closers.push(async () => (sessions.stopAll(), server.close()));
  const base = `http://127.0.0.1:${server.port}`;
  const client = createClient({ base, secret: SECRET, fetch });
  /** "New conversation": its id. */
  const fresh = async (): Promise<string> => {
    const answer = await client.fresh();
    if (!answer.ok) throw new Error(answer.error);
    return answer.value.session;
  };
  /** Reads one conversation until its turn has ended, as the side panel does. */
  const turn = async (session: string, from: number): Promise<BridgeEvent[]> => {
    const all: BridgeEvent[] = [];
    for (let next = from; ; ) {
      const answer = await client.events(session, next, true);
      if (!answer.ok) throw new Error(answer.error);
      all.push(...answer.value.events);
      next = answer.value.next;
      if (all.some((e) => e.kind === 'done')) return all;
    }
  };
  /** Reads until Claude has begun to answer: from then on there is something to stop and to open. */
  const begun = async (session: string): Promise<void> => {
    for (let events = await client.events(session, 1, true); events.ok && events.value.events.length === 0; ) events = await client.events(session, 1, true);
  };
  /** The list, as [title, working]. */
  const listed = async (): Promise<[string, boolean][]> => {
    const answer = await client.sessions();
    if (!answer.ok) throw new Error(answer.error);
    return answer.value.sessions.map((s) => [s.title, s.running]);
  };
  return { base, client, fresh, turn, begun, listed, server };
}

/** Something that answers at an address with one fixed answer to every request. */
async function answering(body: unknown): Promise<string> {
  const other = await listen({ port: 0, handle: async () => ({ status: 200, body }) });
  closers.push(other.close);
  return `http://127.0.0.1:${other.port}`;
}

describe('Balto in Chrome asks Claude Code in VS Code (UC-37)', () => {
  it('UC-37 steps 2 to 4: connect, send a prompt, read the answer as it is written, and go on', async () => {
    const { client, fresh, turn } = await setUp();
    expect(await client.hello()).toEqual({ ok: true, value: { bridge: 'balto-claude', version: 3, workspace: 'app', project: null, sessions: [], open: [] } });
    const session = await fresh();
    expect(await client.prompt(session, 'Hello')).toMatchObject({ ok: true, value: { next: 1, sessions: [{ id: session, title: 'Hello', running: true, next: 1 }] } });
    const events = await turn(session, 0);
    expect(events[0]).toEqual({ n: 0, kind: 'prompt', text: 'Hello' });
    expect(events.filter((e) => e.kind === 'text').map((e) => e.text).join('')).toBe('You said: Hello');
    expect(events[events.length - 1]).toMatchObject({ kind: 'done', outcome: 'ok' });
    const next = (events[events.length - 1]?.n ?? 0) + 1;
    expect(await client.prompt(session, 'WRITE a note')).toMatchObject({ ok: true, value: { next: next + 1 } });
    expect((await turn(session, next)).filter((e) => e.kind !== 'text')).toMatchObject([{ kind: 'prompt' }, { kind: 'tool', name: 'Write', about: 'note.txt' }, { kind: 'denied', name: 'Write', about: 'note.txt' }, { kind: 'done', outcome: 'ok' }]);
    // The whole answer is the bridge's: the conversation, with what it says of itself.
    expect((await client.hello()).ok && (await client.sessions())).toMatchObject({ ok: true, value: { sessions: [{ id: session, title: 'Hello', running: false }] } });
  });

  it('UC-37 A2, A4 and A5: stop, a new conversation, and "Open in VS Code"', async () => {
    const { client, fresh, turn, begun } = await setUp();
    const session = await fresh();
    await client.prompt(session, 'SLOW');
    expect(await client.prompt(session, 'Another')).toEqual({ ok: false, error: 'busy' });
    await begun(session);
    expect(await client.stop(session)).toEqual({ ok: true, value: null });
    expect((await turn(session, 0)).pop()).toMatchObject({ kind: 'done', outcome: 'stopped' });
    expect(await client.open(session)).toEqual({ ok: true, value: null });
    // A new conversation is another one: it starts with no events, and the first is kept.
    const added = await client.fresh();
    expect(added).toMatchObject({ ok: true, value: { sessions: [{ title: '' }, { id: session, title: 'SLOW' }] } });
    const second = added.ok ? added.value.session : '';
    expect(second).not.toBe(session);
    expect(await client.events(second, 0, false)).toMatchObject({ ok: true, value: { events: [], next: 0, running: false } });
    expect(await client.events(session, 0, false)).toMatchObject({ ok: true, value: { events: [{ kind: 'prompt', text: 'SLOW' }, { kind: 'text' }, { kind: 'done' }] } });
    // Nothing was asked in it yet: there is nothing to open in VS Code.
    expect(await client.open(second)).toEqual({ ok: false, error: 'no_conversation' });
  });

  it('UC-37 A8: Claude works in one conversation while another is asked and read, and the list says where it is working', async () => {
    const { client, fresh, turn, begun, listed } = await setUp();
    const slow = await fresh();
    const quick = await fresh();
    await client.prompt(slow, 'SLOW work on the build');
    await begun(slow);
    // Two Claude Code processes at the same time, each in its own session.
    expect((await client.prompt(quick, 'Hello\nand more')).ok).toBe(true);
    const events = await turn(quick, 0);
    expect(events.filter((e) => e.kind === 'text').map((e) => e.text).join('')).toBe('You said: Hello\nand more');
    expect(await listed()).toEqual([['SLOW work on the build', true], ['Hello', false]]);
    // Whoever reads one conversation gets the list with it.
    expect(await client.events(quick, 0, false)).toMatchObject({ ok: true, value: { running: false, sessions: [{ id: slow, running: true }, { id: quick, running: false }] } });
    expect(await client.events(slow, 0, false)).toMatchObject({ ok: true, value: { running: true, events: [{ kind: 'prompt', text: 'SLOW work on the build' }, { kind: 'text', text: 'Working' }] } });
    // A reader that waits on the quiet one is answered when the other ends its turn.
    const waiting = client.events(quick, events.length, true);
    await client.stop(slow);
    expect(await waiting).toMatchObject({ ok: true, value: { events: [], sessions: [{ id: slow, running: false }, { id: quick, running: false }] } });
    expect((await turn(slow, 0)).pop()).toMatchObject({ kind: 'done', outcome: 'stopped' });
    // A conversation of another id is none.
    expect(await client.events('11111111-2222-4333-8444-555555555555', 0, true)).toEqual({ ok: false, error: 'no_conversation' });
    expect(await client.prompt('11111111-2222-4333-8444-555555555555', 'Hello')).toEqual({ ok: false, error: 'no_conversation' });
    expect(await client.stop('a b&from=9')).toEqual({ ok: false, error: 'no_conversation' });
    expect(await client.events('a b&from=9', 0, false)).toEqual({ ok: false, error: 'no_conversation' });
  });

  it('UC-37 A9: a conversation is closed, also while Claude is working in it, and the others stay', async () => {
    const { client, fresh, begun, listed } = await setUp();
    const slow = await fresh();
    const other = await fresh();
    await client.prompt(other, 'Hello');
    await client.prompt(slow, 'SLOW');
    await begun(slow);
    expect(await client.close(slow)).toMatchObject({ ok: true, value: { sessions: [{ id: other, title: 'Hello' }] } });
    expect(await client.events(slow, 0, true)).toEqual({ ok: false, error: 'no_conversation' });
    expect(await client.close(slow)).toEqual({ ok: false, error: 'no_conversation' });
    expect((await listed()).map(([title]) => title)).toEqual(['Hello']);
  });

  it('UC-37 E6: the ninth conversation is refused', async () => {
    const { client, fresh } = await setUp();
    for (let i = 0; i < 8; i += 1) await fresh();
    expect(await client.fresh()).toEqual({ ok: false, error: 'too_many' });
    const list = await client.sessions();
    expect(list.ok && list.value.sessions).toHaveLength(8);
  });

  it('UC-37 E7: a Balto in VS Code that keeps one conversation only is told apart, and so is what is no bridge at all', async () => {
    // What Balto in VS Code answered before it kept several conversations.
    const old = await answering({ bridge: 'balto-claude', version: 1, workspace: 'app', running: false, next: 0 });
    expect(await createClient({ base: old, secret: SECRET, fetch }).hello()).toEqual({ ok: false, error: 'bridge_old' });
    // UC-37 A11: a bridge of version 2 keeps several conversations and is connected to; it lists no session open elsewhere and names no project.
    const two = await answering({ bridge: 'balto-claude', version: 2, workspace: 'app', sessions: [] });
    expect(await createClient({ base: two, secret: SECRET, fetch }).hello()).toEqual({ ok: true, value: { bridge: 'balto-claude', version: 2, workspace: 'app', project: null, sessions: [], open: [] } });
    // An open session that is not one is left out; the rest are taken.
    const mixed = await answering({ bridge: 'balto-claude', version: 3, workspace: 'app', project: { name: 'app', branch: 7 }, sessions: [], open: [{ id: 'x' }, { id: 'o', title: 'T', running: false, lastAt: '', where: 'elsewhere', project: { name: '' } }] });
    expect(await createClient({ base: mixed, secret: SECRET, fetch }).hello()).toMatchObject({ ok: true, value: { project: { name: 'app', branch: null }, open: [{ id: 'o', title: 'T', where: 'other', project: null }] } });
    // A bridge that says it is new and lists nothing that is a conversation is not believed.
    for (const sessions of [undefined, 'none', [{ id: 7 }], [{ id: 'a', title: 'A', running: 'yes', next: 0, startedAt: '', lastAt: '' }]]) {
      const odd = await answering({ bridge: 'balto-claude', version: 2, workspace: 'app', sessions });
      expect(await createClient({ base: odd, secret: SECRET, fetch }).hello(), JSON.stringify(sessions)).toEqual({ ok: false, error: 'not_bridge' });
      expect(await createClient({ base: odd, secret: SECRET, fetch }).sessions(), JSON.stringify(sessions)).toEqual({ ok: false, error: 'not_bridge' });
    }
    const noId = await answering({ ok: true, sessions: [] });
    expect(await createClient({ base: noId, secret: SECRET, fetch }).fresh()).toEqual({ ok: false, error: 'not_bridge' });
  });

  it('UC-37 E3: a wrong code is refused', async () => {
    const { base } = await setUp();
    expect(await createClient({ base, secret: 'wrong', fetch }).hello()).toEqual({ ok: false, error: 'code_invalid' });
  });

  it('UC-37 E1: VS Code does not answer, or something else answers there', async () => {
    const { base, server } = await setUp();
    await server.close();
    expect(await createClient({ base, secret: SECRET, fetch }).hello()).toEqual({ ok: false, error: 'unreachable' });
    expect(await createClient({ base: await answering({ hello: 'world' }), secret: SECRET, fetch }).hello()).toEqual({ ok: false, error: 'not_bridge' });
  });

  it('UC-37 E4: the bridge listens on this computer only, answers no question about other origins, and takes no endless body', async () => {
    const { base } = await setUp();
    const page = await fetch(`${base}/v1/hello`, { headers: { Authorization: `Bearer ${SECRET}`, Origin: 'https://evil.example' } });
    expect(page.status).toBe(403);
    expect(page.headers.get('access-control-allow-origin')).toBeNull();
    const preflight = await fetch(`${base}/v1/prompt`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' } });
    expect(preflight.status).toBe(403);
    expect(preflight.headers.get('access-control-allow-origin')).toBeNull();
    const big = await fetch(`${base}/v1/prompt`, { method: 'POST', headers: { Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'x'.repeat(2_000_000) }) }).then((r) => r.status, () => 'closed');
    expect([413, 'closed']).toContain(big);
  });

  it('UC-37: when the port is taken, another one is used, and the caller is told which', async () => {
    const { server } = await setUp();
    const second = await listen({ port: server.port, handle: async () => ({ status: 200, body: {} }) });
    closers.push(second.close);
    expect(second.port).not.toBe(server.port);
    expect(second.port).toBeGreaterThan(0);
  });
});
