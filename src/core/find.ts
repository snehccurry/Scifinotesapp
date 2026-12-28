// Finding words in a page. Both editors, the search in the notes and "replace all" follow these same rules.

export interface FindQuery { text: string; matchCase: boolean; wholeWords: boolean }
export interface Span { from: number; to: number }

/** More marks than this help nobody and make typing slow. */
export const FIND_LIMIT = 5000;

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
