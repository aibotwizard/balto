// Activity (JA-07, UX section 6): a ledger of what was done, never the text. Lines by day and by
// conversation; a line opens to its passage through the gate.
import { isChange, operation } from '../shared/catalogue';
import { stepOf, stepWords } from '../shared/steps';
import { filtered, type LogFilter, type LogLine } from '../engine/log';
import { sessionsOf } from './agent';
import { append, h } from './dom';
import { icon } from './icons';
import { node, passage } from './marks';
import { isOpen, type Actions, type UiState } from './types';
import { dayLong, stoppedWords, timeOf } from './words';

const changeTool = (tool: string): boolean => {
  const o = operation(tool);
  return o !== null && isChange(o);
};
const BY: Record<LogLine['by'], string> = { policy: 'Access allowed it.', you: 'You decided.', gate: 'The gate decided.' };

/** How a line ended, in words: "allowed", "you approved", "stopped at Scope". */
export function outcomeWords(l: LogLine): string {
  if (l.outcome === 'done') return l.by === 'you' ? 'you approved' : 'allowed';
  if (l.outcome === 'denied') return 'you denied';
  if (l.outcome === 'expired') return 'nobody answered';
  if (l.outcome === 'withdrawn') return 'withdrawn';
  const step = stepOf(l.error);
  if (step) return `stopped at ${stepWords(step)}${l.error === 'plan_mode' ? ' · Plan' : ''}`;
  return l.outcome === 'failed' ? 'failed' : 'stopped';
}

/** The code that names where a line stopped: a denial and an expiry stop at Approval. */
const codeOf = (l: LogLine): string | null => (l.outcome === 'denied' || l.outcome === 'expired' ? l.outcome : l.error);

type Shown = { line: LogLine; n: number; id: string };

export function activityScreen(ui: UiState, a: Actions): HTMLElement {
  const log = ui.log;
  const filters: { id: LogFilter; words: string }[] = [
    { id: 'all', words: 'All' },
    { id: 'changes', words: 'Changes' },
    { id: 'refused', words: 'Stopped' },
  ];
  const head = h(
    'div',
    { class: 'filters' },
    h('div', { class: 'pills', role: 'group', 'aria-label': 'Show' }, ...filters.map((f) => h('button', { type: 'button', class: `pill${ui.logFilter === f.id ? ' on' : ''}`, 'aria-pressed': String(ui.logFilter === f.id), 'data-fid': `filter-${f.id}`, onclick: () => a.logFilter(f.id) }, f.words))),
    h('label', { class: 'find' }, icon('find', { size: 12 }), h('input', { type: 'text', placeholder: 'ATK-…', 'aria-label': 'Find an issue key', 'data-fid': 'log-key', value: ui.logKey, oninput: (e: Event) => a.logKey((e.target as HTMLInputElement).value) })),
  );
  if (!log) return append(h('div', { class: 'screen activity' }), head, h('div', { class: 'skeleton' }));
  const key = ui.logKey.trim().toUpperCase();
  const lines = filtered(log, ui.logFilter, changeTool).filter((l) => !key || l.keys.some((k) => k.includes(key)));
  const root = append(h('div', { class: 'screen activity', 'data-scroll': 'activity' }), head);
  if (!lines.length) root.append(h('p', { class: 'empty' }, log.length ? 'Nothing of this kind.' : 'Nothing was asked of Jira yet. Every call Claude makes will be a line here, without its text.'));
  const titles = new Map(sessionsOf(ui.state).map((s) => [s.id, s.title]));
  // Reads of one operation that went through, in a row in one conversation, are one line.
  const shown: Shown[] = [];
  for (const line of lines) {
    const last = shown[shown.length - 1];
    const read = !changeTool(line.tool) && line.outcome === 'done';
    if (last && read && last.line.outcome === 'done' && last.line.tool === line.tool && last.line.session === line.session && new Date(last.line.at).toDateString() === new Date(line.at).toDateString()) last.n += 1;
    else shown.push({ line, n: 1, id: `line-${line.at}-${line.tool}-${line.keys[0] ?? ''}` });
  }
  let day = '';
  let session: string | null = null;
  for (const { line: l, n, id } of shown) {
    const d = new Date(l.at).toDateString();
    if (d !== day) {
      day = d;
      session = null;
      const ofDay = lines.filter((x) => new Date(x.at).toDateString() === d);
      const changes = ofDay.filter((x) => changeTool(x.tool) && x.outcome === 'done').length;
      root.append(h('h3', { class: 'day' }, h('span', {}, dayLong(l.at)), h('span', {}, `${ofDay.length} ${ofDay.length === 1 ? 'call' : 'calls'} · ${changes} ${changes === 1 ? 'change' : 'changes'}`)));
    }
    if (l.session !== session) {
      session = l.session;
      root.append(h('p', { class: 'turn' }, titles.get(l.session) || (titles.has(l.session) ? 'A conversation' : 'A conversation since closed')));
    }
    const ok = l.outcome === 'done';
    const change = changeTool(l.tool);
    const open = isOpen(ui, id);
    const words = outcomeWords(l);
    root.append(
      h(
        'button',
        { type: 'button', class: 'led', 'aria-expanded': String(open), 'data-fid': id, 'data-line': l.outcome, onclick: () => a.toggle(id) },
        h('time', { datetime: l.at }, timeOf(l.at)),
        node(ok ? (change ? 'change' : 'read') : 'stop'),
        h('span', { class: 'what' }, h('b', {}, operation(l.tool)?.words ?? l.tool), n > 1 ? h('em', {}, `× ${n}`) : null, ...(n > 1 ? [] : l.keys.slice(0, 3).map((k) => h('code', {}, k))), n === 1 && l.keys.length > 3 ? h('em', {}, `+${l.keys.length - 3}`) : null, n === 1 && l.fields.length ? h('em', {}, l.fields.join(', ')) : null),
        h('span', { class: `v${ok && l.by === 'you' ? ' me' : ok ? '' : ' stop'}` }, words),
      ),
    );
    if (open)
      root.append(
        h(
          'div',
          { class: 'open-line' },
          passage(codeOf(l)),
          h('p', { class: 'note' }, ok ? (n > 1 ? `${n} calls went through every step. ` : 'It went through every step. ') : `${stoppedWords(codeOf(l))} `, BY[l.by], l.keys.length && n === 1 ? ` Issues: ${l.keys.join(', ')}.` : '', l.fields.length && n === 1 ? ` Fields: ${l.fields.join(', ')}.` : ''),
        ),
      );
  }
  return root;
}
