// The content script, registered only for the GitLab address the member allowed. It shows the pill
// on MR pages, tells the service worker which MR is open, and carries writes for the session (bridge).
import { gitlabPageOf } from '../gitlab/gitlab_url';
import type { MrView } from '../engine/model';
import type { BridgeRequest } from '../engine/http';
import { runWrite } from './bridge';
import { detectInstallation } from './detect';
import { renderPill, type PillInput } from './pill';

type MrAnswer = { view: MrView | null; me: string; mode: 'alone' | 'team' | null; tracked: boolean };

const base = detectInstallation()?.base ?? location.origin;
const host = document.createElement('balto-panel');
const shadow = host.attachShadow({ mode: 'open' });
const state = { open: false, busy: false, message: null as string | null };
let input: PillInput = { view: null, me: '', mode: null, tracked: false };
let currentKey: string | null = null;

const redraw = () =>
  renderPill(shadow, input, state, {
    async act(act, username) {
      if (!input.view) return 'Balto does not know this MR.';
      const answer = (await chrome.runtime.sendMessage({ type: 'act', act, key: input.view.key, username })) as { ok: boolean; error?: string };
      await refresh();
      return answer.ok ? null : (answer.error ?? 'GitLab did not accept this.');
    },
    async hide(act) {
      if (!input.view) return 'Balto does not know this MR.';
      const answer = (await chrome.runtime.sendMessage({ type: 'act', act, key: input.view.key })) as { ok: boolean; error?: string };
      await refresh();
      return answer.ok ? null : (answer.error ?? 'Balto could not do this.');
    },
    openSidePanel() {
      if (input.view) void chrome.runtime.sendMessage({ type: 'page:sidepanel', key: input.view.key });
    },
    reload: () => location.reload(),
  }, redraw);

async function refresh(): Promise<void> {
  const page = gitlabPageOf(base, location.href);
  if (!page || page.kind !== 'merge_request') {
    currentKey = null;
    input = { view: null, me: '', mode: null, tracked: false };
    redraw();
    return;
  }
  const key = `${page.projectPath}!${page.iid}`;
  if (key !== currentKey) {
    currentKey = key;
    state.open = false;
    state.message = null;
    // E1.4 AC1: an MR page read at once.
    await chrome.runtime.sendMessage({ type: 'page:mr', projectPath: page.projectPath, iid: page.iid }).catch(() => undefined);
  }
  const answer = (await chrome.runtime.sendMessage({ type: 'page:view', key }).catch(() => null)) as MrAnswer | null;
  input = answer ?? { view: null, me: '', mode: null, tracked: false };
  if (!document.documentElement.contains(host)) document.documentElement.append(host);
  redraw();
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return;
  const m = message as { type?: string };
  if (m.type === 'balto:gitlab-write') {
    void runWrite(message as BridgeRequest, base).then(sendResponse, (error: unknown) => sendResponse({ error: String(error) }));
    return true;
  }
  if (m.type === 'balto:changed') void refresh();
  return undefined;
});

// GitLab changes pages without loading them: follow the address.
let last = location.href;
setInterval(() => {
  if (location.href !== last) {
    last = location.href;
    void refresh();
  }
}, 1000);
void refresh();
