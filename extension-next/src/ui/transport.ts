// The views talk to the service worker by message (plan E3.1: the transport of the extension).
import type { Answer, Message } from '../engine/service';
import { mrRootOf, sameMr } from '../gitlab/links';

export async function send(message: Message): Promise<Answer> {
  return (await chrome.runtime.sendMessage(message)) as Answer;
}

/**
 * Opens a page of GitLab. One tab per MR (UX section 12.4): a tab that already shows the MR, on
 * whatever part, comes forward and moves to the part asked for. Otherwise a new tab opens.
 */
export async function openInGitLab(url: string): Promise<void> {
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

export async function openFullView(screen = 'home'): Promise<void> {
  const url = chrome.runtime.getURL(`ui/app.html?view=full#${screen}`);
  const existing = await chrome.tabs.query({ url: chrome.runtime.getURL('ui/app.html*') }).catch(() => [] as chrome.tabs.Tab[]);
  const tab = existing.find((t) => t.url?.includes('view=full'));
  if (tab?.id !== undefined) {
    await chrome.tabs.update(tab.id, { active: true, url });
    return;
  }
  await chrome.tabs.create({ url });
}

export async function openSidePanel(): Promise<boolean> {
  try {
    const win = await chrome.windows.getCurrent();
    if (win.id === undefined) return false;
    await chrome.sidePanel.open({ windowId: win.id });
    return true;
  } catch {
    return false;
  }
}
