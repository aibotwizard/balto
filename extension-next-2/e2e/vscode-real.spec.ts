// The built extension in a real VS Code (UC-36): it activates, finds GitLab from the workspace's
// git remote, and its status bar, view and notifications are VS Code's own. Not part of the
// verification loop, because it needs VS Code on the machine. To run it, name the program:
//   BALTO_VSCODE="/Applications/Visual Studio Code.app/Contents/MacOS/Code" bash scripts/test-e2e-next.sh vscode-real
// VS Code starts with an empty profile of its own, in a temporary folder; yours is not touched.
import { _electron as electron, expect, test } from '@playwright/test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '../src/claude/client';
import { parseCode, type BridgeEvent } from '../src/claude/protocol';
import { GitLabModel } from '../test/gitlab_model';
import { workspaceFolder } from '../test/vscode_harness';
import { startStub } from './gitlab-stub/server';

const here = dirname(fileURLToPath(import.meta.url));
const PORT = 5202;
const BASE = `http://127.0.0.1:${PORT}`;
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const shot = (name: string) => join(here, 'screenshots', `vscode-real-${name}.png`);

test('UC-36 in a real VS Code: the status bar, Setup without a sign-in, Home and the Overview', async () => {
  test.skip(!process.env.BALTO_VSCODE, 'Set BALTO_VSCODE to the VS Code program to run this.');
  test.setTimeout(180_000);
  const m = new GitLabModel(BASE);
  const teo = m.user('teo', 'Teo Eter');
  const sam = m.user('sam', 'Sam Keller');
  const ben = m.user('ben', 'Ben Weber');
  m.group('payments', [[teo, 50], [sam, 30], [ben, 30]]);
  const api = m.project('payments/api', []);
  const web = m.project('payments/web', []);
  const a = m.mr(api, 131, sam, { title: 'Retry failed webhooks', createdAt: ago(300), description: 'PAY-123', sourceBranch: 'PAY-123-retry-webhooks' });
  m.requestReview(a, sam, teo, ago(230));
  const b = m.mr(web, 128, ben, { title: 'Add rate limit headers', createdAt: ago(120), sourceBranch: 'PAY-123-rate-limit' });
  m.requestReview(b, ben, teo, ago(30));
  m.mr(web, 140, teo, { title: 'Idempotency keys', createdAt: ago(20), sourceBranch: 'PAY-140-idempotency' });
  m.signedInAs = teo.id;
  const server = await startStub(m, PORT, { open: true });
  const folder = workspaceFolder(`${BASE}/payments/api.git`, 'PAY-123-retry-webhooks');
  // Started from a terminal inside VS Code, the program would inherit that VS Code's own variables and run as plain Node.
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && !/^(ELECTRON_|VSCODE_)/.test(entry[0])));
  const app = await electron.launch({
    executablePath: process.env.BALTO_VSCODE as string,
    env,
    args: [folder, `--extensionDevelopmentPath=${join(here, '..', 'dist-vscode')}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'balto-code-'))}`, `--extensions-dir=${mkdtempSync(join(tmpdir(), 'balto-ext-'))}`, '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', '--disable-updates', '--new-window', '--disable-telemetry'],
  });
  try {
    const window = await app.firstWindow();
    // X0: the status bar item is there once the extension is active, before the view was ever opened.
    const status = window.locator('.statusbar-item').filter({ hasText: 'Balto' }).first();
    await expect(status).toBeVisible({ timeout: 90_000 });
    await status.click();
    const view = window.frameLocator('iframe.webview').last().frameLocator('iframe');
    // UC-36 steps 1 to 3: nothing was typed; only the team is asked.
    await expect(view.getByRole('heading', { name: 'Your team' })).toBeVisible({ timeout: 30_000 });
    await expect(view.getByText('Hello, Teo')).toBeVisible();
    await window.screenshot({ path: shot('setup') });
    await view.getByRole('button', { name: /Only my merge requests/ }).click();
    await expect(view.getByRole('list', { name: 'Your next decision' })).toContainText('!131', { timeout: 30_000 });
    // X3: the MR of the branch that is checked out is named in the status bar.
    await expect(window.locator('.statusbar-item').filter({ hasText: '!131' }).first()).toBeVisible({ timeout: 30_000 });
    await window.screenshot({ path: shot('home') });
    await view.getByRole('navigation', { name: 'Balto' }).getByRole('button', { name: /^Overview/ }).click();
    await expect(view.getByRole('heading', { name: 'Overview' })).toBeVisible();
    await window.screenshot({ path: shot('overview') });
    // X5: the full view opens as an editor tab from the view's title bar.
    await window.getByRole('button', { name: /Open the Full View/ }).first().click();
    await expect(window.getByRole('tab', { name: /Balto/ }).first()).toBeVisible({ timeout: 30_000 });
    await window.waitForTimeout(1500);
    await window.screenshot({ path: shot('full') });
    expect(m.log.filter((r) => r.method !== 'GET')).toEqual([]);
  } finally {
    await app.close().catch(() => undefined);
    server.close();
  }
});

// UC-37 in a real VS Code: the command starts the bridge and copies a code that works, the status
// bar says that Claude Code is shared, and a click on it stops the sharing. The system's clipboard
// is used and put back. With BALTO_REAL_CLAUDE=1 a prompt is also sent to the Claude Code of this
// machine, which costs what one short answer costs.
test('UC-37 in a real VS Code: "Connect Chrome to Claude Code" shares Claude Code, and the status bar item stops it', async () => {
  test.skip(!process.env.BALTO_VSCODE, 'Set BALTO_VSCODE to the VS Code program to run this.');
  test.setTimeout(240_000);
  const folder = workspaceFolder('http://127.0.0.1:1/payments/api.git');
  const data = mkdtempSync(join(tmpdir(), 'balto-code-'));
  // VS Code's own dialog instead of the system's, so the test can answer it.
  mkdirSync(join(data, 'User'), { recursive: true });
  writeFileSync(join(data, 'User', 'settings.json'), JSON.stringify({ 'window.dialogStyle': 'custom' }));
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && !/^(ELECTRON_|VSCODE_)/.test(entry[0])));
  const app = await electron.launch({
    executablePath: process.env.BALTO_VSCODE as string,
    env,
    args: [folder, `--extensionDevelopmentPath=${join(here, '..', 'dist-vscode')}`, `--user-data-dir=${data}`, `--extensions-dir=${mkdtempSync(join(tmpdir(), 'balto-ext-'))}`, '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', '--disable-updates', '--new-window', '--disable-telemetry'],
  });
  const program = app.process();
  let clipboardBefore: string | null = null;
  try {
    const window = await app.firstWindow();
    await expect(window.locator('.statusbar-item').filter({ hasText: 'Balto' }).first()).toBeVisible({ timeout: 90_000 });
    clipboardBefore = await app.evaluate(({ clipboard }) => clipboard.readText());
    // Nothing listens before the member asks for it.
    const shared = window.locator('.statusbar-item').filter({ hasText: 'Claude for Chrome' }).first();
    await expect(shared).toBeHidden();
    await window.keyboard.press('F1');
    await window.keyboard.type('Balto: Connect Chrome to Claude Code');
    await window.keyboard.press('Enter');
    await expect(shared).toBeVisible({ timeout: 30_000 });
    await window.screenshot({ path: shot('claude-shared') });
    const code = await app.evaluate(({ clipboard }) => clipboard.readText());
    const parsed = parseCode(code);
    expect(parsed, 'the clipboard holds a connection code').not.toBeNull();
    if (!parsed) return;
    const client = createClient({ base: parsed.base, secret: parsed.secret, fetch });
    const hello = await client.hello();
    expect(hello).toMatchObject({ ok: true, value: { bridge: 'balto-claude', version: 2, sessions: [] } });
    expect(await createClient({ base: parsed.base, secret: 'wrong', fetch }).hello()).toEqual({ ok: false, error: 'code_invalid' });

    if (process.env.BALTO_REAL_CLAUDE) {
      const added = await client.fresh();
      if (!added.ok) throw new Error(added.error);
      const session = added.value.session;
      expect((await client.prompt(session, 'Answer with exactly the two words: bridge works')).ok).toBe(true);
      const events: BridgeEvent[] = [];
      // Read as the side panel does, but not for ever: a Claude Code that does not end fails the test with what it wrote.
      const deadline = Date.now() + 120_000;
      for (let next = 0; !events.some((e) => e.kind === 'done') && Date.now() < deadline; ) {
        const answer = await client.events(session, next, true);
        if (!answer.ok) throw new Error(answer.error);
        events.push(...answer.value.events);
        next = answer.value.next;
      }
      if (!events.some((e) => e.kind === 'done')) await client.stop(session);
      expect(events.map((e) => (e.kind === 'text' ? `text: ${e.text}` : e.kind === 'done' ? `done: ${e.outcome} ${e.error ?? ''}` : e.kind)).slice(1), 'what Claude Code did').not.toEqual([]);
      expect(events[events.length - 1]).toEqual(expect.objectContaining({ kind: 'done', outcome: 'ok' }));
      expect(events.filter((e) => e.kind === 'text').map((e) => e.text).join('').toLowerCase()).toContain('bridge works');
    }

    // A6: a click on the status bar item asks, and then nothing listens any more.
    await shared.click();
    await window.getByRole('button', { name: 'Yes' }).click();
    await expect(shared).toBeHidden({ timeout: 30_000 });
    expect(await client.hello()).toEqual({ ok: false, error: 'unreachable' });
  } finally {
    // An app that no longer answers must not hold the run: it is given 45 seconds to close, then ended.
    const before = clipboardBefore;
    const tidy = (async () => {
      if (before !== null) await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), before).catch(() => undefined);
      await app.close().catch(() => undefined);
    })();
    await Promise.race([tidy, new Promise((resolve) => setTimeout(resolve, 45_000))]);
    if (program.exitCode === null && program.signalCode === null) program.kill('SIGKILL');
  }
});
