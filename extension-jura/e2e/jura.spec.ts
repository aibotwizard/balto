// End to end: the built extension in Chromium, a stub Jira over HTTP, and the real bridge on a socket
// with the stand-in for Claude Code as its process. What is not here: a real Jira, a real dev
// container and its port forwarding, and the real Claude Code (roadmap, section 2).
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import type { Server } from 'node:http';
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { startBridge, type Bridge } from '../src/bridge/bridge';
import { createRun } from '../src/bridge/run';
import { JiraModel } from '../test/jira_model';
import { startStub } from './jira-stub/server';

const here = dirname(fileURLToPath(import.meta.url));
const JIRA = 'http://127.0.0.1:5300';
const shots = join(here, 'screenshots');

let stub: Server;
let model: JiraModel;
let bridge: Bridge;
let context: BrowserContext;
let extensionId: string;
let page: Page;

test.beforeAll(async () => {
  model = new JiraModel(JIRA);
  model.user('teo', 'Teo Eter');
  model.user('ana', 'Ana Muster');
  model.signedInAs = 'teo';
  model.project('ATK', 'Atlas Kit');
  model.project('SEC', 'Security');
  model.component('ATK', 'Authentication');
  model.issue({ project: 'ATK', type: 'Bug', summary: 'Login fails on SSO redirect', description: 'Steps: open the app, sign in with SSO.' });
  model.issue({ project: 'ATK', type: 'Bug', summary: 'Crash on save' });
  model.issue({ project: 'SEC', type: 'Bug', summary: 'The vault key leaks' });
  model.board('ATK board', 'ATK');
  stub = await startStub(model, 5300);

  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'jura-work-')));
  bridge = await startBridge({ port: 0, cwd, run: createRun({ candidates: () => [join(here, '..', 'test', 'fixtures', 'fake-claude.mjs')], env: process.env }), random: () => randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, ''), newId: randomUUID });

  const profile = mkdtempSync(join(tmpdir(), 'jura-e2e-'));
  const dist = join(here, '..', 'dist-e2e');
  context = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, viewport: { width: 420, height: 760 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  extensionId = new URL(worker.url()).host;
  page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/ui/app.html`);
});

test.afterAll(async () => {
  await context?.close();
  await bridge?.close();
  stub?.close();
});

/**
 * Steps into a place or back, and waits until the move has ended: while a view transition runs, the
 * page takes no click, and a click retried by Playwright scrolls the place.
 */
const step = async (fid: string) => {
  await page.locator(`[data-fid="${fid}"]`).click();
  await page.waitForFunction(() => !document.documentElement.matches(':active-view-transition'));
};

const prompt = async (text: string) => {
  const field = page.getByRole('textbox', { name: 'Prompt for Claude' });
  await field.fill(text);
  await field.press('Enter');
};

test('JA-01, JA-02: setup, station by station', async () => {
  await expect(page.getByRole('heading', { name: 'Your Jira', exact: true })).toBeVisible();
  await page.screenshot({ path: join(shots, 'setup.png') });
  await page.getByRole('textbox', { name: 'Jira address' }).fill(JIRA);
  await page.getByRole('button', { name: 'Allow and check' }).click();
  await expect(page.getByText(`Signed in as Teo Eter at ${JIRA}`)).toBeVisible();
  await page.screenshot({ path: join(shots, 'setup-gate.png') });
  // JA-01.8: the project is found by typing, among all Jira lists.
  await expect(page.getByRole('option')).toHaveCount(2);
  await page.getByRole('combobox', { name: 'Find a project' }).fill('atlas');
  await expect(page.getByRole('option')).toHaveCount(1);
  await page.getByRole('option', { name: 'ATK · Atlas Kit' }).click();
  await expect(page.getByText('node dist-bridge/bridge.mjs')).toBeVisible();
  await page.getByRole('textbox', { name: 'Connection code' }).fill('http://evil.example#x');
  await page.getByRole('button', { name: 'Connect' }).click();
  await expect(page.getByText('This is not a connection code.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Connection code' }).fill(bridge.code);
  await page.getByRole('button', { name: 'Connect' }).click();
  // JA-04.5, JA-06.9, JA-02.7: one line of header, the bounds above the prompt, the chain whole.
  await expect(page.locator('[data-fid="switch"]')).toContainText('New conversation');
  await expect(page.locator('[data-fid="scope"]')).toContainText('ATK');
  await expect(page.locator('[data-fid="scope"]')).toContainText('changes nothing in Plan');
  await expect(page.locator('[data-fid="chain"]')).toHaveAttribute('aria-label', /Jira: answers.*Claude Code: connected/);
  // JA-11.4: an empty conversation says the bounds and offers the kept prompts.
  await expect(page.locator('.hello h3')).toHaveText('What should Claude look at in Atlas Kit?');
  await expect(page.locator('.starter')).toHaveCount(3);
  await page.screenshot({ path: join(shots, 'agent-empty.png') });
});

test('JA-05: Claude reads inside the scope; a call outside it is stopped at Scope, and said', async () => {
  await prompt('CALL search {"jql":"type = Bug"}\nCALL get_issue {"key":"SEC-1"}');
  // JA-05.10: where the gate stopped it, in words and as a trace.
  await expect(page.locator('.step.stopped')).toContainText('stopped at Scope');
  await expect(page.locator('.step.stopped .trace')).toHaveAttribute('aria-label', 'stopped at step 3 of 6, Scope');
  await expect(page.locator('.claude')).toContainText('Login fails on SSO redirect');
  await expect(page.locator('.claude')).not.toContainText('vault');
  await expect(page.locator('.step').first()).toContainText('2 issues');
  // JA-03.8: the turn's receipt, in counts.
  await expect(page.locator('.receipt')).toContainText('1 read · 0 changes · 1 stopped');
});

test('JA-06, JA-08: a comment asks; its card shows the whole text and says what happens; Deny tells Claude why', async () => {
  await step('go-access');
  await page.locator('[data-fid="preset-comment"]').click();
  // JA-06.8: the policy in a sentence and as a fingerprint.
  await expect(page.locator('.sum')).toContainText('It may add a comment when you approve it.');
  await expect(page.locator('.fp.big')).toHaveAttribute('aria-label', '10 read, 1 ask, 0 without asking, 13 off');
  await expect(page.locator('.sum')).toBeInViewport();
  await expect(page.getByRole('radio', { name: 'Ask', exact: true }).first()).toBeVisible();
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(shots, 'access.png'), fullPage: true });
  await step('back');
  await page.getByRole('button', { name: 'Act', exact: true }).click();
  await expect(page.locator('[data-fid="scope"]')).toHaveAttribute('data-heat', 'asks');
  await prompt('CALL add_comment {"key":"ATK-1","body":"Fixed by the SSO change in 2.3.\\nPlease check again."}');
  const card = page.locator('.ask');
  await expect(card).toContainText('Claude asks');
  await expect(card.locator('h4')).toHaveText('Add a comment to ATK-1');
  await expect(card).toContainText('ATK-1 Login fails on SSO redirect');
  await expect(card.locator('[data-text="whole"]')).toHaveText('Fixed by the SSO change in 2.3.\nPlease check again.');
  await expect(card.locator('.ask-time')).toContainText('left');
  await expect(page.locator('.working')).toContainText('Waiting for you');
  await page.screenshot({ path: join(shots, 'approval.png') });
  // JA-08.9: the button says what will happen in Jira.
  await card.getByRole('button', { name: /^Post comment/ }).click();
  await expect(page.locator('.step.change').last()).toContainText('you approved');
  expect(model.comments('ATK-1').at(-1)?.body).toBe('Fixed by the SSO change in 2.3.\nPlease check again.');

  await prompt('CALL add_comment {"key":"ATK-2","body":"Spam"}');
  await page.locator('.ask').getByRole('button', { name: 'Deny…' }).click();
  await page.getByRole('textbox', { name: 'Reason' }).fill('not before the release');
  await page.locator('.deny').getByRole('button', { name: 'Deny', exact: true }).click();
  await expect(page.locator('.claude').last()).toContainText('not before the release');
  await expect(page.locator('.step.stopped').last()).toContainText('you denied: not before the release');
  expect(model.comments('ATK-2')).toHaveLength(0);
  await page.screenshot({ path: join(shots, 'conversation.png') });
});

test('JA-07: Activity is a ledger of what was done, without the text', async () => {
  await step('go-activity');
  await expect(page.locator('.led').first()).toContainText('you denied');
  await expect(page.locator('.activity')).toContainText('you approved');
  await expect(page.locator('.activity')).not.toContainText('SSO change');
  // JA-05.10: a line opens to its passage through the gate.
  await page.locator('.led', { hasText: 'SEC-1' }).click();
  await expect(page.locator('.passage .at')).toHaveText('Scope');
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(shots, 'activity.png') });
  await step('back');
});

test('JA-03.7: opened again, the panel shows the conversation from the start', async () => {
  await page.close();
  page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/ui/app.html`);
  await expect(page.locator('.you').first()).toContainText('CALL search');
  await expect(page.locator('.you')).toHaveCount(3);
});

test('JA-10.3, JA-10.6: a board open in a tab is suggested by name; one click adds it to the scope', async () => {
  await expect(page.locator('.suggest')).toHaveCount(0);
  // The Jira tab becomes the active one; the panel, here a tab of its own, goes on in the background.
  const jiraTab = await context.newPage();
  await jiraTab.goto(`${JIRA}/secure/RapidBoard.jspa?rapidView=1`);
  await jiraTab.bringToFront();
  const card = page.locator('.suggest');
  await expect(card).toContainText('ATK board');
  await expect(card).toContainText('is open in your tab');
  await page.screenshot({ path: join(shots, 'suggestion.png') });
  await card.locator('[data-fid="suggest-add"]').dispatchEvent('click');
  await expect(page.locator('.suggest')).toHaveCount(0);
  await expect(page.locator('[data-fid="scope"]')).toContainText('ATK · board 1');
  await jiraTab.close();
  await page.bringToFront();
});

test('JA-14.1: Ctrl with K lists every action; Escape steps back', async () => {
  await page.keyboard.press('Control+k');
  await expect(page.locator('.palette')).toBeVisible();
  await page.keyboard.type('acc');
  await expect(page.locator('.palette [role="option"]')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(page.locator('.sub h2')).toHaveText('Access');
  await page.keyboard.press('Escape');
  await expect(page.locator('.pane.side')).toHaveCount(0);
  // JA-04.5: the switcher names the conversations.
  await page.locator('[data-fid="switch"]').click();
  await expect(page.locator('[data-menu="switcher"] [role="menuitem"]').first()).toContainText('CALL search');
  await page.screenshot({ path: join(shots, 'switcher.png') });
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-menu="switcher"]')).toHaveCount(0);
});

test('JA-14.2: dark, forced colours, reduced motion, a narrow and a wide page', async () => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).not.toBe('rgb(242, 247, 248)');
  await page.screenshot({ path: join(shots, 'conversation-dark.png') });
  await page.emulateMedia({ colorScheme: 'light', forcedColors: 'active' });
  await page.screenshot({ path: join(shots, 'conversation-forced-colours.png') });
  // The status line is the one thing that moves on; with reduced motion it stands still.
  const moves = () =>
    page.evaluate(() => {
      const el = document.createElement('p');
      el.className = 'working shimmer';
      document.body.append(el);
      const name = getComputedStyle(el).animationName;
      el.remove();
      return name;
    });
  await page.emulateMedia({ forcedColors: 'none' });
  expect(await moves()).toBe('shimmer');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await moves()).toBe('none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  // 320 px: nothing runs out of the page.
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: join(shots, 'conversation-narrow.png') });
  // Wide: a place opens beside the conversation instead of in its stead.
  await page.setViewportSize({ width: 960, height: 760 });
  await step('go-access');
  await expect(page.locator('.pane.main [data-fid="prompt"]')).toBeVisible();
  // A place opens at its top; the conversation stays at its end.
  await expect(page.locator('.pane.side .sum')).toBeInViewport();
  await expect(page.locator('.pane.main .receipt').last()).toBeInViewport();
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(shots, 'wide.png') });
  await page.setViewportSize({ width: 420, height: 760 });
  await expect(page.locator('.pane.main')).toBeHidden();
  await step('back');
});
