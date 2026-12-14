import { describe, expect, it } from 'vitest';
import { changed, DIFF_MAX, wordDiff } from './diff';

const after = (pieces: { kind: string; text: string }[]): string => pieces.filter((p) => p.kind !== 'out').map((p) => p.text).join('');
const before = (pieces: { kind: string; text: string }[]): string => pieces.filter((p) => p.kind !== 'in').map((p) => p.text).join('');

describe('a changed text, word by word (JA-08.11)', () => {
  it('JA-08.11: the words taken out and put in are marked; the rest is kept', () => {
    const d = wordDiff('The app crashes sometimes. Seen on 2.3 maybe.', 'The app crashes with more than 50 pages. Seen on 2.3 and on 2.4.')!;
    expect(d.filter((p) => p.kind === 'out').map((p) => p.text.trim())).toEqual(['sometimes.', 'maybe.']);
    expect(d.filter((p) => p.kind === 'in').map((p) => p.text.trim())).toContain('with more than 50 pages.');
    expect(changed(d)).toEqual({ out: 2, in: 8 });
  });

  it('JA-08.11: what is not marked as taken out is exactly the new text, spaces and lines too', () => {
    const cases: [string, string][] = [
      ['one two three', 'one  two\nthree four'],
      ['', 'all new'],
      ['all gone', ''],
      ['same', 'same'],
      ['a b c d e', 'e d c b a'],
      ['Line one\n\n- item', 'Line one\n\n- item\n- another item'],
    ];
    for (const [a, b] of cases) {
      const d = wordDiff(a, b)!;
      expect(after(d), `${a} → ${b}`).toBe(b);
      expect(before(d), `${a} → ${b}`).toBe(a);
    }
  });

  it('JA-08.11: a text that is too long is not compared', () => {
    const long = Array.from({ length: DIFF_MAX + 1 }, (_, i) => `w${i}`).join(' ');
    expect(wordDiff(long, 'short')).toBeNull();
    expect(wordDiff('short', long)).toBeNull();
  });
});
