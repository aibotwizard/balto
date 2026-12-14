// Settings (UX section 7).
import { append, h } from './dom';
import { chain, linksOf } from './marks';
import { connectRow, BRIDGE_COMMAND } from './setup';
import type { Actions, UiState } from './types';
import { wordsFor } from './words';

const JIRA_WORDS: Record<string, string> = { not_signed_in: 'Jira asks you to sign in. Sign in to Jira in a tab.', unreachable: 'Jira does not answer.', no_jira_tab: 'No tab of your Jira is open: requests go through one.' };

export function settingsScreen(ui: UiState, a: Actions): HTMLElement {
  const s = ui.state;
  if (!s) return h('div', { class: 'skeleton' });
  const link = s.link;
  const quiet = s.settings.quiet.length;
  return append(
    h('div', { class: 'screen settings', 'data-scroll': 'settings' }),
    h('div', { class: 'chain-row' }, chain(linksOf(s)), h('span', { class: 'note' }, linksOf(s).words)),
    h('h3', {}, 'Jira'),
    h(
      'div',
      { class: 'card pad' },
      s.jira ? h('p', {}, h('b', {}, s.jira.base), h('br'), h('span', { class: 'note' }, `Signed in as ${s.jira.user.displayName} (${s.jira.user.name})`)) : h('p', { class: 'note' }, 'No Jira yet.'),
      JIRA_WORDS[s.health] ? h('p', { class: 'error' }, JIRA_WORDS[s.health]) : null,
      h(
        'label',
        { class: 'check' },
        h('input', { type: 'checkbox', checked: s.settings.viaTab, 'data-fid': 'via-tab', onchange: (e: Event) => a.settings({ ...s.settings, viaTab: (e.target as HTMLInputElement).checked }) }),
        h('span', {}, 'Send requests through an open Jira tab', h('br'), h('span', { class: 'note' }, 'For a Jira that refuses requests from the extension. A tab of your Jira must stay open.')),
      ),
      quiet ? h('p', { class: 'note' }, `You turned down ${quiet} ${quiet === 1 ? 'suggestion' : 'suggestions'} to add a board or project. `, h('button', { class: 'link', type: 'button', 'data-fid': 'suggest-again', onclick: () => a.settings({ ...s.settings, quiet: [] }) }, 'Suggest again')) : null,
      s.jira ? h('div', { class: 'acts' }, h('button', { class: 'btn', type: 'button', 'data-fid': 'change-jira', onclick: () => a.confirm('Use another Jira? The projects, boards and custom fields you chose, and the log, are forgotten.', 'Change address', () => a.changeJira()) }, 'Change address')) : null,
    ),
    h('h3', {}, 'Claude Code'),
    h(
      'div',
      { class: 'card pad' },
      link.state === 'connected' ? h('p', {}, `Connected to ${link.name || 'the bridge'} at ${link.address}`) : link.state === 'lost' ? h('p', { class: 'error' }, wordsFor(link.reason)) : h('p', { class: 'note' }, 'Not connected.'),
      h('p', { class: 'note' }, 'Start the bridge in the container with ', h('code', {}, BRIDGE_COMMAND), ' and paste the code it prints.'),
      link.state === 'connected' ? h('div', { class: 'acts' }, h('button', { class: 'btn', type: 'button', 'data-fid': 'disconnect', onclick: () => a.disconnect() }, 'Disconnect')) : connectRow(ui, a),
    ),
    h('h3', {}, 'Kept prompts'),
    h(
      'div',
      { class: 'card' },
      ...(s.prompts.length ? s.prompts.map((p) => h('div', { class: 'kept' }, h('div', { class: 'grow' }, h('b', {}, p.name), h('p', { class: 'note' }, p.text.slice(0, 120))), h('button', { class: 'btn quiet', type: 'button', 'data-fid': `remove-${p.id}`, onclick: () => a.removePrompt(p.id) }, 'Remove'))) : [h('p', { class: 'note pad' }, 'None. Keep one from the … menu.')]),
    ),
    h('h3', {}, 'Appearance'),
    h(
      'div',
      { class: 'mode', role: 'radiogroup', 'aria-label': 'Theme' },
      ...(['system', 'light', 'dark'] as const).map((t) => h('button', { type: 'button', role: 'radio', class: s.settings.theme === t ? 'on' : '', 'aria-checked': String(s.settings.theme === t), 'data-fid': `theme-${t}`, onclick: () => a.settings({ ...s.settings, theme: t }) }, t === 'system' ? 'As Chrome' : t === 'light' ? 'Light' : 'Dark')),
    ),
    h('h3', {}, 'Actions'),
    h('div', { class: 'acts' }, h('button', { class: 'btn danger', type: 'button', 'data-fid': 'forget', onclick: () => a.confirm('Forget everything Jura keeps in this browser: the Jira address, the access you set, the connection, the log and the kept prompts?', 'Forget everything', () => a.forget()) }, 'Forget everything in this browser')),
  );
}
