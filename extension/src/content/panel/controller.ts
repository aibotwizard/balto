// Puts the Balto panel on GitLab's MR page (X3) and keeps it current. It asks the background for
// everything it shows, and sends it the member's choices. It never calls Balto and never sees
// the token. Its one call to GitLab is "Set as reviewer", after the member's click.
import type { PanelMessage, PanelPrefs, PanelState } from '../../background/panel/panel.js';
import { watchClicks } from '../clicks/clicks.js';
import { csrfTokenOf } from '../readers/gitlab_controls.js';
import type { ReviewerTarget } from '../readers/set_reviewer.js';
import { PANEL_CSS } from './styles.js';
import { NO_UI, renderPanel, type PanelActions, type Ui } from './view.js';

export type PanelPage = {
  doc: Document;
  width: () => number;
  /** A message to the extension's background, and its answer. */
  send: (message: PanelMessage) => Promise<PanelState | PanelPrefs | undefined>;
  setReviewer: (csrfToken: string | null, target: ReviewerTarget) => Promise<boolean>;
  later: (run: () => void, ms: number) => void;
};

const NARROW_PX = 900;
const ASK_AGAIN_MS = 2500; // while Balto has not seen the MR yet
const ASK_AGAIN_TIMES = 6;
const REFRESH_MS = 60_000;
/** Balto works an observation a moment after it arrives: after a click the panel asks again at these moments. */
const AFTER_CLICK_MS: readonly number[] = [2000, 6000, 15_000];
const SKELETON_MS = 300;

const isState = (answer: unknown): answer is PanelState => typeof answer === 'object' && answer !== null && typeof (answer as { kind?: unknown }).kind === 'string';

export function mountPanel(page: PanelPage) {
  const { doc } = page;
  const host = doc.createElement('balto-panel');
  // Closed: GitLab's scripts cannot reach in, and neither side's styles reach the other.
  const root = host.attachShadow({ mode: 'closed' });
  const style = doc.createElement('style');
  style.textContent = PANEL_CSS;
  const slot = doc.createElement('div');
  root.append(style, slot);

  let state: PanelState | null = null;
  let ui: Ui = { ...NO_UI, narrow: page.width() < NARROW_PX };
  let asks = 0;

  function draw(): void {
    const node = state ? renderPanel(doc, state, ui, actions) : null;
    slot.replaceChildren(...(node ? [node] : []));
    if (!node) host.remove();
    // After GitLab's own content, so that it follows it for the keyboard and a screen reader.
    else if (doc.body.lastElementChild !== host) doc.body.append(host);
    if (node) host.dataset.side = node.dataset.side ?? 'right';
  }

  function show(answer: unknown): void {
    if (!isState(answer)) return;
    state = answer;
    ui = { ...ui, busy: false };
    draw();
    // The page's own read is on its way to Balto: ask again shortly, a few times.
    if (answer.kind === 'unknown' && asks < ASK_AGAIN_TIMES) {
      asks += 1;
      page.later(() => void ask({ type: 'panel' }), ASK_AGAIN_MS);
    }
  }

  async function ask(message: PanelMessage, opening: Partial<Ui> = {}): Promise<void> {
    ui = { ...ui, ...opening, busy: true };
    if (state) draw();
    try {
      show(await page.send(message));
      if (message.type === 'panel_clicked') for (const ms of AFTER_CLICK_MS) page.later(() => void quietly(), ms);
    } catch {
      // The extension was reloaded or switched off under the page: leave GitLab's page alone.
      ui = { ...ui, busy: false };
      if (state) draw();
    }
  }

  /** Asks again unless the member has something open or an answer is awaited. */
  const quietly = (): Promise<void> => (ui.busy || ui.plan || ui.handOff ? Promise.resolve() : ask({ type: 'panel' }));

  const actions: PanelActions = {
    savePlan: (mode, people) => void ask({ type: 'panel_plan', mode, people }, { plan: null }),
    act: (action) => void ask({ type: 'panel_action', ...action }, { handOff: null }),
    setReviewer: () => {
      if (state?.kind !== 'shown' || !state.view.setReviewer) return;
      const target = { ...state.gitlab, username: state.view.setReviewer.username };
      ui = { ...ui, busy: true, setReviewerFailed: false };
      draw();
      void page.setReviewer(csrfTokenOf(doc), target).then((done) => {
        // What the panel shows next is what GitLab shows after the write, read by the background.
        if (done) return ask({ type: 'panel_clicked' });
        ui = { ...ui, busy: false, setReviewerFailed: true };
        draw();
        return undefined;
      });
    },
    setPrefs: (prefs) => {
      if (state && state.kind !== 'hidden') state = { ...state, prefs: { ...state.prefs, ...prefs } };
      draw();
      void page.send({ type: 'panel_prefs', ...prefs }).catch(() => undefined);
    },
    setUi: (change) => {
      ui = { ...ui, ...change };
      draw();
    },
  };

  // UC-24 A2: a click on one of GitLab's controls says only that GitLab may have changed.
  watchClicks(doc, () => void ask({ type: 'panel_clicked' }));
  // Foundations 7.1: a skeleton only when the answer takes longer than 300 ms.
  page.later(() => {
    if (state === null) {
      state = { kind: 'unknown', prefs: { collapsed: null, side: 'right' } };
      draw();
    }
  }, SKELETON_MS);
  void ask({ type: 'panel' });

  return {
    root,
    /** The clock is the server's: the panel asks again, it does not count down by itself. */
    refresh: quietly,
    refreshEveryMs: REFRESH_MS,
  };
}
