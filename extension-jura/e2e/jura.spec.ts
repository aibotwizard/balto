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

const prompt = async (text: string) => {
  const field = page.getByRole('textbox', { name: 'Prompt for Claude' });
  await field.fill(text);
  await field.press('Enter');
};

test('JA-01, JA-02: setup in three steps', async () => {
  await expect(page.getByRole('heading', { name: 'Your Jira' })).toBeVisible();
  await page.screenshot({ path: join(shots, 'setup.png') });
  await page.getByRole('textbox', { name: 'Jira address' }).fill(JIRA);
  await page.getByRole('button', { name: 'Allow and check' }).click();
  await expect(page.getByText(`Signed in as Teo Eter at ${JIRA}`)).toBeVisible();
  await page.getByRole('button', { name: 'ATK · Atlas Kit' }).click();
  await expect(page.getByText('node dist-bridge/bridge.mjs')).toBeVisible();
  await page.getByRole('textbox', { name: 'Connection code' }).fill('http://evil.example#x');
  await page.getByRole('button', { name: 'Connect' }).click();
  await expect(page.getByText('This is not a connection code.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Connection code' }).fill(bridge.code);
  await page.getByRole('button', { name: 'Connect' }).click();
  await expect(page.getByRole('tab', { name: 'Agent' })).toBeVisible();
  await expect(page.getByRole('button', { name: /ATK · no board/ })).toBeVisible();
  await page.screenshot({ path: join(shots, 'agent-empty.png') });
});

test('JA-05: Claude reads inside the scope; a call outside it is refused and said', async () => {
  await prompt('CALL search {"jql":"type = Bug"}\nCALL get_issue {"key":"SEC-1"}');
  await expect(page.locator('.call.refused')).toContainText('not allowed: outside the scope');
  await expect(page.locator('.claude-text')).toContainText('Login fails on SSO redirect');
  await expect(page.locator('.claude-text')).not.toContainText('vault');
  await expect(page.locator('.call').first()).toContainText('2 issues');
});

test('JA-06, JA-08: a comment asks; its card shows the whole text; Approve makes it, Deny tells Claude why', async () => {
  await page.getByRole('tab', { name: 'Access' }).click();
  await page.getByRole('button', { name: 'Read and comment' }).click();
  await expect(page.getByRole('radio', { name: 'Ask', exact: true }).first()).toBeVisible();
  await page.screenshot({ path: join(shots, 'access.png'), fullPage: true });
  await page.getByRole('tab', { name: 'Agent' }).click();
  await page.getByRole('button', { name: 'Act', exact: true }).click();
  await prompt('CALL add_comment {"key":"ATK-1","body":"Fixed by the SSO change in 2.3.\\nPlease check again."}');
  const card = page.locator('.approval');
  await expect(card).toContainText('Needs your approval');
  await expect(card).toContainText('ATK-1 Login fails on SSO redirect');
  await expect(card.locator('pre')).toHaveText('Fixed by the SSO change in 2.3.\nPlease check again.');
  await expect(page.getByRole('tab', { name: /Agent/ }).locator('.badge')).toHaveText('1');
  await page.screenshot({ path: join(shots, 'approval.png') });
  await card.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.locator('.call').last()).toContainText('approved');
  expect(model.comments('ATK-1').at(-1)?.body).toBe('Fixed by the SSO change in 2.3.\nPlease check again.');

  await prompt('CALL add_comment {"key":"ATK-2","body":"Spam"}');
  await page.locator('.approval').getByRole('button', { name: 'Deny' }).click();
  await page.getByRole('textbox', { name: 'Reason' }).fill('not before the release');
  await page.locator('.deny-row').getByRole('button', { name: 'Deny' }).click();
  await expect(page.locator('.claude-text').last()).toContainText('not before the release');
  expect(model.comments('ATK-2')).toHaveLength(0);
  await page.screenshot({ path: join(shots, 'conversation.png') });
});

test('JA-07: Activity shows what was done, without the text', async () => {
  await page.getByRole('tab', { name: 'Activity' }).click();
  await expect(page.locator('.line').first()).toContainText('denied');
  await expect(page.locator('.activity')).toContainText('approved by you');
  await expect(page.locator('.activity')).not.toContainText('SSO change');
  await page.screenshot({ path: join(shots, 'activity.png') });
});

test('JA-03.7: opened again, the panel shows the conversation from the start', async () => {
  await page.close();
  page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/ui/app.html`);
  await expect(page.locator('.you').first()).toContainText('CALL search');
  await expect(page.locator('.you')).toHaveCount(3);
});

test('JA-10.3, JA-10.6: a board open in a tab is suggested by name; one click adds it to the scope', async () => {
  await page.getByRole('tab', { name: 'Agent' }).click();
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
  await expect(page.locator('[data-fid="scope"]')).toContainText('1 board');
  await jiraTab.close();
});

