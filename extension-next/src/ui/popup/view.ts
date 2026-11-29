// X1 Popup and Setup (UX sections 3 and 4). A glance: what waits on me and how long; a row opens
// the MR in GitLab. It holds no card and no sheet, and never a field to type in.
import type { Snapshot } from '../../engine/service';
import type { MrView } from '../../engine/model';
import { ago, dayAndTime, firstName, hostOf } from '../../words';
import { append, avatar, h, mrRow, mount } from '../dom';

export type Detected = { base: string } | { notGitLab: true } | null;

export type PopupActions = {
  useGitLab(base: string): void;
  retrySignIn(): void;
  openGitLab(): void;
  greet(): void;
  chooseAlone(): void;
  chooseSpace(path: string): void;
  setUpSpace(): void;
  openMr(view: MrView): void;
  setReviewer(view: MrView, username: string): void;
  openSidePanel(tab?: string): void;
  openFullView(screen?: string): void;
  refresh(): void;
  setAvailability(value: string): void;
};

export type PopupState = { detected: Detected; denied: boolean; greeted: boolean; busy: string | null; error: string | null; toast: string | null };

const MAX_WAITING = 5;
const MAX_MINE = 3;

function header(s: Snapshot, a: PopupActions): HTMLElement {
  return h(
    'div',
    { class: 'head' },
    h('span', { class: 'mark', 'aria-hidden': 'true' }),
    h('span', { class: 'name' }, 'Balto'),
    s.space ? h('span', { class: 'team' }, `· ${s.space.name}`) : s.mode === 'alone' ? h('span', { class: 'team' }, '· My merge requests') : null,
    h('span', { class: 'grow' }),
    s.setup === 'ready' ? h('button', { class: 'icon', title: 'Open the side panel', 'aria-label': 'Open the side panel', onclick: () => a.openSidePanel() }, '▣') : null,
    s.setup === 'ready' ? h('button', { class: 'icon', title: 'Open the full view', 'aria-label': 'Open the full view', onclick: () => a.openFullView() }, '⤢') : null,
  );
}

function step(n: number): HTMLElement {
  return h('p', { class: 'small muted' }, `Step ${n} of 3`);
}

function setupView(s: Snapshot, st: PopupState, a: PopupActions): HTMLElement {
  const body = h('div', { class: 'setup' });
  if (s.setup === 'address') {
    if (st.detected && 'base' in st.detected) {
      const base = st.detected.base;
      append(body, 
        step(1),
        h('h2', {}, `Use Balto on ${hostOf(base)}?`),
        h('p', {}, 'Balto reads your merge requests here: titles, people and states. Never code, diffs or comments.'),
        st.denied ? h('p', { class: 'banner' }, 'Balto is off for this address. Click Use this GitLab to be asked again.') : null,
        !st.denied && s.base === base ? h('p', { class: 'banner' }, `Chrome no longer allows Balto on ${hostOf(base)}.`) : null,
        h('button', { class: 'btn primary full', onclick: () => a.useGitLab(base), disabled: st.busy !== null }, st.busy ?? 'Use this GitLab'),
        h('p', { class: 'small muted' }, 'Chrome will ask you to confirm.'),
      );
    } else {
      append(body, step(1), h('h2', {}, 'Open your GitLab, then click the icon again.'), h('p', { class: 'muted' }, 'Balto works with your company\'s own GitLab. It reads only the address you allow.'));
    }
  } else if (s.setup === 'signin') {
    append(body, 
      step(2),
      h('h2', {}, 'You are not signed in to GitLab.'),
      h('p', {}, `Balto cannot read your MRs. Sign in to ${hostOf(s.base)}, then reopen this.`),
      h('div', { class: 'btnrow' }, h('button', { class: 'btn primary', onclick: a.openGitLab }, 'Open GitLab'), h('button', { class: 'btn', onclick: a.retrySignIn }, 'I signed in')),
    );
  } else if (s.setup === 'team' && !st.greeted && s.me) {
    append(body, 
      step(2),
      h('div', { class: 'holder' }, avatar({ username: s.me.username, name: s.me.name }, 'lg'), h('div', { class: 'grow' }, h('b', {}, `Hello, ${firstName(s.me.name)}`), h('span', { class: 'small muted' }, `@${s.me.username} on ${hostOf(s.base)}`))),
      h('p', {}, 'Balto uses your GitLab sign-in. There is no account and no password.'),
      h('button', { class: 'btn primary full', onclick: a.greet }, 'Continue'),
      h('p', { class: 'small muted' }, 'Not you? Sign in to GitLab as someone else and reopen this.'),
    );
  } else if (s.setup === 'team') {
    append(body, 
      step(3),
      h('h2', {}, 'Your team'),
      ...(s.spaces ?? []).map((space) => h('button', { class: 'choice', onclick: () => a.chooseSpace(space.path), disabled: st.busy !== null }, h('span', { class: 'grow' }, h('b', {}, space.name), h('span', { class: 'small muted' }, space.path)), '›')),
      h('button', { class: 'choice', onclick: a.chooseAlone, disabled: st.busy !== null }, h('span', { class: 'grow' }, h('b', {}, 'Only my merge requests'), h('span', { class: 'small muted' }, 'No team. You can add one later.')), '›'),
      h('button', { class: 'link', onclick: a.setUpSpace }, 'Set up a team space…'),
      st.busy ? h('p', { class: 'small muted' }, st.busy) : null,
    );
  }
  if (st.error) append(body, h('p', { class: 'error', role: 'alert' }, st.error));
  return body;
}

function banners(s: Snapshot): HTMLElement[] {
  const out: HTMLElement[] = [];
  if (s.failure?.kind === 'reader_out_of_date') out.push(h('p', { class: 'banner' }, `Balto cannot read GitLab ${s.gitlabVersion ?? ''} yet. Nothing is guessed.`.replace('  ', ' ')));
  if (s.unreachableSince) out.push(h('p', { class: 'banner late' }, `GitLab cannot be reached. Showing what was read ${ago(s.readAt, s.now)}.`));
  if (s.spaceFailure) out.push(h('p', { class: 'banner' }, `${s.spaceFailure} Showing only your MRs.`));
  if (s.offUntil) out.push(h('p', { class: 'small muted' }, `You are off until ${dayAndTime(s.offUntil)}. Clocks are paused.`));
  return out;
}

function readyView(s: Snapshot, st: PopupState, a: PopupActions): HTMLElement {
  const me = s.me?.username ?? '';
  const body = h('div', { class: `body ${s.unreachableSince ? '' : ''}` });
  append(body, ...banners(s));
  const list = (views: MrView[], max: number, action?: (v: MrView) => HTMLElement | null) =>
    h('div', { class: `card ${s.unreachableSince ? 'dim' : ''}`, role: 'list' }, ...views.slice(0, max).map((v) => mrRow(v, { me, onOpen: () => a.openMr(v), action: action?.(v) ?? null, showHolder: v.role === 'author' })));

  append(body, h('div', { class: 'sect' }, h('h2', {}, 'Waiting on me'), h('span', { class: 'count' }, String(s.waiting.length))));
  if (s.waiting.length > 0) append(body, list(s.waiting, MAX_WAITING));
  else {
    append(body, h('p', { class: 'banner' }, 'Nothing is waiting on you.'));
    if (s.needsReviewer.length > 0) append(body, h('p', { class: 'small', style: 'margin-top:6px' }, `${s.needsReviewer.length} ${s.needsReviewer.length === 1 ? 'MR needs' : 'MRs need'} a reviewer · `, h('button', { class: 'link', onclick: () => a.openSidePanel('team') }, 'Open')));
  }
  const mine = s.mine.filter((v) => v.onMe || v.state === 'needs_reviewer' || v.actions.includes('reassign'));
  const mineShown = mine.length > 0 ? mine : s.mine;
  if (mineShown.length > 0) {
    append(body, h('div', { class: 'sect' }, h('h2', {}, 'My MRs'), h('span', { class: 'count' }, String(s.mine.length))));
    append(body, 
      list(mineShown, MAX_MINE, (v) =>
        v.suggestion && (v.actions.includes('set_reviewer') || v.actions.includes('reassign'))
          ? h('button', { class: 'btn sm gitlab-mark', onclick: () => a.setReviewer(v, v.suggestion?.username ?? ''), disabled: st.busy !== null }, `${v.actions.includes('reassign') ? 'Reassign to' : 'Set'} ${firstName(v.suggestion.name)}${v.actions.includes('reassign') ? '' : ' as reviewer'}`)
          : null,
      ),
    );
  }
  const more = Math.max(0, s.waiting.length - MAX_WAITING) + Math.max(0, mineShown.length - MAX_MINE);
  if (more > 0) append(body, h('p', { class: 'small', style: 'margin-top:8px' }, `${more} more · `, h('button', { class: 'link', onclick: () => a.openSidePanel() }, 'Open in the side panel')));
  if (st.error) append(body, h('p', { class: 'error', role: 'alert' }, st.error));
  if (st.toast) append(body, h('p', { class: 'toast', role: 'status' }, st.toast));
  return body;
}

function footer(s: Snapshot, a: PopupActions): HTMLElement {
  const availability = s.myFile.availability;
  const select = h(
    'select',
    { class: 'status', 'aria-label': 'Your availability', onchange: (e: Event) => a.setAvailability((e.target as HTMLSelectElement).value) },
    h('option', { value: 'available', selected: availability.state === 'available' }, 'Available'),
    h('option', { value: 'at_capacity', selected: availability.state === 'at_capacity' }, 'At capacity'),
    h('option', { value: 'away', selected: availability.state === 'away' }, availability.state === 'away' && availability.until ? `Away until ${dayAndTime(availability.until)}` : 'Away'),
  );
  return h(
    'div',
    { class: 'foot' },
    s.me ? avatar({ username: s.me.username, name: s.me.name }, 'sm') : null,
    select,
    h('span', { class: 'grow', style: 'flex:1' }),
    h('span', { class: 'small muted' }, s.readAt ? `Read ${ago(s.readAt, s.now)}` : 'Reading GitLab…'),
    h('button', { class: 'btn sm', onclick: a.refresh }, 'Refresh'),
  );
}

export function renderPopup(root: HTMLElement, s: Snapshot | null, st: PopupState, a: PopupActions): void {
  if (!s) {
    mount(root, h('div', { class: 'popup balto' }, h('div', { class: 'head' }, h('span', { class: 'mark', 'aria-hidden': 'true' }), h('span', { class: 'name' }, 'Balto')), h('div', { class: 'body' }, h('div', { class: 'skeleton' }), h('div', { class: 'skeleton' }), h('div', { class: 'skeleton' })), h('div', { class: 'foot' }, h('span', { class: 'small muted' }, 'Reading GitLab…'))));
    return;
  }
  if (s.setup !== 'ready') {
    mount(root, h('div', { class: 'popup balto short' }, header(s, a), setupView(s, st, a)));
    return;
  }
  mount(root, h('div', { class: 'popup balto' }, header(s, a), readyView(s, st, a), footer(s, a)));
  const first = root.querySelector<HTMLElement>('.rowlink');
  first?.focus();
}
