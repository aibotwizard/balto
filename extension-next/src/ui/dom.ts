// A small helper to build the views without a framework, and the pieces every surface shares:
// avatar, clock chip, MR row. Views render from a snapshot the service worker sends.
import type { MrView, PersonView } from '../engine/model';
import { clockText, timeOfDay } from '../words';

type Child = Node | string | null | undefined | false;
type Attrs = Record<string, string | number | boolean | null | undefined | ((event: Event) => void)>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (typeof value === 'function') el.addEventListener(key.replace(/^on/, '').toLowerCase(), value);
    else if (key === 'class') el.className = String(value);
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, String(value));
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return el;
}

const PALETTE = ['av1', 'av2', 'av3', 'av4', 'av5'];
export function avatar(person: Pick<PersonView, 'username' | 'name'> | null, size: '' | 'sm' | 'lg' = ''): HTMLElement {
  if (!person) return h('span', { class: `av nobody ${size}`, 'aria-hidden': 'true' }, '!');
  let hash = 0;
  for (const c of person.username) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  return h('span', { class: `av ${PALETTE[hash % PALETTE.length]} ${size}`, 'aria-hidden': 'true' }, (person.name.trim()[0] ?? '?').toUpperCase());
}

/** The clock chip, coloured by the MR's level under the working agreement: on time, due soon, late. */
export function chip(view: Pick<MrView, 'clock' | 'commitment' | 'state' | 'draft' | 'level'>): HTMLElement {
  const tone = LEVEL_CHIP[view.level];
  if (view.commitment) return h('span', { class: `chip committed ${view.level === 'ok' ? '' : tone}` }, `You: by ${timeOfDay(view.commitment)}`);
  if (view.draft) return h('span', { class: 'chip none' }, 'Draft · no clock');
  if (view.state === 'needs_reviewer') return h('span', { class: 'chip warn' }, 'Nobody · needs a reviewer');
  if (view.state === 'automated_checks') return h('span', { class: 'chip none' }, 'Pipeline holds it');
  if (view.clock.kind === 'left' || view.clock.kind === 'late') return h('span', { class: `chip ${tone}`, title: LEVEL_WORDS[view.level] }, clockText(view.clock));
  return h('span', { class: 'chip none' }, clockText(view.clock));
}

const LEVEL_CHIP: Record<MrView['level'], string> = { none: 'none', ok: 'ontime', soon: 'half', late: 'late' };

/** The levels in words, for a tooltip and a screen reader: the colour is never the only signal. */
export const LEVEL_WORDS: Record<MrView['level'], string> = { none: '', ok: 'On time under the working agreement', soon: 'Due soon: the response target is near', late: 'Past the response target' };

export const STATE_WORDS: Record<string, string> = {
  draft: 'Draft',
  automated_checks: 'Checks running',
  needs_reviewer: 'Needs reviewer',
  waiting_for_review: 'Waiting for review',
  with_author: 'With the author',
  ready_to_merge: 'Ready to merge',
  merged: 'Merged',
  awaiting_verification: 'Awaiting verification',
  closed: 'Closed',
};

/** Who holds it, in words: "You", "Ana", "Nobody", "Pipeline". */
export function holderWords(view: MrView, me: string): string {
  if (view.holderKind === 'nobody' || view.state === 'needs_reviewer') return 'Nobody';
  if (view.holderKind === 'automation') return 'Pipeline';
  if (view.holderKind === 'none') return 'Nobody';
  const names = view.holders.map((p) => (p.username === me ? 'You' : (p.name.split(' ')[0] ?? p.name)));
  return names.join(', ') || 'Nobody';
}

export function metaLine(view: MrView): string {
  return [view.author.name.split(' ')[0], view.projectPath, view.ticket].filter(Boolean).join(' · ');
}

/** The MR row (UX foundations 7.2), Compact. `onOpen` opens it; `action` is an optional button below. */
export function mrRow(view: MrView, options: { onOpen: () => void; action?: HTMLElement | null; showHolder?: boolean; me: string }): HTMLElement {
  const who = view.role === 'reviewer' ? view.author : (view.holders[0] ?? null);
  return h(
    'div',
    { class: `row lvl-${view.level}`, role: 'listitem' },
    avatar(view.state === 'needs_reviewer' ? null : who),
    h(
      'div',
      { class: 'rowtext' },
      h('button', { class: 'link rowlink', style: 'text-decoration:none;color:inherit;text-align:left', onclick: options.onOpen }, h('span', { class: 'rowtitle' }, h('b', {}, `!${view.iid} `), view.title)),
      h('span', { class: 'small muted' }, options.showHolder ? `${holderWords(view, options.me)} · ${view.projectPath}` : metaLine(view)),
      h('span', { class: 'rowfoot' }, chip(view), view.pipeline === 'success' ? h('span', { class: 'pipe', title: 'Pipeline passed' }, '✓') : view.pipeline === 'failed' ? h('span', { class: 'pipe', style: 'color:var(--color-late-text)', title: 'Pipeline failed' }, '✕') : null, view.urgent ? h('i', { class: 'flag' }, 'urgent') : null),
      options.action ? h('span', { class: 'rowact' }, options.action) : null,
    ),
  );
}

export function mount(root: HTMLElement, ...children: (Node | null)[]): void {
  root.replaceChildren(...children.filter((c): c is Node => c !== null));
}

/** Element.append, leaving out what is not there. */
export function append(el: HTMLElement, ...children: (Node | string | null | undefined | false)[]): HTMLElement {
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

/** Settings, Theme: the page follows the system unless the member chose light or dark. */
export function applyTheme(theme: 'system' | 'light' | 'dark' | undefined): void {
  if (!theme || theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}
