// End to end, UC-37: the built extension in Chromium, its Claude tab, and the real bridge of Balto
// for VS Code on a real socket, with Claude Code played by test/fixtures/claude/fake-claude.mjs.
// What is not here is VS Code itself and its port forwarding: see docs/extension-next/claude-tab.md, section 8.
import { chromium, expect, test, type BrowserContext, type Page, type Worker } from '@playwright/test';
import type { Server } from 'node:http';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBridge } from '../src/vscode/claude/bridge';
import { createSessions, type Sessions } from '../src/vscode/claude/conversation';
import { createRun } from '../src/vscode/claude/run';
import { listen, type Listening } from '../src/vscode/claude/server';
import { GitLabModel } from '../test/gitlab_model';
import { startStub } from './gitlab-stub/server';

const here = dirname(fileURLToPath(import.meta.url));
const PORT = 5200;
const BASE = `http://127.0.0.1:${PORT}`;
const SECRET = 'e2e-secret-0123456789';

let server: Server;
let bridge: Listening;
let sessions: Sessions;
let context: BrowserContext;
let worker: Worker;
let extensionId: string;
let profile: string;
let workspace: string;
let code: string;

test.beforeAll(async () => {
  const model = new GitLabModel(BASE);
  const teo = model.user('teo', 'Teo Eter');
  model.group('payments', [[teo, 50]]);
  model.signedInAs = teo.id;
  server = await startStub(model, PORT);

  workspace = realpathSync(mkdtempSync(join(tmpdir(), 'payments-api-')));
  sessions = createSessions({ run: createRun({ candidates: () => [join(here, '..', 'test', 'fixtures', 'claude', 'fake-claude.mjs')], env: process.env }), cwd: () => workspace, newId: () => crypto.randomUUID() });
  bridge = await listen({ port: 0, handle: createBridge({ sessions, allowed: async (secret) => secret === SECRET, workspace: () => 'payments-api', openInClaude: async () => true }) });
  code = `http://127.0.0.1:${bridge.port}#${SECRET}`;

  profile = mkdtempSync(join(tmpdir(), 'balto-next-claude-'));
  const dist = join(here, '..', 'dist-e2e');
  context = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
  worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  extensionId = new URL(worker.url()).host;

  // Setup, as the popup does it: the address, then "Only my merge requests".
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/ui/popup/popup.html`);
  await page.evaluate((base) => chrome.runtime.sendMessage({ type: 'setup:use', base }), BASE);
  await page.evaluate(() => chrome.runtime.sendMessage({ type: 'setup:alone' }));
  await page.close();

  // UC-37 A10: as installed the Claude tab is off. The member turns it on in Settings, with a click.
  const settings = await context.newPage();
  await settings.goto(`chrome-extension://${extensionId}/ui/app.html?view=full#settings`);
  await expect(settings.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(settings.getByRole('button', { name: 'Claude', exact: true })).toHaveCount(0);
  await settings.getByRole('checkbox', { name: 'Show the Claude tab' }).check();
  await expect(settings.getByRole('button', { name: 'Claude', exact: true })).toBeVisible();
  await settings.close();
});

test.afterAll(async () => {
  sessions?.stopAll();
  await context?.close();
  await bridge?.close();
  server?.close();
  rmSync(profile, { recursive: true, force: true });
  rmSync(workspace, { recursive: true, force: true });
});

const sidePanel = async (): Promise<Page> => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 380, height: 760 });
  await page.goto(`chrome-extension://${extensionId}/ui/app.html`);
  await page.getByRole('button', { name: 'Claude' }).click();
  return page;
};
const log = (page: Page) => page.getByRole('log');
/** A conversation in the list, by its title. */
const tab = (page: Page, title: string | RegExp) => page.getByRole('tab', { name: title });
/** The conversations as the bridge keeps them, by title. */
const kept = (title: string) => sessions.list().find((s) => s.title === title);
const ask = async (page: Page, prompt: string) => {
  await page.getByRole('textbox', { name: 'Prompt for Claude Code' }).fill(prompt);
  await page.getByRole('textbox', { name: 'Prompt for Claude Code' }).press('Enter');
};

test('UC-37 steps 1 to 4: connect with the code, send a prompt, read the answer, and go on in the same conversation', async () => {
  const page = await sidePanel();
  await expect(page.getByRole('heading', { name: 'Connect to VS Code' })).toBeVisible();
  await page.screenshot({ path: join(here, 'screenshots', 'claude-connect.png') });
  // E3: what is not a code is said, and nothing is kept.
  await page.getByRole('textbox', { name: 'Connection code' }).fill('http://example.test:1#abc');
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('This is not a connection code.');
  await page.getByRole('textbox', { name: 'Connection code' }).fill(`http://127.0.0.1:${bridge.port}#wrong`);
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('VS Code refuses the code.');

  await page.getByRole('textbox', { name: 'Connection code' }).fill(code);
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.getByText('Claude Code in payments-api')).toBeVisible();
  await expect(log(page)).toContainText('Nothing yet.');

  await ask(page, 'Hello from Chrome');
  await expect(log(page).locator('.cl-prompt')).toHaveText('YouHello from Chrome');
  await expect(log(page).locator('.cl-text')).toHaveText('You said: Hello from Chrome');
  await expect(page.getByRole('textbox', { name: 'Prompt for Claude Code' })).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Send' })).toBeVisible();

  // A3: Claude Code's own settings did not allow a tool.
  await ask(page, 'WRITE a note');
  await expect(log(page).locator('.cl-tool')).toHaveText('Write note.txt');
  await expect(log(page).locator('.cl-denied')).toHaveText('Not allowed: Write note.txt');
  await expect(log(page)).toContainText('set in Claude Code\'s own settings in the workspace');
  // Step 4: the second prompt continued the first conversation, which the first prompt started.
  expect(sessions.list()).toMatchObject([{ title: 'Hello from Chrome', running: false }]);
  expect(sessions.get(sessions.list()[0]?.id ?? '')?.state().session).toBe(sessions.list()[0]?.id);
  await expect(tab(page, 'Hello from Chrome')).toHaveAttribute('aria-selected', 'true');
  await page.screenshot({ path: join(here, 'screenshots', 'claude-conversation.png') });
  await page.close();
});

test('UC-37 A1 and A2: Claude goes on while the panel is closed; opened again, the panel shows the conversation, and Stop ends the turn', async () => {
  const page = await sidePanel();
  await expect(log(page).locator('.cl-denied')).toBeVisible();
  await ask(page, 'SLOW work');
  await expect(page.getByRole('status').filter({ hasText: 'Claude is working…' })).toBeVisible();
  await expect(log(page).locator('.cl-text').last()).toHaveText('Working');
  await page.close();
  expect(kept('Hello from Chrome')?.running).toBe(true);

  const again = await sidePanel();
  await expect(log(again).locator('.cl-prompt').last()).toHaveText('YouSLOW work');
  await expect(again.getByRole('status').filter({ hasText: 'Claude is working…' })).toBeVisible();
  await again.screenshot({ path: join(here, 'screenshots', 'claude-working.png') });
  await again.getByRole('button', { name: 'Stop' }).click();
  await expect(log(again).locator('.cl-stopped')).toHaveText('Stopped.');
  await expect(again.getByRole('button', { name: 'Send' })).toBeVisible();
  expect(kept('Hello from Chrome')?.running).toBe(false);

  // A4: a new conversation is added and shown; the one before it is kept, in VS Code and in the list.
  await again.getByRole('button', { name: 'New conversation', exact: true }).click();
  await expect(log(again)).toContainText('Nothing yet.');
  await expect(tab(again, 'New conversation')).toHaveAttribute('aria-selected', 'true');
  await expect(tab(again, 'Hello from Chrome')).toHaveAttribute('aria-selected', 'false');
  expect(sessions.list().map((s) => s.title)).toEqual(['', 'Hello from Chrome']);
  // Chosen again, the first conversation is shown from its events.
  await tab(again, 'Hello from Chrome').click();
  await expect(log(again).locator('.cl-prompt').first()).toHaveText('YouHello from Chrome');
  await expect(log(again).locator('.cl-stopped')).toHaveText('Stopped.');
  await again.close();
});

test('UC-37 A8 and A9: Claude works in one conversation while another is shown; the list says where it is working, and a conversation can be closed', async () => {
  const page = await sidePanel();
  // The most recently active is shown: the one that was just added. Its first prompt names it.
  await expect(tab(page, 'New conversation')).toHaveAttribute('aria-selected', 'true');
  await ask(page, 'SLOW build\nand take your time');
  await expect(tab(page, /SLOW build/)).toHaveAttribute('aria-selected', 'true');
  await expect(tab(page, /SLOW build/).locator('.cl-mark')).toHaveText('Working');
  await expect(log(page).locator('.cl-text').last()).toHaveText('Working');

  // Another conversation, while Claude works in that one.
  await page.getByRole('button', { name: 'New conversation', exact: true }).click();
  await expect(log(page)).toContainText('Nothing yet.');
  await expect(page.getByRole('textbox', { name: 'Prompt for Claude Code' })).toBeFocused();
  await ask(page, 'Hello from the second');
  await expect(log(page).locator('.cl-text')).toHaveText('You said: Hello from the second');
  await expect(page.getByRole('button', { name: 'Send' })).toBeVisible();
  // The one that is shown is quiet; the other one is marked as working, in words, and is not the one shown.
  await expect(tab(page, 'Hello from the second')).toHaveAttribute('aria-selected', 'true');
  await expect(tab(page, 'Hello from the second').locator('.cl-mark')).toHaveCount(0);
  await expect(tab(page, /SLOW build/)).toHaveAttribute('aria-selected', 'false');
  await expect(tab(page, /SLOW build/).locator('.cl-mark')).toHaveText('Working');
  await expect(tab(page, /SLOW build/).locator('.cl-mark svg')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Claude is working…' })).toHaveCount(0);
  expect(sessions.list().map((s) => [s.title, s.running])).toEqual([['SLOW build', true], ['Hello from the second', false], ['Hello from Chrome', false]]);
  // Where Claude works comes first in the list, as VS Code lists it.
  await expect(page.getByRole('tab')).toHaveText([/^SLOW build/, 'Hello from the second', 'Hello from Chrome']);
  await page.screenshot({ path: join(here, 'screenshots', 'claude-sessions.png') });

  // The mark of a conversation that is not shown follows what happens, here ended and started from outside the panel.
  const slow = sessions.get(kept('SLOW build')?.id ?? '');
  slow?.stop();
  await expect(tab(page, 'SLOW build').locator('.cl-mark')).toHaveCount(0, { timeout: 3000 });
  expect(slow?.prompt('SLOW again')).toBe('ok');
  await expect(tab(page, /SLOW build/).locator('.cl-mark')).toHaveText('Working', { timeout: 3000 });
  await expect(tab(page, 'Hello from the second')).toHaveAttribute('aria-selected', 'true');

  // By keyboard: the arrow keys go through the list, and the conversation they reach is shown.
  await tab(page, 'Hello from the second').focus();
  await page.keyboard.press('ArrowUp');
  await expect(tab(page, /SLOW build/)).toHaveAttribute('aria-selected', 'true');
  await expect(tab(page, /SLOW build/)).toBeFocused();
  await expect(log(page).locator('.cl-prompt').first()).toHaveText('YouSLOW build\nand take your time');
  await expect(page.getByRole('status').filter({ hasText: 'Claude is working…' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();
  await page.keyboard.press('End');
  await expect(tab(page, 'Hello from Chrome')).toHaveAttribute('aria-selected', 'true');
  await expect(log(page).locator('.cl-denied')).toBeVisible();

  // A9: a quiet conversation is closed at once.
  await page.getByRole('button', { name: 'Close conversation: Hello from the second' }).click();
  await expect(tab(page, 'Hello from the second')).toHaveCount(0);
  expect(sessions.list().map((s) => s.title)).toEqual(['SLOW build', 'Hello from Chrome']);
  // One where Claude is working is closed after a question, and Claude stops there.
  page.once('dialog', (dialog) => void dialog.dismiss());
  await page.getByRole('button', { name: 'Close conversation: SLOW build' }).click();
  await expect(tab(page, /SLOW build/)).toHaveCount(1);
  expect(kept('SLOW build')?.running).toBe(true);
  let asked = '';
  page.once('dialog', (dialog) => ((asked = dialog.message()), void dialog.accept()));
  await page.getByRole('button', { name: 'Close conversation: SLOW build' }).click();
  await expect(tab(page, /SLOW build/)).toHaveCount(0);
  expect(asked).toBe('Close this conversation? Claude is working in it and will be stopped.');
  expect(sessions.list().map((s) => [s.title, s.running])).toEqual([['Hello from Chrome', false]]);
  // The turn that ran in it was stopped: its Claude Code ended.
  await expect.poll(() => slow?.state().running).toBe(false);
  await expect(tab(page, 'Hello from Chrome')).toHaveAttribute('aria-selected', 'true');
  await page.close();
});

test('UC-37 E4: a web page cannot use the bridge, also when it knows the code', async () => {
  const session = sessions.list()[0]?.id ?? '';
  expect(session).not.toBe('');
  const before = JSON.stringify(sessions.list());
  const page = await context.newPage();
  await page.goto(`${BASE}/payments`);
  const address = `http://127.0.0.1:${bridge.port}`;
  // With the code in a header, the browser asks the bridge first whether the page may: it may not.
  const withCode = await page.evaluate(([base, secret, id]) => fetch(`${base}/v1/prompt`, { method: 'POST', headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ session: id, text: 'from a web page' }) }).then((r) => `answered ${r.status}`, () => 'blocked'), [address, SECRET, session]);
  expect(withCode).toBe('blocked');
  // Without asking first, the request arrives, says where it comes from, and is refused.
  await page.evaluate(([base, id]) => fetch(`${base}/v1/prompt`, { method: 'POST', mode: 'no-cors', body: JSON.stringify({ session: id, text: 'from a web page' }) }).then(() => 'sent', () => 'blocked'), [address, session]);
  // Nor can it add a conversation or close one.
  await page.evaluate(([base, id]) => Promise.all(['new', 'close'].map((route) => fetch(`${base}/v1/${route}`, { method: 'POST', mode: 'no-cors', body: JSON.stringify({ session: id }) }).then(() => 'sent', () => 'blocked'))), [address, session]);
  expect(JSON.stringify(sessions.list())).toBe(before);
  expect(sessions.list().some((s) => s.running)).toBe(false);
  await page.close();
});

test('UC-37 E1 and A6: when VS Code stops answering the tab says so, and Disconnect forgets the code in this browser', async () => {
  await bridge.close();
  const page = await sidePanel();
  await expect(page.getByRole('alert')).toContainText(`VS Code does not answer at 127.0.0.1:${bridge.port}.`);
  await page.screenshot({ path: join(here, 'screenshots', 'claude-lost.png') });
  await page.getByRole('button', { name: 'Connect with a new code' }).click();
  await expect(page.getByRole('heading', { name: 'Connect to VS Code' })).toBeVisible();
  expect(await worker.evaluate(async () => (await chrome.storage.local.get('claude')).claude ?? null)).toBeNull();
  await page.close();
});
