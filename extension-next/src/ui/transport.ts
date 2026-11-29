// The views talk to the service worker by message (plan E3.1: the transport of the extension).
import type { Answer, Message } from '../engine/service';

export async function send(message: Message): Promise<Answer> {
  return (await chrome.runtime.sendMessage(message)) as Answer;
}

/** Opens an MR in GitLab: the tab that shows it, the current tab when it is a GitLab page, else a new tab. */
export async function openInGitLab(url: string): Promise<void> {
  const existing = await chrome.tabs.query({ url: `${url.split('#')[0]}*` }).catch(() => [] as chrome.tabs.Tab[]);
  const tab = existing[0];
  if (tab?.id !== undefined) {
    await chrome.tabs.update(tab.id, { active: true });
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
