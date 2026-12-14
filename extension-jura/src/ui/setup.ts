// Setup (JA-01, JA-02; UX section 3): the chain you are building, station by station. Each is done
// before the next opens. Opened on a tab of your Jira, one click does the first two (JA-01.6).
import { parseCode } from '../shared/protocol';
import { hasScope, presetModes } from '../policy/policy';
import { boardOffers, findProjects, tabProject } from '../policy/suggest';
import { append, h, iconButton } from './dom';
import { icon } from './icons';
import { fingerprint } from './marks';
import type { Actions, UiState } from './types';
import { wordsFor } from './words';

export const BRIDGE_COMMAND = 'node dist-bridge/bridge.mjs';

/** Whether Setup is shown instead of the conversation. */
export const needsSetup = (ui: UiState): boolean => !ui.state?.jira || !hasScope(ui.state.policy) || ui.state.link.state === 'none';

type At = 'done' | 'now' | 'later';

function station(n: number, title: string, at: At, said: string | null, ...body: (Node | null)[]): HTMLElement {
  return h(
    'section',
    { class: `station ${at}`, 'aria-current': at === 'now' ? 'step' : null },
    h('span', { class: 'pin', 'aria-hidden': 'true' }, at === 'done' ? icon('check', { size: 12 }) : h('span', {}, String(n))),
    h('div', {}, h('h4', {}, title), said ? h('p', { class: 'said' }, said) : null, at === 'now' && body.some(Boolean) ? h('div', { class: 'body' }, ...body) : at === 'done' ? h('div', { class: 'after' }, ...body) : null),
  );
}

/** JA-01.8: how many projects the list draws at once. The others are found by typing; none is left out. */
export const PROJECTS_SHOWN = 100;

/** JA-01.8: a field that finds among every project Jira lists, and the list under it. */
function projectFinder(ui: UiState, a: Actions): HTMLElement {
  const s = ui.state;
  const projects = ui.lists?.projects ?? [];
  const tab = ui.lists ? tabProject({ ...ui.context, project: ui.project }, { projects, boards: ui.lists.boards }) : null;
  const matches = findProjects(projects, ui.query);
  const ordered = tab && matches.includes(tab) ? [tab, ...matches.filter((p) => p !== tab)] : matches;
  const shown = ordered.slice(0, PROJECTS_SHOWN);
  const pick = (p: { key: string } | undefined) => {
    if (!p || !s) return;
    a.query('');
    a.setPolicy({ ...s.policy, projects: [p.key] });
  };
  const options = (from: Element): HTMLElement[] => Array.from(from.closest('.project-find')?.querySelectorAll<HTMLElement>('[role="option"]') ?? []);
  const count = `${matches.length === projects.length ? '' : `${matches.length} of `}${projects.length} ${projects.length === 1 ? 'project' : 'projects'}${ordered.length > shown.length ? `. The first ${PROJECTS_SHOWN} are listed: type to find the others.` : ''}`;
  return h(
    'div',
    { class: 'project-find' },
    h('input', {
      class: 'field',
      type: 'text',
      role: 'combobox',
      'aria-expanded': 'true',
      'aria-controls': 'project-list',
      'aria-autocomplete': 'list',
      'aria-label': 'Find a project',
      placeholder: 'Find a project by key or name',
      autocomplete: 'off',
      spellcheck: 'false',
      'data-fid': 'project-find',
      value: ui.query,
      oninput: (e: Event) => a.query((e.target as HTMLInputElement).value),
      onkeydown: (event: Event) => {
        const e = event as KeyboardEvent;
        if (e.key === 'Enter') pick(shown[0]);
        else if (e.key === 'ArrowDown') options(e.target as Element)[0]?.focus();
        else return;
        e.preventDefault();
      },
    }),
    h(
      'div',
      {
        class: 'pick',
        id: 'project-list',
        role: 'listbox',
        'aria-label': 'Projects',
        'data-scroll': 'projects',
        onkeydown: (event: Event) => {
          const e = event as KeyboardEvent;
          const all = options(e.target as Element);
          const at = all.indexOf(e.target as HTMLElement);
          if (e.key === 'ArrowDown') all[Math.min(all.length - 1, at + 1)]?.focus();
          else if (e.key === 'ArrowUp') (at <= 0 ? (e.target as Element).closest('.project-find')?.querySelector<HTMLElement>('input') : all[at - 1])?.focus();
          else return;
          e.preventDefault();
        },
      },
      ...shown.map((p) =>
        h(
          'button',
          { type: 'button', role: 'option', 'aria-selected': 'false', tabindex: '-1', 'data-fid': `pick-${p.key}`, 'aria-label': `${p.key} · ${p.name}`, 'aria-description': p === tab ? 'Open in your tab' : null, onclick: () => pick(p) },
          h('code', {}, p.key),
          h('span', {}, p.name, p === tab ? h('i', { class: 'note' }, ' · open in your tab') : null),
          icon('right', { size: 12 }),
        ),
      ),
      !ui.lists ? h('p', { class: 'note' }, 'Reading your projects…') : shown.length ? null : h('p', { class: 'note' }, projects.length ? 'No project by that key or name.' : 'Jira lists no project for you.'),
    ),
    projects.length ? h('p', { class: 'note', 'aria-live': 'polite' }, count) : null,
  );
}

const fieldOf = (e: Event): HTMLInputElement | null => (e.target as HTMLElement).closest('.row')?.querySelector('input') ?? null;

/** A code field and its Connect button: also used in Settings. A pasted code connects by itself. */
export function connectRow(ui: UiState, a: Actions): HTMLElement {
  const go = (e: Event) => {
    const code = fieldOf(e)?.value.trim();
    if (code) a.connect(code);
  };
  return h(
    'div',
    { class: 'row' },
    h('input', {
      class: 'field',
      type: 'password',
      placeholder: 'http://127.0.0.1:47816#…',
      autocomplete: 'off',
      'aria-label': 'Connection code',
      'data-fid': 'code',
      'data-keep': true,
      onkeydown: (e: Event) => ((e as KeyboardEvent).key === 'Enter' ? go(e) : undefined),
      onpaste: (e: Event) => {
        const pasted = (e as ClipboardEvent).clipboardData?.getData('text').trim() ?? '';
        if (parseCode(pasted)) a.connect(pasted);
      },
    }),
    h('button', { class: 'btn go', type: 'button', disabled: ui.busy, 'data-fid': 'connect', onclick: go }, 'Connect'),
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
  // JA-01.6: a Jira the open tab shows, while none is set up.
  const found = jira ? null : ui.found;
  const offers = s && ui.lists && scoped ? boardOffers(s.policy, ui.context, ui.lists) : [];
  const readOnly = s ? { ...s.policy, operations: presetModes('read') } : null;
  return append(
    h('div', { class: 'setup', 'data-scroll': 'setup' }),
    icon('peaks', { size: 26 }),
    h('h3', {}, 'Claude works in your Jira. You hold the gate.'),
    h('p', { class: 'lede' }, 'Three links make the chain. Nothing else connects the container to Jira.'),
    h(
      'div',
      { class: 'stations' },
      station(
        1,
        'Your Jira',
        jira ? 'done' : 'now',
        jira ? `Signed in as ${jira.user.displayName} at ${jira.base}` : `${found ? `The open tab looks like a Jira: ${found.base.replace(/^https?:\/\//, '')}.` : 'Open Jura on a tab of your Jira, or type its address.'} Jura uses your own sign-in there; it stores no password.`,
        found ? h('button', { class: 'btn go', type: 'button', disabled: ui.busy, 'data-fid': 'jira-found', onclick: () => a.checkJira(found.base, { project: found.project, board: found.board }) }, found.project ? `Allow and use ${found.project}` : found.board !== null ? 'Allow and use the open board\'s project' : 'Allow and use this Jira') : null,
        found ? h('p', { class: 'note' }, 'Or another address:') : null,
        jira ? null : h('div', { class: 'row' }, h('input', { class: 'field', type: 'url', placeholder: 'https://example.com/jira', 'aria-label': 'Jira address', 'data-fid': 'jira', 'data-keep': true, onkeydown: (e: Event) => ((e as KeyboardEvent).key === 'Enter' ? check(e) : undefined) }), h('button', { class: `btn${found ? '' : ' go'}`, type: 'button', disabled: ui.busy, 'data-fid': 'jira-check', onclick: check }, 'Allow and check')),
        jira ? null : h('p', { class: 'note' }, 'Chrome asks to allow this one address.'),
      ),
      station(
        2,
        'The gate, in this browser',
        !jira ? 'later' : scoped ? 'done' : 'now',
        scoped && s ? `Claude may see ${s.policy.projects === 'all' ? 'all projects' : s.policy.projects.join(', ')}. Change it under Access.` : 'Which project may Claude see? You can add more later.',
        scoped
          ? offers.length
            ? h('div', { class: 'tokens' }, h('span', { class: 'note' }, 'Its boards:'), ...offers.map((b) => h('button', { type: 'button', class: 'chip offer', 'data-fid': `offer-board-${b.id}`, onclick: () => s && s.policy.boards !== 'all' && a.setPolicy({ ...s.policy, boards: [...s.policy.boards, b.id] }) }, icon('plus', { size: 10 }), b.name)))
            : null
          : projectFinder(ui, a),
        scoped || !readOnly ? null : h('div', { class: 'starts' }, 'Claude starts Read only: ten reads, no change.', fingerprint(readOnly)),
      ),
      station(
        3,
        'Claude Code, in your dev container',
        linked ? 'done' : jira && scoped ? 'now' : 'later',
        linked && s?.link.state === 'connected' ? `Connected to ${s.link.name || 'the bridge'} at ${s.link.address}` : 'Start the bridge there and paste its code here.',
        linked ? null : h('div', { class: 'cmd' }, h('code', {}, BRIDGE_COMMAND), iconButton('copy', 'Copy the command', { 'data-fid': 'copy-command', onclick: () => a.copy(BRIDGE_COMMAND) })),
        linked ? null : connectRow(ui, a),
        linked ? null : h('p', { class: 'note' }, 'Chrome asks once to allow 127.0.0.1: that is this computer. VS Code forwards the bridge\'s port from the container.'),
        !linked && s?.link.state === 'lost' ? h('p', { class: 'error' }, wordsFor(s.link.reason)) : null,
      ),
    ),
    ui.error ? h('p', { class: 'error', role: 'alert' }, wordsFor(ui.error.code, ui.error.say)) : null,
  );
}
