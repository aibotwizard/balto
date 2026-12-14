import { describe, expect, it } from 'vitest';
import { OPERATIONS } from '../shared/catalogue';
import { normalise, presetModes, type Policy } from './policy';
import { boundary, cells, countsOf, sum } from './summary';

const policyOf = (patch: Partial<Policy> = {}): Policy => normalise({ projects: ['ATK'], boards: [], operations: presetModes('read'), ...patch });
const withModes = (preset: 'read' | 'comment' | 'ask', modes: Record<string, string>, patch: Partial<Policy> = {}): Policy => policyOf({ operations: { ...presetModes(preset), ...modes } as Policy['operations'], ...patch });
const said = (parts: { text: string }[]): string => parts.map((p) => p.text).join('');
const names = { projects: [{ key: 'ATK', name: 'Atlas Kit' }], boards: [{ id: 3, name: 'ATK board' }] };

describe('what Claude may do, in a line (JA-06.9)', () => {
  it('JA-06.9: where: the projects and the boards, shortly', () => {
    expect(boundary(policyOf(), 'act', []).where).toBe('ATK');
    expect(boundary(policyOf({ boards: [3] }), 'act', []).where).toBe('ATK · board 3');
    expect(boundary(policyOf({ projects: ['ATK', 'OPS'], boards: [3, 7] }), 'act', []).where).toBe('ATK, OPS · 2 boards');
    expect(boundary(policyOf({ projects: ['A', 'B', 'C'], boards: 'all' }), 'act', []).where).toBe('3 projects · all boards');
    expect(boundary(policyOf({ projects: 'all' }), 'act', []).where).toBe('All projects');
    expect(boundary(policyOf({ projects: [] }), 'act', []).where).toBe('No project');
  });

  it('JA-06.9: cold when no change can happen: Read only, or Plan whatever the policy', () => {
    const read = boundary(policyOf(), 'act', []);
    expect([read.heat, said(read.what)]).toEqual(['cold', 'reads · changes nothing']);
    const plan = boundary(withModes('ask', { add_comment: 'allow' }), 'plan', ['edit_issue']);
    expect([plan.heat, said(plan.what)]).toEqual(['cold', 'reads · changes nothing in Plan']);
  });

  it('JA-06.9: asks when a change needs your click', () => {
    const one = boundary(withModes('comment', {}), 'act', []);
    expect([one.heat, said(one.what)]).toEqual(['asks', 'reads · comments ask you']);
    const many = boundary(withModes('ask', {}), 'act', []);
    expect([many.heat, said(many.what)]).toEqual(['asks', 'reads · 13 kinds of change ask you']);
  });

  it('JA-06.9: hot exactly when a change can be made without asking, and it says which', () => {
    const hot = boundary(withModes('comment', { add_comment: 'allow', edit_issue: 'ask' }), 'act', []);
    expect(hot.heat).toBe('hot');
    expect(said(hot.what)).toBe('reads · comments without asking · edits ask');
    expect(hot.what.filter((p) => p.strong).map((p) => p.text)).toEqual(['without asking']);
  });

  it('JA-06.9: an operation you stopped being asked about in this conversation is hot too', () => {
    const trusted = boundary(withModes('comment', {}), 'act', ['add_comment']);
    expect([trusted.heat, said(trusted.what)]).toEqual(['hot', 'reads · comments without asking']);
    // An ask-only operation is never trusted, and one that is off stays off.
    expect(boundary(withModes('ask', {}), 'act', ['delete_issue']).heat).toBe('asks');
    expect(boundary(policyOf(), 'act', ['add_comment']).heat).toBe('cold');
  });

  it('JA-06.9: with every read off it does not say "reads"', () => {
    const off = Object.fromEntries(OPERATIONS.filter((o) => o.group === 'read' && !o.always).map((o) => [o.tool, 'off']));
    expect(said(boundary(withModes('read', off), 'act', []).what)).toBe('reads nothing · changes nothing');
  });
});

describe('the policy in sum (JA-06.8)', () => {
  it('JA-06.8: a sentence for where, one for what asks, one for the rest', () => {
    const s = sum(withModes('comment', {}, { boards: [3] }), names);
    expect(s.map(said)).toEqual(['Claude reads Atlas Kit and ATK board.', 'It may add a comment when you approve it.', 'Everything else is off.']);
    expect(s[0]!.filter((p) => p.strong).map((p) => p.text)).toEqual(['Atlas Kit', 'ATK board']);
  });

  it('JA-06.8: Read only changes nothing; a name Jira did not give is the key or the id', () => {
    expect(sum(policyOf({ projects: ['OPS'], boards: [9] }), names).map(said)).toEqual(['Claude reads OPS and board 9.', 'It changes nothing.']);
    expect(sum(policyOf({ projects: 'all', boards: 'all' }), names).map(said)[0]).toBe('Claude reads every project you can read and every board.');
    expect(sum(policyOf({ projects: [] }), names).map(said)).toEqual(['Claude sees nothing: no project is chosen.']);
  });

  it('JA-06.8: what happens without asking is said, and said apart', () => {
    const s = sum(withModes('ask', { add_comment: 'allow', edit_issue: 'allow' }), names).map(said);
    expect(s[1]).toBe("It may add a comment and edit an issue's fields without asking you.");
    expect(s[2]).toBe('It may make 11 other kinds of change when you approve each.');
    expect(s[3]).toBe('Everything else is off.');
  });

  it('JA-06.8: the fingerprint has one cell for each operation, in the catalogue\'s order', () => {
    const c = cells(withModes('comment', { edit_issue: 'allow', search: 'ask' }));
    expect(c.map((x) => x.tool)).toEqual(OPERATIONS.map((o) => o.tool));
    expect(c.find((x) => x.tool === 'get_issue')?.cell).toBe('read');
    expect(c.find((x) => x.tool === 'search')?.cell).toBe('ask');
    expect(c.find((x) => x.tool === 'add_comment')?.cell).toBe('ask');
    expect(c.find((x) => x.tool === 'edit_issue')?.cell).toBe('hot');
    expect(c.find((x) => x.tool === 'delete_issue')?.cell).toBe('off');
    expect(countsOf(c)).toEqual({ read: 9, ask: 2, hot: 1, off: 12 });
  });
});
