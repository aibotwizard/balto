import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// C4 section 6: core/assignment receives calendars, load counts and review plans as data.
// It reads no database and no clock, and nothing in it is random (decision D15).
const ALLOWED = /^(\.\/[\w-]+|\.\.\/clock|\.\.\/timeline)$/;
const sources = readdirSync(__dirname).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));

describe('core/assignment is pure', () => {
  it('imports nothing outside what it may', () => {
    expect(sources.length).toBeGreaterThan(0);
    for (const file of sources) {
      const text = readFileSync(join(__dirname, file), 'utf8');
      const imports = [...text.matchAll(/(?:from\s+|require\(\s*|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g)].map((m) => m[1] ?? '');
      for (const target of imports) expect(ALLOWED.test(target), `${file} imports ${target}`).toBe(true);
    }
  });

  it('never reads the current time or a random number', () => {
    for (const file of sources) {
      const text = readFileSync(join(__dirname, file), 'utf8');
      expect(/Date\.now\s*\(/.test(text), `${file} calls Date.now()`).toBe(false);
      expect(/new\s+Date\s*\(\s*\)/.test(text), `${file} calls new Date() without an argument`).toBe(false);
      expect(/Math\.random|performance\.now|process\.|setTimeout|setInterval/.test(text), `${file} is not pure`).toBe(false);
    }
  });
});
