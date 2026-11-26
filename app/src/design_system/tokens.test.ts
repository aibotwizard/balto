/* T0.14 AC1 and AC3: every token of foundations sections 3 to 6 exists with its light and
   dark value, and the text pairs keep WCAG AA contrast in both themes. */
import tokens from './tokens.css?raw';
import base from './base.css?raw';

function block(css: string, start: string): string {
  const from = css.indexOf(start);
  if (from < 0) throw new Error(`No block ${start}`);
  const open = css.indexOf('{', from);
  let depth = 0;
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  throw new Error(`Block ${start} is not closed`);
}

function declarations(body: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const match of body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    const [, name, value] = match;
    if (name && value) map.set(name, value.trim());
  }
  return map;
}

const light = declarations(block(tokens, ':root {'));
const darkChosen = declarations(block(tokens, ':root[data-theme="dark"]'));
const darkSystem = declarations(block(block(tokens, '@media (prefers-color-scheme: dark)'), ':root:not([data-theme="light"])'));

const LAYOUT_TOKENS = [
  '--space-1', '--space-2', '--space-3', '--space-4', '--space-6', '--space-8', '--space-12',
  '--radius-control', '--radius-card', '--radius-sheet', '--radius-full',
  '--shadow-1', '--shadow-2', '--shadow-3', '--bar-bg',
];
const COLOUR_TOKENS: Record<string, [string, string]> = {
  '--color-bg': ['#F6F4EF', '#11110F'],
  '--color-surface': ['#FFFFFF', '#1B1B18'],
  '--color-surface-sunken': ['#EFECE5', '#141412'],
  '--color-surface-raised': ['#FFFFFF', '#252521'],
  '--color-fill': ['#ECE9E1', '#2A2A26'],
  '--color-fill-hover': ['#E3DFD5', '#34342F'],
  '--color-thumb': ['#FFFFFF', '#45453F'],
  '--color-border': ['#E6E2D9', '#302F2B'],
  '--color-border-strong': ['#8C877C', '#7D796F'],
  '--color-text': ['#1A1A17', '#F2F0EA'],
  '--color-text-muted': ['#5C584F', '#B5B1A6'],
  '--color-primary': ['#4F46E5', '#A9A4FF'],
  '--color-primary-hover': ['#4338CA', '#BDB9FF'],
  '--color-on-primary': ['#FFFFFF', '#15142B'],
  '--color-primary-soft': ['#ECEBFF', '#28264D'],
  '--color-primary-soft-text': ['#4338CA', '#C7C4FF'],
  '--color-warn-bg': ['#FFF1CF', '#3A2E12'],
  '--color-warn-text': ['#7A4E00', '#F2C46B'],
  '--color-warn-fill': ['#D4941A', '#E0AE3C'],
  '--color-late-bg': ['#FDE9E6', '#3D1C18'],
  '--color-late-text': ['#A8221B', '#FF9E8F'],
  '--color-ok-bg': ['#E3F4E8', '#17301F'],
  '--color-ok-text': ['#1B6436', '#8FD3A5'],
  '--color-brand': ['#F2A53A', '#F2A53A'],
  '--color-focus': ['#4F46E5', '#A9A4FF'],
  '--av1-bg': ['#E4E2FF', '#2D2A5C'], '--av1-fg': ['#3730A3', '#C7C4FF'],
  '--av2-bg': ['#D5F0EE', '#123B38'], '--av2-fg': ['#0F5E59', '#8ADAD3'],
  '--av3-bg': ['#F6E7C3', '#3D3010'], '--av3-fg': ['#6B4A00', '#EBC873'],
  '--av4-bg': ['#F3DDF0', '#40213C'], '--av4-fg': ['#7A2E72', '#EBB5E4'],
  '--av5-bg': ['#DDE6F0', '#23323F'], '--av5-fg': ['#2F4A66', '#B5CCE2'],
};
const TYPE_TOKENS: Record<string, string> = {
  '--type-display': '650 1.75rem/2.125rem',
  '--type-title': '650 1.375rem/1.75rem',
  '--type-heading': '650 1.125rem/1.625rem',
  '--type-body': '400 1rem/1.5rem',
  '--type-body-dense': '400 .875rem/1.25rem',
  '--type-label': '600 .875rem/1.25rem',
  '--type-caption': '450 .75rem/1rem',
};
const MOTION_TOKENS: Record<string, string> = {
  '--motion-quick': '120ms',
  '--motion-standard': '200ms',
  '--motion-large': '320ms',
};

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
  const [r = 0, g = 0, b = 0] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe('T0.14 AC1: tokens of foundations sections 3 to 6', () => {
  it('has every spacing, radius and elevation token', () => {
    for (const name of LAYOUT_TOKENS) expect(light.has(name), name).toBe(true);
    for (const name of ['--shadow-1', '--shadow-2', '--shadow-3', '--bar-bg']) expect(darkChosen.has(name), name).toBe(true);
    expect(light.get('--space-4')).toBe('16px');
    expect(light.get('--radius-control')).toBe('10px');
    expect(light.get('--radius-card')).toBe('16px');
    expect(light.get('--radius-sheet')).toBe('24px');
  });

  it('has every colour token with the light and the dark value of the document', () => {
    for (const [name, [lightValue, darkValue]] of Object.entries(COLOUR_TOKENS)) {
      expect(light.get(name), `${name} light`).toBe(lightValue);
      expect(darkChosen.get(name), `${name} dark`).toBe(darkValue);
    }
  });

  it('gives the system dark theme the same values as the chosen dark theme', () => {
    expect([...darkSystem.entries()].sort()).toEqual([...darkChosen.entries()].sort());
  });

  it('has the type scale in rem and the motion durations', () => {
    for (const [name, value] of Object.entries(TYPE_TOKENS)) expect(light.get(name), name).toBe(`${value} var(--font)`);
    for (const [name, value] of Object.entries(MOTION_TOKENS)) expect(light.get(name), name).toBe(value);
    expect(light.has('--ease-out')).toBe(true);
    expect(light.has('--ease-in')).toBe(true);
  });

  it('answers prefers-contrast and prefers-reduced-transparency', () => {
    expect(block(tokens, '@media (prefers-contrast: more)')).toContain('--color-border: var(--color-border-strong)');
    expect(block(tokens, '@media (prefers-reduced-transparency: reduce)')).toContain('--bar-bg: var(--color-bg)');
  });
});

describe('T0.14 AC3: contrast of the text pairs, by the WCAG 2 formula', () => {
  const TEXT_PAIRS: [string, string][] = [
    ['--color-text', '--color-surface'],
    ['--color-text', '--color-bg'],
    ['--color-text-muted', '--color-surface'],
    ['--color-text-muted', '--color-bg'],
    ['--color-text-muted', '--color-fill'],
    ['--color-text-muted', '--color-surface-sunken'],
    ['--color-text-muted', '--color-surface-raised'],
    ['--color-text-muted', '--color-primary-soft'],
    ['--color-primary', '--color-surface'],
    ['--color-primary', '--color-bg'],
    ['--color-on-primary', '--color-primary'],
    ['--color-primary-soft-text', '--color-primary-soft'],
    ['--color-warn-text', '--color-warn-bg'],
    ['--color-late-text', '--color-late-bg'],
    ['--color-ok-text', '--color-ok-bg'],
    ['--av1-fg', '--av1-bg'],
    ['--av2-fg', '--av2-bg'],
    ['--av3-fg', '--av3-bg'],
    ['--av4-fg', '--av4-bg'],
    ['--av5-fg', '--av5-bg'],
  ];
  const BORDER_PAIRS: [string, string][] = [
    ['--color-border-strong', '--color-surface'],
    ['--color-border-strong', '--color-bg'],
  ];

  it.each([
    ['light', light],
    ['dark', darkChosen],
  ])('every text pair is at least 4.5 : 1 and every control border at least 3 : 1 in the %s theme', (_theme, values) => {
    for (const [fg, bg] of TEXT_PAIRS) {
      const ratio = contrast(values.get(fg) ?? '', values.get(bg) ?? '');
      expect(ratio, `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
    for (const [fg, bg] of BORDER_PAIRS) {
      const ratio = contrast(values.get(fg) ?? '', values.get(bg) ?? '');
      expect(ratio, `${fg} on ${bg}`).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('T0.14 AC3 and AC4: base styles', () => {
  it('keeps touch targets at 44 px under 1024 px and 32 px above', () => {
    expect(light.get('--target-touch')).toBe('44px');
    expect(light.get('--target-pointer')).toBe('32px');
    expect(block(base, '@container app (max-width: 1023px)')).toContain('--target-min: var(--target-touch)');
    expect(block(base, '@container app (min-width: 1024px)')).toContain('--target-min: var(--target-pointer)');
  });

  it('removes movement with prefers-reduced-motion', () => {
    const reduced = block(base, '@media (prefers-reduced-motion: reduce)');
    expect(reduced).toContain('animation-duration: 1ms !important');
    expect(reduced).toContain('transition-duration: 1ms !important');
  });

  it('loads Inter from the app and draws a 2 px focus ring with a 2 px offset', () => {
    expect(base).toContain('url("/fonts/InterVariable.woff2")');
    const focus = block(base, ':focus-visible');
    expect(focus).toContain('outline: 2px solid var(--color-focus)');
    expect(focus).toContain('outline-offset: 2px');
  });
});
