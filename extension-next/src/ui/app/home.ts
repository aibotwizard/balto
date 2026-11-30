// Home (UX sections 5, 8 and 12): the lists, each MR as a row with its own actions, and at the end
// "Snoozed" and "Dismissed". Compact in the side panel (tabs), Expanded in the full view (columns).
import type { MrView } from '../../engine/model';
import type { Snapshot } from '../../engine/service';
import { ago, dayAndTime, hostOf, timeOfDay } from '../../words';
import { append, gitlabLink, h, iconButton } from '../dom';
import { icon } from '../icons';
import { hiddenRow, mrRow, type RowContext, type RowOptions } from '../row';
import type { AppActions, UiState } from './types';

/** Above how many rows the side panel offers the filter (UX section 12.8). */
const FILTER_FROM = 7;

export function rowContext(s: Snapshot, ui: UiState): RowContext {
  return { me: s.me?.username ?? '', now: s.now, team: s.mode === 'team', busy: ui.busy !== null, snoozeUntil: s.commitChoices[s.commitChoices.length - 1]?.by ?? null, openKey: ui.openKey, menu: ui.menu, onTabKey: ui.view === 'panel' ? ui.onTabKey : null };
}

/** The filter: by reference, title, project, author and ticket, in this browser, with no request. */
export function matches(v: MrView, filter: string): boolean {
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const text = `!${v.iid} ${v.title} ${v.projectPath} ${v.author.name} ${v.author.username} ${v.ticket ?? ''} ${v.sourceBranch}`.toLowerCase();
  return words.every((w) => text.includes(w));
}

function readLine(s: Snapshot, a: AppActions): HTMLElement {
  return h('p', { class: 'small muted', style: 'margin-top:12px' }, `Read from ${hostOf(s.base)} ${ago(s.readAt, s.now)} · `, h('button', { class: 'link', 'data-fid': 'refresh', onclick: a.refresh }, 'Refresh'), ' · ', h('button', { class: 'link', 'data-fid': 'keys', onclick: () => a.keys(true) }, 'Keys'));
}

function list(s: Snapshot, ui: UiState, a: AppActions, name: string, views: MrView[], empty: string, options: Partial<RowOptions> = {}): HTMLElement {
  const shown = views.filter((v) => matches(v, ui.filter));
  if (views.length === 0) return h('p', { class: 'banner' }, empty);
  if (shown.length === 0) return h('p', { class: 'banner' }, `Nothing here matches "${ui.filter}".`);
  const ctx = rowContext(s, ui);
  return h('div', { class: 'card', role: 'list', 'aria-label': name }, ...shown.map((v) => mrRow(v, ctx, a, { list: name, variant: 'compact', ...options })));
}

function section(title: string, count: number, level: 'h2' | 'h3' = 'h3'): HTMLElement {
  return h('div', { class: 'sect' }, h(level, {}, title), h('span', { class: 'count' }, String(count)));
}

/** "Snoozed" and "Dismissed": closed until the member opens them, each with its count (UX section 12.5). */
function hidden(s: Snapshot, ui: UiState, a: AppActions, which: 'snoozed' | 'dismissed'): HTMLElement | null {
  const views = which === 'snoozed' ? s.snoozed : s.dismissed;
  // "Snoozed" only when it holds something; "Dismissed" also empty once it was opened, so it does not jump away.
  if (views.length === 0 && (which === 'snoozed' || !ui.showDismissed)) return null;
  const open = which === 'snoozed' ? ui.showSnoozed : ui.showDismissed;
  const title = which === 'snoozed' ? 'Snoozed' : 'Dismissed';
  const ctx = rowContext(s, ui);
  return h(
    'section',
    { class: 'hidden-sect', 'aria-label': title },
    h('button', { class: 'disclosure', 'aria-expanded': String(open), 'data-fid': `sect-${which}`, onclick: () => a.section(which, !open) }, icon(open ? 'down' : 'right'), h('span', {}, title), h('span', { class: 'count' }, String(views.length))),
    open ? (views.length > 0 ? h('div', { class: 'card', role: 'list', 'aria-label': title }, ...views.map((v) => hiddenRow(v, ctx, a, which))) : h('p', { class: 'small muted' }, 'Nothing is dismissed.')) : null,
  );
}

/** After Dismiss or Snooze: what was done and "Undo", until the next action or 8 seconds. */
export function undoLine(ui: UiState, a: AppActions): HTMLElement | null {
  if (!ui.undo) return null;
  return h(
    'div',
    { class: 'undo', role: 'status' },
    h('span', { class: 'grow' }, ui.undo.text),
    ui.undo.handOffKey ? h('button', { class: 'link', 'data-fid': 'undo-handoff', onclick: a.handOffInstead }, 'Hand off instead') : null,
    h('button', { class: 'btn sm', 'data-fid': 'undo', onclick: a.undo }, 'Undo'),
  );
}

const KEYS: [string, string][] = [
  ['↓ ↑ or J K', 'Next and previous row'],
  ['Enter or O', 'Open the MR in GitLab'],
  ['C', 'Open its changes in GitLab'],
  ['→ and ←', 'Open and close the details'],
  ['M', 'The "More" menu'],
  ['S', 'Snooze'],
  ['X', 'Dismiss'],
  ['Z', 'Undo the last Snooze or Dismiss'],
  ['/', 'The filter'],
  ['?', 'This list'],
];

export function keysHelp(a: AppActions): HTMLElement {
  return h(
    'div',
    { class: 'sheet-scrim', onclick: (e: Event) => e.target === e.currentTarget && a.keys(false) },
    h('div', { class: 'sheet', role: 'dialog', 'aria-label': 'Keys' }, h('h3', {}, 'Keys'), h('p', { class: 'small muted' }, 'They work while a row has the focus, never while you type.'), h('dl', { class: 'values' }, ...KEYS.flatMap(([key, does]) => [h('dt', {}, does), h('dd', {}, h('kbd', {}, key))])), h('button', { class: 'btn', 'data-fid': 'keys-close', onclick: () => a.keys(false) }, 'Close')),
  );
}

export function filterField(s: Snapshot, ui: UiState, a: AppActions): HTMLElement | null {
  const longest = Math.max(s.waiting.length, s.mine.length, s.needsReviewer.length + s.team.length);
  if (ui.view === 'panel' && longest <= FILTER_FROM && !ui.filter) return null;
  return h('label', { class: 'filter' }, icon('search'), h('input', { class: 'field', type: 'search', placeholder: 'Filter: !131, title, project, author, ticket', 'aria-label': 'Filter the lists', value: ui.filter, 'data-fid': 'filter', oninput: (e: Event) => a.setFilter((e.target as HTMLInputElement).value) }));
}

export function home(s: Snapshot, ui: UiState, a: AppActions): HTMLElement {
  const root = h('div', { class: 'stack' });
  if (s.failure?.kind === 'reader_out_of_date') append(root, h('p', { class: 'banner' }, `Balto cannot read GitLab ${s.gitlabVersion ?? ''} fully: ${s.failure.detail} Nothing is guessed.`.replace('  ', ' ')));
  if (s.unreachableSince) append(root, h('p', { class: 'banner late' }, `GitLab cannot be reached. Showing what was read ${ago(s.readAt, s.now)}.`));
  if (s.spaceFailure) append(root, h('p', { class: 'banner' }, `${s.spaceFailure} Showing only your MRs.`));
  if (s.offUntil) append(root, h('p', { class: 'small muted' }, `You are off until ${dayAndTime(s.offUntil)}. Clocks are paused.`));
  // UC-03 A1: a prompt, not a block.
  if (s.authorLimit) append(root, h('p', { class: 'banner', role: 'status' }, h('b', {}, 'Review before requesting more. '), `${s.authorLimit.open} of your MRs wait for review; your team agreed on at most ${s.authorLimit.limit}. `, ui.view === 'panel' ? h('button', { class: 'link', onclick: () => a.tab('waiting') }, 'See what waits on you') : null));
  const all = [...s.waiting, ...s.mine, ...s.needsReviewer, ...s.team, ...s.snoozed, ...s.dismissed];
  const onTab = ui.onTabKey ? all.find((v) => v.key === ui.onTabKey) : undefined;
  if (onTab && ui.view === 'panel' && ui.openKey !== onTab.key) append(root, h('p', { class: 'banner' }, `You are on !${onTab.iid} · `, h('button', { class: 'link', 'data-fid': 'ontab', onclick: () => a.show(onTab.key) }, 'Show it')));
  append(root, filterField(s, ui, a));
  const needs = s.needsReviewer;
  if (ui.view === 'full') {
    append(
      root,
      h('div', { class: 'cols' }, h('div', {}, section('Waiting on me', s.waiting.length, 'h2'), list(s, ui, a, 'Waiting on me', s.waiting, 'Nothing is waiting on you.')), h('div', {}, section('My MRs', s.mine.length, 'h2'), list(s, ui, a, 'My MRs', s.mine, 'You have no open MRs.', { showHolder: true, pills: true }))),
      s.mode === 'team' ? h('div', {}, section('Needs reviewer', needs.length, 'h2'), list(s, ui, a, 'Needs reviewer', needs, 'Every MR has a reviewer.', { pills: true })) : null,
      s.mode === 'team' ? h('div', {}, section('The team\'s other MRs', s.team.length, 'h2'), list(s, ui, a, 'The team\'s other MRs', s.team, 'Nothing else is open.', { showHolder: true, pills: true })) : null,
    );
  } else {
    const tabs: [UiState['tab'], string, number][] = [['waiting', 'Waiting', s.waiting.length], ['mine', 'Mine', s.mine.length]];
    if (s.mode === 'team') tabs.push(['team', 'Team', needs.length + s.team.length]);
    append(root, h('div', { class: 'seg', role: 'tablist' }, ...tabs.map(([k, label, n]) => h('button', { role: 'tab', 'aria-selected': String(ui.tab === k), 'data-fid': `tab-${k}`, onclick: () => a.tab(k) }, `${label} ${n}`))));
    if (ui.tab === 'waiting') {
      append(root, list(s, ui, a, 'Waiting on me', s.waiting, 'Nothing is waiting on you.'));
      if (s.waiting.length === 0 && needs.length > 0) append(root, section('Needs reviewer', needs.length), list(s, ui, a, 'Needs reviewer', needs, '', { pills: true }));
    } else if (ui.tab === 'mine') append(root, list(s, ui, a, 'My MRs', s.mine, 'You have no open MRs.', { showHolder: true, pills: true }));
    else append(root, section('Needs reviewer', needs.length), list(s, ui, a, 'Needs reviewer', needs, 'Every MR has a reviewer.', { pills: true }), section('Everything else', s.team.length), list(s, ui, a, 'Everything else', s.team, 'Nothing else is open.', { showHolder: true, pills: true }));
  }
  append(root, hidden(s, ui, a, 'snoozed'), hidden(s, ui, a, 'dismissed'));
  append(
    root,
    s.session
      ? h('p', { class: 'banner' }, `Review session until ${timeOfDay(s.session.until)}. Reminders are held. `, h('button', { class: 'link', onclick: () => a.act({ type: 'session', minutes: null }, 'Session ended') }, 'End session'))
      : s.waiting.length > 0
        ? h('button', { class: 'link', style: 'align-self:flex-start', 'data-fid': 'session', onclick: () => a.act({ type: 'session', minutes: 90 }, 'Reminders are held for 90 minutes') }, 'Start a review session')
        : null,
    readLine(s, a),
  );
  return root;
}

/** GitLab's own list of the member's merge requests, once in the header of every surface. */
export function myMrsLink(s: Snapshot, open: (url: string) => void): HTMLElement | null {
  if (!s.links) return null;
  return gitlabLink(s.links.myMrs, { class: 'icon', title: 'My merge requests in GitLab', 'aria-label': 'My merge requests in GitLab', 'data-fid': 'my-mrs' }, open, icon('external'));
}

export { iconButton };
