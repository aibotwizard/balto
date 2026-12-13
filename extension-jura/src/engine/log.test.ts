import { describe, expect, it } from 'vitest';
import { isChange, operation } from '../shared/catalogue';
import { contextOf } from './context';
import { withChips, jiraBase } from './jura';
import { appended, csv, filtered, line, LOG_MAX } from './log';

const S = '11111111-2222-3333-4444-555555555555';

describe('the log (JA-07)', () => {
  it('JA-07.1: a line holds the time, the operation, the keys, the field names, who decided and the outcome', () => {
    expect(line({ at: '2026-12-14T09:00:00.000Z', session: S, tool: 'edit_issue', keys: ['ATK-1'], fields: ['components'], by: 'you', outcome: 'done' })).toEqual({ at: '2026-12-14T09:00:00.000Z', session: S, tool: 'edit_issue', keys: ['ATK-1'], fields: ['components'], by: 'you', outcome: 'done', error: null });
  });

  it('JA-07.2: no line holds a text: what does not fit the closed shape is left out', () => {
    const l = line({ at: new Date(0), session: 'not a uuid, a comment', tool: 'add_comment', keys: ['ATK-1', 'The vault key is 1234'], fields: ['components', 'a field with words in it'], by: 'policy', outcome: 'refused', error: 'Jira said: the secret' });
    expect(l).toEqual({ at: '1970-01-01T00:00:00.000Z', session: '', tool: 'add_comment', keys: ['ATK-1'], fields: ['components'], by: 'policy', outcome: 'refused', error: null });
    const stored = appended([{ ...l, body: 'a comment', summary: 'x' }], []);
    expect(Object.keys(stored[0]!).sort()).toEqual(['at', 'by', 'error', 'fields', 'keys', 'outcome', 'session', 'tool']);
  });

  it('JA-07.3: the last 1000 lines are kept', () => {
    const many = Array.from({ length: LOG_MAX + 5 }, (_, i) => line({ at: new Date(i), session: S, tool: 'search', by: 'policy', outcome: 'done' }));
    const log = appended(many.slice(0, LOG_MAX), many.slice(LOG_MAX));
    expect(log).toHaveLength(LOG_MAX);
    expect(log[0]?.at).toBe(new Date(5).toISOString());
  });

  it('JA-07.4: filters, newest first, and CSV', () => {
    const log = [line({ at: new Date(1), session: S, tool: 'search', by: 'policy', outcome: 'done' }), line({ at: new Date(2), session: S, tool: 'add_comment', keys: ['ATK-1'], by: 'you', outcome: 'done' }), line({ at: new Date(3), session: S, tool: 'get_issue', keys: ['SEC-1'], by: 'gate', outcome: 'refused', error: 'out_of_scope' })];
    const change = (t: string) => isChange(operation(t)!);
    expect(filtered(log, 'all', change).map((l) => l.tool)).toEqual(['get_issue', 'add_comment', 'search']);
    expect(filtered(log, 'changes', change).map((l) => l.tool)).toEqual(['add_comment']);
    expect(filtered(log, 'refused', change).map((l) => l.tool)).toEqual(['get_issue']);
    expect(csv(log).split('\n')[0]).toBe('time,conversation,operation,issues,fields,decided by,outcome,error');
    expect(csv(log).split('\n')[3]).toContain('get_issue,SEC-1,,gate,refused,out_of_scope');
  });
});

describe('the address and the open tab (JA-01.1, JA-10)', () => {
  it('JA-01.1: an address with a context path is kept without a trailing slash; anything else is no address', () => {
    expect(jiraBase('https://jira.example.com/')).toBe('https://jira.example.com');
    expect(jiraBase(' https://example.com/jira/ ')).toBe('https://example.com/jira');
    for (const bad of ['ftp://x', 'https://u:p@x', 'https://x/?a=1', 'https://x/#y', 'jira', 'https://x/a/b/c']) expect(jiraBase(bad), bad).toBeNull();
  });

  it('JA-10.1: the issue or board of a tab of your Jira, and nothing of another site', () => {
    const base = 'https://example.com/jira';
    expect(contextOf(`${base}/browse/ATK-12`, base)).toEqual({ issue: 'ATK-12', board: null });
    expect(contextOf(`${base}/secure/RapidBoard.jspa?rapidView=7&selectedIssue=ATK-3`, base)).toEqual({ issue: 'ATK-3', board: 7 });
    expect(contextOf(`${base}/projects/ATK/boards/3`, base)).toEqual({ issue: null, board: 3 });
    expect(contextOf(`${base}/projects/ATK/boards/3/backlog?selectedIssue=ATK-9`, base)).toEqual({ issue: 'ATK-9', board: 3 });
    expect(contextOf(`${base}/projects/ATK/boards/0`, base)).toEqual({ issue: null, board: null });
    expect(contextOf('https://example.com/jiraother/browse/ATK-1', base)).toEqual({ issue: null, board: null });
    expect(contextOf('https://evil.example/browse/ATK-1', base)).toEqual({ issue: null, board: null });
  });

  it('JA-10.2: a chip adds only the key or the board, as a line', () => {
    expect(withChips('Summarise it', { issue: 'ATK-12', board: 7 })).toBe('Summarise it\n\n(Open in the browser: issue ATK-12, board 7.)');
    expect(withChips('x', { issue: 'not a key"); drop', board: -1 })).toBe('x');
  });
});
