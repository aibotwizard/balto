import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// Plan, section 1: core/ is pure. It imports only other files of core/, never chrome, the DOM or
// the network, and never reads the current time or a random number.
const root = __dirname;
const sources = (readdirSync(root, { recursive: true }) as string[])
  .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
  .map((f) => join(root, f));

describe('core/ is pure', () => {
  it('imports only from core/', () => {
    expect(sources.length).toBeGreaterThan(10);
    for (const file of sources) {
      const text = readFileSync(file, 'utf8');
      const imports = [...text.matchAll(/(?:from\s+|require\(\s*|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g)].map((m) => m[1] ?? '');
      for (const target of imports) {
        expect(target.startsWith('.'), `${relative(root, file)} imports ${target}`).toBe(true);
        const resolved = relative(root, join(file, '..', target));
        expect(resolved.startsWith('..'), `${relative(root, file)} imports ${target}, outside core/`).toBe(false);
      }
    }
  });

  it('never reads the current time, a random number, chrome or the network', () => {
    for (const file of sources) {
      const text = readFileSync(file, 'utf8');
      const name = relative(root, file);
      expect(/Date\.now\s*\(/.test(text), `${name} calls Date.now()`).toBe(false);
      expect(/new\s+Date\s*\(\s*\)/.test(text), `${name} calls new Date()`).toBe(false);
      expect(/Math\.random|performance\.now|process\.|setTimeout|setInterval/.test(text), `${name} is not pure`).toBe(false);
      expect(/\bchrome\.|\bfetch\s*\(|\bdocument\.|\bwindow\.|indexedDB|XMLHttpRequest/.test(text), `${name} reaches outside`).toBe(false);
    }
  });
});
