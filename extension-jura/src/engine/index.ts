// The service worker. It takes messages from the extension's own pages only (JR-4): a web page, a
// tab's script or anything else gets no answer. Changes to storage go through one serial line; it is
// the only thing kept in memory (JR-13).
import type { ChromeApi } from './chrome';
import { createJura, isJuraMessage, type Answer } from './jura';
import { fromOwnPage } from './sender';

let line: Promise<unknown> = Promise.resolve();
function serial<T>(work: () => Promise<T>): Promise<T> {
  const next = line.then(work, work);
  line = next.catch(() => undefined);
  return next;
}

const api: ChromeApi = {
  storage: { local: chrome.storage.local, session: chrome.storage.session },
  permissions: chrome.permissions,
  tabs: chrome.tabs,
  scripting: { executeScript: (injection) => chrome.scripting.executeScript(injection) },
};
const jura = createJura({ chrome: api, fetch: (...args: Parameters<typeof fetch>) => fetch(...args), now: () => new Date(), serial });

chrome.runtime.onInstalled.addListener(() => void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined));
chrome.runtime.onStartup.addListener(() => void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined));

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!fromOwnPage(sender, chrome.runtime.id)) return undefined;
  if (!isJuraMessage(message)) return undefined;
  void jura.handle(message).then(sendResponse, (e: unknown) => sendResponse({ ok: false, error: 'failed', say: String(e) } satisfies Answer));
  return true;
});

// The badge: how many approvals wait (JA-08.1).
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'session' || !('pending' in changes)) return;
  void chrome.storage.session.get('pending').then((got) => {
    const n = Array.isArray(got.pending) ? got.pending.length : 0;
    void chrome.action.setBadgeBackgroundColor({ color: '#D97757' });
    void chrome.action.setBadgeText({ text: n ? String(n) : '' });
  });
});
