// The Inbox (UX section 12.13): one entry for each MR. What happened, with the icon of the moment;
// the MR as a link; how it stands now as small pills; and the actions the MR allows now, through
// the same row as on Home. The comments on the member's MRs are under the filter "Comments" only
// (UC-09 A6): the engine marks their groups and counts them; the view only chooses which to show.
import type { InboxEntry, InboxGroup } from '../../engine/model';
import type { Snapshot } from '../../engine/service';
import { ago } from '../../words';
import { append, h } from '../dom';
import { here } from '../host';
import { icon, type IconName } from '../icons';
import { mrRow } from '../row';
import { rowContext } from './home';
import type { AppActions, UiState } from './types';

/** The icon of each moment: what kind of entry it is, without reading the sentence. */
const MOMENT: Record<string, IconName> = {
  assigned: 'tray',
  urgent: 'flag',
  due_soon: 'clock',
  target_missed: 'alarm',
  nudged: 'alarm',
  commitment_missed: 'flag',
  needs_reviewer: 'nobody',
  reassign_offer: 'swap',
  changes_requested: 'pencil',
  approved: 'check',
  author_idle: 'clock',
  unmerged: 'merge',
  digest: 'list',
  weekend: 'calendar',
  comments: 'chat',
};

const sentence = (e: InboxEntry): string => e.event ?? e.title;
const groupId = (g: InboxGroup): string => g.id;

/** UC-09 A6: how many comments of the MR are unresolved now. */
const openTag = (n: number): HTMLElement => h('span', { class: `tag${n === 0 ? ' no' : ''}` }, n === 0 ? 'All resolved' : `${n} unresolved`);

function eventLine(e: InboxEntry, s: Snapshot, unread: boolean, extra: HTMLElement | null = null): HTMLElement {
  return h('span', { class: 'evline' }, h('span', { class: 'evicon' }, icon(MOMENT[e.kind ?? ''] ?? 'bell', { size: 14 })), h('b', { class: 'grow' }, sentence(e)), extra, h('span', { class: 'small muted' }, ago(e.at, s.now)), unread ? h('i', { class: 'dot', role: 'img', 'aria-label': 'unread' }) : null);
}

function earlier(g: InboxGroup, s: Snapshot, ui: UiState, a: AppActions): HTMLElement | null {
  const rest = g.entries.slice(1);
  if (rest.length === 0) return null;
  const id = groupId(g);
  const open = ui.inboxEarlier === id;
  return h(
    'div',
    { class: 'earlier' },
    h('button', { class: 'link small', 'aria-expanded': String(open), 'data-fid': `earlier|${id}`, onclick: () => a.inboxEarlier(open ? null : id) }, `${rest.length} earlier`, icon(open ? 'up' : 'down', { size: 12 })),
    open ? h('ul', { class: 'evlist' }, ...rest.map((e) => h('li', { class: 'small' }, h('span', { class: 'evicon' }, icon(MOMENT[e.kind ?? ''] ?? 'bell', { size: 12 })), h('span', { class: 'grow' }, sentence(e)), h('span', { class: 'muted' }, ago(e.at, s.now))))) : null,
  );
}

function entry(g: InboxGroup, s: Snapshot, ui: UiState, a: AppActions): HTMLElement {
  const first = g.entries[0] as InboxEntry;
  const header = eventLine(first, s, g.unread, g.comments === null ? null : openTag(g.comments));
  if (g.view) {
    // A dismissed MR keeps its entries, dimmed, with "Restore" as their one action (in "More").
    // Comments that are all resolved leave nothing to do: dimmed too.
    return mrRow(g.view, rowContext(s, ui), a, { list: g.comments === null ? 'inbox' : 'comments', variant: 'compact', pills: true, header, footer: earlier(g, s, ui, a), dim: g.view.dismissedAt !== null || g.settled });
  }
  // Nothing is left to do: merged, closed, or no longer shown. Dimmed, with no action.
  const about = g.mr ? h('span', { class: 'small muted' }, `${first.mrTitle ?? g.mr} · ${first.message} · no longer open`) : h('span', { class: 'small muted' }, first.message);
  const queue = g.mr === null ? h('span', { class: 'rowbar' }, h('button', { class: 'btn sm', 'data-fid': `inbox|${groupId(g)}:queue`, onclick: () => a.go('home') }, 'Open the queue')) : null;
  return h('div', { class: `row ${g.settled ? 'dimrow' : ''}`, role: 'listitem' }, h('div', { class: 'rowtext' }, header, about, queue, earlier(g, s, ui, a)));
}

/** UC-09 A6: the filter "Comments": its icon, the number of unresolved comments now, and a dot while one of its entries is unread. */
function commentsFilter(s: Snapshot, ui: UiState, a: AppActions): HTMLElement {
  const n = s.comments.open;
  return h(
    'button',
    { class: 'btn sm toggle', 'aria-pressed': String(ui.inboxComments === true), 'aria-label': `Comments, ${n} unresolved${s.comments.unread ? ', new' : ''}`, 'data-fid': 'inbox-comments', onclick: () => a.inboxComments(ui.inboxComments !== true) },
    icon('chat', { size: 14 }),
    'Comments',
    h('span', { class: `tag${n === 0 ? ' no' : ''}` }, String(n)),
    s.comments.unread ? h('i', { class: 'dot', role: 'img', 'aria-label': 'unread' }) : null,
  );
}

export function inbox(s: Snapshot, ui: UiState, a: AppActions): HTMLElement {
  const root = h('div', { class: 'stack' }, h('h2', {}, 'Inbox'));
  const comments = ui.inboxComments === true;
  // The comments are not in the Inbox by default: only under their filter.
  const shown = s.inbox.filter((g) => (g.comments !== null) === comments);
  const groups = ui.inboxOnlyMine ? shown.filter((g) => g.needsMe) : shown;
  const about = comments
    ? 'Comments others started on your MRs that can be resolved, in the last 14 days. The number is how many are unresolved now; Balto keeps no text of them.'
    : `What Balto showed you in the last 14 days, kept in ${here(s)}. Each entry shows the MR as it stands now.`;
  const empty = comments ? 'Nobody started a comment on your MRs in the last 14 days.' : 'Nothing was shown in the last 14 days.';
  append(
    root,
    h('div', { class: 'inboxhead' }, h('p', { class: 'small muted grow' }, about), h('span', { class: 'filters' }, h('button', { class: `btn sm toggle`, 'aria-pressed': String(ui.inboxOnlyMine), 'data-fid': 'only-mine', onclick: () => a.inboxOnlyMine(!ui.inboxOnlyMine) }, 'Only what needs me'), commentsFilter(s, ui, a))),
    shown.length === 0 ? h('p', { class: 'banner' }, empty) : groups.length > 0 ? h('div', { class: 'card inbox', role: 'list', 'aria-label': comments ? 'Comments' : 'Inbox' }, ...groups.map((g) => entry(g, s, ui, a))) : h('p', { class: 'banner' }, 'Nothing in the Inbox needs you now.'),
  );
  return root;
}
