// The service worker. The only file that touches the global `chrome` and `fetch`.
import type { ChromeApi } from '../chrome.js';
import { createRestReader } from '../content/readers/rest_reader.js';
import type { GitLabReader } from '../content/readers/gitlab_reader.js';
import { createPanelService, isPanelMessage, isPanelSender } from './panel/panel.js';
import { syncPanelScript } from './panel/registration.js';
import { createHistoryImport } from './scheduler/history.js';
import { ALARMS, createScheduler } from './scheduler/scheduler.js';
import { createService, isPopupMessage, isTrustedSender } from './service.js';
import { badgeOf, createStatusStore, type Status } from './status.js';
import { createBaltoClient } from './sync/client.js';
import { createOutbox } from './sync/outbox.js';
import { createTokenStore } from './token/token_store.js';

declare const chrome: ChromeApi;

const tokens = createTokenStore(chrome.storage.local);

async function showStatus(status: Status) {
  const badge = badgeOf(status);
  await chrome.action.setBadgeText({ text: badge.text });
  await chrome.action.setBadgeBackgroundColor({ color: badge.color });
  await chrome.action.setTitle({ title: badge.title });
  // The panel runs where the team's GitLab is, and nowhere once that changes (UC-01 A2, A6).
  await syncPanelScript(chrome, status).catch(() => undefined);
}

// Balto's API gets the token and never a cookie; GitLab gets the member's session and never the token.
// Every call goes to the server the member set in the popup (ROADMAP R13); without one, nothing is called.
const baltoClient = createBaltoClient((url, init) => fetch(url, { ...init, credentials: 'omit' }));
const service = createService({
  tokens,
  status: createStatusStore(chrome.storage.local),
  client: baltoClient,
  outbox: createOutbox(chrome.storage.local),
  now: () => new Date(),
  onStatus: showStatus,
  onImportRequested: (projectPath) => history.start(projectPath),
});

/** One reader per GitLab address, kept while the service worker lives (it caches who is a bot). */
let cached: { key: string; reader: GitLabReader } | null = null;
async function readerFor(status: Status): Promise<GitLabReader | null> {
  const base = status.connection?.gitlabUrl;
  if (!base || !(await chrome.permissions.contains({ origins: [`${base}/*`] }))) return null;
  const key = `${base} ${status.connection?.jiraUrl ?? ''}`;
  if (cached?.key !== key) {
    const reader = createRestReader({
      base,
      jiraBase: status.connection?.jiraUrl ?? null,
      get: async (path) => {
        // Only GET, only /api/v4, only on the team's address (decision D28).
        const response = await fetch(`${base}${path}`, { method: 'GET', credentials: 'include', headers: { Accept: 'application/json' } });
        return { status: response.status, header: (name) => response.headers.get(name), json: () => response.json() };
      },
    });
    cached = { key, reader };
  }
  return cached.reader;
}

const history = createHistoryImport({
  area: chrome.storage.local,
  service,
  reader: async () => readerFor(await service.status()),
  now: () => new Date(),
});

const scheduler = createScheduler({
  service,
  reader: readerFor,
  openTabs: () => chrome.tabs.query({}),
  history,
  now: () => new Date(),
});

// X3: the panel on the MR page asks here. It gets what Balto returned, never the token.
const panel = createPanelService({
  tokens,
  status: { get: () => service.status() },
  client: baltoClient,
  area: chrome.storage.local,
  now: () => new Date(),
  clicked: (link) => scheduler.clicked(link),
});
const registerPanel = () => void service.status().then((status) => syncPanelScript(chrome, status)).catch(() => undefined);
chrome.permissions.onAdded.addListener(registerPanel);
chrome.permissions.onRemoved.addListener(registerPanel);

void tokens.lockDown();
void service.status().then(showStatus);

// Created once; Chrome keeps alarms across restarts of the service worker.
for (const [name, periodInMinutes] of [[ALARMS.minute, 1], [ALARMS.refresh, 10]] as const) {
  void chrome.alarms.get(name).then((existing) => (existing ? undefined : chrome.alarms.create(name, { periodInMinutes })));
}
chrome.alarms.onAlarm.addListener((alarm) => void scheduler.alarm(alarm.name));

// A tab's address is visible here only on the addresses the member allowed (UC-01 A2).
chrome.tabs.onUpdated.addListener((_tabId, change, tab) => {
  if (change.status === 'complete' && tab.url) void scheduler.pageOpened(tab.url);
});
chrome.tabs.onActivated.addListener(({ tabId }) => {
  void chrome.tabs.get(tabId).then((tab) => (tab.url ? scheduler.tabShown(tab.url) : undefined)).catch(() => undefined);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // A content script may send the panel's messages and no others. Which page it is on is Chrome's word, not its own.
  if (isPanelSender(sender, chrome.runtime.id)) {
    if (!isPanelMessage(message) || !sender.url) return false;
    void panel.handle(message, sender.url).then(sendResponse, () => sendResponse({ kind: 'hidden' }));
    return true;
  }
  if (!isTrustedSender(sender, chrome.runtime.id) || !isPopupMessage(message)) return false;
  // The import runs on in the background; the popup gets the status at once.
  if (message.type === 'import_history') {
    void service.handle(message);
    void service.status().then(sendResponse);
    return true;
  }
  void service.handle(message).then(sendResponse);
  return true;
});
