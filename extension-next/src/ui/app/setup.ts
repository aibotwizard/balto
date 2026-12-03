// Setup in the view (UC-36). In Chrome, Setup is in the popup, where Chrome's question for the
// address is asked. In VS Code the address is found and GitLab answers, without a sign-in or with
// the member's access token (A5), so the view only shows what is left: the team, a token, or what
// went wrong.
import type { Snapshot } from '../../engine/service';
import { firstName, hostOf } from '../../words';
import { append, avatar, h } from '../dom';
import type { AppActions, UiState } from './types';

/** What the view says once VS Code keeps the token (UC-36 A5). */
export const TOKEN_KEPT = 'The token is kept in VS Code';

function addressField(a: AppActions, ui: UiState, label: string): HTMLElement {
  const use = (from: HTMLElement) => {
    const base = (from.closest('.btnrow')?.querySelector('input') as HTMLInputElement | null)?.value.trim() ?? '';
    if (base) a.act({ type: 'setup:use', base }, 'Asked GitLab');
  };
  return h(
    'div',
    { class: 'btnrow' },
    h('input', { class: 'field', type: 'url', name: 'gitlab', placeholder: 'https://your-gitlab.example', autocomplete: 'off', 'aria-label': 'GitLab address', 'data-fid': 'gitlab-address', onkeydown: (e: Event) => ((e as KeyboardEvent).key === 'Enter' ? use(e.target as HTMLElement) : undefined) }),
    h('button', { class: 'btn primary', style: 'flex:none', disabled: ui.busy !== null, 'data-fid': 'gitlab-use', onclick: (e: Event) => use(e.target as HTMLElement) }, label),
  );
}

export function setupScreen(s: Snapshot, ui: UiState, a: AppActions): HTMLElement {
  const body = h('div', { class: 'setup' });
  if (s.setup === 'address') {
    // UC-36 A1.
    append(
      body,
      h('h2', {}, 'Where is your GitLab?'),
      h('p', {}, 'Balto did not find the address in this workspace: not in the setting ', h('code', {}, 'balto.gitlabUrl'), ', not in the environment, and not in a git remote.'),
      addressField(a, ui, 'Use this GitLab'),
      h('p', { class: 'small muted' }, 'Balto reads your merge requests there: titles, people and states. Never code, diffs or comments.'),
    );
  } else if (s.setup === 'signin') {
    // UC-36 A2: nothing is guessed. A5: GitLab.com, or a GitLab that asks for a sign-in, takes an access token.
    append(
      body,
      h('h2', {}, 'GitLab did not say who you are.'),
      h('p', {}, `${hostOf(s.base)} named no user, so Balto cannot read your merge requests.`),
      h('p', {}, 'GitLab.com, and a GitLab that asks for a sign-in, need a personal access token with the scope api. You type it in VS Code\'s own box; VS Code keeps it in its secret storage, and Balto sends it only to this address.'),
      h(
        'div',
        { class: 'btnrow' },
        h('button', { class: 'btn primary', style: 'flex:none', disabled: ui.busy !== null, 'data-fid': 'signin-token', onclick: () => a.gitlabToken('set', TOKEN_KEPT) }, 'Use an access token…'),
        h('button', { class: 'btn', style: 'flex:none', disabled: ui.busy !== null, 'data-fid': 'signin-retry', onclick: () => a.act({ type: 'setup:signin' }, 'Asked GitLab again') }, ui.busy ?? 'Try again'),
      ),
      h('p', { class: 'small muted', style: 'margin-top:8px' }, 'A workspace that reaches GitLab without a sign-in needs no token: then "Try again".'),
      h('p', { class: 'small muted', style: 'margin-top:8px' }, 'Is this the wrong address?'),
      addressField(a, ui, 'Use this address'),
    );
  } else if (s.setup === 'team' && s.me) {
    append(
      body,
      h('div', { class: 'holder' }, avatar({ username: s.me.username, name: s.me.name }, 'lg'), h('div', { class: 'grow' }, h('b', {}, `Hello, ${firstName(s.me.name)}`), h('span', { class: 'small muted' }, `@${s.me.username} on ${hostOf(s.base)}`))),
      h('h2', {}, 'Your team'),
      ...(s.spaces ?? []).map((space) => h('button', { class: 'choice', disabled: ui.busy !== null, onclick: () => a.act({ type: 'setup:space', path: space.path }, 'You are in your team') }, h('span', { class: 'grow' }, h('b', {}, space.name), h('span', { class: 'small muted' }, space.path)), '›')),
      h('button', { class: 'choice', disabled: ui.busy !== null, 'data-fid': 'setup-alone', onclick: () => a.act({ type: 'setup:alone' }, 'Showing only your merge requests') }, h('span', { class: 'grow' }, h('b', {}, 'Only my merge requests'), h('span', { class: 'small muted' }, 'No team. You can add one later.')), '›'),
      h('button', { class: 'link', onclick: () => a.openFull('space') }, 'Set up a team space…'),
      ui.busy ? h('p', { class: 'small muted' }, ui.busy) : null,
    );
  } else {
    append(body, h('h2', {}, 'Reading GitLab…'));
  }
  if (ui.error) append(body, h('p', { class: 'error', role: 'alert' }, ui.error));
  return body;
}
