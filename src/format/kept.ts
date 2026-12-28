// Small pieces that other note apps read as more than words: formulas ($x^2$ and $$...$$), marks for footnotes ([^1])
// and call-outs ([!note]), boxes with another sign ([-], [?]), and links to a file on this computer. Here they are
// ordinary words, and they stand in the file exactly as they were written, without a backslash before their signs. The
// reader and the writer both ask `keptAt`, so neither ever takes something for a piece that the other does not.
import type { MarkdownIt } from 'markdown-it';

const PIECE = /\[\^[^\s[\]\\`]+\](?!\()|\[!\p{L}[^[\]\\`\n]*\](?!\()|\^\[[^[\]\\`*_~<&$\n]+\](?!\()|\[[^\p{L}\p{N}\s[\]\\`*_~<&$^]\](?![([:])|\[[^[\]\\`*_~<&$\n]+\]\(file:[^\s()<>\\]*\)/uy;
/** Between two dollars these are far more often a price and some other sign: "**it costs $5** and not 6$". */
const NO_FORMULA = /`|\*\*|~~|\]\(|<br/;
/** Lines that Markdown takes for something else, or for the end of these words. */
const NEW_PART = /^\s*$|^[ \t]{0,3}(?:[-+*](?:\s|$)|\d{1,9}[.)](?:\s|$)|#{1,6}(?:\s|$)|=+\s*$|[>|<:]|-|```|~~~|([*_])\s*\1)/;
/** Lines that are nothing but `$$`. Only between two of those there may be empty lines, but no other parts of a page. */
const OWN_LINES = /^\$\$[ \t]*\n(?![\s\S]*\n(?:#{1,6} |```|!?\[[^\n]*<!--))[\s\S]*\n[ \t]*\$\$$/;

/** How long the piece is that starts here, or 0. */
export function keptAt(text: string, at: number, end = text.length): number {
  if (text[at] === '$') return text[at - 1] === '$' ? 0 : formula(text, at, end);
  PIECE.lastIndex = at;
  const long = text[at] === '[' || text[at] === '^' ? PIECE.exec(text)?.[0].length ?? 0 : 0;
  return at + long <= end ? long : 0;
}

function formula(text: string, at: number, end: number): number {
  const sign = text[at + 1] === '$' ? '$$' : '$', from = at + sign.length;
  if (from >= end || text[from] === '$' || (sign === '$' && /\s/.test(text[from]))) return 0;
  for (let i = from; i < end; i++) {
    if (text[i] === '\\') {
      if (text[++i] === '\n') return 0; // the app's own line break
    } else if (text.startsWith(sign, i)) {
      const to = i + sign.length, next = to < end ? text[to] : '', whole = text.slice(at, to), below = whole.split('\n').slice(1);
      if (to > end || next === '$' || (sign === '$' && (/\s/.test(text[i - 1]) || /\d/.test(next)))) return 0;
      // On lines of its own it is safe from Markdown, whatever is in it: see below.
      const own = sign === '$$' && below.length > 0 && /^[\s,.;:)]?$/.test(next) && /(?:^|\n)[ \u00a0]{0,3}$/.test(text.slice(Math.max(0, at - 4), at));
      const fine = own ? !/\n[ \t]*\n/.test(whole) || (OWN_LINES.test(whole) && /^[ \t]*(?:\n|$)/.test(text.slice(to, end))) : !NO_FORMULA.test(whole) && !below.some((l) => NEW_PART.test(l));
      return fine ? to - at : 0;
    }
  }
  return 0;
}

type Rule = Parameters<MarkdownIt['block']['ruler']['push']>[1];
type BlockState = Parameters<Rule>[0];

/** The last line of a formula that begins on this line and goes on below it, or -1. */
function lastLine(s: BlockState, line: number, end: number): number {
  // A space that someone typed before it is written as one that Markdown does not drop.
  const from = s.bMarks[line] + s.tShift[line];
  if (s.sCount[line] - s.blkIndent >= 4 || !/^\u00a0{0,3}\$\$/.test(s.src.slice(from, from + 5))) return -1;
  // Not when it is the end of one that began in the words above. That is never far away.
  const above = s.line < line ? `${s.getLines(Math.max(s.line, line - 200), line, s.blkIndent, false)}\n` : '';
  for (let at = above.indexOf('$$'), long = 0; at >= 0; at = above.indexOf('$$', at + (long || 1))) {
    long = /(?<!\\)(?:\\\\)*\\$/.test(above.slice(0, at)) ? 0 : keptAt(`${above}$$`, at);
    if (at + long > above.length) return -1;
  }
  let text = '';
  for (let n = line; n < end && (s.isEmpty(n) || s.sCount[n] >= s.blkIndent); n++) {
    const now = s.getLines(n, n + 1, s.blkIndent, false);
    text = n > line ? `${text}\n${now}` : now.trimStart();
    if (now.includes('$$', n > line ? 0 : now.indexOf('$$') + 2)) return n > line && keptAt(text, 0) ? n : -1;
    if (s.isEmpty(n) && !/^\$\$[ \t]*\n/.test(text)) return -1;
  }
  return -1;
}

export function readKept(md: MarkdownIt) {
  // Lines inside a formula can begin with "+ b" or be nothing but "=": they are not a list or a heading.
  md.block.ruler.before('table', 'scifi_formula', (s, line, end, silent) => {
    let next = lastLine(s, line, end) + 1;
    if (!next) return false;
    if (silent) return true;
    const old = s.parentType, stops = s.md.block.ruler.getRules('paragraph');
    s.parentType = 'paragraph';
    while (next < end && !s.isEmpty(next)) {
      const to = lastLine(s, next, end);
      if (to < 0 && s.sCount[next] >= 0 && s.sCount[next] - s.blkIndent < 4 && stops.some((r) => r(s, next, end, true))) break;
      next = Math.max(to, next) + 1;
    }
    s.parentType = old;
    const above = line ? /[ \t]*$/.exec(s.src.slice(s.bMarks[line - 1], s.eMarks[line - 1]))![0] : '';
    Object.assign(s.push('paragraph_open', 'p', 1), { map: [line, next], meta: { above } });
    Object.assign(s.push('inline', '', 0), { content: s.getLines(line, next, s.blkIndent, false).replace(/[ \t\n]+$/, ''), map: [line, next], children: [] });
    s.push('paragraph_close', 'p', -1);
    s.line = next;
    return true;
  }, { alt: ['paragraph'] });
  // Right under other words it is still their paragraph.
  md.core.ruler.after('block', 'scifi_formula', ({ tokens }) => {
    for (let i = tokens.length - 3; i >= 0; i--) {
      const above = (tokens[i].meta as { above?: string } | null)?.above;
      if (above === undefined) continue;
      if (i > 2 && tokens[i - 1].type === 'paragraph_close' && tokens[i - 3].map![1] === tokens[i].map![0]) {
        tokens[i - 2].content += `${above}\n${tokens[i + 1].content}`;
        tokens[i - 3].map![1] = tokens[i].map![1];
        tokens.splice(i, 3);
      } else tokens[i + 1].content = tokens[i + 1].content.replace(/^[ \t\n]+/, '');
    }
  });
  md.inline.ruler.before('escape', 'scifi_kept', (s, silent) => {
    const long = keptAt(s.src, s.pos, s.posMax);
    if (!long) return false;
    if (!silent) {
      s.src.slice(s.pos, s.pos + long).split('\n').forEach((line, i) => {
        if (i) s.push('softbreak', 'br', 0).meta = { source: '\n' };
        if (line) Object.assign(s.push('text_special', '', 0), { content: line, markup: line, info: 'kept' });
      });
    }
    // While the reader looks for the end of a link's words, a "[" may only count as a bracket, or it is no link.
    s.pos += silent && s.src[s.pos] === '[' ? 1 : long;
    return true;
  });
}
