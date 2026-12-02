// The built extension in a real VS Code (UC-36): it activates, finds GitLab from the workspace's
// git remote, and its status bar, view and notifications are VS Code's own. Not part of the
// verification loop, because it needs VS Code on the machine. To run it, name the program:
//   BALTO_VSCODE="/Applications/Visual Studio Code.app/Contents/MacOS/Code" bash scripts/test-e2e-next.sh vscode-real
// VS Code starts with an empty profile of its own, in a temporary folder; yours is not touched.
import { _electron as electron, expect, test } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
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
