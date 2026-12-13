// The Access tab (JA-06, UX section 5): the one place where the agent's bounds are set. It sends the
// whole policy to the service worker, which makes it safe (JA-06.3); the view only offers choices.
import { OPERATIONS, isChange, type Group, type Operation } from '../shared/catalogue';
import { modeOf, modesFor, PRESETS, presetModes, presetOf, type Mode, type Policy } from '../policy/policy';
import { boardOffers } from '../policy/suggest';
import { append, h } from './dom';
import type { Actions, UiState } from './types';

const GROUPS: { group: Group; title: string }[] = [
  { group: 'read', title: 'Read' },
  { group: 'change', title: 'Change' },
  { group: 'askOnly', title: 'Always asks' },
];
const MODE_WORDS: Record<Mode, string> = { off: 'Off', ask: 'Ask', allow: 'Allow' };

function listWords(policy: Policy): string {
  return policy.projects === 'all' ? 'every project you can read' : policy.projects.join(', ');
}

/** A list of chips with a way to add one: projects, boards, custom fields. */
function chooser<T extends string | number>(o: { label: string; fid: string; chosen: T[]; all: boolean; allWords?: string; options: { value: T; words: string }[]; words(v: T): string; set(next: T[] | 'all'): void; onAll?: () => void; none: string; offers?: { value: T; words: string; title: string }[] }): HTMLElement {
  const left = o.options.filter((x) => !o.chosen.includes(x.value));
  return h(
    'div',
    { class: 'where-row' },
    h('span', { class: 'where-label' }, o.label),
    h(
      'div',
      { class: 'where-chips' },
      o.all ? h('span', { class: 'chip attached' }, o.allWords ?? 'All', h('button', { type: 'button', class: 'chip-x', 'aria-label': `Stop allowing ${o.allWords ?? 'all'}`, onclick: () => o.set([]) }, '×')) : null,
      ...(o.all ? [] : o.chosen.map((v) => h('span', { class: 'chip attached' }, o.words(v), h('button', { type: 'button', class: 'chip-x', 'aria-label': `Remove ${o.words(v)}`, onclick: () => o.set(o.chosen.filter((x) => x !== v)) }, '×')))),
      !o.all && o.chosen.length === 0 ? h('span', { class: 'muted small' }, o.none) : null,
      // JA-10.6: what the open tab and the projects in scope suggest, one click each.
      ...(o.all ? [] : (o.offers ?? []).map((x) => h('button', { type: 'button', class: 'chip offer', title: x.title, 'data-fid': `offer-${o.fid === 'boards' ? 'board' : o.fid}-${x.value}`, onclick: () => o.set([...o.chosen, x.value]) }, '+ ', x.words))),
      !o.all && left.length
        ? h(
            'select',
            { class: 'add', 'aria-label': `Add to ${o.label}`, 'data-fid': `add-${o.fid}`, onchange: (e: Event) => {
              const raw = (e.target as HTMLSelectElement).value;
              const found = left.find((x) => String(x.value) === raw);
              if (found) o.set([...o.chosen, found.value]);
            } },
            h('option', { value: '' }, '+ Add'),
            ...left.map((x) => h('option', { value: String(x.value) }, x.words)),
          )
        : null,
      !o.all && o.onAll ? h('button', { type: 'button', class: 'btn ghost small', 'data-fid': `all-${o.fid}`, onclick: o.onAll }, o.allWords ?? 'All') : null,
    ),
  );
}

function opRow(o: Operation, policy: Policy, ui: UiState, a: Actions): HTMLElement {
  const current = modeOf(policy, o.tool);
  const set = (mode: Mode) => {
    const next: Policy = { ...policy, operations: { ...policy.operations, [o.tool]: mode } };
    // JA-06.5: a change allowed without asking is said first.
    if (mode === 'allow' && isChange(o)) a.confirm(`Claude will "${o.words.toLowerCase()}" in ${listWords(policy)} without asking you. Each one is made in your name.`, 'Allow', () => a.setPolicy(next));
    else a.setPolicy(next);
  };
  return h(
    'div',
    { class: 'op-row' },
    h('span', { class: 'op-words' }, o.words, o.always ? h('span', { class: 'small muted' }, ' · always on') : null),
    h(
      'div',
      { class: 'segs', role: 'radiogroup', 'aria-label': o.words },
      ...(['off', 'ask', 'allow'] as Mode[]).map((mode) => {
        const possible = modesFor(o).includes(mode);
        return h(
          'button',
          { type: 'button', role: 'radio', class: `seg ${mode}${current === mode ? ' on' : ''}`, 'aria-checked': String(current === mode), disabled: !possible || ui.busy, title: possible ? `${MODE_WORDS[mode]}: ${o.words}` : 'This always asks: it cannot be allowed', 'data-fid': `mode-${o.tool}-${mode}`, onclick: () => set(mode) },
          MODE_WORDS[mode],
        );
      }),
    ),
  );
}

export function accessScreen(ui: UiState, a: Actions): HTMLElement {
  const s = ui.state;
  if (!s) return h('div', { class: 'skeleton' });
  const policy = s.policy;
  const lists = ui.lists;
  const projectName = (key: string) => lists?.projects.find((p) => p.key === key)?.name;
  const boardName = (id: number) => lists?.boards.find((b) => b.id === id)?.name;
  const fieldName = (id: string) => lists?.fields.find((f) => f.id === id)?.name;
  const preset = presetOf(policy.operations);
  const limit = (label: string, fid: string, value: number, min: number, max: number, set: (n: number) => Policy) =>
    h('label', { class: 'limit' }, label, h('input', { class: 'field num', type: 'number', min, max, value, 'data-fid': fid, onchange: (e: Event) => {
      const n = Number((e.target as HTMLInputElement).value);
      if (Number.isInteger(n) && n >= min && n <= max) a.setPolicy(set(n));
    } }));
  return append(
    h('div', { class: 'screen access', 'data-scroll': 'access' }),
    h('h2', {}, 'Where'),
    h(
      'div',
      { class: 'panel' },
      chooser({
        label: 'Projects',
        fid: 'projects',
        chosen: policy.projects === 'all' ? [] : policy.projects,
        all: policy.projects === 'all',
        allWords: 'All projects',
        options: (lists?.projects ?? []).map((p) => ({ value: p.key, words: `${p.key} · ${p.name}` })),
        words: (k) => (projectName(k) ? `${k} · ${projectName(k)}` : k),
        set: (next) => a.setPolicy({ ...policy, projects: next }),
        onAll: () => a.confirm('The agent will be able to read every project you can read.', 'Allow all projects', () => a.setPolicy({ ...policy, projects: 'all' })),
        none: 'None: the agent sees nothing.',
      }),
      chooser({
        label: 'Boards',
        fid: 'boards',
        chosen: policy.boards === 'all' ? [] : policy.boards,
        all: policy.boards === 'all',
        allWords: 'All boards',
        options: (lists?.boards ?? []).map((b) => ({ value: b.id, words: `${b.name}${b.project ? ` (${b.project})` : ''}` })),
        words: (id) => boardName(id) ?? `Board ${id}`,
        set: (next) => a.setPolicy({ ...policy, boards: next }),
        onAll: () => a.confirm('The agent will be able to use every board you can see. Issues of projects out of scope are still left out.', 'Allow all boards', () => a.setPolicy({ ...policy, boards: 'all' })),
        none: 'None',
        offers: lists ? boardOffers(policy, ui.context, lists).map((b) => ({ value: b.id, words: b.open ? `${b.name} · open in your tab` : b.name, title: b.open ? 'The board of the open tab' : 'A board of a project in scope' })) : [],
      }),
      chooser({
        label: 'Custom fields',
        fid: 'fields',
        chosen: policy.fields,
        all: false,
        options: (lists?.fields ?? []).map((f) => ({ value: f.id, words: `${f.name} (${f.id})` })),
        words: (id) => fieldName(id) ?? id,
        set: (next) => a.setPolicy({ ...policy, fields: next === 'all' ? [] : next }),
        none: 'None',
      }),
      lists ? null : h('p', { class: 'small muted' }, 'Reading your projects and boards from Jira…'),
    ),
    h('h2', {}, 'What'),
    h(
      'div',
      { class: 'presets', role: 'group', 'aria-label': 'Presets' },
      ...PRESETS.map((p) => h('button', { type: 'button', class: `btn${preset === p.id ? ' on' : ''}`, 'aria-pressed': String(preset === p.id), 'data-fid': `preset-${p.id}`, onclick: () => a.setPolicy({ ...policy, operations: presetModes(p.id) }) }, p.words)),
      h('span', { class: `btn static${preset === null ? ' on' : ''}`, 'aria-hidden': 'true' }, 'Custom'),
    ),
    ...GROUPS.map((g) => h('div', { class: 'panel ops' }, h('div', { class: 'ops-head' }, h('h3', {}, g.title), h('span', { class: 'small muted' }, 'Off · Ask · Allow')), ...OPERATIONS.filter((o) => o.group === g.group).map((o) => opRow(o, policy, ui, a)))),
    h('h2', {}, 'Limits'),
    h(
      'div',
      { class: 'panel' },
      limit('Changes in one turn before every further one asks', 'writes', policy.writesPerTurn, 1, 500, (n) => ({ ...policy, writesPerTurn: n })),
      limit('Minutes an approval waits', 'minutes', policy.approvalMinutes, 1, 60, (n) => ({ ...policy, approvalMinutes: n })),
      h('p', { class: 'small muted' }, 'A change here applies to the next call, also in a turn that runs.'),
    ),
  );
}
