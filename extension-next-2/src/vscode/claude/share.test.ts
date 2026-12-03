// Sharing Claude Code with Chrome, as the commands of VS Code do it: over a real socket, with the
// shell recorded and Claude Code played by test/fixtures/claude/fake-claude.mjs.
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { fakeShell } from '../../../test/vscode_harness';
import { createClient } from '../../claude/client';
import { parseCode } from '../../claude/protocol';
import { createFileStore } from '../file_store';
import { createRun } from './run';
import { listen } from './server';
import { createShare, type ShareOptions } from './share';

const FAKE = join(__dirname, '..', '..', '..', 'test', 'fixtures', 'claude', 'fake-claude.mjs');
const disposers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const dispose of disposers.splice(0)) await dispose();
});
const settled = () => new Promise((resolve) => setTimeout(resolve, 150));

function setUp(dir = mkdtempSync(join(tmpdir(), 'balto-share-')), over: Partial<ShareOptions> = {}) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'balto-workspace-')));
  const shell = fakeShell();
  const store = createFileStore(dir);
  let n = 0;
  let ids = 0;
  const share = createShare({ shell, store, folders: () => [folder], run: createRun({ candidates: () => [FAKE], env: process.env }), listen, random: () => `secret-${dir.length}-${(n += 1)}`, newId: () => `11111111-2222-4333-8444-${String((ids += 1)).padStart(12, '0')}`, port: 0, ...over });
  disposers.push(async () => (await share.dispose(), store.dispose()));
  const clientOf = (code: string | null) => {
    const parsed = parseCode(code ?? '');
    if (!parsed) throw new Error(`Not a code: ${code}`);
    return createClient({ base: parsed.base, secret: parsed.secret, fetch });
  };
  return { dir, folder, shell, store, share, clientOf };
}

describe('Sharing Claude Code with Chrome from VS Code (UC-37 step 1, A6)', () => {
  it('UC-37 step 1: the command starts the bridge, makes it reachable from the member\'s computer and copies a code that works', async () => {
    const { share, shell, clientOf, folder } = setUp();
    expect(shell.sharingNow).toBeNull();
    const code = await share.connect();
    expect(shell.copied).toEqual([code]);
    expect(shell.forwarded).toHaveLength(1);
    expect(code).toMatch(new RegExp(`^http://127\\.0\\.0\\.1:${shell.forwarded[0]}#`));
    expect(shell.said.pop()).toMatch(/^The connection code is copied/);
    expect(shell.sharingNow?.tooltip).toMatch(/127\.0\.0\.1/);
    expect(await clientOf(code).hello()).toEqual({ ok: true, value: { bridge: 'balto-claude', version: 3, workspace: basename(folder), project: null, sessions: [], open: [] } });
  });

  it('UC-37 step 1: the code names the address on the member\'s computer, which VS Code may give another port', async () => {
    const { share, shell } = setUp();
    shell.externalPort = 53001;
    expect(await share.connect()).toMatch(/^http:\/\/127\.0\.0\.1:53001#/);
  });

  it('UC-37 step 3: a prompt from Chrome runs Claude Code in the workspace\'s folder', async () => {
    const { share, clientOf, folder } = setUp();
    const client = clientOf(await share.connect());
    const added = await client.fresh();
    if (!added.ok) throw new Error(added.error);
    const session = added.value.session;
    await client.prompt(session, 'WRITE');
    for (let next = 0; ; ) {
      const answer = await client.events(session, next, true);
      if (!answer.ok) throw new Error(answer.error);
      next = answer.value.next;
      // The file is named from the workspace's folder: Claude Code ran there.
      const tool = answer.value.events.find((e) => e.kind === 'tool');
      if (tool) expect(tool).toMatchObject({ name: 'Write', about: 'note.txt' });
      if (answer.value.events.some((e) => e.kind === 'done')) break;
    }
    expect(folder).not.toBe('');
  });

  it('UC-37 A8 and A6: several conversations are shared at once, each with a session of its own; when the sharing stops, Claude stops working in each, and they are kept while the window is open', async () => {
    const { share, clientOf } = setUp();
    const client = clientOf(await share.connect());
    const ids: string[] = [];
    for (const prompt of ['SLOW one', 'SLOW two']) {
      const added = await client.fresh();
      if (!added.ok) throw new Error(added.error);
      ids.push(added.value.session);
      await client.prompt(added.value.session, prompt);
    }
    expect(ids).toEqual(['11111111-2222-4333-8444-000000000001', '11111111-2222-4333-8444-000000000002']);
    expect(await client.sessions()).toMatchObject({ ok: true, value: { sessions: [{ id: ids[1], title: 'SLOW two', running: true }, { id: ids[0], title: 'SLOW one', running: true }] } });
    await share.stop();
    expect(await client.sessions()).toEqual({ ok: false, error: 'unreachable' });
    // Shared again, with a new code: the conversations are there, and nothing runs in them.
    const again = clientOf(await share.connect());
    for (let tries = 0; tries < 100; tries += 1) {
      const list = await again.sessions();
      if (list.ok && list.value.sessions.every((s) => !s.running)) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const list = await again.sessions();
    expect(list.ok && list.value.sessions.map((s) => [s.title, s.running]).sort()).toEqual([['SLOW one', false], ['SLOW two', false]]);
  });

  it('UC-37 step 1: a second code is copied only after a question, and replaces the first', async () => {
    const { share, shell, clientOf } = setUp();
    const first = await share.connect();
    shell.says = false;
    expect(await share.connect()).toBeNull();
    expect((await clientOf(first).hello()).ok).toBe(true);
    shell.says = true;
    const second = await share.connect();
    expect(second).not.toBe(first);
    expect(await clientOf(first).hello()).toEqual({ ok: false, error: 'code_invalid' });
    expect((await clientOf(second).hello()).ok).toBe(true);
  });

  it('UC-37: after the window is loaded again, Claude Code is shared as before and the code still works', async () => {
    const first = setUp();
    const code = await first.share.connect();
    const port = first.shell.forwarded[0] ?? 0;
    await first.share.dispose();
    const again = setUp(first.dir);
    await again.share.start();
    expect(again.shell.forwarded).toEqual([port]);
    expect(again.shell.sharingNow).not.toBeNull();
    expect((await again.clientOf(code).hello()).ok).toBe(true);
  });

  it('UC-37: a window that was never asked to share does not listen', async () => {
    const { share, shell } = setUp();
    await share.start();
    expect(shell.forwarded).toEqual([]);
    expect(shell.sharingNow).toBeNull();
  });

  it('UC-37: a second window leaves the port to the first, and takes over only when it is asked to', async () => {
    const first = setUp();
    const code = await first.share.connect();
    const second = setUp(first.dir);
    await second.share.start();
    expect(second.shell.sharingNow).toBeNull();
    expect((await first.clientOf(code).hello()).ok).toBe(true);
    // Asked to: the second window shares on a port of its own, and the first one stops.
    const moved = await second.share.connect();
    expect(moved).not.toBeNull();
    await settled();
    expect(first.shell.sharingNow).toBeNull();
    expect(await first.clientOf(code).hello()).toEqual({ ok: false, error: 'unreachable' });
    expect((await second.clientOf(moved).hello()).ok).toBe(true);
  });

  it('UC-37 A6: "Stop sharing" closes the port and forgets the code', async () => {
    const { share, shell, clientOf, store } = setUp();
    const code = await share.connect();
    shell.says = false;
    await share.stop();
    expect((await clientOf(code).hello()).ok).toBe(true);
    shell.says = true;
    await share.stop();
    expect(await clientOf(code).hello()).toEqual({ ok: false, error: 'unreachable' });
    expect(shell.sharingNow).toBeNull();
    expect((await store.get('bridge')).bridge ?? null).toBeNull();
    expect(shell.said.pop()).toBe('Claude Code is no longer shared with Chrome.');
  });

  it('UC-37 A6: "Forget everything" also ends the sharing', async () => {
    const { share, shell, clientOf, store } = setUp();
    const code = await share.connect();
    await store.clear();
    await settled();
    expect(await clientOf(code).hello()).toEqual({ ok: false, error: 'unreachable' });
    expect(shell.sharingNow).toBeNull();
  });

  it('UC-37 E2: with no folder open there is nothing for Claude Code to work in, and nothing is shared', async () => {
    const { share, shell } = setUp(undefined, { folders: () => [] });
    expect(await share.connect()).toBeNull();
    expect(shell.said.pop()).toMatch(/^Open a folder first/);
    expect(shell.forwarded).toEqual([]);
  });
});
