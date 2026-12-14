// Access (JA-06, UX section 5): the one place where the agent's bounds are set. It says the policy in
// a sentence and as a fingerprint, both made by the policy module (JA-06.8), and sends the whole
// policy to the service worker, which makes it safe (JA-06.3); the view only offers choices.
import { OPERATIONS, isChange, type Group, type Operation } from '../shared/catalogue';
import { modeOf, modesFor, PRESETS, presetModes, presetOf, type Mode, type Policy, type Preset } from '../policy/policy';
import { boardOffers } from '../policy/suggest';
import { sum } from '../policy/summary';
import { append, h } from './dom';
import { icon } from './icons';
import { fingerprint, legend } from './marks';
import { isOpen, type Actions, type UiState } from './types';

const GROUPS: { group: Group; title: string; open: boolean }[] = [
  { group: 'read', title: 'Read', open: false },
  { group: 'change', title: 'Change', open: true },
  { group: 'askOnly', title: 'Always asks', open: true },
];
const MODE_WORDS: Record<Mode, string> = { off: 'Off', ask: 'Ask', allow: 'Allow' };
const PRESET_WORDS: Record<Preset, string> = { read: 'Claude looks and proposes. Nothing changes.', comment: 'It may also comment, one approval at a time.', ask: 'Every change and every delete waits for your click.' };

function listWords(policy: Policy): string {
  return policy.projects === 'all' ? 'every project you can read' : policy.projects.join(', ');
}

type Option<T> = { value: T; code: string; words: string };

/** Tokens with a way to add one from what Jira lists: projects, boards, custom fields. */
function chooser<T extends string | number>(ui: UiState, a: Actions, o: { label: string; fid: string; chosen: T[]; all: boolean; allWords?: string; options: Option<T>[]; set(next: T[] | 'all'): void; onAll?: () => void; none: string; offers?: { value: T; words: string; title: string }[] }): HTMLElement {
  const menuId = `add-${o.fid}`;
  const open = ui.menu === menuId;
  const left = o.options.filter((x) => !o.chosen.includes(x.value));
  const query = ui.query.trim().toLowerCase();
  const found = left.filter((x) => !query || `${x.code} ${x.words}`.toLowerCase().includes(query)).slice(0, 50);
  const token = (x: Option<T>) => h('span', { class: 'tok' }, h('code', {}, x.code), x.words, h('button', { type: 'button', class: 'chip-x', 'aria-label': `Remove ${x.code} ${x.words}`.trim(), 'data-fid': `remove-${o.fid}-${x.value}`, onclick: () => o.set(o.chosen.filter((v) => v !== x.value)) }, icon('cross', { size: 10 })));
  return h(
    'div',
    { class: 'where-row' },
    h('span', { class: 'where-label' }, o.label),
    h(
      'div',
      { class: 'tokens' },
      o.all ? h('span', { class: 'tok' }, o.allWords ?? 'All', h('button', { type: 'button', class: 'chip-x', 'aria-label': `Stop allowing ${o.allWords ?? 'all'}`, onclick: () => o.set([]) }, icon('cross', { size: 10 }))) : null,
      ...(o.all ? [] : o.chosen.map((v) => token(o.options.find((x) => x.value === v) ?? { value: v, code: String(v), words: '' }))),
      !o.all && o.chosen.length === 0 ? h('span', { class: 'none' }, o.none) : null,
      // JA-10.6: what the open tab and the projects in scope suggest, one click each.
      ...(o.all ? [] : (o.offers ?? []).map((x) => h('button', { type: 'button', class: 'chip offer', title: x.title, 'data-fid': `offer-${o.fid === 'boards' ? 'board' : o.fid}-${x.value}`, onclick: () => o.set([...o.chosen, x.value]) }, icon('plus', { size: 10 }), x.words))),
      !o.all && (left.length || o.onAll)
        ? h(
            'div',
            { class: 'menu-at' },
            h('button', { type: 'button', class: 'chip offer', 'aria-haspopup': 'listbox', 'aria-expanded': String(open), 'data-fid': menuId, 'data-menu-button': menuId, onclick: () => a.menu(open ? null : menuId) }, icon('plus', { size: 10 }), 'Add'),
            open
              ? h(
                  'div',
                  { class: 'pop list', 'data-menu': menuId, role: 'dialog', 'aria-label': `Add to ${o.label}` },
                  left.length > 6 ? h('input', { class: 'field', type: 'text', placeholder: 'Find…', 'aria-label': `Find in ${o.label}`, 'data-fid': `${menuId}-filter`, value: ui.query, oninput: (e: Event) => a.query((e.target as HTMLInputElement).value) }) : null,
                  h(
                    'div',
                    { class: 'pop-items', role: 'listbox' },
                    ...found.map((x) => h('button', { type: 'button', role: 'option', class: 'menuitem', 'data-fid': `${menuId}-${x.value}`, onclick: () => { a.menu(null); o.set([...o.chosen, x.value]); } }, h('code', {}, x.code), h('span', { class: 'menuitem-label' }, x.words))),
                    found.length ? null : h('p', { class: 'note' }, 'Nothing by that name.'),
                  ),
                  o.onAll ? h('button', { type: 'button', class: 'menuitem all', 'data-fid': `all-${o.fid}`, onclick: () => { a.menu(null); o.onAll?.(); } }, `${o.allWords ?? 'All'}…`) : null,
                )
              : null,
          )
        : null,
    ),
  );
}

/** JA-06.10: one operation, one group of radio buttons; read a column down. */
function opRow(o: Operation, policy: Policy, ui: UiState, a: Actions): HTMLElement[] {
  const current = modeOf(policy, o.tool);
  const set = (mode: Mode) => {
    const next: Policy = { ...policy, operations: { ...policy.operations, [o.tool]: mode } };
    // JA-06.5: a change allowed without asking is said first.
    if (mode === 'allow' && isChange(o)) a.confirm(`Claude will "${o.words.toLowerCase()}" in ${listWords(policy)} without asking you. Each one is made in your name.`, 'Allow', () => a.setPolicy(next));
    else a.setPolicy(next);
  };
  const cell = (mode: Mode) => {
    const possible = modesFor(o).includes(mode);
    const on = current === mode;
    // An ask-only operation has a lock where Allow would be (JA-06.3).
    if (!possible && mode === 'allow' && o.group === 'askOnly') return h('span', { class: 'c' }, h('button', { type: 'button', role: 'radio', class: 'dot-btn', 'aria-checked': 'false', 'aria-label': `${MODE_WORDS[mode]}: this always asks, it cannot be allowed`, disabled: true, 'data-fid': `mode-${o.tool}-${mode}` }, icon('lock', { size: 12 })));
    const colour = !on ? '' : mode === 'off' ? ' is-off' : mode === 'ask' ? ' is-ask' : isChange(o) ? ' is-hot' : ' is-read';
    return h('span', { class: 'c' }, h('button', { type: 'button', role: 'radio', class: 'dot-btn', 'aria-checked': String(on), 'aria-label': MODE_WORDS[mode], title: possible ? `${MODE_WORDS[mode]}: ${o.words}` : 'Always on', disabled: !possible || ui.busy, 'data-fid': `mode-${o.tool}-${mode}`, onclick: () => set(mode) }, h('span', { class: `dot${colour}` })));
  };
  return [h('span', { class: 'n', id: `op-${o.tool}` }, o.words, o.always ? h('span', { class: 'note' }, ' · always on') : null), h('div', { class: 'cs', role: 'radiogroup', 'aria-labelledby': `op-${o.tool}` }, cell('off'), cell('ask'), cell('allow'))];
}

function groupHead(g: (typeof GROUPS)[number], policy: Policy, ui: UiState, a: Actions): { head: HTMLElement; open: boolean } {
  const id = `group-${g.group}`;
  const open = isOpen(ui, id, g.open);
  const ops = OPERATIONS.filter((o) => o.group === g.group);
  const n = (mode: Mode) => ops.filter((o) => modeOf(policy, o.tool) === mode).length;
  const said = g.group === 'read' ? (n('allow') === ops.length ? 'all allowed' : `${n('allow')} allowed${n('ask') ? ` · ${n('ask')} ask` : ''}`) : [n('ask') ? `${n('ask')} ${n('ask') === 1 ? 'asks' : 'ask'}` : '', n('allow') ? `${n('allow')} without asking` : ''].filter(Boolean).join(' · ') || 'all off';
  return { open, head: h('button', { type: 'button', class: 'g', 'aria-expanded': String(open), 'data-fid': id, onclick: () => a.toggle(id) }, g.title, h('span', {}, `${ops.length} · ${said}`), icon(open ? 'down' : 'right', { size: 11 })) };
}

export function accessScreen(ui: UiState, a: Actions): HTMLElement {
  const s = ui.state;
  if (!s) return h('div', { class: 'skeleton' });
  const policy = s.policy;
  const lists = ui.lists;
  const preset = presetOf(policy.operations);
  const number = (fid: string, value: number, min: number, max: number, set: (n: number) => Policy, label: string) =>
    h('input', { class: 'num', type: 'number', min, max, value, 'aria-label': label, 'data-fid': fid, onchange: (e: Event) => {
      const n = Number((e.target as HTMLInputElement).value);
      if (Number.isInteger(n) && n >= min && n <= max) a.setPolicy(set(n));
    } });
  const sentences = sum(policy, { projects: lists?.projects ?? [], boards: lists?.boards ?? [] });
  return append(
    h('div', { class: 'screen access', 'data-scroll': 'access' }),
    // JA-06.8: the policy in sum.
    h('p', { class: 'sum', 'data-fid-text': 'sum' }, ...sentences.flatMap((parts, i) => [...(i ? [' '] : []), ...parts.map((p) => (p.strong ? h('b', {}, p.text) : p.text))])),
    fingerprint(policy, true),
    legend(policy),

    h('h3', {}, 'Where'),
    h(
      'div',
      { class: 'card' },
      chooser(ui, a, {
        label: 'Projects',
        fid: 'projects',
        chosen: policy.projects === 'all' ? [] : policy.projects,
        all: policy.projects === 'all',
        allWords: 'All projects',
        options: (lists?.projects ?? []).map((p) => ({ value: p.key, code: p.key, words: p.name })),
        set: (next) => a.setPolicy({ ...policy, projects: next }),
        onAll: () => a.confirm('The agent will be able to read every project you can read.', 'Allow all projects', () => a.setPolicy({ ...policy, projects: 'all' })),
        none: 'None: the agent sees nothing.',
      }),
      chooser(ui, a, {
        label: 'Boards',
        fid: 'boards',
        chosen: policy.boards === 'all' ? [] : policy.boards,
        all: policy.boards === 'all',
        allWords: 'All boards',
        options: (lists?.boards ?? []).map((b) => ({ value: b.id, code: String(b.id), words: `${b.name}${b.project ? ` (${b.project})` : ''}` })),
        set: (next) => a.setPolicy({ ...policy, boards: next }),
        onAll: () => a.confirm('The agent will be able to use every board you can see. Issues of projects out of scope are still left out.', 'Allow all boards', () => a.setPolicy({ ...policy, boards: 'all' })),
        none: 'None',
        offers: lists ? boardOffers(policy, ui.context, lists).map((b) => ({ value: b.id, words: b.open ? `${b.name} · open in your tab` : b.name, title: b.open ? 'The board of the open tab' : 'A board of a project in scope' })) : [],
      }),
      chooser(ui, a, {
        label: 'Custom fields',
        fid: 'fields',
        chosen: policy.fields,
        all: false,
        options: (lists?.fields ?? []).map((f) => ({ value: f.id, code: f.id.replace('customfield_', ''), words: f.name })),
        set: (next) => a.setPolicy({ ...policy, fields: next === 'all' ? [] : next }),
        none: 'None',
      }),
      lists ? null : h('p', { class: 'note pad' }, 'Reading your projects and boards from Jira…'),
    ),

    h('h3', {}, 'What, to start from'),
    h(
      'div',
      { class: 'card', role: 'radiogroup', 'aria-label': 'Presets' },
      ...PRESETS.map((p) =>
        h(
          'button',
          { type: 'button', role: 'radio', class: 'preset', 'aria-checked': String(preset === p.id), 'data-fid': `preset-${p.id}`, onclick: () => a.setPolicy({ ...policy, operations: presetModes(p.id) }) },
          h('span', { class: `radio${preset === p.id ? ' on' : ''}`, 'aria-hidden': 'true' }),
          h('b', {}, p.words),
          fingerprint({ ...policy, operations: presetModes(p.id) }),
          h('span', { class: 'note' }, PRESET_WORDS[p.id]),
        ),
      ),
    ),

    h('h3', {}, 'What, line by line', preset === null ? h('span', { class: 'custom' }, ' · Custom') : null),
    h(
      'div',
      { class: 'card mx' },
      h('div', { class: 'mx-head' }, h('span', {}, 'Operation'), h('span', {}, 'Off'), h('span', {}, 'Ask'), h('span', {}, 'Allow')),
      ...GROUPS.flatMap((g) => {
        const { head, open } = groupHead(g, policy, ui, a);
        return [head, ...(open ? OPERATIONS.filter((o) => o.group === g.group).flatMap((o) => opRow(o, policy, ui, a)) : [])];
      }),
    ),

    h('h3', {}, 'Limits'),
    h(
      'div',
      { class: 'card' },
      h('p', { class: 'limit' }, 'After ', number('writes', policy.writesPerTurn, 1, 500, (n) => ({ ...policy, writesPerTurn: n }), 'Changes in one turn before every further one asks'), ' changes in one turn, every further one asks.'),
      h('p', { class: 'limit' }, 'An approval waits ', number('minutes', policy.approvalMinutes, 1, 60, (n) => ({ ...policy, approvalMinutes: n }), 'Minutes an approval waits'), ' minutes for you.'),
    ),
    h('p', { class: 'note' }, 'A change here applies to the next call, also in a turn that runs.'),
  );
}
