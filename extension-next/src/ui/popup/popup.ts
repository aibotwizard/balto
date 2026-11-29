// The popup's controller: asks the service worker for the snapshot and passes clicks on.
// UC-28 step 2: Chrome's question for the address is asked here, during the member's click.
import { detectInstallation } from '../../content/detect';
import type { Snapshot } from '../../engine/service';
import { applyTheme } from '../dom';
import { openFullView, openInGitLab, openSidePanel, send } from '../transport';
import { renderPopup, type Detected, type PopupActions, type PopupState } from './view';

const root = document.getElementById('root') as HTMLElement;
let snapshot: Snapshot | null = null;
const state: PopupState = { detected: null, denied: false, greeted: false, busy: null, error: null, toast: null };

const draw = () => {
  applyTheme(snapshot?.theme);
  renderPopup(root, snapshot, state, actions);
};

async function run(busy: string | null, work: () => ReturnType<typeof send>, toast?: string): Promise<boolean> {
  state.busy = busy;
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
  chooseAlone: () => void run('Reading your merge requests…', () => send({ type: 'setup:alone' }), 'Showing only your merge requests'),
  chooseSpace: (path) => void run(`Reading ${path}…`, () => send({ type: 'setup:space', path }), 'You are in your team'),
  setUpSpace: () => void openFullView('space').then(() => window.close()),
  openMr: (view) => void openInGitLab(view.webUrl).then(() => window.close()),
  setReviewer: (view, username) => void run('Setting the reviewer in GitLab…', () => send({ type: 'act', act: view.actions.includes('reassign') ? 'reassign' : 'set_reviewer', key: view.key, username }), 'Set in GitLab'),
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
