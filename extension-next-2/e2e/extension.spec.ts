// End to end: the built extension in Chromium against the stub GitLab. Setup, the popup, the side
// panel with a commitment, the pill on the MR page with a write to GitLab, and the team space.
import { chromium, expect, test, type BrowserContext, type Page, type Worker } from '@playwright/test';
import type { Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GitLabModel } from '../test/gitlab_model';
import { startStub } from './gitlab-stub/server';

const here = dirname(fileURLToPath(import.meta.url));
const PORT = 5200;
const BASE = `http://127.0.0.1:${PORT}`;
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

let model: GitLabModel;
let server: Server;
let context: BrowserContext;
let worker: Worker;
let extensionId: string;
let profile: string;

function team(m: GitLabModel) {
  const teo = m.user('teo', 'Teo Eter');
  const sam = m.user('sam', 'Sam Keller');
  const ben = m.user('ben', 'Ben Weber');
  const ana = m.user('ana', 'Ana Rossi');
  m.group('payments', [[teo, 50], [sam, 30], [ben, 30], [ana, 30]]);
  const api = m.project('payments/api', []);
  const web = m.project('payments/web', []);
  const a = m.mr(api, 131, sam, { title: 'Retry failed webhooks', createdAt: ago(120), description: 'PAY-123' });
  m.requestReview(a, sam, teo, ago(90));
  const b = m.mr(web, 128, ben, { title: 'Add rate limit headers', createdAt: ago(120) });
  m.requestReview(b, ben, teo, ago(30));
  m.mr(web, 140, teo, { title: 'Idempotency keys', createdAt: ago(20) });
  m.signedInAs = teo.id;
  return { teo, sam, ben, ana };
}

test.beforeAll(async () => {
  model = new GitLabModel(BASE);
  team(model);
  server = await startStub(model, PORT);
  profile = mkdtempSync(join(tmpdir(), 'balto-next-'));
  const dist = join(here, '..', 'dist-e2e');
  context = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
  worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  extensionId = new URL(worker.url()).host;
});

test.afterAll(async () => {
  await context?.close();
  server?.close();
  rmSync(profile, { recursive: true, force: true });
});

const popup = async (): Promise<Page> => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/ui/popup/popup.html`);
  return page;
};
const send = (page: Page, message: unknown) => page.evaluate((m) => chrome.runtime.sendMessage(m), message);
const badge = () => worker.evaluate(() => chrome.action.getBadgeText({}));

test('UC-28 and UC-30: set up alone, then the popup shows what waits on me', async () => {
  const gitlab = await context.newPage();
  await gitlab.goto(`${BASE}/payments/api/-/merge_requests/131`);
  const page = await popup();
  // Chrome's question is answered by the test build's manifest; the address is passed on as the popup does after it.
  await send(page, { type: 'setup:use', base: BASE });
  await page.reload();
  await expect(page.getByText('Hello, Teo')).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Your team' })).toBeVisible();
  // Around the clock, so the test does not depend on the hour it runs at.
  const always = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, { from: '00:00', to: '23:59' }]));
  await page.getByRole('button', { name: /Only my merge requests/ }).click();
  await expect(page.getByRole('heading', { name: 'Waiting on me' })).toBeVisible();
  await send(page, { type: 'hours', workingHours: always });
  await page.reload();
  const rows = page.locator('.card').first().getByRole('listitem');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('!131');
  await expect(rows.first()).toContainText('Sam · payments/api · PAY-123');
  await expect(page.getByRole('heading', { name: 'My MRs' })).toBeVisible();
  await expect(page.getByText('Idempotency keys')).toBeVisible();
  await expect.poll(badge).toBe('2');
  await page.screenshot({ path: join(here, 'screenshots', 'popup.png') });
  await page.close();
  await gitlab.close();
});

const sidePanel = async (hash = ''): Promise<Page> => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 380, height: 760 });
  await page.goto(`chrome-extension://${extensionId}/ui/app.html${hash}`);
  return page;
};

test('UC-07 A1: in the side panel, the details open under the row and a commitment to a time shows on it', async () => {
  const page = await sidePanel();
  await page.getByRole('button', { name: 'Details of !131' }).click();
  await expect(page.getByText('You hold it')).toBeVisible();
  await page.getByRole('button', { name: 'Commit to a time' }).click();
  await page.getByRole('dialog').getByRole('button').first().click();
  await expect(page.getByRole('status')).toHaveText('Kept in this browser');
  await expect(page.locator('.chip.committed')).toContainText('You: by');
  // The details stay open under the row: there is no card screen and no "Back".
  await expect(page.getByRole('group', { name: 'Details of !131' })).toBeVisible();
  await page.screenshot({ path: join(here, 'screenshots', 'side-panel-details.png') });
  await page.close();
});

test('UC-06 A6: from the side panel one click opens the MR in GitLab, and one click its changes', async () => {
  const page = await sidePanel();
  const row = page.getByRole('listitem').filter({ hasText: '!128' });
  const [overview] = await Promise.all([context.waitForEvent('page'), row.getByRole('link', { name: /!128 Add rate limit headers/ }).click()]);
  expect(overview.url()).toBe(`${BASE}/payments/web/-/merge_requests/128`);
  // One tab per MR: "Review" moves that tab to the changes instead of opening another.
  const before = context.pages().length;
  await row.getByRole('link', { name: 'Review' }).click();
  await expect.poll(() => overview.url()).toBe(`${BASE}/payments/web/-/merge_requests/128/diffs`);
  expect(context.pages().length).toBe(before);
  // "More" lists the shortcuts.
  await row.getByRole('button', { name: 'More for !128' }).click();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem')).toContainText(['Overview', 'Changes', 'Pipeline', 'payments/web: all MRs', 'Copy link', 'Copy reference']);
  await page.screenshot({ path: join(here, 'screenshots', 'side-panel-more.png') });
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await overview.close();
  await page.close();
});

test('UC-31: dismiss from the side panel, find it under Dismissed, restore it', async () => {
  const page = await sidePanel();
  const before = Number(await badge());
  const row = page.getByRole('listitem').filter({ hasText: '!128' });
  await row.hover();
  // The member's decisions: the next one, and the others under "Then" (UX section 13.3).
  const decisions = page.locator('.nextcard [data-row], [role="list"][aria-label="Then"] [data-row]');
  const shown = await decisions.count();
  await row.getByRole('button', { name: 'Dismiss: hide from my lists' }).click();
  await expect(page.locator('.undo')).toContainText('!128 is dismissed. You are still its reviewer in GitLab.');
  await expect(decisions).toHaveCount(shown - 1);
  await expect.poll(badge).toBe(String(before - 1));
  // Nothing went to GitLab for it.
  expect(model.log.filter((r) => r.method !== 'GET' && r.path.includes('merge_requests/128'))).toEqual([]);
  await page.getByRole('button', { name: /^Dismissed/ }).click();
  const dismissed = page.getByRole('list', { name: 'Dismissed' }).getByRole('listitem');
  await expect(dismissed).toContainText('You hold it · Waiting for review');
  await page.screenshot({ path: join(here, 'screenshots', 'side-panel-dismissed.png') });
  await dismissed.getByRole('button', { name: 'Restore' }).click();
  await expect(decisions).toHaveCount(shown);
  await expect.poll(badge).toBe(String(before));
  // Keys, while a row has the focus (UX section 12.7): X dismisses, Z undoes, ? lists them.
  await page.getByRole('link', { name: /!128 Add rate limit headers/ }).focus();
  await page.keyboard.press('x');
  await expect(page.locator('.undo')).toContainText('!128 is dismissed.');
  await page.keyboard.press('z');
  await expect(decisions).toHaveCount(shown);
  await page.getByRole('link', { name: /!128 Add rate limit headers/ }).focus();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('link', { name: /!131 Retry failed webhooks/ })).toBeFocused();
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Keys' })).toBeVisible();
  await page.close();
});

test('UC-29: an admin creates the team space from the full view', async () => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/ui/app.html?view=full#space`);
  await page.getByRole('button', { name: 'Choose a GitLab group' }).click();
  await page.getByLabel('GitLab group').selectOption({ label: 'payments' });
  await page.getByLabel('payments/api').check();
  await page.getByLabel('payments/web').check();
  await page.getByLabel('Team name').fill('Payments');
  await page.getByRole('button', { name: 'Create the team space in GitLab' }).click();
  await expect(page.getByRole('heading', { name: 'Created in GitLab' })).toBeVisible();
  const space = model.projects.find((p) => p.path === 'payments/balto-team');
  expect(space?.topics).toEqual(['balto-team']);
  expect(Object.keys(space?.branches.members ?? {})).toContain('members/teo.json');
  await page.getByRole('button', { name: 'See the team' }).click();
  await expect(page.getByText('Ben Weber')).toBeVisible();
  await page.screenshot({ path: join(here, 'screenshots', 'full-view-team.png') });
  await page.close();
});

test('UC-03: an admin publishes version 2 of the working agreement and reads the history; Settings keeps the notification choices', async () => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/ui/app.html?view=full#agreement`);
  await expect(page.getByText(/^Version 1 · published/)).toBeVisible();
  await page.getByLabel('Response target', { exact: false }).first().fill('3');
  await page.getByLabel('payments/web').fill('8');
  const changes = page.getByRole('list', { name: 'Changes in this draft' });
  await expect(changes).toContainText('Response target 4 h → 3 h');
  await expect(changes).toContainText('payments/web: response target the team target → 8 h');
  await page.getByRole('button', { name: 'Publish version 2…' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText('Version 2 is published and saved for your team.')).toBeVisible();
  const space = model.projects.find((p) => p.path === 'payments/balto-team');
  expect(JSON.parse(space?.branches.main?.['team.json']?.content ?? '{}').agreement).toMatchObject({ version: 2, responseTargetHours: 3, projectTargets: [{ path: 'payments/web', responseTargetHours: 8 }] });
  await page.getByRole('button', { name: 'Show the history' }).click();
  await expect(page.getByLabel('History of the agreement')).toContainText('Version 2');
  await expect(page.getByLabel('History of the agreement')).toContainText('The first version.');
  await page.screenshot({ path: join(here, 'screenshots', 'full-view-agreement.png'), fullPage: true });

  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Notifications on the desktop' })).toBeVisible();
  await page.getByLabel(/^My own MRs/).uncheck();
  await expect(page.getByRole('status').filter({ hasText: 'Saved in this browser' })).toBeVisible();
  const stored = await worker.evaluate(() => chrome.storage.local.get('settings'));
  expect((stored.settings as { prefs: Record<string, boolean> }).prefs).toMatchObject({ reviews: true, myMrs: false });
  await page.screenshot({ path: join(here, 'screenshots', 'full-view-settings.png'), fullPage: true });
  await page.close();
});

test('UC-25, UC-05: on my MR\'s page the pill offers the next developer; one click sets them in GitLab', async () => {
  const page = await context.newPage();
  await page.goto(`${BASE}/payments/web/-/merge_requests/140`);
  const pill = page.locator('balto-panel').getByRole('button', { name: /Nobody holds it · Set one/ });
  await expect(pill).toBeVisible();
  await pill.click();
  const set = page.locator('balto-panel').getByRole('button', { name: /as reviewer in GitLab/ });
  await expect(set).toBeVisible();
  const name = (await set.textContent())?.match(/^Set (\w+)/)?.[1]?.toLowerCase();
  await page.screenshot({ path: join(here, 'screenshots', 'page-pill-open.png') });
  await set.click();
  await expect(page.locator('balto-panel').getByRole('status')).toContainText('Done in GitLab');
  const mr = model.mrs.find((m) => m.iid === 140);
  expect(mr?.reviewers.map((r) => model.users.find((u) => u.id === r.userId)?.username)).toEqual([name]);
  // The write went from the page, with GitLab's CSRF token, and only to the reviewer field.
  const writes = model.log.filter((r) => r.method !== 'GET');
  expect(writes.at(-1)).toEqual({ method: 'PUT', path: '/api/v4/projects/payments%2Fweb/merge_requests/140', body: { reviewer_ids: [mr?.reviewers[0]?.userId] } });
  await page.close();
});

test('X4: a reminder reaches Chrome\'s notification centre, with sound; the red alert icon is in the build', async () => {
  const page = await popup();
  // Every hour of every day is working time here, so the test does not depend on when it runs.
  const allDay = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, { from: '00:00', to: '23:59' }]));
  expect(await send(page, { type: 'hours', workingHours: allDay })).toMatchObject({ ok: true });
  const sam = model.users.find((u) => u.username === 'sam')!;
  const teo = model.users.find((u) => u.username === 'teo')!;
  const api = model.projects.find((p) => p.path === 'payments/api')!;
  model.requestReview(model.mr(api, 150, sam, { title: 'Signed webhook payloads', createdAt: ago(5) }), sam, teo, ago(0));
  const answer = (await send(page, { type: 'refresh' })) as { snapshot: { notifications: { status: { going: boolean; words: string } } } };
  expect(answer.snapshot.notifications.status.going).toBe(true);
  const shown = await worker.evaluate(() => chrome.notifications.getAll());
  expect(Object.keys(shown)).toContain('balto|payments/api!150');
  const test = await send(page, { type: 'notify:test' });
  expect(test).toMatchObject({ ok: true });
  expect(Object.keys(await worker.evaluate(() => chrome.notifications.getAll()))).toContain('balto|test');
  const frames = await page.evaluate(() => Promise.all([16, 32, 48].flatMap((size) => [0, 1, 2, 3].map((f) => fetch(`/icons/alert-${size}-${f}.png`).then((r) => r.ok)))));
  expect(frames.every(Boolean)).toBe(true);
  const iconSet = await worker.evaluate(() => chrome.action.setIcon({ path: { 16: '/icons/alert-16-2.png', 32: '/icons/alert-32-2.png', 48: '/icons/alert-48-2.png' } }).then(() => 'ok', (e: unknown) => String(e)));
  expect(iconSet).toBe('ok');
  // Balto's own path for the icon: a review due within the hour makes it red. Chrome must accept every frame.
  const frames16 = await worker.evaluate(async () => {
    const results: string[] = [];
    for (const f of [0, 1, 2, 3]) results.push(await chrome.action.setIcon({ path: { 16: `/icons/alert-16-${f}.png`, 32: `/icons/alert-32-${f}.png`, 48: `/icons/alert-48-${f}.png` } }).then(() => 'ok', (e: unknown) => String(e)));
    results.push(await chrome.action.setIcon({ path: { 16: '/icons/icon-16.png', 32: '/icons/icon-32.png', 48: '/icons/icon-48.png' } }).then(() => 'ok', (e: unknown) => String(e)));
    return results;
  });
  expect(frames16).toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
  await page.close();
});

test('UC-33 and UC-34: Home shows the next decision, the stages and the scope; a stage lists its MRs; Later moves on', async () => {
  const page = await sidePanel();
  const next = page.getByRole('list', { name: 'Your next decision' }).getByRole('listitem');
  await expect(next).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Your next decision' })).toBeVisible();
  const first = await next.getAttribute('data-row');
  await page.screenshot({ path: join(here, 'screenshots', 'side-panel-home.png') });
  // Later: another decision takes its place; nothing is sent anywhere.
  const writes = model.log.filter((r) => r.method !== 'GET').length;
  await page.getByRole('button', { name: 'Later' }).click();
  await expect(next).not.toHaveAttribute('data-row', first ?? '');
  await page.keyboard.press('n');
  await expect(next).toHaveCount(1);
  expect(model.log.filter((r) => r.method !== 'GET').length).toBe(writes);
  // The line of stages: Review holds MRs; a click lists that stage, "All stages" goes back.
  const review = page.getByRole('button', { name: /^Review: \d+ MRs?$/ });
  await review.click();
  await expect(review).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'Review · Needs me' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Review' }).getByRole('listitem').first()).toBeVisible();
  await page.screenshot({ path: join(here, 'screenshots', 'side-panel-stage.png') });
  await page.getByRole('button', { name: 'All stages' }).click();
  await expect(page.getByRole('heading', { name: 'Your next decision' })).toBeVisible();
  await page.getByRole('tab', { name: /^Mine/ }).click();
  await expect(page.getByRole('heading', { name: 'My MRs' })).toBeVisible();
  await page.close();
});

test('X4 Inbox and the Overview: entries with pills and fast actions; MRs as a tree under their ticket', async () => {
  const page = await sidePanel('#inbox');
  await page.getByRole('button', { name: 'Inbox' }).click();
  const entry = page.getByRole('list', { name: 'Inbox' }).getByRole('listitem').filter({ hasText: '!150' });
  await expect(entry.locator('.pillx').first()).toHaveText('Waiting for review');
  await expect(entry.locator('.pillx.solid')).toHaveText('Your move');
  await expect(entry.getByRole('link', { name: 'Review' })).toBeVisible();
  await page.screenshot({ path: join(here, 'screenshots', 'side-panel-inbox.png') });
  await page.getByRole('button', { name: 'Overview' }).click();
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  await expect(page.getByRole('tree').first().getByRole('treeitem').first()).toBeVisible();
  // UC-32 A1: the ticket's line of stages is there; an MR's own opens from its state.
  await expect(page.locator('.tgroup > .life').first()).toBeVisible();
  await expect(page.locator('.tgroup > .life .step.now .wheel').first()).toBeVisible();
  const state = page.locator('.tcard .statebtn').first();
  await state.click();
  await expect(page.locator('.tcard .statebtn').first()).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.tcard .life [aria-current="step"]')).toHaveCount(1);
  await page.screenshot({ path: join(here, 'screenshots', 'side-panel-overview.png') });
  await page.close();
});

test('UC-09 A6: a comment on my MR is under the Inbox\'s filter "Comments", with its icon and number, and not shown by default', async () => {
  const ana = model.users.find((u) => u.username === 'ana')!;
  const mine = model.mrs.find((m) => m.iid === 140)!;
  model.thread(mine, ana, 'SECRET why a new table?', ago(0));
  const page = await sidePanel('#inbox');
  await send(page, { type: 'refresh' });
  await page.reload();
  await page.getByRole('button', { name: 'Inbox' }).click();
  const filter = page.getByRole('button', { name: /^Comments, 1 unresolved/ });
  await expect(filter).toHaveAttribute('aria-pressed', 'false');
  await expect(filter.locator('svg')).toHaveCount(1);
  await expect(filter.locator('.tag')).toHaveText('1');
  await expect(filter.locator('.dot')).toBeVisible();
  // Not in the Inbox by default.
  await expect(page.getByRole('list', { name: 'Inbox' }).getByRole('listitem').filter({ hasText: '!140' })).toHaveCount(0);
  await filter.click();
  await expect(filter).toHaveAttribute('aria-pressed', 'true');
  const entry = page.getByRole('list', { name: 'Comments' }).getByRole('listitem');
  await expect(entry).toHaveCount(1);
  await expect(entry.locator('.evline b')).toHaveText('1 new unresolved comment');
  await expect(entry.locator('.evline .tag')).toHaveText('1 unresolved');
  await expect(entry.getByRole('link', { name: /!140 Idempotency keys/ })).toBeVisible();
  await page.screenshot({ path: join(here, 'screenshots', 'side-panel-inbox-comments.png') });
  // Never a notification on the desktop, and no text of it anywhere Balto keeps things.
  expect(Object.keys(await worker.evaluate(() => chrome.notifications.getAll())).some((id) => id.includes('comments'))).toBe(false);
  expect(JSON.stringify(await worker.evaluate(() => chrome.storage.local.get(null)))).not.toContain('SECRET');
  // Read once seen: the dot goes.
  await expect(page.getByRole('button', { name: /^Comments, 1 unresolved$/ }).locator('.dot')).toHaveCount(0);
  await page.close();
});

test('rule 1: nothing Balto sent to GitLab approves, merges, comments or closes', async () => {
  const writes = model.log.filter((r) => r.method !== 'GET');
  expect(writes.length).toBeGreaterThan(0);
  for (const w of writes) expect(w.path).toMatch(/\/merge_requests\/\d+$|\/repository\/files\/|\/repository\/branches$|\/projects$/);
  expect(writes.filter((w) => /merge_requests/.test(w.path)).every((w) => Object.keys(w.body ?? {}).join() === 'reviewer_ids')).toBe(true);
});
