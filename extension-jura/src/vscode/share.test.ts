import { createServer } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { startBridge } from '../bridge/bridge';
import type { Run } from '../bridge/run';
import { parseCode } from '../shared/protocol';
import { claudeCandidates, createShare, type Share, type Shell } from './share';

/** A run that does nothing until stopped. */
const idle: Run = () => {
  let end: (v: { code: number | null; error: string | null }) => void = () => undefined;
  return { done: new Promise((r) => (end = r)), stop: () => end({ code: 130, error: null }) };
};
let n = 0;
const start = (port: number) => startBridge({ port, cwd: mkdtempSync(join(tmpdir(), 'jura-vscode-')), run: idle, random: () => `secret-${(n += 1)}-${'x'.repeat(40)}`, newId: () => `00000000-0000-4000-8000-${String((n += 1)).padStart(12, '0')}` });

function shellOf(o: { forwardTo?: (port: number) => string; yes?: boolean } = {}) {
  const said: string[] = [];
  const copied: string[] = [];
  const items: ({ text: string; tooltip: string } | null)[] = [];
  const asked: string[] = [];
  const shell: Shell = {
    forward: async (port) => (o.forwardTo ? o.forwardTo(port) : `http://127.0.0.1:${port}/`),
    copy: async (text) => void copied.push(text),
    say: (text) => void said.push(text),
    running: (item) => void items.push(item),
    confirm: async (question) => (asked.push(question), o.yes ?? true),
  };
  return { shell, said, copied, items, asked };
}

/** Asks the bridge behind a code who it is, as Jura in Chrome does first (JA-02.4). */
async function hello(code: string): Promise<number> {
  const parsed = parseCode(code)!;
  const port = new URL(parsed.base).port;
  const res = await fetch(`http://127.0.0.1:${port}/v1/hello`, { headers: { authorization: `Bearer ${parsed.secret}` } }).catch(() => null);
  return res?.status ?? 0;
}

const open: Share[] = [];
const shareOf = (shell: Shell, port = 0) => {
  const share = createShare({ shell, start, port });
  open.push(share);
  return share;
};
afterEach(async () => {
  await Promise.all(open.splice(0).map((s) => s.dispose()));
});

describe('the bridge started from VS Code (JA-15)', () => {
  it('JA-15.1: nothing listens until you start it; then a code on this computer is copied, and it opens the bridge', async () => {
    const t = shellOf();
    const share = shareOf(t.shell);
    expect(share.running()).toBe(false);
    expect(t.items).toEqual([]);
    const code = await share.start();
    expect(code).toMatch(/^http:\/\/127\.0\.0\.1:\d+#secret-/);
    expect(t.copied).toEqual([code]);
    expect(t.said.at(-1)).toMatch(/copied/);
    expect(t.items.at(-1)).toMatchObject({ text: 'Jura' });
    expect(await hello(code!)).toBe(200);
  });

  it('JA-15.1: in a dev container the code carries the address VS Code forwards the port to', async () => {
    const t = shellOf({ forwardTo: () => 'http://localhost:61234/' });
    const code = await shareOf(t.shell).start();
    expect(code).toMatch(/^http:\/\/localhost:61234#secret-[^#]+$/);
    expect(parseCode(code!)).not.toBeNull();
  });

  it('JA-15.2: starting again, or Copy, copies the same code; Copy before a start copies nothing', async () => {
    const t = shellOf();
    const share = shareOf(t.shell);
    expect(await share.copy()).toBeNull();
    expect(t.said.at(-1)).toMatch(/not running/);
    const [a, b] = await Promise.all([share.start(), share.start()]);
    expect(a).toBe(b);
    expect(await share.start()).toBe(a);
    expect(await share.copy()).toBe(a);
    expect(new Set(t.copied)).toEqual(new Set([a]));
  });

  it('JA-15.2: a port that is taken gives way to another free one', async () => {
    const taken = createServer();
    await new Promise<void>((r) => taken.listen(0, '127.0.0.1', r));
    const port = (taken.address() as { port: number }).port;
    try {
      const code = await shareOf(shellOf().shell, port).start();
      expect(new URL(parseCode(code!)!.base).port).not.toBe(String(port));
      expect(await hello(code!)).toBe(200);
    } finally {
      taken.close();
    }
  });

  it('JA-15.3: stopping asks first; then the port closes, the status bar item goes and the code is good no more', async () => {
    const no = shellOf({ yes: false });
    const kept = shareOf(no.shell);
    const code = (await kept.start())!;
    expect(await kept.stop()).toBe(false);
    expect(no.asked).toHaveLength(1);
    expect(await hello(code)).toBe(200);

    const t = shellOf();
    const share = shareOf(t.shell);
    const other = (await share.start())!;
    expect(await share.stop()).toBe(true);
    expect(t.items.at(-1)).toBeNull();
    expect(await hello(other)).toBe(0);
    expect(await share.copy()).toBeNull();
    expect(await share.stop()).toBe(false);
  });

  it('JA-15.3: when the window closes, the bridge stops without asking', async () => {
    const t = shellOf();
    const share = shareOf(t.shell);
    const code = (await share.start())!;
    await share.dispose();
    expect(t.asked).toEqual([]);
    expect(await hello(code)).toBe(0);
  });

  it('JA-15.4: a port forwarded off this computer is not copied, and the bridge does not stay up', async () => {
    let port = 0;
    const t = shellOf({ forwardTo: (p) => ((port = p), `https://${p}.codespace.example/`) });
    const share = shareOf(t.shell);
    expect(await share.start()).toBeNull();
    expect(t.copied).toEqual([]);
    expect(t.said.at(-1)).toMatch(/not on this computer/);
    expect(share.running()).toBe(false);
    expect(await hello(`http://127.0.0.1:${port}#${'x'.repeat(20)}`)).toBe(0);
  });

  it('JA-15.5: Claude Code is looked for where you set it, on the path, where its installer puts it, then in VS Code\'s Claude Code', () => {
    expect(claudeCandidates({ setting: '/opt/claude', home: '/home/me', bundled: '/ext/claude-code' })).toEqual(['/opt/claude', 'claude', '/home/me/.local/bin/claude', '/home/me/.claude/local/claude', '/ext/claude-code/resources/native-binary/claude']);
    expect(claudeCandidates({ setting: null, home: '/home/me', bundled: null })).toEqual(['claude', '/home/me/.local/bin/claude', '/home/me/.claude/local/claude']);
  });
});
