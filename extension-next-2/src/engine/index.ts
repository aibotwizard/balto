// The service worker. It keeps nothing in memory between events: every handler starts from
// storage (plan, section 1). Alarms read GitLab and run the dispatcher; messages come from the
// extension's pages and from the content script on the allowed GitLab address.
import { createGitLab } from '../gitlab/api';
import { ALERT_FRAME_COUNT, iconPaths } from './badge';
import type { ChromeApi } from './chrome';
import { createHttp } from './http';
import { noteClicked, type NoteSurface } from './note_click';
import { sameMr } from '../gitlab/links';
import { boardOf } from './board';
import { handleClaude, isClaudeMessage } from './claude';
import { allViews } from './model';
import { handle, refreshSurfaces, registerContentScript, type Message } from './service';
import { load } from './store';
import { syncMine, syncTeam, type Deps } from './sync';

const api = chrome as unknown as ChromeApi;

// The red icon's pulse (X0): a frame every 350 ms while a watched MR is due soon or late. Not state:
// when the service worker stops, the next alarm or event finds the same board and starts it again.
let pulseTimer: ReturnType<typeof setInterval> | undefined;
let pulseFrame = 0;
function pulse(on: boolean): void {
  if (!on) {
    clearInterval(pulseTimer);
    pulseTimer = undefined;
    return;
  }
  if (pulseTimer !== undefined) return;
  pulseTimer = setInterval(() => {
    pulseFrame = (pulseFrame + 1) % ALERT_FRAME_COUNT;
    void chrome.action.setIcon({ path: iconPaths(true, pulseFrame) }).catch(() => undefined);
  }, 350);
}

// The one place the service worker reaches the network from: handed to the GitLab port and to the Claude tab's client.
const viaFetch: typeof fetch = (...args) => fetch(...args);

const deps: Deps = {
  pulse,
  chrome: api,
  now: () => new Date().toISOString(),
  gitlab: (settings) => createGitLab({ base: settings.base ?? '', http: createHttp({ chrome: api, base: settings.base ?? '', token: settings.token, fetch: viaFetch }), jiraBase: null }),
};

// One handler at a time, so two of them never write storage over each other. Not state: a restart loses nothing.
let tail: Promise<unknown> = Promise.resolve();
function serial<T>(work: () => Promise<T>): Promise<T> {
  const next = tail.then(work, work);
  tail = next.catch(() => undefined);
  return next;
}

const ALARMS = { mine: 2, team: 5, dispatch: 1 } as const;

async function start(): Promise<void> {
  await api.storage.local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' });
  // Created once: re-creating an alarm on every wake would postpone it for ever.
  for (const [name, minutes] of Object.entries(ALARMS)) if (!(await chrome.alarms.get(name))) await api.alarms.create(name, { periodInMinutes: minutes, delayInMinutes: 0.1 });
  const stored = await load(api);
  if (stored.settings.base) await registerContentScript(deps, stored.settings.base).catch(() => undefined);
  await serial(() => refreshSurfaces(deps));
}

chrome.runtime.onInstalled.addListener(() => void start());
chrome.runtime.onStartup.addListener(() => void start());

chrome.alarms.onAlarm.addListener((alarm) => {
  void serial(async () => {
    if (alarm.name === 'mine') await syncMine(deps);
    if (alarm.name === 'team') await syncTeam(deps);
    await refreshSurfaces(deps);
  });
});

const PAGE_MESSAGES = new Set(['page:mr', 'page:view', 'page:sidepanel', 'act']);
const PAGE_ACTS = new Set(['set_reviewer', 'take', 'reassign', 'dismiss', 'restore']);

async function openMr(url: string): Promise<number | undefined> {
  // One tab per MR: the tab that shows it, on whatever part, comes forward.
  const tab = (await chrome.tabs.query({ url: `${url.split('#')[0]}*` })).find((t) => sameMr(t.url, url));
  if (tab?.id !== undefined) {
    await chrome.tabs.update(tab.id, { active: true });
    if (tab.windowId !== undefined) await chrome.windows.update(tab.windowId, { focused: true }).catch(() => undefined);
    return tab.windowId;
  }
  return (await chrome.tabs.create({ url })).windowId;
}

async function fromPage(message: { type: string; key?: string; act?: string }, tabId: number | undefined): Promise<unknown> {
  if (message.type === 'page:view') {
    const stored = await load(api);
    const board = boardOf(stored, deps.now());
    const view = allViews(board).find((v) => v.key === message.key) ?? null;
    return { view, me: stored.settings.me?.username ?? '', mode: stored.settings.mode, tracked: view !== null };
  }
  if (message.type === 'page:sidepanel') {
    await api.storage.local.set({ focus: { key: message.key, sheet: null } });
    try {
      if (tabId !== undefined) await chrome.sidePanel.open({ tabId });
      return { ok: true };
    } catch {
      return { ok: false, error: 'Use the ▣ button in Balto\'s popup to open the side panel.' };
    }
  }
  if (message.type === 'act' && !PAGE_ACTS.has(message.act ?? '')) return { ok: false, error: 'Not from the page.' };
  const answer = await handle(deps, message as Message);
  return answer.ok ? { ok: true } : { ok: false, error: answer.error };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return undefined;
  const type = (message as { type?: string }).type ?? '';
  const fromExtensionPage = (sender.url ?? '').startsWith(`chrome-extension://${chrome.runtime.id}/`);
  if (isClaudeMessage(message)) {
    // UC-37 E4: only Balto's own pages talk to Claude Code, never a page of GitLab. These are not put
    // in line with the GitLab handlers: a reader of the conversation may be held for seconds.
    if (!fromExtensionPage) return undefined;
    void handleClaude({ chrome: api, fetch: viaFetch }, message).then(sendResponse, () => sendResponse({ ok: false, error: 'unreachable' }));
    return true;
  }
  if (!fromExtensionPage) {
    // The content script may only ask about the MR on its page and make the clicks the pill offers.
    if (!PAGE_MESSAGES.has(type)) return undefined;
    void serial(() => fromPage(message as { type: string }, sender.tab?.id)).then(sendResponse, (e: unknown) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  void serial(() => handle(deps, message as Message)).then(sendResponse, (e: unknown) => sendResponse({ ok: false, error: String(e) }));
  return true;
});

// X4: a click on the body opens the MR in GitLab and its card in the side panel; a button does what it says.
const surface: NoteSurface = {
  openMr,
  openPanel: async (windowId) => void (windowId !== undefined && (await chrome.sidePanel.open({ windowId }).catch(() => undefined))),
  openHome: async () => void (await chrome.tabs.create({ url: chrome.runtime.getURL('ui/app.html?view=full#home') })),
};
chrome.notifications.onClicked.addListener((id) => void serial(() => noteClicked(deps, surface, id, null)));
chrome.notifications.onButtonClicked.addListener((id, index) => void serial(() => noteClicked(deps, surface, id, index)));

void start();
