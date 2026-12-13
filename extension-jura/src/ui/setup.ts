// Setup (JA-01, JA-02; UX section 3): three steps on one screen, each done before the next opens.
import { hasScope } from '../policy/policy';
import { append, h } from './dom';
import { icon } from './icons';
import type { Actions, UiState } from './types';
import { wordsFor } from './words';

export const BRIDGE_COMMAND = 'node dist-bridge/bridge.mjs';

/** Whether Setup is shown instead of the tabs. */
export const needsSetup = (ui: UiState): boolean => !ui.state?.jira || !hasScope(ui.state.policy) || ui.state.link.state === 'none';

function step(n: number, title: string, done: boolean, open: boolean, ...body: (Node | null)[]): HTMLElement {
  return h('section', { class: `step${done ? ' done' : ''}${open ? ' open' : ''}` }, h('h3', {}, h('span', { class: 'n', 'aria-hidden': 'true' }, done ? icon('check', { size: 12 }) : String(n)), title), ...(open || done ? body : []));
}

const fieldOf = (e: Event): HTMLInputElement | null => (e.target as HTMLElement).closest('.btnrow')?.querySelector('input') ?? null;

/** A code field and its Connect button: also used in Settings. */
export function connectRow(ui: UiState, a: Actions): HTMLElement {
  const go = (e: Event) => {
    const code = fieldOf(e)?.value.trim();
    if (code) a.connect(code);
  };
  return h(
    'div',
    { class: 'btnrow' },
    h('input', { class: 'field', type: 'password', placeholder: 'http://127.0.0.1:47816#…', autocomplete: 'off', 'aria-label': 'Connection code', 'data-fid': 'code', onkeydown: (e: Event) => ((e as KeyboardEvent).key === 'Enter' ? go(e) : undefined) }),
    h('button', { class: 'btn primary', type: 'button', disabled: ui.busy, 'data-fid': 'connect', onclick: go }, 'Connect'),
  );
}

export function setupScreen(ui: UiState, a: Actions): HTMLElement {
  const s = ui.state;
  const jira = s?.jira ?? null;
  const scoped = !!s && hasScope(s.policy);
  const linked = s?.link.state === 'connected';
  const check = (e: Event) => {
    const base = fieldOf(e)?.value.trim();
    if (base) a.checkJira(base);
  };
  const projects = ui.lists?.projects ?? [];
  return append(
    h('div', { class: 'screen setup', 'data-scroll': 'setup' }),
    h('div', { class: 'hello' }, icon('mountain', { size: 22 }), h('div', {}, h('h2', {}, 'Jura'), h('p', { class: 'small muted' }, 'Claude Code in your dev container, working in your Jira, inside the bounds you set.'))),
    step(
      1,
      'Your Jira',
      !!jira,
      !jira,
      jira
        ? h('p', { class: 'small' }, `Signed in as ${jira.user.displayName} at ${jira.base}`)
        : h('div', {}, h('div', { class: 'btnrow' }, h('input', { class: 'field', type: 'url', placeholder: 'https://example.com/jira', 'aria-label': 'Jira address', 'data-fid': 'jira', onkeydown: (e: Event) => ((e as KeyboardEvent).key === 'Enter' ? check(e) : undefined) }), h('button', { class: 'btn primary', type: 'button', disabled: ui.busy, 'data-fid': 'jira-check', onclick: check }, 'Allow and check')), h('p', { class: 'small muted' }, 'Chrome asks to allow this one address. Jura uses your own sign-in there; it stores no password.')),
    ),
    step(
      2,
      'What the agent may see',
      !!jira && scoped,
      !!jira && !scoped,
      scoped && s
        ? h('p', { class: 'small' }, s.policy.projects === 'all' ? 'All projects' : s.policy.projects.join(', '), ' · change it under Access')
        : h(
            'div',
            {},
            h('p', { class: 'small muted' }, 'Choose one project to start. Boards and more under Access. The agent starts Read only.'),
            h('div', { class: 'pick' }, ...(projects.length ? projects.slice(0, 30).map((p) => h('button', { type: 'button', class: 'chip offer', 'data-fid': `pick-${p.key}`, onclick: () => s && a.setPolicy({ ...s.policy, projects: [p.key] }) }, `${p.key} · ${p.name}`)) : [h('p', { class: 'small muted' }, 'Reading your projects…')])),
          ),
    ),
    step(
      3,
      'Claude Code in your dev container',
      linked,
      !!jira && scoped && !linked,
      linked && s?.link.state === 'connected'
        ? h('p', { class: 'small' }, `Connected to ${s.link.name || 'the bridge'} at ${s.link.address}`)
        : h(
            'div',
            {},
            h('p', { class: 'small' }, 'In the container\'s terminal, run the bridge and paste the code it prints:'),
            h('pre', { class: 'cmd' }, BRIDGE_COMMAND),
            connectRow(ui, a),
            h('p', { class: 'small muted' }, 'Chrome asks once to allow 127.0.0.1: that is this computer. VS Code forwards the bridge\'s port from the container.'),
            s?.link.state === 'lost' ? h('p', { class: 'error' }, wordsFor(s.link.reason)) : null,
          ),
    ),
    ui.error ? h('p', { class: 'error', role: 'alert' }, wordsFor(ui.error.code, ui.error.say)) : null,
  );
}
