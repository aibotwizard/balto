import { describe, expect, it } from 'vitest';
import { OPERATIONS } from '../shared/catalogue';
import { DEFAULT_POLICY, modeOf, normalise, offer, presetModes, presetOf, scopeWords } from './policy';

describe('the policy (JA-06)', () => {
  it('JA-06.1: projects, boards, custom fields, and a mode for every operation of the catalogue', () => {
    const p = normalise({ projects: ['ATK', 'atk', 'A B'], boards: [3, -1, 3, 'x'], fields: ['customfield_10100', 'summary'], operations: { search: 'allow', nonsense: 'allow' } });
    expect(p.projects).toEqual(['ATK']);
    expect(p.boards).toEqual([3]);
    expect(p.fields).toEqual(['customfield_10100']);
    expect(Object.keys(p.operations).sort()).toEqual(OPERATIONS.map((o) => o.tool).sort());
    expect(p.operations.add_comment).toBe('off');
  });

  it('JA-06.2: the presets; Read only is the default', () => {
    expect(presetOf(DEFAULT_POLICY.operations)).toBe('read');
    expect(DEFAULT_POLICY.projects).toEqual([]);
    expect(DEFAULT_POLICY.boards).toEqual([]);
    const comment = presetModes('comment');
    expect(comment.add_comment).toBe('ask');
    expect(comment.edit_issue).toBe('off');
    const ask = presetModes('ask');
    expect(OPERATIONS.filter((o) => o.group !== 'read' && o.tool !== 'request').every((o) => ask[o.tool] === 'ask')).toBe(true);
    expect(ask.request).toBe('off');
    expect(presetOf({ ...ask, search: 'off' })).toBeNull();
  });

  it('JA-06.3: an ask-only operation is never allowed, also when stored so', () => {
    const p = normalise({ operations: { delete_issue: 'allow', request: 'allow', delete_comment: 'allow' } });
    expect([p.operations.delete_issue, p.operations.request, p.operations.delete_comment]).toEqual(['ask', 'ask', 'ask']);
    expect(modeOf({ ...p, operations: { ...p.operations, delete_issue: 'allow' } }, 'delete_issue')).toBe('ask');
    expect(modeOf(p, 'scope')).toBe('allow');
    expect(modeOf(p, 'nonsense')).toBe('off');
  });

  it('JA-05.1, JA-09.2, JA-06.6: the offer is the tools not off, with no change in Plan', () => {
    const p = normalise({ projects: ['ATK'], operations: { ...presetModes('read'), add_comment: 'ask', list_boards: 'off' } });
    expect(offer(p, 'act')).toContain('add_comment');
    expect(offer(p, 'act')).not.toContain('list_boards');
    expect(offer(p, 'plan')).not.toContain('add_comment');
    expect(offer(p, 'plan')).toContain('scope');
  });

  it('the scope in words, for the bar', () => {
    expect(scopeWords(normalise({ projects: ['ATK'] }))).toBe('ATK · no board');
    expect(scopeWords(normalise({ projects: 'all', boards: [1, 2] }))).toBe('All projects · 2 boards');
  });
});
