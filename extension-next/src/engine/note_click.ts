// A click on a notification (UX section 7): its body, or one of its buttons. The same in Chrome and
// in VS Code; what differs is how the host shows the MR and the panel, which it hands in.
import { boardOf } from './board';
import { NOTE_PREFIX, noteButtons } from './dispatcher';
import { handle } from './service';
import { load } from './store';
import type { Deps } from './sync';

export type NoteSurface = {
  /** Shows the MR's page in GitLab. Returns where the panel belongs (in Chrome, the window), if anywhere. */
  openMr(url: string, forSheet: boolean): Promise<number | undefined>;
  /** Opens the panel, which then shows the MR kept as the focus. */
  openPanel(where: number | undefined): Promise<void>;
  /** The queue itself: for the digest, and for a notification about nothing Balto knows any more. */
  openHome(): Promise<void>;
};

/** `button` null is a click on the body (X4): the MR in GitLab and its row in the panel. */
export async function noteClicked(deps: Deps, surface: NoteSurface, id: string, button: number | null): Promise<void> {
  if (!id.startsWith(NOTE_PREFIX)) return;
  const { mr, buttons } = await noteButtons(deps, id);
  const does = button === null ? null : buttons[button];
  await deps.chrome.notifications.clear(id);
  if (!mr || does === 'queue') return surface.openHome();
  if (does === 'wait') return;
  const stored = await load(deps.chrome);
  const url = stored.cache.mrs[mr]?.observation.webUrl;
  if (does === 'set_reviewer' || does === 'reassign') {
    // A click on the button is the member's click: the write may go. On failure the card says why.
    const username = boardOf(stored, deps.now()).mine.find((v) => v.key === mr)?.suggestion?.username;
    if (username && (await handle(deps, { type: 'act', act: does, key: mr, username })).ok) return;
  }
  // "Choose" and "Choose someone" open the list of people who can take the review.
  const sheet = does === 'commit' ? 'commit' : does === 'cant_review' ? 'cant' : does === 'choose' ? 'someone' : null;
  await deps.chrome.storage.local.set({ focus: { key: mr, sheet } });
  const where = url ? await surface.openMr(url, sheet !== null) : undefined;
  if ((sheet || button === null) && where !== undefined) await surface.openPanel(where);
}
