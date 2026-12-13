// The log (JA-07, JR-11): what was done, never the text. A line has a closed shape: the time, the
// conversation, the operation, issue keys, field names, who decided, the outcome and its code.
import { KEY, TOOLS } from '../shared/catalogue';

export type Outcome = 'done' | 'refused' | 'denied' | 'expired' | 'failed' | 'withdrawn';
export type LogLine = { at: string; session: string; tool: string; keys: string[]; fields: string[]; by: 'policy' | 'you' | 'gate'; outcome: Outcome; error: string | null };

export const LOG_MAX = 1000;
const KEY_RE = new RegExp(KEY);
const FIELD = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
const CODE = /^[a-z_]{1,40}$/;
const SESSION = /^[0-9a-f-]{36}$/;
const OUTCOMES: readonly Outcome[] = ['done', 'refused', 'denied', 'expired', 'failed', 'withdrawn'];

/** A line made from anything: whatever does not fit its shape is left out (JA-07.2). */
export function line(o: { at: Date | string; session: string; tool: string; keys?: readonly unknown[]; fields?: readonly unknown[]; by: LogLine['by']; outcome: Outcome; error?: string | null }): LogLine {
  return {
    at: typeof o.at === 'string' ? o.at : o.at.toISOString(),
    session: SESSION.test(o.session) ? o.session : '',
    tool: TOOLS.includes(o.tool) ? o.tool : 'unknown',
    keys: (o.keys ?? []).filter((k): k is string => typeof k === 'string' && KEY_RE.test(k)).slice(0, 50),
    fields: (o.fields ?? []).filter((f): f is string => typeof f === 'string' && FIELD.test(f)).slice(0, 30),
    by: o.by,
    outcome: OUTCOMES.includes(o.outcome) ? o.outcome : 'failed',
    error: o.error && CODE.test(o.error) ? o.error : null,
  };
}

/** The log with lines added, the oldest dropped past 1000 (JA-07.3). Stored lines are read again through `line`. */
export function appended(log: unknown, lines: LogLine[]): LogLine[] {
  const kept = (Array.isArray(log) ? log : []).filter((l): l is LogLine => typeof l === 'object' && l !== null).map((l) => line(l));
  return [...kept, ...lines].slice(-LOG_MAX);
}

export type LogFilter = 'all' | 'changes' | 'refused';

/** JA-07.4: the lines of a filter, newest first. */
export function filtered(log: LogLine[], filter: LogFilter, isChange: (tool: string) => boolean): LogLine[] {
  const keep = (l: LogLine) => (filter === 'all' ? true : filter === 'changes' ? isChange(l.tool) && l.outcome === 'done' : l.outcome !== 'done');
  return log.filter(keep).reverse();
}

const cell = (v: string): string => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** JA-07.4: the log as CSV. */
export function csv(log: LogLine[]): string {
  const rows = [['time', 'conversation', 'operation', 'issues', 'fields', 'decided by', 'outcome', 'error'], ...log.map((l) => [l.at, l.session, l.tool, l.keys.join(' '), l.fields.join(' '), l.by, l.outcome, l.error ?? ''])];
  return `${rows.map((r) => r.map(cell).join(',')).join('\n')}\n`;
}
