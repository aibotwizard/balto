// The content script on the team's GitLab (bundled into one file by build.mjs). Chrome runs it
// only on the address the member allowed (UC-01 A2). It touches the page's `chrome`, `fetch` and
// timers here and nowhere else.
import type { PanelMessage, PanelPrefs, PanelState } from '../../background/panel/panel.js';
import { setReviewerInGitLab } from '../readers/set_reviewer.js';
import { mountPanel } from './controller.js';

declare const chrome: { runtime: { sendMessage(message: PanelMessage): Promise<PanelState | PanelPrefs | undefined> } };

const flag = '__baltoPanel';
const marked = window as unknown as Record<string, boolean>;
if (!marked[flag]) {
  marked[flag] = true;
  const panel = mountPanel({
    doc: document,
    width: () => window.innerWidth,
    send: (message) => chrome.runtime.sendMessage(message),
    setReviewer: (csrfToken, target) => setReviewerInGitLab((url, init) => fetch(url, init), csrfToken, target),
    later: (run, ms) => void window.setTimeout(run, ms),
  });
  // UC-24 A3: again when the tab is shown, and about once a minute while it is visible.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void panel.refresh();
  });
  window.setInterval(() => {
    if (document.visibilityState === 'visible') void panel.refresh();
  }, panel.refreshEveryMs);
  // GitLab changes the address without a page load when the member moves between an MR's tabs.
  window.addEventListener('popstate', () => void panel.refresh());
}
