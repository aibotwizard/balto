// The Settings tab (UX section 7).
import { append, h } from './dom';
import { connectRow, BRIDGE_COMMAND } from './setup';
import type { Actions, UiState } from './types';
import { wordsFor } from './words';

export function settingsScreen(ui: UiState, a: Actions): HTMLElement {
  const s = ui.state;
  if (!s) return h('div', { class: 'skeleton' });
  const link = s.link;
  return append(
    h('div', { class: 'screen settings', 'data-scroll': 'settings' }),
    h('h2', {}, 'Jira'),
    h(
      'div',
      { class: 'panel' },
      s.jira ? h('p', {}, h('b', {}, s.jira.base), h('br'), h('span', { class: 'small muted' }, `Signed in as ${s.jira.user.displayName} (${s.jira.user.name})`)) : h('p', { class: 'muted' }, 'No Jira yet.'),
      h(
        'label',
        { class: 'check' },
        h('input', { type: 'checkbox', checked: s.settings.viaTab, 'data-fid': 'via-tab', onchange: (e: Event) => a.settings({ ...s.settings, viaTab: (e.target as HTMLInputElement).checked }) }),
        h('span', {}, 'Send requests through an open Jira tab', h('br'), h('span', { class: 'small muted' }, 'For a Jira that refuses requests from the extension. A tab of your Jira must stay open.')),
      ),
      s.settings.quiet.length
        ? h('p', { class: 'small muted' }, `You turned down ${s.settings.quiet.length} ${s.settings.quiet.length === 1 ? 'suggestion' : 'suggestions'} to add a board or project. `, h('button', { class: 'btn ghost small', type: 'button', 'data-fid': 'suggest-again', onclick: () => a.settings({ ...s.settings, quiet: [] }) }, 'Suggest again'))
        : null,
      h('div', { class: 'btnrow' }, s.jira ? h('button', { class: 'btn', type: 'button', 'data-fid': 'change-jira', onclick: () => a.confirm('Use another Jira? The projects, boards and custom fields you chose, and the log, are forgotten.', 'Change address', () => a.changeJira()) }, 'Change address') : null),
    ),
    h('h2', {}, 'Claude Code'),
    h(
      'div',
      { class: 'panel' },
      link.state === 'connected'
        ? h('p', {}, `Connected to ${link.name || 'the bridge'} at ${link.address}`)
        : link.state === 'lost'
          ? h('p', { class: 'error' }, wordsFor(link.reason))
          : h('p', { class: 'muted' }, 'Not connected.'),
      h('p', { class: 'small muted' }, 'Start the bridge in the container with ', h('code', {}, BRIDGE_COMMAND), ' and paste the code it prints.'),
      link.state === 'connected' ? h('div', { class: 'btnrow' }, h('button', { class: 'btn', type: 'button', 'data-fid': 'disconnect', onclick: () => a.disconnect() }, 'Disconnect')) : connectRow(ui, a),
    ),
    h('h2', {}, 'Kept prompts'),
    h(
      'div',
      { class: 'panel' },
      ...(s.prompts.length ? s.prompts.map((p) => h('div', { class: 'kept' }, h('div', { class: 'grow' }, h('b', {}, p.name), h('p', { class: 'small muted' }, p.text.slice(0, 120))), h('button', { class: 'btn ghost small', type: 'button', 'data-fid': `remove-${p.id}`, onclick: () => a.removePrompt(p.id) }, 'Remove'))) : [h('p', { class: 'muted small' }, 'None. Keep one from the … menu under the prompt.')]),
    ),
    h('h2', {}, 'Appearance'),
    h(
      'div',
      { class: 'panel segs', role: 'radiogroup', 'aria-label': 'Theme' },
      ...(['system', 'light', 'dark'] as const).map((t) => h('button', { type: 'button', role: 'radio', class: `seg${s.settings.theme === t ? ' on' : ''}`, 'aria-checked': String(s.settings.theme === t), 'data-fid': `theme-${t}`, onclick: () => a.settings({ ...s.settings, theme: t }) }, t === 'system' ? 'As Chrome' : t === 'light' ? 'Light' : 'Dark')),
    ),
    h('h2', {}, 'Actions'),
    h('div', { class: 'panel' }, h('button', { class: 'btn danger', type: 'button', 'data-fid': 'forget', onclick: () => a.confirm('Forget everything Jura keeps in this browser: the Jira address, the access you set, the connection, the log and the kept prompts?', 'Forget everything', () => a.forget()) }, 'Forget everything in this browser')),
  );
}
