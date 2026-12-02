// Home (UX sections 12 and 13): the line of stages, the member's next decision, the others by
// ticket, and what is not their move as numbers; at the end "Snoozed" and "Dismissed". The same in
// the side panel and in the full view.
import type { MrView } from '../../engine/model';
import { byPressing, byTicket, type Scope, type TicketItem } from '../../engine/queue';
import type { Snapshot } from '../../engine/service';
import { stageOf, type Stage } from '../../engine/tree';
import { ago, dayAndTime, hostOf, timeOfDay } from '../../words';
import { append, clockPill, gitlabLink, h, iconButton } from '../dom';
import { icon } from '../icons';
import { inVsCode } from '../host';
import { lifeView, STAGE_WORDS, whereWords } from '../life';
import { hiddenRow, mrRow, type RowContext, type RowOptions } from '../row';
import type { AppActions, UiState } from './types';

/** Above how many rows the side panel offers the filter (UX section 12.8). */
const FILTER_FROM = 7;

export function rowContext(s: Snapshot, ui: UiState): RowContext {
  return { me: s.me?.username ?? '', now: s.now, team: s.mode === 'team', busy: ui.busy !== null, snoozeUntil: s.commitChoices[s.commitChoices.length - 1]?.by ?? null, openKey: ui.openKey, menu: ui.menu, onTabKey: ui.view === 'panel' ? ui.onTabKey : null, ...(inVsCode(s) ? { onTabWords: 'your branch' } : {}) };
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

/** How many items a list shows before "Show more" (UX section 13.2, L5). An item is an MR, or a ticket with several. */
export const CAP = 7;

const SCOPE: Record<UiState['tab'], Scope> = { waiting: 'needs', mine: 'mine', team: 'team' };
const SCOPE_WORDS: Record<UiState['tab'], string> = { waiting: 'Needs me', mine: 'Mine', team: 'Team' };
/**
 * Alone there is no scope "Team" to choose. Every open MR Balto shows the member is then reached only
 * through a stage, from a number under "Not your move", and is called "Open MRs" as in the popup.
 */
const scopeWords = (s: Snapshot, tab: UiState['tab']): string => (tab === 'team' && s.mode !== 'team' ? 'Open MRs' : SCOPE_WORDS[tab]);

/** The MRs of a scope, as the engine listed them. */
function scopeViews(s: Snapshot, tab: UiState['tab']): MrView[] {
  if (tab === 'waiting') return s.queue.decisions;
  if (tab === 'mine') return s.mine;
  return [...s.waiting, ...s.mine, ...s.needsReviewer, ...s.team].sort(byPressing);
}

/** Several MRs of one ticket as one item (L3): closed, it says how many and the most pressing clock; open, it lists them. */
function ticketItem(item: TicketItem, name: string, ui: UiState, a: AppActions, ctx: RowContext, row: (v: MrView) => HTMLElement): HTMLElement {
  const id = `${name}|${item.id}`;
  const ticket = item.ticket ?? '';
  const n = item.views.length;
  const open = ui.openTickets.includes(id) || ui.filter !== '' || item.views.some((v) => v.key === ui.openKey);
  const lead = item.views.find((v) => v.level === item.level) ?? item.views[0]!;
  const reviews = item.views.filter((v) => v.actions.includes('snooze') && !v.snoozedUntil).length;
  return h(
    'div',
    { class: `tix lvl-${item.level} ${open ? 'open' : ''}`, role: 'listitem', 'data-ticket': item.id },
    h(
      'div',
      { class: 'tixhead' },
      h('button', { type: 'button', class: 'tixbtn', 'aria-expanded': String(open), 'data-fid': `${id}:open`, onclick: () => a.ticket(id) }, icon(open ? 'down' : 'right'), h('b', {}, ticket), h('span', { class: 'count' }, `${n} MRs`)),
      clockPill(lead),
      h('span', { class: 'grow' }),
      item.url ? gitlabLink(item.url, { class: 'icon quiet', title: `Open ${ticket} in Jira`, 'aria-label': `Open ${ticket} in Jira`, 'data-fid': `${id}:jira` }, a.openUrl, icon('external')) : null,
      reviews > 0 && ctx.snoozeUntil ? iconButton('clock', `Snooze ${ticket}: hide its ${reviews === 1 ? 'review' : `${reviews} reviews`} until ${dayAndTime(ctx.snoozeUntil)}`, { class: 'icon quiet', 'data-fid': `${id}:snooze`, disabled: ctx.busy, onclick: () => a.ticketAct(item, 'snooze') }) : null,
      item.views.some((v) => v.actions.includes('dismiss')) ? iconButton('hide', `Dismiss ${ticket}: hide its ${n} MRs from my lists`, { class: 'icon quiet', 'data-fid': `${id}:dismiss`, disabled: ctx.busy, onclick: () => a.ticketAct(item, 'dismiss') }) : null,
    ),
    open ? null : h('span', { class: 'small muted tixhint' }, item.views.map((v) => `!${v.iid} ${v.title}`).join(' · ')),
    open ? h('div', { class: 'tixrows', role: 'list', 'aria-label': `${name}: ${ticket}` }, ...item.views.map(row)) : null,
  );
}

/** A list by ticket: at most seven items until the member asks for more. The count is always said. */
function list(s: Snapshot, ui: UiState, a: AppActions, name: string, views: MrView[], empty: string, options: Partial<RowOptions> = {}): (HTMLElement | null)[] {
  if (views.length === 0) return empty ? [h('p', { class: 'banner' }, empty)] : [];
  const shown = views.filter((v) => matches(v, ui.filter));
  if (shown.length === 0) return [h('p', { class: 'banner' }, `Nothing here matches "${ui.filter}".`)];
  const ctx = rowContext(s, ui);
  const items = byTicket(shown, s.jira.url);
  // Everything is shown when the member asked, while they filter, and when the open MR is further down.
  const at = items.findIndex((item) => item.views.some((v) => v.key === ui.openKey));
  const visible = ui.more.includes(name) || ui.filter !== '' || at >= CAP ? items : items.slice(0, CAP);
  const rest = items.length - visible.length;
  // A review that waits on the member keeps its clock chip ("You: by 15:00"); a list that mixes states says the state.
  const row = (v: MrView) => mrRow(v, ctx, a, { list: name, variant: 'compact', showHolder: v.role === 'author', pills: v.role !== 'reviewer', ...options });
  return [
    h('div', { class: 'card', role: 'list', 'aria-label': name }, ...visible.map((item) => (item.views.length === 1 ? row(item.views[0]!) : ticketItem(item, name, ui, a, ctx, row)))),
    rest > 0 ? h('button', { class: 'link more', 'data-fid': `more-${name}`, onclick: () => a.showMore(name) }, `Show ${rest} more`) : null,
  ];
}

const ELSEWHERE: Record<Stage, (n: number) => string> = {
  draft: (n) => `${n} ${n === 1 ? 'draft' : 'drafts'}`,
  checks: (n) => `Pipeline holds ${n}`,
  review: (n) => `${n} in review`,
  author: (n) => `${n} with ${n === 1 ? 'its author' : 'authors'}`,
  ready: (n) => `${n} ready to merge`,
};

/**
 * L1: what is not the member's move is a number, not a row. A click lists that stage among every open
 * MR Balto shows the member, which is what the engine counted: the scope "Team", also when alone.
 */
function elsewhere(s: Snapshot, a: AppActions): HTMLElement | null {
  const parts = s.queue.elsewhere.filter((step) => step.count > 0);
  if (parts.length === 0) return null;
  return h('section', { class: 'elsewhere', 'aria-label': 'Not your move' }, h('h3', {}, 'Not your move'), h('div', { class: 'pillrow' }, ...parts.map((step) => h('button', { type: 'button', class: 'pillx neutral pick', 'data-fid': `else-${step.stage}`, title: `List them: ${STAGE_WORDS[step.stage]}`, onclick: () => a.stage(step.stage, 'team') }, ELSEWHERE[step.stage](step.count)))));
}

/** UC-33: the most pressing decision, alone and large; then the others, by ticket. */
function decisions(s: Snapshot, ui: UiState, a: AppActions): (HTMLElement | null)[] {
  const all = s.queue.decisions;
  if (all.length === 0) return [h('p', { class: 'banner' }, 'Nothing is your move.'), elsewhere(s, a)];
  const shown = all.filter((v) => matches(v, ui.filter));
  if (shown.length === 0) return [h('p', { class: 'banner' }, `Nothing here matches "${ui.filter}".`)];
  // UC-33 A2: what the member said "Later" to goes to the end, in the order they said it.
  const order = [...shown.filter((v) => !ui.later.includes(v.key)), ...ui.later.flatMap((key) => shown.filter((v) => v.key === key))];
  const next = order[0]!;
  const rest = order.slice(1);
  const ctx = rowContext(s, ui);
  const later = rest.length > 0 ? h('p', { class: 'small nextfoot' }, h('button', { class: 'link', 'data-fid': 'later', title: 'To the end of the queue, until you close this view. Key: N', onclick: () => a.later(next.key) }, 'Later'), next.ticket ? h('span', { class: 'muted' }, ` · ${next.ticket}`) : null) : null;
  return [
    h(
      'section',
      { class: `nextcard lvl-${next.level}`, 'aria-label': 'Your next decision' },
      h('div', { class: 'sect' }, h('h2', {}, 'Your next decision'), h('span', { class: 'count' }, `1 of ${shown.length}`)),
      h('div', { class: 'card', role: 'list', 'aria-label': 'Your next decision' }, mrRow(next, ctx, a, { list: 'Your next decision', variant: 'compact', pills: next.role !== 'reviewer', showHolder: next.role === 'author', footer: later })),
    ),
    rest.length > 0 ? section('Then', rest.length) : null,
    ...list(s, ui, a, 'Then', rest, ''),
    elsewhere(s, a),
  ];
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
  ['N', 'Later: the next decision'],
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
  const longest = Math.max(s.queue.decisions.length, s.mine.length, s.needsReviewer.length + s.team.length);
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
  if (onTab && ui.view === 'panel' && ui.openKey !== onTab.key) append(root, h('p', { class: 'banner' }, inVsCode(s) ? `Your branch is !${onTab.iid} · ` : `You are on !${onTab.iid} · `, h('button', { class: 'link', 'data-fid': 'ontab', onclick: () => a.show(onTab.key) }, 'Show it')));
  const needs = s.needsReviewer;
  // The line of stages and the scope (UC-34): whose MRs, and optionally which stage.
  const tabs: [UiState['tab'], number][] = [['waiting', s.queue.decisions.length], ['mine', s.mine.length]];
  if (s.mode === 'team') tabs.push(['team', s.waiting.length + s.mine.length + needs.length + s.team.length]);
  const tab = tabs.some(([k]) => k === ui.tab) || (ui.tab === 'team' && ui.stage !== null) ? ui.tab : 'waiting';
  const steps = s.queue.stages[SCOPE[tab]];
  append(
    root,
    lifeView(steps, `${scopeWords(s, tab)}: ${whereWords(steps)}`, { counts: true, ticks: false, selected: ui.stage, pick: (stage) => a.stage(ui.stage === stage ? null : stage) }),
    h('div', { class: 'seg', role: 'tablist' }, ...tabs.map(([k, n]) => h('button', { role: 'tab', 'aria-selected': String(tab === k), 'data-fid': `tab-${k}`, onclick: () => a.tab(k) }, `${SCOPE_WORDS[k]} ${n}`))),
    filterField(s, ui, a),
  );
  if (ui.stage) {
    const stage = ui.stage;
    const views = scopeViews(s, tab).filter((v) => stageOf(v) === stage);
    const name = STAGE_WORDS[stage];
    append(root, h('div', { class: 'sect' }, h('h2', {}, `${name} · ${scopeWords(s, tab)}`), h('span', { class: 'count' }, String(views.length)), h('button', { class: 'link small', 'data-fid': 'stage-all', onclick: () => a.stage(null) }, 'All stages')), ...list(s, ui, a, name, views, `No MR is in "${name}" here.`, { pills: true }));
  } else if (tab === 'waiting') append(root, ...decisions(s, ui, a));
  else if (tab === 'mine') append(root, section('My MRs', s.mine.length, 'h2'), ...list(s, ui, a, 'My MRs', s.mine, 'You have no open MRs.', { showHolder: true, pills: true }));
  else append(root, section('Needs reviewer', needs.length), ...list(s, ui, a, 'Needs reviewer', needs, 'Every MR has a reviewer.', { pills: true }), section('Everything else', s.team.length), ...list(s, ui, a, 'Everything else', s.team, 'Nothing else is open.', { showHolder: true, pills: true }));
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
