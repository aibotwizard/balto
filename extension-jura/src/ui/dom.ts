// A small helper to build the views without a framework. Every text goes in as a text node, never as
// markup (JR-10).
import { icon, type IconName } from './icons';

export type Child = Node | string | null | undefined | false;
export type Attrs = Record<string, string | number | boolean | null | undefined | ((event: Event) => void)>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (typeof value === 'function') el.addEventListener(key.replace(/^on/, '').toLowerCase(), value);
    else if (key === 'class') el.className = String(value);
    else if (key === 'value' && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) el.value = String(value);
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

/** A link that opens in a new tab, and never tells the page it came from Jura. */
export const outLink = (href: string, attrs: Attrs, ...children: (Child | Child[])[]): HTMLAnchorElement => h('a', { href, target: '_blank', rel: 'noreferrer noopener', ...attrs }, ...children);

/**
 * Replaces the view, and holds it still: the scroll position of every scrolling area (`data-scroll`),
 * the focused control (`data-fid`), the caret of a field, and what is typed in a field the state does
 * not hold (`data-keep`) are the same after it. The view is drawn again each second while a card
 * waits, so a reason being typed must outlive a redraw.
 */
export function mount(root: HTMLElement, ...children: (Node | null)[]): void {
  const scrolls = new Map<string, { top: number; atEnd: boolean }>();
  for (const el of root.querySelectorAll<HTMLElement>('[data-scroll]')) scrolls.set(el.dataset.scroll ?? '', { top: el.scrollTop, atEnd: el.scrollHeight - el.scrollTop - el.clientHeight < 24 });
  const active = root.ownerDocument.activeElement;
  const fid = active instanceof HTMLElement && root.contains(active) ? (active.dataset.fid ?? null) : null;
  const isField = (el: Element | null): el is HTMLInputElement | HTMLTextAreaElement => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
  const caret = isField(active) && fid ? [active.selectionStart, active.selectionEnd] : null;
  const typed = new Map<string, string>();
  for (const el of root.querySelectorAll<HTMLInputElement>('input[data-keep][data-fid]')) typed.set(el.dataset.fid ?? '', el.value);
  root.replaceChildren(...children.filter((c): c is Node => c !== null));
  for (const el of root.querySelectorAll<HTMLInputElement>('input[data-keep][data-fid]')) {
    const was = typed.get(el.dataset.fid ?? '');
    if (was !== undefined) el.value = was;
  }
  for (const el of root.querySelectorAll<HTMLElement>('[data-scroll]')) {
    const was = scrolls.get(el.dataset.scroll ?? '');
    // A conversation (`data-follow`) that was read to its end follows what is written; a place opens at its top.
    const follows = el.dataset.follow !== undefined;
    if (follows && (!was || was.atEnd)) el.scrollTop = el.scrollHeight;
    else el.scrollTop = was?.top ?? 0;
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

export function append(el: HTMLElement, ...children: (Node | string | null | undefined | false)[]): HTMLElement {
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

export function applyTheme(theme: 'system' | 'light' | 'dark' | undefined): void {
  if (!theme || theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}
