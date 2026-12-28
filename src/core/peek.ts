// The one line about a page in the list of pages: its first words, without any of the signs around them.
import { readWords } from './words';

const STAMP = /^— \d\d \p{L}+ \d{4}, \d\d:\d\d —\s*(?=\S)/u;
const MOST = 140;

/** Tables as their words, with commas between them. Lines across are left out. Code stays what it is. */
function unmark(md: string): string {
  let fence = '';
  return md.split('\n').map((l) => {
    const mark = /^\s*(`{3,}|~{3,})/.exec(l)?.[1] ?? '';
    if (mark && (!fence || mark.startsWith(fence))) { fence = fence ? '' : mark; return l; }
    if (fence) return l;
    if (/^\s*(?:(?:- *){3,}|(?:\* *){3,}|(?:_ *){3,})$/.test(l)) return '';
    if (!/^\s*\|/.test(l)) return l;
    if (/^[\s|:-]+$/.test(l)) return '';
    // A bar in a cell has a backslash, in code as well. Out of the table it needs none, but at the start it would make a table again.
    return l.replace(/^\s*\||\|\s*$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replaceAll('\\|', '|')).filter(Boolean).join(', ').replace(/^\|/, '\\|');
  }).join('\n');
}

export function firstWords(text: string, plain: boolean): string {
  const t = text.replace(STAMP, ''), words = plain ? t : readWords(unmark(t), true).text;
  return words.trim().replace(/:?\s*\n\s*/g, ' · ').replace(/\s+/g, ' ').slice(0, MOST);
}
