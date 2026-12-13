import { describe, expect, it } from 'vitest';
import { aboutOf, OPERATIONS, type ObjectSchema } from './catalogue';
import { codeOf, parseCode } from './protocol';
import { check, type Schema } from './schema';

describe('the connection code (JA-02.1)', () => {
  it('JA-02.1: only a loopback address with a secret is a code', () => {
    const secret = 'A'.repeat(43);
    expect(parseCode(codeOf('http://127.0.0.1:47816/', secret))).toEqual({ base: 'http://127.0.0.1:47816', secret, pattern: 'http://127.0.0.1/*' });
    expect(parseCode(`http://localhost:1234#${secret}`)?.pattern).toBe('http://localhost/*');
    for (const code of [`https://127.0.0.1:1#${secret}`, `http://evil.example:1#${secret}`, `http://127.0.0.1:1/x#${secret}`, 'http://127.0.0.1:1#short', `http://u:p@127.0.0.1:1#${secret}`, 'not a code']) expect(parseCode(code), code).toBeNull();
  });
});

describe('the catalogue', () => {
  it('JA-05.2: every input schema is closed: no property but those named, at every level', () => {
    const closed = (s: Schema, at: string): void => {
      if (s.type === 'object') {
        if (s.additionalProperties === false) Object.entries(s.properties).forEach(([k, v]) => closed(v, `${at}.${k}`));
        else {
          // Only a map of plain values may be open: custom fields and a request's query.
          expect(['string', 'object'].includes(String(s.additionalProperties.type)) || Array.isArray(s.additionalProperties.type), at).toBe(true);
          expect(s.maxProperties, at).toBeDefined();
        }
      }
      if (s.type === 'array') closed(s.items, `${at}[]`);
    };
    for (const o of OPERATIONS) closed(o.input as ObjectSchema, o.tool);
    expect(new Set(OPERATIONS.map((o) => o.tool)).size).toBe(OPERATIONS.length);
  });

  it('JA-05.2: arguments are checked against the schema', () => {
    const get = OPERATIONS.find((o) => o.tool === 'get_issue')!.input;
    expect(check(get, { key: 'ATK-1' })).toBeNull();
    expect(check(get, {})).toMatch(/required/);
    expect(check(get, { key: 'ATK-1', x: 1 })).toMatch(/not known/);
    expect(check(get, { key: 'ATK-01' })).toMatch(/form/);
    const edit = OPERATIONS.find((o) => o.tool === 'edit_issue')!.input;
    expect(check(edit, { key: 'ATK-1', fields: { duedate: null, custom: { customfield_1: 2 } } })).toBeNull();
    expect(check(edit, { key: 'ATK-1', fields: { assignee: 'x' } })).toMatch(/not known/);
    expect(check(edit, { key: 'ATK-1', fields: { custom: { customfield_1: { a: 1 } } } })).not.toBeNull();
  });

  it('JA-05.7: a call row says what it is about, never a text', () => {
    expect(aboutOf('add_comment', { key: 'ATK-1', body: 'secret' })).toBe('ATK-1');
    expect(aboutOf('move_to_sprint', { issues: ['A-1', 'A-2', 'A-3', 'A-4'], sprint: 1 })).toBe('A-1, A-2, A-3 and 1 more');
    expect(aboutOf('link', { inward: 'A-1', outward: 'A-2', type: 'Blocks' })).toBe('A-1 → A-2');
    expect(aboutOf('create_issue', { project: 'ATK', summary: 'secret' })).toBe('ATK');
  });
});
