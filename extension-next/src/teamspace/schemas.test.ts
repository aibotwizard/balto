import { describe, expect, it } from 'vitest';
import { defaultAgreement, emptyMemberFile, memberSchema, parseFile, serialise, teamSchema, type SchemaNode } from './schemas';

const FORBIDDEN = ['diff', 'description', 'body', 'content', 'comment', 'reason', 'note', 'text', 'message'];

function fieldNames(node: SchemaNode): string[] {
  const own = Object.keys(node.fields ?? {});
  const nested = [...Object.values(node.fields ?? {}), ...(node.item ? [node.item] : []), ...(node.options ?? [])].flatMap(fieldNames);
  return [...own, ...nested];
}

describe('The team space files are closed (plan, section 1)', () => {
  it('names no field that could carry free text', () => {
    // "reason" in a declined entry is a fixed word ("wrong_person"), never text: it is allowed only as a literal.
    const names = [...fieldNames(teamSchema.describe), ...fieldNames(memberSchema.describe)].filter((n) => n !== 'reason');
    for (const name of names) expect(FORBIDDEN.some((f) => name.toLowerCase().includes(f)), name).toBe(false);
  });

  it('refuses a field it does not name', () => {
    const team = { schema: 1, name: 'Payments', projects: [], agreement: defaultAgreement('teo', '2026-11-23T09:00:00.000Z'), holidays: [], jiraUrl: null };
    expect(parseFile(teamSchema, serialise(team)).ok).toBe(true);
    expect(parseFile(teamSchema, serialise({ ...team, description: 'x' }))).toEqual({ ok: false, error: 'the file: the field "description" is not allowed' });
    const member = emptyMemberFile();
    expect(parseFile(memberSchema, serialise(member)).ok).toBe(true);
    expect(parseFile(memberSchema, serialise({ ...member, timeOff: [{ from: '2026-12-22T00:00:00Z', to: '2027-01-02T00:00:00Z', reason: 'sick' }] })).ok).toBe(false);
    expect(parseFile(memberSchema, serialise({ ...member, declined: [{ project: 'a/b', iid: 1, reason: 'I do not like it', at: '2026-11-23T09:00:00Z' }] })).ok).toBe(false);
  });

  it('refuses values out of range and text that is not JSON', () => {
    expect(parseFile(teamSchema, 'not json')).toEqual({ ok: false, error: 'not JSON' });
    const bad = { ...emptyMemberFile(), workingHours: { mon: { from: '25:00', to: '17:00' } } };
    expect(parseFile(memberSchema, serialise(bad)).ok).toBe(false);
  });
});
