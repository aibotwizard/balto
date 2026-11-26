import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Constitution article 24: every function names the region, an instance limit and its memory.
// The source is read as text, because loading index.ts would start Firebase.
describe('function limits', () => {
  const source = readFileSync(join(__dirname, 'index.ts'), 'utf8');
  const exported = [...source.matchAll(/^export const (\w+) = on\w+\(\{ \.\.\.LIMITS\.(\w+)/gm)].map((m) => [m[1], m[2]]);
  const functions = [...source.matchAll(/^export const (\w+) = on\w+\(/gm)].map((m) => m[1]);

  it('every exported function takes its options from LIMITS under its own name', () => {
    expect(functions.length).toBeGreaterThan(0);
    expect(exported.map(([name]) => name)).toEqual(functions);
    for (const [name, limits] of exported) expect(limits).toBe(name);
  });

  it('every entry of LIMITS sets the region, maxInstances and 256MiB', () => {
    const block = /export const LIMITS = \{([\s\S]*?)\} as const;/.exec(source)?.[1] ?? '';
    const entries = block.split('\n').filter((line) => line.includes('{'));
    expect(entries.length).toBe(functions.length);
    for (const entry of entries) {
      expect(entry).toMatch(/region: REGION/);
      expect(entry).toMatch(/maxInstances: [12]\b/);
      expect(entry).toMatch(/memory: '256MiB'/);
    }
    expect(source).toContain("export const REGION = 'europe-west1'");
    expect(source).not.toMatch(/minInstances/);
  });
});
