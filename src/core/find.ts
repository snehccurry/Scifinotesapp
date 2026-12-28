// Finding words in a page. Both editors, the search in the notes and "replace all" follow these same rules.

export interface FindQuery { text: string; matchCase: boolean; wholeWords: boolean }
export interface Span { from: number; to: number }

/** More marks than this help nobody and make typing slow. */
export const FIND_LIMIT = 5000;

/** The same words, looked for in the same way. */
export const sameQuery = (a: FindQuery | null, b: FindQuery | null) => a?.text === b?.text && a?.matchCase === b?.matchCase && a?.wholeWords === b?.wholeWords;

/** Which match is next: the one after or before the lit one, or when none is lit, after or before the cursor. A number is its place, from 1. */
export function toMatch(spans: Span[], lit: number, to: 'next' | 'previous' | number, cursor: number): number {
  const n = spans.length;
  if (typeof to === 'number') return Math.max(0, Math.min(to - 1, n - 1));
  if (lit >= 0) return (lit + (to === 'next' ? 1 : -1) + n) % n;
  const i = to === 'next' ? spans.findIndex((s) => s.from >= cursor) : spans.findLastIndex((s) => s.to <= cursor);
  return i >= 0 ? i : to === 'next' ? 0 : n - 1;
}

export function finder(q: FindQuery): RegExp | null {
  if (!q.text) return null;
  const words = q.text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&').replace(/-/g, '\\x2d');
  const edge = q.wholeWords ? ['(?<![\\p{Alphabetic}\\p{N}_])', '(?![\\p{Alphabetic}\\p{N}_])'] : ['', ''];
  return new RegExp(edge[0] + words + edge[1], q.matchCase ? 'gu' : 'giu');
}

export function findAll(text: string, re: RegExp, limit = FIND_LIMIT): Span[] {
  const out: Span[] = [];
  re.lastIndex = 0;
  for (let m = re.exec(text); m && out.length < limit; m = re.exec(text)) out.push({ from: m.index, to: m.index + m[0].length });
  return out;
}
