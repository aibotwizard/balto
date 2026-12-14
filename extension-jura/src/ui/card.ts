// The card of a change that waits for you (JA-08; UX section 4.2). It draws what the service worker
// keeps for the call: the view holds no argument and sends only the call's id (JA-08.3).
import { actAllOf, actOf, titleOf } from '../shared/op_words';
import type { PendingView } from '../engine/jura';
import { changed, wordDiff } from './diff';
import { h, iconButton, outLink } from './dom';
import { icon } from './icons';
import type { Links } from './markdown';
import { menuView } from './menu';
import { isOpen, type Actions, type UiState } from './types';
import { left, modKey } from './words';

const REASONS = ['Not now', 'Wrong issue', 'Say it differently'];
/** A value this short is shown before and after on one line; a longer one as a text, word by word. */
const SHORT = 48;
const isLong = (before: string | null, after: string): boolean => after.length > SHORT || (before ?? '').length > SHORT || /\n/.test(`${before ?? ''}${after}`);
const isDelete = (p: PendingView): boolean => p.tool.startsWith('delete_');

/** JA-08.11: a changed text whole, with what went out and what came in marked; or the new text alone. */
function textChange(p: PendingView, i: number, label: string, before: string | null, after: string, ui: UiState, a: Actions): HTMLElement {
  const id = `new-${p.id}-${i}`;
  const pieces = before === null ? null : wordDiff(before, after);
  const alone = isOpen(ui, id);
  const n = pieces ? changed(pieces) : null;
  const swap = pieces ? h('button', { type: 'button', class: 'link', 'data-fid': `whole-${p.id}-${i}`, 'aria-pressed': String(alone), onclick: () => a.toggle(id) }, alone ? 'Show what changed' : 'Show the new text alone') : null;
  if (pieces && !alone)
    return h(
      'div',
      { class: 'ask-text' },
      h('div', { class: 'lab' }, h('span', {}, `${label} · ${n?.out ?? 0} ${n?.out === 1 ? 'word' : 'words'} out, ${n?.in ?? 0} in`), swap),
      h('div', { class: 'to-jira', 'data-text': 'diff' }, ...pieces.map((x) => (x.kind === 'same' ? x.text : h(x.kind === 'out' ? 'del' : 'ins', {}, x.text)))),
    );
  return h(
    'div',
    { class: 'ask-text' },
    h('div', { class: 'lab' }, h('span', {}, before === null ? label : `${label} · the new text`), swap),
    // Too long to compare: the two texts, one under the other.
    before !== null && !pieces ? h('div', { class: 'to-jira out', 'data-text': 'before' }, before) : null,
    h('div', { class: 'to-jira', 'data-text': 'after' }, after),
  );
}

export function card(p: PendingView, ui: UiState, a: Actions, links: Links): HTMLElement {
  const pending = ui.state?.pending ?? [];
  const alike = pending.filter((x) => x.session === p.session && x.tool === p.tool);
  const index = alike.findIndex((x) => x.id === p.id) + 1;
  const pv = p.preview;
  const { ms, part } = partLeft(p.at, p.expires, ui.now);
  const key = pv?.issue?.key ?? null;
  const href = key ? links.issue(key) : null;
  const denying = ui.denying === p.id;
  const menuId = `card-${p.id}`;
  const menuOpen = ui.menu === menuId;
  const act = actOf(p.tool);
  const short = (pv?.lines ?? []).filter((l) => !isLong(l.before, l.after));
  const long = (pv?.lines ?? []).map((l, i) => ({ l, i })).filter(({ l }) => isLong(l.before, l.after));
  return h(
    'section',
    {
      class: `ask${p.askOnly ? ' gone' : ''}${ms < 60_000 ? ' late' : ''}`,
      role: 'region',
      tabindex: '-1',
      'aria-label': `Claude asks: ${pv?.title ?? p.words}`,
      'data-approval': p.id,
      'data-at': p.at,
      'data-expires': p.expires,
      style: `--left: ${(part * 100).toFixed(1)}%`,
      // JA-08.12: the keys act only with the focus in the card, and never Enter alone.
      onkeydown: (event: Event) => {
        const e = event as KeyboardEvent;
        if (!(e.metaKey || e.ctrlKey) || ui.busy) return;
        if (e.key === 'Enter') a.approve(p.id);
        else if (e.key === 'Backspace' && !(e.target instanceof HTMLInputElement)) a.denying(p.id);
        else return;
        e.preventDefault();
      },
    },
    h(
      'div',
      { class: 'ask-head' },
      h('span', { class: 'kick' }, icon('hand', { size: 13 }), isDelete(p) ? 'Claude asks to delete' : 'Claude asks'),
      h('span', { class: 'ask-time', role: 'timer', 'data-prefix': alike.length > 1 ? `${index} of ${alike.length} · ` : '' }, alike.length > 1 ? `${index} of ${alike.length} · ` : '', `${left(ms)} left`),
    ),
    h('h4', {}, titleOf(p.tool, key, pv?.title ?? p.words)),
    pv?.issue ? h('p', { class: 'about' }, href ? outLink(href, { class: 'key' }, pv.issue.key) : h('span', { class: 'key' }, pv.issue.key), ' ', pv.issue.summary) : null,
    short.length
      ? h(
          'dl',
          { class: 'fields' },
          ...short.flatMap((l) => [h('dt', {}, l.label), h('dd', {}, l.before !== null ? h('span', { class: 'loz was' }, l.before) : null, l.before !== null ? h('span', { class: 'arrow', 'aria-label': 'becomes' }, '→') : null, h('span', { class: `loz${l.before === null ? ' add' : ''}` }, l.after))]),
        )
      : null,
    ...long.map(({ l, i }) => textChange(p, i, l.label, l.before, l.after, ui, a)),
    pv?.text
      ? h('div', { class: 'ask-text' }, h('div', { class: 'lab' }, h('span', {}, isDelete(p) ? pv.text.label : `${pv.text.label} · goes to Jira as written, in your name`)), h('div', { class: `to-jira${isDelete(p) ? ' out' : ''}`, 'data-text': 'whole' }, pv.text.value))
      : null,
    pv?.request ? h('div', { class: 'ask-text' }, h('div', { class: 'lab' }, h('span', {}, 'The whole request')), h('pre', { class: 'to-jira mono' }, `${pv.request.method} ${pv.request.path}${pv.request.query ? `?${pv.request.query}` : ''}${pv.request.body ? `\n\n${pv.request.body}` : ''}`)) : null,
    p.reason === 'cap' ? h('p', { class: 'note' }, 'This turn has made as many changes as Access allows without asking, so the rest ask.') : null,
    p.askOnly ? h('p', { class: 'note' }, isDelete(p) ? 'Jira cannot bring it back. Deleting always asks.' : 'This always asks: it cannot be allowed.') : null,
    denying
      ? h(
          'div',
          { class: 'deny' },
          h('div', { class: 'reasons', role: 'group', 'aria-label': 'A reason to start from' }, ...REASONS.map((r, i) => h('button', { type: 'button', class: 'chip offer', 'data-fid': `why-${p.id}-${i}`, onclick: (e: Event) => { const f = (e.target as HTMLElement).closest('.deny')?.querySelector('input'); if (f) { f.value = r; f.focus(); } } }, r))),
          h(
            'div',
            { class: 'acts' },
            h('input', { class: 'field', type: 'text', placeholder: 'Why not? Claude reads this (optional)', 'aria-label': 'Reason', 'data-fid': `reason-${p.id}`, 'data-keep': true, maxlength: 500, onkeydown: (e: Event) => ((e as KeyboardEvent).key === 'Enter' && !(e as KeyboardEvent).metaKey && !(e as KeyboardEvent).ctrlKey ? a.deny(p.id, (e.target as HTMLInputElement).value) : (e as KeyboardEvent).key === 'Escape' ? a.denying(null) : undefined) }),
            h('button', { class: 'btn danger', type: 'button', 'data-fid': `deny-send-${p.id}`, onclick: (e: Event) => a.deny(p.id, ((e.target as HTMLElement).closest('.deny')?.querySelector('input') as HTMLInputElement | null)?.value ?? '') }, 'Deny'),
            h('button', { class: 'btn quiet', type: 'button', onclick: () => a.denying(null) }, 'Back'),
          ),
        )
      : h(
          'div',
          { class: 'acts' },
          // JA-08.9: the button says what will happen in Jira.
          h('button', { class: `btn ${p.askOnly && isDelete(p) ? 'del' : 'go'}`, type: 'button', 'data-fid': `approve-${p.id}`, disabled: ui.busy, onclick: () => a.approve(p.id) }, act, h('kbd', { 'aria-hidden': 'true' }, `${modKey()} ↵`)),
          h('button', { class: 'btn', type: 'button', 'data-fid': `deny-${p.id}`, onclick: () => a.denying(p.id) }, 'Deny…'),
          h('span', { class: 'grow' }),
          !p.askOnly && alike.length > 1 ? h('button', { class: 'btn quiet', type: 'button', 'data-fid': `approve-all-${p.id}`, disabled: ui.busy, onclick: () => a.approve(p.id, { all: true }) }, actAllOf(p.tool, alike.length)) : null,
          !p.askOnly
            ? h(
                'div',
                { class: 'menu-at' },
                iconButton('down', 'More ways to answer', { class: 'btn sq', 'aria-haspopup': 'menu', 'aria-expanded': String(menuOpen), 'data-fid': `more-${p.id}`, 'data-menu-button': menuId, onclick: () => a.menu(menuOpen ? null : menuId) }),
                menuOpen ? menuView(menuId, [{ label: `${act}, and don't ask again in this conversation`, run: () => a.approve(p.id, { trust: true }) }], () => a.menu(null)) : null,
              )
            : null,
        ),
  );
}

/** How much of a card's time is left, from 0 to 1. */
const partLeft = (at: string, expires: string, now: number): { ms: number; part: number } => {
  const started = new Date(at).getTime();
  const ends = new Date(expires).getTime();
  const ms = ends - now;
  return { ms, part: ends > started ? Math.max(0, Math.min(1, ms / (ends - started))) : 0 };
};

/**
 * JA-08.10: the time on the cards and on the status line, moved on where they stand. The view is not
 * drawn again for it: what you select, or type with an input method, is left alone.
 */
export function tick(root: ParentNode, now: number): void {
  for (const el of root.querySelectorAll<HTMLElement>('[data-approval][data-expires]')) {
    const { ms, part } = partLeft(el.dataset.at ?? '', el.dataset.expires ?? '', now);
    el.style.setProperty('--left', `${(part * 100).toFixed(1)}%`);
    el.classList.toggle('late', ms < 60_000);
    const time = el.querySelector<HTMLElement>('.ask-time');
    if (time) time.textContent = `${time.dataset.prefix ?? ''}${left(ms)} left`;
  }
  for (const el of root.querySelectorAll<HTMLElement>('[data-since]')) el.textContent = `${el.dataset.prefix ?? ''}${left(now - Number(el.dataset.since))}`;
}

/** JA-08.12: a card may take the focus only when nothing is being typed. */
export function mayFocusCard(active: Element | null): boolean {
  if (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) return active.value === '';
  return !(active instanceof HTMLElement && active.isContentEditable);
}
