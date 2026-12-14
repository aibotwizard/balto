// JA-08.11: two texts, word by word, for the card of a change. Pure. Text stays text (JR-10): the
// view puts each piece in as a text node.

export type Piece = { kind: 'same' | 'out' | 'in'; text: string };

/** Above this many words in either text, the two are shown one under the other instead. */
export const DIFF_MAX = 1200;

/** A word with the space after it, so that joined again the words are the text. */
const words = (text: string): string[] => text.match(/^\s+|\S+\s*/g) ?? [];

/**
 * The words of `before` and `after` in order: kept, taken out, put in. Null when either is too long.
 * The pieces marked `same` and `in`, joined, are `after` exactly: what is shown is what is sent.
 */
export function wordDiff(before: string, after: string): Piece[] | null {
  const a = words(before);
  const b = words(after);
  if (a.length > DIFF_MAX || b.length > DIFF_MAX) return null;
  // The longest common run of words, from the end, so the walk below goes forward.
  const width = b.length + 1;
  const table = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i -= 1) for (let j = b.length - 1; j >= 0; j -= 1) table[i * width + j] = a[i] === b[j] ? (table[(i + 1) * width + j + 1] ?? 0) + 1 : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0);
  const out: Piece[] = [];
  const push = (kind: Piece['kind'], text: string) => {
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push('same', b[j] ?? '');
      i += 1;
      j += 1;
    } else if ((table[(i + 1) * width + j] ?? 0) >= (table[i * width + j + 1] ?? 0)) {
      push('out', a[i] ?? '');
      i += 1;
    } else {
      push('in', b[j] ?? '');
      j += 1;
    }
  }
  for (; i < a.length; i += 1) push('out', a[i] ?? '');
  for (; j < b.length; j += 1) push('in', b[j] ?? '');
  return out;
}

/** How many words went out and came in, for the card's label. */
export function changed(pieces: readonly Piece[]): { out: number; in: number } {
  const count = (kind: Piece['kind']) => pieces.filter((p) => p.kind === kind).reduce((n, p) => n + p.text.split(/\s+/).filter(Boolean).length, 0);
  return { out: count('out'), in: count('in') };
}
