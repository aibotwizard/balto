// The Activity tab (JA-07, UX section 6): what was done, never the text.
import { isChange, operation } from '../shared/catalogue';
import { filtered, type LogFilter, type LogLine } from '../engine/log';
import { append, h, iconButton } from './dom';
import type { Actions, UiState } from './types';
import { dayOf, timeOf } from './words';

const OUTCOME: Record<LogLine['outcome'], string> = { done: 'done', refused: 'refused', denied: 'denied', expired: 'expired', failed: 'failed', withdrawn: 'withdrawn' };
const changeTool = (tool: string): boolean => {
  const o = operation(tool);
  return o !== null && isChange(o);
};

/** How a line ended, in words: "done", "approved by you", "refused: out of scope". */
export function outcomeWords(l: LogLine): string {
  if (l.outcome === 'done') return l.by === 'you' ? 'approved by you' : 'done';
  const why = l.error && l.error !== l.outcome ? `: ${l.error.replace(/_/g, ' ')}` : '';
  return `${OUTCOME[l.outcome]}${why}`;
}

export function activityScreen(ui: UiState, a: Actions): HTMLElement {
  const log = ui.log;
  const filters: { id: LogFilter; words: string }[] = [
    { id: 'all', words: 'All' },
    { id: 'changes', words: 'Changes' },
    { id: 'refused', words: 'Not done' },
  ];
  const head = h(
    'div',
    { class: 'activity-head' },
    h('div', { class: 'segs', role: 'group', 'aria-label': 'Show' }, ...filters.map((f) => h('button', { type: 'button', class: `seg${ui.logFilter === f.id ? ' on' : ''}`, 'aria-pressed': String(ui.logFilter === f.id), 'data-fid': `filter-${f.id}`, onclick: () => a.logFilter(f.id) }, f.words))),
    h('span', { class: 'grow' }),
    iconButton('download', 'Export as CSV', { 'data-fid': 'export', disabled: !log?.length, onclick: () => a.exportLog() }),
  );
  if (!log) return append(h('div', { class: 'screen' }), head, h('div', { class: 'skeleton' }));
  const lines = filtered(log, ui.logFilter, changeTool);
  const root = append(h('div', { class: 'screen activity', 'data-scroll': 'activity' }), head);
  if (!lines.length) root.append(h('p', { class: 'empty muted' }, log.length ? 'Nothing of this kind yet.' : 'Nothing was asked of Jira yet. Every call Claude makes will be a line here, without its text.'));
  let day = '';
  for (const l of lines) {
    const d = dayOf(l.at);
    if (d !== day) {
      day = d;
      root.append(h('h3', { class: 'day' }, d));
    }
    root.append(
      h(
        'div',
        { class: `line ${l.outcome}` },
        h('time', { datetime: l.at }, timeOf(l.at)),
        h('div', { class: 'line-body' }, h('p', {}, h('b', {}, operation(l.tool)?.words ?? l.tool), l.keys.length ? h('code', {}, l.keys.slice(0, 4).join(', ') + (l.keys.length > 4 ? ` +${l.keys.length - 4}` : '')) : null, l.fields.length ? h('span', { class: 'muted' }, ` ${l.fields.join(', ')}`) : null), h('p', { class: 'small muted' }, outcomeWords(l))),
      ),
    );
  }
  root.append(h('div', { class: 'btnrow' }, h('button', { type: 'button', class: 'btn ghost small', 'data-fid': 'clear-log', onclick: () => a.confirm('Clear the log in this browser? Jira keeps its own history.', 'Clear', () => a.clearLog()) }, 'Clear the log')));
  return root;
}
