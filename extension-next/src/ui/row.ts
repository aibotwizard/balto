// The MR row (UX section 12.3), the same on every surface: the title is a link to GitLab, one next
// action, the details in place, "More", and "Dismiss". The view decides nothing: the actions are
// the ones the engine put in `view.actions`, the links the ones it put in `view.links`.
import type { Instant } from '../core/clock';
import type { MrView } from '../engine/model';
import type { Message } from '../engine/service';
import { ago, dayAndTime, duration, firstName } from '../words';
import { agentTag, avatar, chip, clockPill, gitlabLink, h, holderWords, iconButton, metaLine, movePill, pill, statePill, STATE_WORDS, type Child } from './dom';
import { icon } from './icons';
import { menuView, type MenuItem } from './menu';

export type SheetName = 'commit' | 'cant' | 'reassign' | 'someone';

/** What a row can ask of the surface it is on. */
export type RowActions = {
  /** Opens a page of GitLab, in the tab that already shows that MR when there is one. */
  open(url: string): void;
  /** Opens or closes the details under a row. */
  toggle(key: string): void;
  /** Opens the "More" menu of a row, or closes the open one. */
  menu(id: string | null): void;
  act(message: Message, said: string): void;
  sheet(key: string, sheet: SheetName): void;
  dismiss(view: MrView): void;
  restore(view: MrView): void;
  snooze(view: MrView, until: Instant | null): void;
  copy(text: string, said: string): void;
  /** Only where the surface has no sheets (the popup): the action continues in the side panel. */
  inSidePanel?(key: string): void;
};

export type RowContext = {
  me: string;
  now: Instant;
  team: boolean;
  busy: boolean;
  /** Where a snooze hides the MR until: the member's latest commitment choice. */
  snoozeUntil: Instant | null;
  /** The key of the row whose details are open, and the id of the open menu. */
  openKey: string | null;
  menu: string | null;
  /** The MR shown in the browser tab beside the panel. */
  onTabKey: string | null;
  /** What that flag says where the host has no tabs: in VS Code, the branch that is checked out. */
  onTabWords?: string;
};

export type RowOptions = {
  /** Which list the row is in: with the MR's key it names the row, for the focus and the menu. */
  list: string;
  variant: 'compact' | 'popup';
  /** Lead with the holder instead of the author. */
  showHolder?: boolean;
  /** Show the state and whose move it is as pills: for a list that mixes states. */
  pills?: boolean;
  /** A line above the title: what happened, in the Inbox. */
  header?: HTMLElement | null;
  /** Lines under the row's own. */
  footer?: HTMLElement | null;
  dim?: boolean;
};

const rowId = (list: string, key: string) => `${list}|${key}`;

/** The one next action of a row (P2). A row whose next action would only open the overview has none: the title does that. */
function nextAction(v: MrView, ctx: RowContext, a: RowActions, id: string, long = false): HTMLElement | null {
  const next = v.suggestion ? firstName(v.suggestion.name) : null;
  const cls = `btn sm primary${long ? ' full' : ''}`;
  if (v.actions.includes('review')) return gitlabLink(v.links.changes, { class: `${cls} gitlab-mark`, 'data-fid': `${id}:next` }, a.open, long ? 'Review in GitLab' : 'Review');
  if (v.actions.includes('answer')) return gitlabLink(v.links.overview, { class: `${cls} gitlab-mark`, 'data-fid': `${id}:next` }, a.open, long ? 'Answer the review in GitLab' : 'Answer');
  if (v.actions.includes('take')) return h('button', { class: `${cls} gitlab-mark`, 'data-fid': `${id}:next`, disabled: ctx.busy, onclick: () => a.act({ type: 'act', act: 'take', key: v.key, username: ctx.me }, `You are the reviewer of !${v.iid} in GitLab now`) }, long ? 'Take it in GitLab' : 'Take it');
  if (v.actions.includes('set_reviewer') && v.suggestion) {
    const who = v.suggestion.username;
    return h('button', { class: `${cls} gitlab-mark`, 'data-fid': `${id}:next`, disabled: ctx.busy, onclick: () => a.act({ type: 'act', act: 'set_reviewer', key: v.key, username: who }, `${next} is the reviewer of !${v.iid} in GitLab now`) }, long ? `Set ${next} as reviewer in GitLab` : `Set ${next} as reviewer`);
  }
  if (v.actions.includes('reassign')) return h('button', { class: `${cls} gitlab-mark`, 'data-fid': `${id}:next`, disabled: ctx.busy, onclick: () => (a.inSidePanel ? a.inSidePanel(v.key) : a.sheet(v.key, 'reassign')) }, next ? `Reassign to ${next}…` : 'Reassign…');
  return null;
}

/** The "More" menu of an MR (UX section 12.4): the shortcuts to GitLab, copying, and the actions the engine allows. */
export function menuItems(v: MrView, ctx: RowContext, a: RowActions): MenuItem[] {
  const items: MenuItem[] = [{ heading: 'In GitLab' }, { label: 'Overview', href: v.links.overview }, { label: 'Changes', href: v.links.changes }];
  if (v.links.pipeline) items.push({ label: 'Pipeline', href: v.links.pipeline });
  if (v.links.ticket && v.ticket) items.push({ label: `${v.ticket} in Jira`, href: v.links.ticket });
  items.push({ label: `${v.projectPath}: all MRs`, href: v.links.projectMrs });
  items.push('sep', { label: 'Copy link', run: () => a.copy(v.links.overview, 'Copied the link') }, { label: 'Copy reference', run: () => a.copy(`${v.projectPath}!${v.iid}`, 'Copied the reference') });
  const own: MenuItem[] = [];
  const sheet = (name: SheetName) => () => (a.inSidePanel ? a.inSidePanel(v.key) : a.sheet(v.key, name));
  if (v.actions.includes('commit')) own.push({ label: 'Commit to a time…', run: sheet('commit') });
  if (v.actions.includes('cant_review')) own.push({ label: 'Can\'t review…', run: sheet('cant') });
  if (v.actions.includes('reassign')) own.push({ label: 'Reassign…', run: sheet('reassign') });
  if (v.actions.includes('set_reviewer') && ctx.team) own.push({ label: 'Choose the reviewer…', run: sheet('someone') });
  if (v.actions.includes('snooze')) {
    if (v.snoozedUntil) own.push({ label: 'Wake now', run: () => a.snooze(v, null) });
    else if (ctx.snoozeUntil) own.push({ label: `Snooze until ${dayAndTime(ctx.snoozeUntil)}`, run: () => a.snooze(v, ctx.snoozeUntil) });
  }
  if (v.actions.includes('dismiss')) own.push({ label: 'Dismiss', run: () => a.dismiss(v) });
  if (v.actions.includes('restore')) own.push({ label: 'Restore', run: () => a.restore(v) });
  if (own.length > 0) items.push('sep', ...own);
  return items;
}

/** The details under a row: what the card held (UX section 12.3). */
function details(v: MrView, ctx: RowContext, a: RowActions, id: string): HTMLElement {
  const next = v.suggestion;
  const why =
    v.state === 'needs_reviewer'
      ? next
        ? `${firstName(next.name)} is next: ${next.today} ${next.today === 1 ? 'review' : 'reviews'} today, ${next.week} this week.`
        : 'Nobody holds it.'
      : v.state === 'with_author' && v.role === 'author'
        ? 'When you are done, re-request the review in GitLab\'s Reviewers list.'
        : v.actions.includes('reassign')
          ? `${holderWords(v, ctx.me)} ${v.holders.length > 1 ? 'have' : 'has'} not answered. You can reassign the review.`
          : null;
  const holder = v.onMe ? 'You hold it' : `${holderWords(v, ctx.me)} ${v.holders.length > 1 ? 'hold' : 'holds'} it`;
  const second: HTMLElement[] = [];
  if (v.actions.includes('commit')) second.push(h('button', { class: 'btn sm', 'data-fid': `${id}:commit`, onclick: () => a.sheet(v.key, 'commit') }, 'Commit to a time'));
  if (v.actions.includes('cant_review')) second.push(h('button', { class: 'btn sm', 'data-fid': `${id}:cant`, onclick: () => a.sheet(v.key, 'cant') }, 'Can\'t review'));
  if (v.actions.includes('reassign')) second.push(h('button', { class: 'btn sm', 'data-fid': `${id}:choose`, onclick: () => a.sheet(v.key, 'reassign') }, 'Choose who reviews'));
  if (v.actions.includes('set_reviewer') && ctx.team) second.push(h('button', { class: 'btn sm', 'data-fid': `${id}:someone`, onclick: () => a.sheet(v.key, 'someone') }, 'Someone else'));
  const hide: HTMLElement[] = [];
  if (v.actions.includes('snooze') && !v.snoozedUntil && ctx.snoozeUntil) hide.push(h('button', { class: 'link', 'data-fid': `${id}:snooze`, onclick: () => a.snooze(v, ctx.snoozeUntil) }, `Snooze until ${dayAndTime(ctx.snoozeUntil)}`));
  if (v.actions.includes('dismiss')) hide.push(h('button', { class: 'link', 'data-fid': `${id}:dismiss2`, onclick: () => a.dismiss(v) }, 'Dismiss'));
  const shortcut = (label: string, url: string | null, part: string) => (url ? gitlabLink(url, { class: 'link', 'data-fid': `${id}:l-${part}` }, a.open, label) : null);
  const facts = [v.heldMinutes > 0 ? `Held for ${duration(v.heldMinutes)} of working time` : null, `Round ${v.round}`, `changed in GitLab ${ago(v.readAt, ctx.now)}`].filter(Boolean).join(' · ');
  const long = nextAction(v, ctx, a, `${id}:d`, true);
  return h(
    'div',
    { class: 'rowdetails', role: 'group', 'aria-label': `Details of !${v.iid}` },
    h('p', { class: 'dline' }, h('b', {}, holder), h('span', { class: 'muted' }, ` · ${STATE_WORDS[v.state] ?? v.state}`), v.urgent ? h('i', { class: 'flag' }, 'urgent') : null),
    why ? h('p', { class: 'small' }, why) : null,
    long && (v.actions.includes('take') || v.actions.includes('set_reviewer')) ? long : null,
    second.length > 0 ? h('div', { class: 'btnrow' }, ...second) : null,
    h('p', { class: 'small shortcuts' }, h('span', { class: 'muted gitlab-mark' }, 'In GitLab'), shortcut('Overview', v.links.overview, 'overview'), shortcut('Changes', v.links.changes, 'changes'), shortcut('Pipeline', v.links.pipeline, 'pipeline'), v.ticket ? shortcut(v.ticket, v.links.ticket, 'ticket') : null),
    hide.length > 0 ? h('p', { class: 'small shortcuts' }, ...hide) : null,
    h('p', { class: 'small muted' }, `${metaLine(v)} · ${facts}.`),
  );
}

/** One MR in a list. */
export function mrRow(v: MrView, ctx: RowContext, a: RowActions, options: RowOptions): HTMLElement {
  const id = rowId(options.list, v.key);
  const who = v.role === 'reviewer' ? v.author : (v.holders[0] ?? null);
  const open = options.variant !== 'popup' && ctx.openKey === v.key;
  const menuOpen = ctx.menu === id;
  const title = gitlabLink(v.links.overview, { class: 'rowlink rowtitle', 'data-fid': `${id}:title`, title: 'Open in GitLab' }, a.open, h('b', {}, `!${v.iid} `), v.title);
  const pipeline =
    v.pipeline === 'failed' && v.links.pipeline
      ? gitlabLink(v.links.pipeline, { class: 'pillx late', title: 'Pipeline failed: open it in GitLab', 'data-fid': `${id}:pipe` }, a.open, icon('cross', { size: 12 }), 'Pipeline')
      : v.pipeline === 'success'
        ? h('span', { class: 'pipe', title: 'Pipeline passed' }, icon('check', { size: 12, label: 'Pipeline passed' }))
        : null;
  const foot: Child[] = options.pills ? [statePill(v), movePill(v, ctx.me), clockPill(v)] : [chip(v)];
  foot.push(agentTag(v), pipeline, v.urgent ? h('i', { class: 'flag' }, 'urgent') : null, v.returned ? h('i', { class: 'flag back' }, 'Back: asked again') : null, ctx.onTabKey === v.key ? h('i', { class: 'flag' }, ctx.onTabWords ?? 'open in this tab') : null);
  const bar = h(
    'span',
    { class: 'rowbar' },
    nextAction(v, ctx, a, id),
    h('span', { class: 'grow' }),
    options.variant !== 'popup' ? iconButton(open ? 'up' : 'down', open ? `Hide the details of !${v.iid}` : `Details of !${v.iid}`, { 'aria-expanded': String(open), 'data-fid': `${id}:details`, onclick: () => a.toggle(v.key) }) : null,
    iconButton('more', `More for !${v.iid}`, { 'aria-haspopup': 'menu', 'aria-expanded': String(menuOpen), 'data-fid': `${id}:more`, 'data-menu-button': id, onclick: () => a.menu(menuOpen ? null : id) }),
    v.actions.includes('dismiss') ? iconButton('hide', 'Dismiss: hide from my lists', { class: 'icon quiet', 'data-fid': `${id}:dismiss`, onclick: () => a.dismiss(v) }) : null,
  );
  return h(
    'div',
    { class: `row lvl-${v.level} ${open ? 'open' : ''} ${options.dim ? 'dimrow' : ''} ${options.variant}`, role: 'listitem', 'data-row': v.key, 'data-rowid': id },
    avatar(v.state === 'needs_reviewer' ? null : who),
    h(
      'div',
      { class: 'rowtext' },
      options.header ?? null,
      title,
      h('span', { class: 'small muted' }, options.showHolder ? `${holderWords(v, ctx.me)} · ${v.projectPath}` : metaLine(v)),
      h('div', { class: 'rowline' }, h('span', { class: 'rowfoot' }, ...foot), bar),
      menuOpen ? menuView(id, menuItems(v, ctx, a), { open: a.open, close: () => a.menu(null) }) : null,
      options.footer ?? null,
      open ? details(v, ctx, a, id) : null,
    ),
  );
}

/** A row of "Snoozed" or "Dismissed": dimmed, with the holder and the state in words (P1), and the one way back. */
export function hiddenRow(v: MrView, ctx: RowContext, a: RowActions, list: 'snoozed' | 'dismissed'): HTMLElement {
  const id = rowId(list, v.key);
  const holder = v.onMe ? 'You hold it' : `${holderWords(v, ctx.me)} ${v.holders.length > 1 ? 'hold' : 'holds'} it`;
  const back =
    list === 'dismissed'
      ? h('button', { class: 'btn sm', 'data-fid': `${id}:restore`, disabled: ctx.busy, onclick: () => a.restore(v) }, 'Restore')
      : h('button', { class: 'btn sm', 'data-fid': `${id}:wake`, disabled: ctx.busy, onclick: () => a.snooze(v, null) }, 'Wake now');
  return h(
    'div',
    { class: 'row dimrow', role: 'listitem', 'data-row': v.key, 'data-rowid': id },
    avatar(v.state === 'needs_reviewer' ? null : (v.role === 'reviewer' ? v.author : (v.holders[0] ?? null))),
    h(
      'div',
      { class: 'rowtext' },
      gitlabLink(v.links.overview, { class: 'rowlink rowtitle', 'data-fid': `${id}:title`, title: 'Open in GitLab' }, a.open, h('b', {}, `!${v.iid} `), v.title),
      h('span', { class: 'small muted' }, `${holder} · ${STATE_WORDS[v.state] ?? v.state} · ${v.projectPath}`),
      h('div', { class: 'rowline' }, h('span', { class: 'rowfoot small muted' }, list === 'dismissed' ? `Dismissed ${ago(v.dismissedAt, ctx.now)}` : `until ${dayAndTime(v.snoozedUntil ?? ctx.now)}`), h('span', { class: 'rowbar' }, h('span', { class: 'grow' }), back)),
    ),
  );
}

export { pill };
