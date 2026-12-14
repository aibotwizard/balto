// JA-14.2: the contrast of every text and mark, computed from the stylesheet's own tokens in both
// themes. When the palette's base colours change, this says which pair no longer reads.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'jura.css'), 'utf8');
// The tokens are declared before the first rule; what comes later only uses or overrides them.
const tokens = new Map<string, string>();
for (const m of css.slice(0, css.indexOf('* { box-sizing')).matchAll(/(--[a-z0-9-]+):\s*([^;]+);/gi)) if (!tokens.has(m[1]!)) tokens.set(m[1]!, m[2]!.trim());

type Theme = 'light' | 'dark';

/** A token's colour in a theme, as #rrggbb. Follows var() and light-dark(); nothing else is allowed here. */
function colour(value: string, theme: Theme, depth = 0): string {
  const v = value.trim();
  if (depth > 12) throw new Error(`a loop at ${v}`);
  if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase();
  const ref = /^var\((--[a-z0-9-]+)\)$/i.exec(v);
  if (ref) {
    const next = tokens.get(ref[1]!);
    if (!next) throw new Error(`${ref[1]} is not declared`);
    return colour(next, theme, depth + 1);
  }
  const pair = /^light-dark\((.+)\)$/i.exec(v);
  if (pair) {
    const parts = pair[1]!.split(/,(?![^(]*\))/).map((x) => x.trim());
    return colour(parts[theme === 'light' ? 0 : 1]!, theme, depth + 1);
  }
  throw new Error(`cannot read the colour ${v}`);
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a: string, b: string, theme: Theme): number {
  const [x, y] = [luminance(colour(`var(${a})`, theme)), luminance(colour(`var(${b})`, theme))];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Text on what it stands on. */
const TEXT: [string, string][] = [
  ['--text', '--bg'], ['--text', '--surface'], ['--text', '--sunken'],
  ['--text-2', '--bg'], ['--text-2', '--surface'], ['--text-2', '--sunken'],
  ['--muted', '--bg'], ['--muted', '--surface'], ['--muted', '--sunken'],
  ['--on-primary', '--primary'],
  ['--primary-soft-text', '--primary-soft'],
  ['--on-accent', '--accent'],
  ['--accent-text', '--bg'], ['--accent-text', '--surface'],
  ['--warn', '--warn-soft'],
  ['--data', '--bg'], ['--data', '--surface'], ['--data', '--data-soft'],
  ['--on-note', '--note'],
  ['--ok', '--ok-soft'],
  ['--late', '--bg'], ['--late', '--surface'], ['--late', '--late-soft'],
  ['--on-late', '--late'],
];
/** Marks that say a state, and the borders of controls, on what they stand on. */
const MARKS: [string, string][] = [
  ['--accent', '--bg'], ['--accent', '--surface'],
  ['--ok-mark', '--bg'], ['--ok-mark', '--surface'],
  ['--late', '--bg'], ['--late', '--surface'],
  ['--muted', '--bg'], ['--muted', '--surface'],
  ['--primary', '--bg'], ['--primary', '--surface'],
  ['--border-strong', '--bg'], ['--border-strong', '--surface'],
];

describe('contrast, from the stylesheet\'s tokens (JA-14.2)', () => {
  for (const theme of ['light', 'dark'] as Theme[]) {
    it(`JA-14.2: every text meets AA (4.5 to 1) in the ${theme} theme`, () => {
      const low = TEXT.map(([a, b]) => ({ pair: `${a} on ${b}`, ratio: Math.round(ratio(a, b, theme) * 100) / 100 })).filter((x) => x.ratio < 4.5);
      expect(low).toEqual([]);
    });
    it(`JA-14.2: every mark and control border meets 3 to 1 in the ${theme} theme`, () => {
      const low = MARKS.map(([a, b]) => ({ pair: `${a} on ${b}`, ratio: Math.round(ratio(a, b, theme) * 100) / 100 })).filter((x) => x.ratio < 3);
      expect(low).toEqual([]);
    });
  }

  it('JA-14.2: with reduced motion nothing moves; forced colours and more contrast have their rules', () => {
    const reduced = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
    expect(reduced).toContain('animation: none !important');
    expect(reduced).toContain('transition: none !important');
    expect(css).toContain('@media (forced-colors: active)');
    expect(css).toContain('@media (prefers-contrast: more)');
  });
});
