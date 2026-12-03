// End to end, Balto in VS Code (UC-36): the built view (dist-vscode/media) in Chromium, wired to the
// real host over the same messages VS Code carries, against a stub GitLab that asks for no sign-in.
// What VS Code itself draws, the status bar and its notifications, is the recorder `shell`.
import { chromium, expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import type { Server } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHost, type Host } from '../src/vscode/host';
import { pageHtml } from '../src/vscode/page';
import type { FromView, ToView } from '../src/vscode/protocol';
import { GitLabModel } from '../test/gitlab_model';
import { fakeShell, workspaceFolder, type FakeShell } from '../test/vscode_harness';
import { startStub } from './gitlab-stub/server';
import { THEMES } from './vscode-themes';

const here = dirname(fileURLToPath(import.meta.url));
const media = join(here, '..', 'dist-vscode', 'media');
const PORT = 5201;
const BASE = `http://127.0.0.1:${PORT}`;
const VIEW = 'http://balto.view';
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const shot = (name: string) => join(here, 'screenshots', `vscode-${name}.png`);

let model: GitLabModel;
let server: Server;
let browser: Browser;
let context: BrowserContext;
let host: Host;
let shell: FakeShell;
let data: string;
const pages = new Set<Page>();
const requests: { method: string; url: string; headers: Record<string, string> }[] = [];

function team(m: GitLabModel) {
  const teo = m.user('teo', 'Teo Eter');
  const sam = m.user('sam', 'Sam Keller');
  const ben = m.user('ben', 'Ben Weber');
  const ana = m.user('ana', 'Ana Rossi');
  m.group('payments', [[teo, 50], [sam, 30], [ben, 30], [ana, 30]]);
  const api = m.project('payments/api', []);
  const web = m.project('payments/web', []);
  const a = m.mr(api, 131, sam, { title: 'Retry failed webhooks', createdAt: ago(300), description: 'PAY-123', sourceBranch: 'PAY-123-retry-webhooks' });
  m.requestReview(a, sam, teo, ago(230));
  const b = m.mr(web, 128, ben, { title: 'Add rate limit headers', createdAt: ago(120), sourceBranch: 'PAY-123-rate-limit' });
  m.requestReview(b, ben, teo, ago(30));
  m.mr(web, 140, teo, { title: 'Idempotency keys', createdAt: ago(20), sourceBranch: 'PAY-140-idempotency' });
  const c = m.mr(api, 141, teo, { title: 'Webhook signatures', createdAt: ago(200), sourceBranch: 'PAY-140-signatures' });
  m.requestReview(c, teo, ana, ago(60));
  m.signedInAs = teo.id;
}

// One member's sitting, from Setup on: each test starts where the one before it ended.
test.describe.configure({ mode: 'serial' });

/** A Balto page as VS Code would show it: the view in the side bar, or the full view in an editor tab. */
async function open(view: 'panel' | 'full', route = 'home', theme: keyof typeof THEMES = 'dark'): Promise<Page> {
  const page = await context.newPage();
  pages.add(page);
  page.on('close', () => pages.delete(page));
  await page.setViewportSize(view === 'panel' ? { width: 360, height: 780 } : { width: 1180, height: 820 });
  await page.exposeFunction('baltoToHost', async (message: FromView) => {
    const answer = await host.receive(message);
    if (answer && !page.isClosed()) await page.evaluate((m) => window.postMessage(m, '*'), answer).catch(() => undefined);
  });
  // What VS Code puts into every webview: its messaging, the theme's colours and the theme's class.
  await page.addInitScript(({ colours, bodyClass }) => {
    let state: unknown;
    (window as unknown as Record<string, unknown>).acquireVsCodeApi = () => ({ postMessage: (m: unknown) => void (window as unknown as { baltoToHost(m: unknown): void }).baltoToHost(m), getState: () => state, setState: (s: unknown) => void (state = s) });
    const themed = () => {
      for (const [name, value] of Object.entries(colours)) document.documentElement.style.setProperty(`--vscode-${name}`, value);
      document.body?.classList.add(bodyClass);
    };
    new MutationObserver((_, o) => (document.body ? (themed(), o.disconnect()) : undefined)).observe(document, { childList: true, subtree: true });
  }, THEMES[theme]);
  await page.route(`${VIEW}/**`, (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.startsWith('/media/')) return route.fulfill({ path: join(media, path.slice('/media/'.length)) });
    return route.fulfill({ contentType: 'text/html', body: pageHtml({ view, route: path.slice(1), source: VIEW, script: `${VIEW}/media/app.js`, styles: [`${VIEW}/media/balto.css`, `${VIEW}/media/vscode.css`], nonce: 'e2e' }) });
  });
  await page.goto(`${VIEW}/${route}`);
  return page;
}

/** A screen from Balto's own navigation: the tabs of the view, the list at the side of the full view. */
const nav = (page: Page, name: string) => page.getByRole('navigation', { name: 'Balto' }).getByRole('button', { name: new RegExp(`^${name}( unread)?$`) });

test.beforeAll(async () => {
  model = new GitLabModel(BASE);
  team(model);
  server = await startStub(model, PORT, { open: true });
  data = mkdtempSync(join(tmpdir(), 'balto-vscode-e2e-'));
  shell = fakeShell();
  shell.post = (message: ToView) => void pages.forEach((page) => void page.evaluate((m) => window.postMessage(m, '*'), message).catch(() => undefined));
  shell.openFull = async (route) => void shell.full.push(route);
  const folder = workspaceFolder(`${BASE}/payments/api.git`, 'PAY-123-retry-webhooks');
  host = createHost({
    shell,
    dir: data,
    fetch: (input, init) => {
      requests.push({ method: init?.method ?? 'GET', url: String(input), headers: Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v])) });
      return fetch(input, init);
    },
    setting: () => null,
    env: {},
    folders: () => [folder],
  });
  browser = await chromium.launch({ channel: 'chromium', headless: true });
  context = await browser.newContext();
  await host.start();
});

test.afterAll(async () => {
  host?.dispose();
  await browser?.close();
  server?.close();
  rmSync(data, { recursive: true, force: true });
});

test('UC-36: the view starts at "Your team": the address came from the git remote, GitLab named the member, nothing was typed', async () => {
  const page = await open('panel');
  await expect(page.getByText('Hello, Teo')).toBeVisible();
  await expect(page.getByText(`@teo on 127.0.0.1:${PORT}`)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your team' })).toBeVisible();
  await page.screenshot({ path: shot('setup') });
  await page.getByRole('button', { name: /Only my merge requests/ }).click();
  await expect(page.getByRole('list', { name: 'Your next decision' })).toContainText('!131');
  // Around the clock, so the test does not depend on the hour it runs at.
  const always = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, { from: '00:00', to: '23:59' }]));
  await host.receive({ kind: 'call', id: 9000, message: { type: 'hours', workingHours: always } });
  await expect(page.locator('.nextcard [data-row], [role="list"][aria-label="Then"] [data-row]')).toHaveCount(3);
  await expect(page.getByText('You are off until')).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveCount(0);
  // X2: VS Code's title bar carries the name and the actions: the view draws no bar of its own.
  await expect(page.locator('.sidepanel > .head')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Balto' }).getByRole('button')).toHaveText(['Home', 'Overview', 'Inbox', 'Days', 'More']);
  await page.screenshot({ path: shot('home-dark') });
  await page.close();
});

test('X0 and X3: the status bar counts what waits on the member and names the MR of the branch that is checked out', async () => {
  await host.redraw();
  await expect.poll(() => shell.statusNow?.text).toBe('2');
  expect(shell.statusNow?.tooltip).toMatch(/^Balto: 2 waiting/);
  expect(shell.branchNow?.text).toMatch(/^!131 You hold it · /);
  expect(shell.branchNow?.tooltip).toBe('Retry failed webhooks · payments/api');
  const page = await open('panel');
  // The same MR is offered in the view, as the tab beside the panel is in Chrome.
  await expect(page.getByText('Your branch is !131')).toBeVisible();
  await page.close();
});

test('rule 20: with no token kept, no request to GitLab carried a token, a cookie or a CSRF token, and Settings has no field for one', async () => {
  const page = await open('panel');
  await nav(page, 'More').click();
  await page.getByRole('main').getByRole('button', { name: /^Settings/ }).click();
  await expect(page.getByRole('heading', { name: 'Notifications in VS Code' })).toBeVisible();
  await expect(page.getByText('No sign-in needed')).toBeVisible();
  // UC-36 A5: a token is typed into VS Code's own box, never into the view.
  await expect(page.getByRole('button', { name: 'Use an access token…' })).toBeVisible();
  await expect(page.locator('input[name="token"], input[type="password"]')).toHaveCount(0);
  for (const absent of ['GitLab access token', 'Appearance', 'The Balto icon opens']) await expect(page.getByRole('heading', { name: absent })).toHaveCount(0);
  const words = (await page.locator('main').innerText()).toLowerCase();
  expect(words).not.toContain('chrome');
  expect(words).not.toContain('browser');
  await page.screenshot({ path: shot('settings-dark'), fullPage: true });
  expect(requests.length).toBeGreaterThan(5);
  for (const request of requests) expect(Object.keys(request.headers).filter((h) => /token|authorization|cookie|csrf/.test(h)), request.url).toEqual([]);
  await page.close();
});

test('UC-07 A1: a commitment made in the view is kept in this VS Code and shows on the row', async () => {
  const page = await open('panel');
  await page.getByRole('button', { name: 'Details of !131' }).click();
  await page.getByRole('button', { name: 'Commit to a time' }).click();
  await page.screenshot({ path: shot('sheet-dark') });
  await page.getByRole('dialog').getByRole('button').first().click();
  await expect(page.getByRole('status')).toHaveText('Kept in this VS Code');
  await expect(page.locator('.chip.committed')).toContainText('You: by');
  await page.close();
});

test('UC-06 A6: a link opens the MR in the browser through VS Code, and only a web address', async () => {
  const page = await open('panel');
  shell.opened.length = 0;
  await page.getByRole('link', { name: /!128 Add rate limit headers/ }).click();
  await expect.poll(() => shell.opened).toEqual([`${BASE}/payments/web/-/merge_requests/128`]);
  await page.getByRole('listitem').filter({ hasText: '!128' }).getByRole('button', { name: 'More for !128' }).click();
  await expect(page.getByRole('menu').getByRole('menuitem')).toContainText(['Overview', 'Changes', 'Pipeline']);
  await page.screenshot({ path: shot('more-dark') });
  await page.getByRole('menuitem', { name: 'Copy link' }).click();
  await expect.poll(() => shell.copied).toEqual([`${BASE}/payments/web/-/merge_requests/128`]);
  await page.close();
});

test('X4: a reminder is a VS Code notification; "Commit to a time" on it opens that sheet in the view', async () => {
  const page = await open('panel');
  const fresh = model.mr(model.projects.find((p) => p.path === 'payments/api')!, 150, model.users.find((u) => u.username === 'sam')!, { title: 'Rotate signing keys', createdAt: ago(5), sourceBranch: 'PAY-150-rotate' });
  model.requestReview(fresh, model.users.find((u) => u.username === 'sam')!, model.users.find((u) => u.username === 'teo')!, ago(1));
  await host.refresh();
  const toast = shell.toasts.find((t) => t.text.includes('!150'));
  expect(toast?.buttons).toEqual(['Review in GitLab', 'Commit to a time', 'Open']);
  shell.opened.length = 0;
  toast?.press('Commit to a time');
  await expect(page.getByRole('dialog')).toContainText('!150');
  expect(shell.opened).toEqual([]);
  await page.keyboard.press('Escape');
  await page.close();
});

test('UC-32 and UC-34 in VS Code\'s look: the Overview and Home, light theme', async () => {
  const page = await open('panel', 'home', 'light');
  await expect(page.getByRole('list', { name: 'Your next decision' })).toBeVisible();
  await page.screenshot({ path: shot('home-light') });
  await nav(page, 'Overview').click();
  await expect(page.getByRole('region', { name: 'PAY-140' })).toContainText('!140');
  await page.screenshot({ path: shot('overview-light') });
  await nav(page, 'Inbox').click();
  await expect(page.getByText('kept in this VS Code')).toBeVisible();
  await page.screenshot({ path: shot('inbox-light') });
  await page.close();
});

test('X5 and UC-29: the full view is an editor tab; an admin creates the team space with no page of GitLab in between', async () => {
  const page = await open('full', 'space');
  await page.getByRole('button', { name: 'Choose a GitLab group' }).click();
  await page.getByLabel('GitLab group').selectOption({ label: 'payments' });
  await page.getByLabel('payments/api').check();
  await page.getByLabel('payments/web').check();
  await page.getByLabel('Team name').fill('Payments');
  await page.getByRole('button', { name: 'Create the team space in GitLab' }).click();
  await expect(page.getByRole('heading', { name: 'Created in GitLab' })).toBeVisible();
  expect(model.projects.find((p) => p.path === 'payments/balto-team')?.topics).toEqual(['balto-team']);
  // Every write went straight to GitLab's REST interface, with nothing but the two content headers.
  const writes = requests.filter((r) => r.method !== 'GET');
  expect(writes.length).toBeGreaterThan(2);
  for (const write of writes) expect(Object.keys(write.headers).sort(), write.url).toEqual(['accept', 'content-type']);
  await nav(page, 'Home').click();
  await expect(page.getByRole('list', { name: 'Your next decision' })).toBeVisible();
  await page.screenshot({ path: shot('full-home-dark') });
  await nav(page, 'Settings').click();
  await expect(page.getByRole('heading', { name: 'Notifications in VS Code' })).toBeVisible();
  await page.screenshot({ path: shot('full-settings-dark'), fullPage: true });
  await page.close();
});

test('Forget everything: VS Code asks; after yes, Setup is back at "Your team" with the address found again', async () => {
  const page = await open('full', 'settings');
  shell.says = false;
  await page.getByRole('button', { name: 'Forget everything in this VS Code' }).click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  shell.says = true;
  await page.getByRole('button', { name: 'Forget everything in this VS Code' }).click();
  await expect(page.getByRole('heading', { name: 'Your team' })).toBeVisible();
  expect(readFileSync(join(data, 'settings.json'), 'utf8')).toContain(BASE);
  await page.close();
});
