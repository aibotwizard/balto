// The Inbox (UX section 12.13): one entry for each MR. What happened, with the icon of the moment;
// the MR as a link; how it stands now as small pills; and the actions the MR allows now, through
// the same row as on Home.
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
};

const sentence = (e: InboxEntry): string => e.event ?? e.title;
const groupId = (g: InboxGroup): string => g.mr ?? g.entries[0]?.id ?? '';

function eventLine(e: InboxEntry, s: Snapshot, unread: boolean): HTMLElement {
  return h('span', { class: 'evline' }, h('span', { class: 'evicon' }, icon(MOMENT[e.kind ?? ''] ?? 'bell', { size: 14 })), h('b', { class: 'grow' }, sentence(e)), h('span', { class: 'small muted' }, ago(e.at, s.now)), unread ? h('i', { class: 'dot', role: 'img', 'aria-label': 'unread' }) : null);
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
  const header = eventLine(first, s, g.unread);
  if (g.view) {
    // A dismissed MR keeps its entries, dimmed, with "Restore" as their one action (in "More").
    return mrRow(g.view, rowContext(s, ui), a, { list: 'inbox', variant: 'compact', pills: true, header, footer: earlier(g, s, ui, a), dim: g.view.dismissedAt !== null });
  }
  // Nothing is left to do: merged, closed, or no longer shown. Dimmed, with no action.
  const about = g.mr ? h('span', { class: 'small muted' }, `${first.mrTitle ?? g.mr} · ${first.message} · no longer open`) : h('span', { class: 'small muted' }, first.message);
  const queue = g.mr === null ? h('span', { class: 'rowbar' }, h('button', { class: 'btn sm', 'data-fid': `inbox|${groupId(g)}:queue`, onclick: () => a.go('home') }, 'Open the queue')) : null;
  return h('div', { class: `row ${g.settled ? 'dimrow' : ''}`, role: 'listitem' }, h('div', { class: 'rowtext' }, header, about, queue, earlier(g, s, ui, a)));
}

export function inbox(s: Snapshot, ui: UiState, a: AppActions): HTMLElement {
  const root = h('div', { class: 'stack' }, h('h2', {}, 'Inbox'));
  if (s.inbox.length === 0) return append(root, h('p', { class: 'banner' }, 'Nothing was shown in the last 14 days.'));
  const groups = ui.inboxOnlyMine ? s.inbox.filter((g) => g.needsMe) : s.inbox;
  append(
    root,
    h('div', { class: 'inboxhead' }, h('p', { class: 'small muted grow' }, `What Balto showed you in the last 14 days, kept in ${here(s)}. Each entry shows the MR as it stands now.`), h('button', { class: `btn sm toggle`, 'aria-pressed': String(ui.inboxOnlyMine), 'data-fid': 'only-mine', onclick: () => a.inboxOnlyMine(!ui.inboxOnlyMine) }, 'Only what needs me')),
    groups.length > 0 ? h('div', { class: 'card inbox', role: 'list', 'aria-label': 'Inbox' }, ...groups.map((g) => entry(g, s, ui, a))) : h('p', { class: 'banner' }, 'Nothing in the Inbox needs you now.'),
  );
  return root;
}
