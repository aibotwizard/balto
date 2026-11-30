// The popup's controller: asks the service worker for the snapshot and passes clicks on.
// UC-28 step 2: Chrome's question for the address is asked here, during the member's click.
import { detectInstallation } from '../../content/detect';
import type { Snapshot } from '../../engine/service';
import { applyTheme } from '../dom';
import { dayAndTime } from '../../words';
import { focusMenu } from '../menu';
import { openFullView, openInGitLab, openSidePanel, send } from '../transport';
import { renderPopup, type Detected, type PopupActions, type PopupState } from './view';

const root = document.getElementById('root') as HTMLElement;
let snapshot: Snapshot | null = null;
const state: PopupState = { detected: null, denied: false, greeted: false, busy: null, error: null, toast: null, menu: null, justSetUp: false };

const draw = () => {
  applyTheme(snapshot?.theme);
  renderPopup(root, snapshot, state, actions);
};

async function run(busy: string | null, work: () => ReturnType<typeof send>, toast?: string): Promise<boolean> {
  state.busy = busy;
  state.menu = null;
  state.error = null;
  state.toast = null;
  draw();
  const answer = await work();
  snapshot = answer.snapshot;
  state.busy = null;
  if (!answer.ok) state.error = answer.error;
  else if (toast) state.toast = toast;
  draw();
  return answer.ok;
}

async function detect(): Promise<Detected> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) return { notGitLab: true };
  try {
    const [result] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: detectInstallation });
    const found = result?.result;
    return found && found.kind === 'gitlab' ? { base: found.base } : { notGitLab: true };
  } catch {
    return { notGitLab: true };
  }
}

const actions: PopupActions = {
  async useGitLab(base) {
    const granted = await chrome.permissions.request({ origins: [`${base}/*`] });
    if (!granted) {
      state.denied = true;
      draw();
      return;
    }
    state.denied = false;
    await run('Reading GitLab…', () => send({ type: 'setup:use', base }));
  },
  retrySignIn: () => void run('Reading GitLab…', () => send({ type: 'setup:signin' })),
  openGitLab: () => void (snapshot?.base ? chrome.tabs.create({ url: snapshot.base }) : undefined),
  greet() {
    state.greeted = true;
    draw();
  },
  chooseAlone: () => void run('Reading your merge requests…', () => send({ type: 'setup:alone' }), 'Showing only your merge requests').then((ok) => ((state.justSetUp = ok), draw())),
  chooseSpace: (path) => void run(`Reading ${path}…`, () => send({ type: 'setup:space', path }), 'You are in your team').then((ok) => ((state.justSetUp = ok), draw())),
  setUpSpace: () => void openFullView('space').then(() => window.close()),
  row: {
    open: (url) => void openInGitLab(url).then(() => window.close()),
    toggle: () => undefined,
    menu(id) {
      state.menu = id;
      draw();
      if (id) focusMenu(root, id);
    },
    act: (message, said) => void run('Asking GitLab…', () => send(message), said),
    // The popup holds no sheet: what needs one continues in the side panel, on that MR.
    sheet: (key) => void showInSidePanel(key),
    inSidePanel: (key) => void showInSidePanel(key),
    dismiss: (view) => void run(null, () => send({ type: 'act', act: 'dismiss', key: view.key }), view.onMe && view.role === 'reviewer' ? `!${view.iid} is dismissed. You are still its reviewer in GitLab.` : `!${view.iid} is dismissed. Restore it in the side panel.`),
    restore: (view) => void run(null, () => send({ type: 'act', act: 'restore', key: view.key }), 'Back in your list'),
    snooze: (view, until) => void run(null, () => send({ type: 'act', act: 'snooze', key: view.key, until }), until ? `Hidden until ${dayAndTime(until)}` : 'Back in your list'),
    copy: (text, said) => void navigator.clipboard.writeText(text).then(() => ((state.toast = said), (state.menu = null), draw()), () => ((state.error = 'Chrome did not allow copying.'), draw())),
  },
  openSidePanel: (tab) =>
    void (async () => {
      if (tab) await send({ type: 'focus', key: null });
      if (await openSidePanel()) window.close();
      else await openFullView('home');
    })(),
  openFullView: (screen) => void openFullView(screen).then(() => window.close()),
  refresh: () => void run(null, () => send({ type: 'refresh' })),
  setAvailability: (value) => void run(null, () => send({ type: 'availability', availability: { state: value as 'available' | 'at_capacity' | 'away', until: null } }), snapshot?.mode === 'team' ? 'Saved for your team' : undefined),
};

async function showInSidePanel(key: string): Promise<void> {
  await send({ type: 'focus', key });
  if (await openSidePanel()) window.close();
  else await openFullView('home');
}

// A click outside an open menu closes it.
document.addEventListener('click', (event) => {
  if (!state.menu || (event.target as HTMLElement).closest?.('[role="menu"], [data-menu-button]')) return;
  state.menu = null;
  draw();
});

async function start(): Promise<void> {
  draw();
  const answer = await send({ type: 'snapshot' });
  snapshot = answer.snapshot;
  if (snapshot.setup === 'address') state.detected = await detect();
  draw();
  if (snapshot.setup === 'ready') {
    const fresh = await send({ type: 'refresh' });
    snapshot = fresh.snapshot;
    draw();
  }
}

void start();
