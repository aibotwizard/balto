// X3, the panel on the MR page (UX section 6). It starts as a pill that says whose move it is; a click
// opens the card with the one next action. It lives in a shadow root, docked at the bottom right.
import type { MrView } from '../engine/model';
import { clockText, firstName } from '../words';

export type PillInput = { view: MrView | null; me: string; mode: 'alone' | 'team' | null; tracked: boolean };
export type PillActions = { act(act: 'set_reviewer' | 'take' | 'reassign', username: string): Promise<string | null>; hide(act: 'dismiss' | 'restore'): Promise<string | null>; openSidePanel(): void; reload(): void };

/** The pill's words for each state (UX section 6). Null: nothing is shown. */
export function pillText(input: PillInput): { text: string; late: boolean } | null {
  const v = input.view;
  if (!v) return null;
  // UC-31: a dismissed MR still says whose move it is (P1), and that the member hid it.
  if (v.dismissedAt) return { text: `Dismissed · ${v.onMe ? 'you hold it' : v.holders.length > 0 && v.state !== 'needs_reviewer' ? `${v.holders.map((p) => firstName(p.name)).join(', ')} ${v.holders.length > 1 ? 'hold' : 'holds'} it` : 'nobody holds it'}`, late: false };
  if (v.draft || v.state === 'draft') return { text: 'Draft · no clock', late: false };
  if (v.state === 'automated_checks') return { text: 'Pipeline holds it', late: false };
  if (v.state === 'needs_reviewer') return { text: `Nobody holds it · ${v.role === 'author' ? 'Set one' : v.actions.includes('take') ? 'Take it' : 'needs a reviewer'}`, late: false };
  if (v.state === 'with_author') return { text: v.role === 'author' ? 'You hold it · answer the review' : `${firstName(v.author.name)} holds it · answering the review`, late: false };
  if (v.state === 'ready_to_merge') return { text: v.role === 'author' ? 'You hold it · ready to merge' : `${firstName(v.author.name)} holds it · ready to merge`, late: false };
  if (v.state === 'waiting_for_review') {
    const who = v.onMe ? 'You hold it' : `${v.holders.map((p) => firstName(p.name)).join(', ')} ${v.holders.length > 1 ? 'hold' : 'holds'} it`;
    if (v.commitment) return { text: `${who} · committed`, late: false };
    return { text: `${who} · ${clockText(v.clock)}`, late: v.clock.kind === 'late' };
  }
  return null;
}

const STYLE = `
:host { all: initial; }
* { box-sizing: border-box; font-family: Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
.dock { position: fixed; right: 18px; bottom: 18px; z-index: 2147483000; color: #1A1A17; font-size: 14px; line-height: 20px; }
.pill { display: flex; align-items: center; gap: 8px; padding: 7px 14px 7px 9px; border: 1px solid #E6E2D9; border-radius: 999px; background: #fff; box-shadow: 0 8px 24px -6px rgba(26,26,23,.14); font: 600 13px/18px inherit; cursor: pointer; color: inherit; }
.pill.late { border-color: #A8221B; color: #A8221B; box-shadow: 0 0 0 3px rgba(217,45,32,.18), 0 8px 24px -6px rgba(217,45,32,.35); }
.pill.soon { border-color: #B54708; color: #B54708; background: #FFFAEB; }
.mark { display: inline-grid; place-items: center; width: 18px; height: 18px; border-radius: 5px; background: #4F46E5; flex: none; }
.mark::after { content: ""; width: 8px; height: 8px; border-radius: 50%; background: #F2A53A; }
.card { width: 320px; border: 1px solid #E6E2D9; border-radius: 16px; background: #F6F4EF; box-shadow: 0 28px 64px -16px rgba(26,26,23,.30); overflow: hidden; }
.head { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid #E6E2D9; background: #fff; font-weight: 650; }
.grow { flex: 1; }
.icon { border: 0; background: none; font-size: 16px; cursor: pointer; color: #5C584F; width: 28px; height: 28px; border-radius: 8px; }
.icon:hover { background: #ECE9E1; }
.body { padding: 12px; display: flex; flex-direction: column; gap: 10px; }
.muted { color: #5C584F; font-size: 12px; }
.btn { min-height: 34px; padding: 6px 14px; border: 0; border-radius: 10px; background: #ECE9E1; font: 600 13px/18px inherit; cursor: pointer; color: inherit; }
.btn.primary { background: #4F46E5; color: #fff; }
.btn[disabled] { opacity: .55; cursor: wait; }
.link { border: 0; background: none; padding: 0; color: #4F46E5; font-weight: 600; text-decoration: underline; cursor: pointer; align-self: flex-start; font-size: 13px; }
.error { color: #A8221B; font-size: 13px; }
button:focus-visible { outline: 2px solid #4F46E5; outline-offset: 2px; }
@media (prefers-color-scheme: dark) {
  .dock { color: #F2F0EA; }
  .pill, .head { background: #1B1B18; border-color: #302F2B; }
  .card { background: #11110F; border-color: #302F2B; }
  .muted { color: #B5B1A6; }
  .btn { background: #2A2A26; }
  .btn.primary { background: #A9A4FF; color: #15142B; }
  .link { color: #A9A4FF; }
  .pill.late { color: #FF9E8F; border-color: #FF9E8F; }
  .pill.soon { color: #FEC84B; border-color: #FEC84B; background: #2B2414; }
}`;

export function renderPill(host: ShadowRoot, input: PillInput, state: { open: boolean; busy: boolean; message: string | null }, actions: PillActions, redraw: () => void): void {
  const words = pillText(input);
  host.replaceChildren();
  if (!words) return;
  const style = document.createElement('style');
  style.textContent = STYLE;
  const dock = document.createElement('div');
  dock.className = 'dock';
  dock.setAttribute('role', 'region');
  dock.setAttribute('aria-label', 'Balto');
  host.append(style, dock);
  const button = (cls: string, text: string, onclick: () => void, disabled = false) => {
    const b = document.createElement('button');
    b.className = cls;
    b.textContent = text;
    b.disabled = disabled;
    b.addEventListener('click', onclick);
    return b;
  };
  if (!state.open) {
    const calm = Boolean(input.view?.dismissedAt);
    const pill = button(`pill ${calm ? '' : words.late || input.view?.level === 'late' ? 'late' : input.view?.level === 'soon' ? 'soon' : ''}`, '', () => ((state.open = true), redraw()));
    const mark = document.createElement('span');
    mark.className = 'mark';
    mark.setAttribute('aria-hidden', 'true');
    pill.append(mark, words.text);
    pill.setAttribute('aria-expanded', 'false');
    dock.append(pill);
    return;
  }
  const v = input.view as MrView;
  const card = document.createElement('div');
  card.className = 'card';
  const head = document.createElement('div');
  head.className = 'head';
  const mark = document.createElement('span');
  mark.className = 'mark';
  const title = document.createElement('span');
  title.textContent = 'Balto';
  const grow = document.createElement('span');
  grow.className = 'grow';
  const collapse = button('icon', '–', () => ((state.open = false), redraw()));
  collapse.setAttribute('aria-label', 'Collapse');
  head.append(mark, title, grow, collapse);
  const body = document.createElement('div');
  body.className = 'body';
  const line = document.createElement('b');
  line.textContent = words.text;
  body.append(line);
  const run = (act: 'set_reviewer' | 'take' | 'reassign', username: string) => async () => {
    state.busy = true;
    state.message = null;
    redraw();
    const error = await actions.act(act, username);
    state.busy = false;
    state.message = error ?? 'Done in GitLab. Reload the page to see it in GitLab\'s Reviewers.';
    redraw();
  };
  const hide = (act: 'dismiss' | 'restore') => async () => {
    state.busy = true;
    state.message = null;
    redraw();
    const error = await actions.hide(act);
    state.busy = false;
    state.message = error;
    redraw();
  };
  if (v.actions.includes('restore')) body.append(button('btn primary', 'Restore', hide('restore'), state.busy));
  const next = v.suggestion;
  if (next && v.actions.includes('set_reviewer')) {
    const why = document.createElement('p');
    why.className = 'muted';
    why.textContent = `${firstName(next.name)} is next: ${next.today} today, ${next.week} this week.`;
    body.append(why, button('btn primary', `Set ${firstName(next.name)} as reviewer in GitLab ↗`, run('set_reviewer', next.username), state.busy));
  }
  if (next && v.actions.includes('reassign')) body.append(button('btn primary', `Reassign to ${firstName(next.name)} in GitLab ↗`, run('reassign', next.username), state.busy));
  if (v.actions.includes('take')) body.append(button('btn primary', 'Take it in GitLab ↗', run('take', input.me), state.busy));
  if (v.actions.includes('commit') || v.actions.includes('cant_review')) {
    const hint = document.createElement('p');
    hint.className = 'muted';
    hint.textContent = 'Commit to a time or hand it off in the side panel.';
    body.append(hint);
  }
  if (state.message) {
    const p = document.createElement('p');
    p.className = state.message.startsWith('Done') ? 'muted' : 'error';
    p.setAttribute('role', 'status');
    p.textContent = state.message;
    body.append(p);
    if (state.message.startsWith('Done')) body.append(button('btn', 'Reload the page', actions.reload));
  }
  body.append(button('link', 'Open in the side panel', actions.openSidePanel));
  if (v.actions.includes('dismiss')) body.append(button('link', 'Dismiss: hide from my lists', hide('dismiss'), state.busy));
  card.append(head, body);
  dock.append(card);
}
