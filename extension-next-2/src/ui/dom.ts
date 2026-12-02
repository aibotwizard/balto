// A small helper to build the views without a framework, and the pieces every surface shares:
// avatar, clock chip, pills, links to GitLab. The MR row is in row.ts. Views render from a snapshot the service worker sends.
import type { MrView, PersonView } from '../engine/model';
import { clockText, duration, timeOfDay } from '../words';
import { icon, type IconName } from './icons';

export type Child = Node | string | null | undefined | false;
export type Attrs = Record<string, string | number | boolean | null | undefined | ((event: Event) => void)>;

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

/** An icon button: the drawing, with its name for screen readers and as a tooltip. */
export function iconButton(name: IconName, label: string, attrs: Attrs = {}): HTMLButtonElement {
  return h('button', { type: 'button', class: 'icon', title: label, 'aria-label': label, ...attrs }, icon(name));
}

const PALETTE = ['av1', 'av2', 'av3', 'av4', 'av5'];
export function avatar(person: Pick<PersonView, 'username' | 'name'> | null, size: '' | 'xs' | 'sm' | 'lg' = ''): HTMLElement {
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

/** A small pill: an icon and words, never colour alone (UX section 12.13). */
export function pill(tone: 'primary' | 'ok' | 'warn' | 'late' | 'neutral' | 'solid', iconName: IconName | null, words: string, title?: string): HTMLElement {
  return h('span', { class: `pillx ${tone}`, title: title ?? null }, iconName ? icon(iconName, { size: 12 }) : null, words);
}

const STATE_PILL: Record<string, [Parameters<typeof pill>[0], IconName]> = {
  waiting_for_review: ['primary', 'eye'],
  ready_to_merge: ['ok', 'merge'],
  needs_reviewer: ['warn', 'nobody'],
  with_author: ['neutral', 'pencil'],
  automated_checks: ['neutral', 'half'],
  draft: ['neutral', 'draft'],
  merged: ['neutral', 'merge'],
  closed: ['neutral', 'cross'],
  awaiting_verification: ['neutral', 'check'],
};

/** How the MR stands now, in the fixed words of the states. */
export function statePill(view: Pick<MrView, 'state' | 'draft'>): HTMLElement {
  const state = view.draft ? 'draft' : view.state;
  const [tone, iconName] = STATE_PILL[state] ?? ['neutral', 'eye'];
  return pill(tone, iconName, STATE_WORDS[state] ?? state);
}

/** Whose move it is: "Your move", the holder's first name, or "Nobody" (P1). */
export function movePill(view: MrView, me: string): HTMLElement | null {
  if (view.state === 'automated_checks' || view.draft) return null;
  if (view.onMe) return pill('solid', null, 'Your move');
  const who = holderWords(view, me);
  const first = view.holders[0];
  return h('span', { class: 'pillx neutral' }, first && who !== 'Nobody' ? avatar(first, 'xs') : null, who);
}

/** The clock in its short form, for a pill: "2 h left", "1 h late", "by 15:00". Null when no clock runs against a target. */
export function clockPill(view: Pick<MrView, 'clock' | 'commitment' | 'level'>): HTMLElement | null {
  const tone = view.level === 'late' ? 'late' : view.level === 'soon' ? 'warn' : 'ok';
  if (view.commitment) return pill(view.level === 'ok' ? 'primary' : tone, 'flag', `by ${timeOfDay(view.commitment)}`, LEVEL_WORDS[view.level]);
  if (view.clock.kind === 'left') return pill(tone, 'clock', `${duration(view.clock.minutes)} left`, LEVEL_WORDS[view.level]);
  if (view.clock.kind === 'late') return pill('late', 'alarm', `${duration(view.clock.minutes)} late`, LEVEL_WORDS[view.level]);
  return null;
}

/**
 * A link to a page of GitLab. A real link, so Ctrl or Cmd with a click, the middle button and
 * "Copy link address" work as in any page; a plain click goes through `open`, which uses the tab
 * that already shows the MR.
 */
export function gitlabLink(url: string, attrs: Attrs, open: (url: string) => void, ...children: (Child | Child[])[]): HTMLAnchorElement {
  return h(
    'a',
    {
      href: url,
      target: '_blank',
      rel: 'noreferrer',
      ...attrs,
      onclick: (event: Event) => {
        const e = event as MouseEvent;
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        open(url);
      },
    },
    ...children,
  );
}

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

/** UC-35: the MR was opened by an agent. A label beside the accountable person; it changes nothing else. */
export function agentTag(view: Pick<MrView, 'byAgent'>): HTMLElement | null {
  return view.byAgent ? h('i', { class: 'flag agent', title: 'Opened by an agent: GitLab marks the account as a bot' }, 'agent') : null;
}

/**
 * Replaces the view, and holds it still (plan E4b.3): the scroll position of every scrolling area
 * (`data-scroll`), the focused control (`data-fid`) and the caret of a field are the same after it.
 */
export function mount(root: HTMLElement, ...children: (Node | null)[]): void {
  const scrolls = new Map<string, number>();
  for (const el of root.querySelectorAll<HTMLElement>('[data-scroll]')) scrolls.set(el.dataset.scroll ?? '', el.scrollTop);
  const active = root.ownerDocument.activeElement;
  const fid = active instanceof HTMLElement && root.contains(active) ? (active.dataset.fid ?? null) : null;
  const isField = (el: Element | null): el is HTMLInputElement | HTMLTextAreaElement => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
  const caret = isField(active) && fid ? [active.selectionStart, active.selectionEnd] : null;
  root.replaceChildren(...children.filter((c): c is Node => c !== null));
  for (const el of root.querySelectorAll<HTMLElement>('[data-scroll]')) {
    const top = scrolls.get(el.dataset.scroll ?? '');
    if (top) el.scrollTop = top;
  }
  if (!fid) return;
  const next = Array.from(root.querySelectorAll<HTMLElement>('[data-fid]')).find((el) => el.dataset.fid === fid);
  if (!next) return;
  next.focus({ preventScroll: true });
  if (caret && isField(next)) {
    try {
      next.setSelectionRange(caret[0] ?? null, caret[1] ?? null);
    } catch {
      // a field without a caret
    }
  }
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
