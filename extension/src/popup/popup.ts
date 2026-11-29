// Wires the popup's view to Chrome and the background. The token is handed over once and the
// field cleared. Reading the current tab uses the access Chrome grants on the click on the icon.
import type { ChromeApi } from '../chrome.js';
import type { AddressAnswer, ConnectAnswer } from '../background/service.js';
import type { Status } from '../background/status.js';
import { detectInstallation } from '../content/detect/detect.js';
import { serverPattern } from '../server_address.js';
import type { PageInfo } from './address_view.js';
import { renderPopup } from './view.js';

declare const chrome: ChromeApi;

const pattern = serverPattern;

async function currentPage(): Promise<PageInfo> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined || !/^https?:/.test(tab.url ?? 'https:')) return { kind: 'restricted' };
  try {
    const [frame] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: detectInstallation });
    // Chrome sends only the function's own source, which is why detectInstallation imports nothing.
    return frame?.result ? { kind: 'detected', detected: frame.result } : { kind: 'neither' };
  } catch {
    return { kind: 'restricted' };
  }
}

async function hasAccess(base: string | null | undefined): Promise<boolean | null> {
  return base ? chrome.permissions.contains({ origins: [pattern(base)] }) : null;
}

const root = document.getElementById('root');
if (root) {
  const status = (await chrome.runtime.sendMessage({ type: 'status' })) as Status;
  const [page, gitlab, jira, balto] = await Promise.all([
    status.connection ? currentPage() : Promise.resolve(null),
    hasAccess(status.connection?.gitlabUrl),
    hasAccess(status.connection?.jiraUrl),
    hasAccess(status.baltoUrl),
  ]);
  renderPopup(root, status, { now: new Date(), page, access: { gitlab, jira, balto } }, {
    // ROADMAP R13: the view already asked Chrome for exactly this address during the click.
    connect: async (server, token, acceptUnprotected) =>
      (await chrome.runtime.sendMessage({ type: 'connect', server, token, acceptUnprotected })) as ConnectAnswer,
    openBalto: (url) => void chrome.tabs.create({ url }),
    requestAccess: (base) => chrome.permissions.request({ origins: [pattern(base)] }),
    openGitLab: (base) => void chrome.tabs.create({ url: base }),
    setBackgroundRefresh: async (on) => (await chrome.runtime.sendMessage({ type: 'set_background_refresh', on })) as Status,
    disconnect: async () => (await chrome.runtime.sendMessage({ type: 'disconnect' })) as Status,
    importHistory: async (projectPath) => (await chrome.runtime.sendMessage({ type: 'import_history', projectPath })) as Status,
    setAddress: async (kind, base, acceptUnprotected) =>
      (await chrome.runtime.sendMessage({ type: 'set_address', kind, base, acceptUnprotected })) as AddressAnswer,
  });
}
