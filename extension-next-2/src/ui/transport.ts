// How the views reach their host (plan E3.1). In Chrome the host is the extension itself: messages
// to the service worker, tabs, the side panel. In VS Code the view sets its own host before the
// screens start (src/vscode/webview/main.ts). The screens only know this file.
import type { ClaudeAnswer, ClaudeMessage } from '../engine/claude';
import type { Answer, Message } from '../engine/service';
import { mrRootOf, sameMr } from '../gitlab/links';

export type ViewStart = { view: 'panel' | 'full'; route: string };

export interface ViewHost {
  send(message: Message): Promise<Answer>;
  /** Opens a page of GitLab or Jira. */
  openInGitLab(url: string): Promise<void>;
  openFullView(screen?: string): Promise<void>;
  openSidePanel(): Promise<boolean>;
  /** Which width this page is, and the screen it starts on. */
  start(): ViewStart;
  /** The full view shows another screen: kept, so a reload returns to it. */
  routeChanged(route: string): void;
  /** Something Balto keeps has changed. */
  onChanged(listener: () => void): void;
  /** The MR the member has open beside the panel: a browser tab in Chrome, the branch checked out in VS Code. */
  activeMrUrl(): Promise<string | null>;
  onActiveMr(listener: () => void): void;
  /** The host asks for a screen: VS Code's title bar and commands. Chrome never does. */
  onGo(listener: (route: string) => void): void;
  copy(text: string): Promise<void>;
  /** A question answered with yes or no before something that cannot be undone. */
  confirm(question: string): Promise<boolean>;
  /** UC-37: the Claude tab's messages. Only Chrome has the tab. */
  claude(message: ClaudeMessage): Promise<ClaudeAnswer>;
  /** Asks the browser to allow an address. To be called during the member's click, before anything is awaited. */
  allowAddress(pattern: string): Promise<boolean>;
  /**
   * UC-36 A5, VS Code only: the host asks for a GitLab access token in its own box, or removes it.
   * The view never holds the token. Null when the member closed the box. Chrome has none: its token is a field of Settings.
   */
  gitlabToken?(action: 'set' | 'remove'): Promise<Answer | null>;
}

/**
 * Opens a page of GitLab. One tab per MR (UX section 12.4): a tab that already shows the MR, on
 * whatever part, comes forward and moves to the part asked for. Otherwise a new tab opens.
 */
async function openTab(url: string): Promise<void> {
  const root = mrRootOf(url);
  const target = url.split('#')[0] ?? url;
  const tabs = await chrome.tabs.query({ url: `${root ?? target}*` }).catch(() => [] as chrome.tabs.Tab[]);
  const tab = tabs.find((t) => (root ? sameMr(t.url, url) : (t.url ?? '').split(/[?#]/)[0] === target));
  if (tab?.id !== undefined) {
    const shown = (tab.url ?? '').split(/[?#]/)[0]?.replace(/\/+$/, '');
    await chrome.tabs.update(tab.id, shown === target ? { active: true } : { active: true, url });
    if (tab.windowId !== undefined) await chrome.windows.update(tab.windowId, { focused: true }).catch(() => undefined);
    return;
  }
  await chrome.tabs.create({ url });
}

const chromeHost: ViewHost = {
  send: async (message) => (await chrome.runtime.sendMessage(message)) as Answer,
  openInGitLab: openTab,
  async openFullView(screen = 'home') {
    const url = chrome.runtime.getURL(`ui/app.html?view=full#${screen}`);
    const existing = await chrome.tabs.query({ url: chrome.runtime.getURL('ui/app.html*') }).catch(() => [] as chrome.tabs.Tab[]);
    const tab = existing.find((t) => t.url?.includes('view=full'));
    if (tab?.id !== undefined) {
      await chrome.tabs.update(tab.id, { active: true, url });
      return;
    }
    await chrome.tabs.create({ url });
  },
  async openSidePanel() {
    try {
      const win = await chrome.windows.getCurrent();
      if (win.id === undefined) return false;
      await chrome.sidePanel.open({ windowId: win.id });
      return true;
    } catch {
      return false;
    }
  },
  start: () => ({ view: new URLSearchParams(location.search).get('view') === 'full' ? 'full' : 'panel', route: location.hash.slice(1) || 'home' }),
  routeChanged: (route) => history.replaceState(null, '', `#${route}`),
  onChanged: (listener) => chrome.storage.onChanged.addListener(listener),
  async activeMrUrl() {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
    return tab?.url ?? null;
  },
  onActiveMr(listener) {
    chrome.tabs.onActivated.addListener(listener);
    chrome.tabs.onUpdated.addListener((_id, change) => {
      if (change.url || change.status === 'complete') listener();
    });
  },
  onGo: () => undefined,
  copy: (text) => navigator.clipboard.writeText(text),
  confirm: async (question) => confirm(question),
  claude: async (message) => ((await chrome.runtime.sendMessage(message)) as ClaudeAnswer | undefined) ?? { ok: false, error: 'not_connected' },
  allowAddress: (pattern) => chrome.permissions.request({ origins: [pattern] }),
};

let host: ViewHost = chromeHost;

/** Called once, before the screens start, by a host that is not Chrome. */
export function setHost(next: ViewHost): void {
  host = next;
}

export const send = (message: Message): Promise<Answer> => host.send(message);
export const openInGitLab = (url: string): Promise<void> => host.openInGitLab(url);
export const openFullView = (screen = 'home'): Promise<void> => host.openFullView(screen);
export const openSidePanel = (): Promise<boolean> => host.openSidePanel();
export const viewStart = (): ViewStart => host.start();
export const routeChanged = (route: string): void => host.routeChanged(route);
export const onChanged = (listener: () => void): void => host.onChanged(listener);
export const activeMrUrl = (): Promise<string | null> => host.activeMrUrl();
export const onActiveMr = (listener: () => void): void => host.onActiveMr(listener);
export const onGo = (listener: (route: string) => void): void => host.onGo(listener);
export const copyText = (text: string): Promise<void> => host.copy(text);
export const confirmIt = (question: string): Promise<boolean> => host.confirm(question);
export const claude = (message: ClaudeMessage): Promise<ClaudeAnswer> => host.claude(message);
export const allowAddress = (pattern: string): Promise<boolean> => host.allowAddress(pattern);
export const askGitLabToken = (action: 'set' | 'remove'): Promise<Answer | null> => (host.gitlabToken ? host.gitlabToken(action) : Promise.resolve(null));
