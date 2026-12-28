// Writes the words of one paragraph, heading or table cell as Markdown that reads back as exactly the same words.
// The library's own writer adds spaces where bold or italic meets other letters ("**Note:**text"), and misses some
// signs that mean something at the start of a line. Words are never changed here: a letter that would confuse a
// reader is written as its number instead ("&#116;"), which every Markdown reader shows as the letter.
import { Mark, type Node as PMNode } from '@tiptap/pm/model';
import { keptAt, styledNote } from './kept';

/** How the marks that are pairs of signs are written, normally and right after another pair of the same sign. */
const PAIRS: Record<string, [string, string]> = { bold: ['**', '__'], italic: ['*', '_'], strike: ['~~', '~~'] };
const RANK = ['link', 'bold', 'italic', 'strike'];
const MARKS_LAST = 'code';

export interface InlineOptions {
  /** Writes anything that is not text, or a mark that is not one of the usual ones. */
  node(n: PMNode, parent: PMNode, i: number): string;
  mark(m: Mark, open: boolean, parent: PMNode, i: number): string;
  link(m: Mark): string;
  /** A heading or a table cell: everything stays on one line. */
  oneLine?: boolean;
  heading?: boolean;
  /** The words come right after the box of a to-do item. */
  boxed?: boolean;
  /** The first words of a list item without a box. */
  item?: boolean;
  /** Whether a line like this, with HTML at its start, is read as something other than words. `first`: nothing is above it. */
  html?(line: string, first: boolean): boolean;
}

const space = (c: string) => c === '' || /\s/.test(c);
const sign = (c: string) => /[\p{P}\p{S}]/u.test(c);
/** A space that does not break. */
const HARD = '\u00a0';
const number = (c: string) => `&#${c.codePointAt(0)};`;
/**
 * A line that begins with `<!-- a note -->` or `<div>` is nothing but HTML for Markdown, up to its last word. A space
 * without any width before it keeps it a line of words, in every program. The reader drops it again.
 */
export const STILL_WORDS = '&#8203;';

/** Every sign that would be read as something other than itself. */
export function escapeText(t: string, o: { starts?: boolean; ends?: boolean } = {}): string {
  let s = t
    .replace(/[`*\\[\]]/g, '\\$&')
    .replace(/_/g, (c, i: number, all: string) => (/[\p{L}\p{N}]/u.test(all[i - 1] ?? '') && /[\p{L}\p{N}]/u.test(all[i + 1] ?? '') ? c : `\\${c}`))
    .replace(/~/g, (c, i: number, all: string) => (i === 0 || i === all.length - 1 || all[i - 1] === '~' || all[i + 1] === '~' ? `\\${c}` : c))
    .replace(/&(?=#?\w+;)/g, '\\&')
    .replace(/<(?=[a-z/!?])/gi, '\\<');
  if (!o.starts) return s;
  // Spaces at the start of a line are dropped by Markdown, or make it code. An indent is written with spaces that do
  // not break: they look the same in every program, and every Markdown reader keeps them. See readIndent.
  const lead = /^ */.exec(s)![0].length;
  if (lead) return HARD.repeat(lead) + s.slice(lead).replace(/^\u00a0/, number);
  return s
    .replace(/^(?:[->|]|:(?=-)|\+(?=\s|$)|#{1,6}(?=\s|$)|=+(?=\s*$))/, '\\$&')
    .replace(/^(\d{1,9})([.)])(?=\s|$)/, '$1\\$2')
    .replace(/^[\t\u00a0]/, number);
}

/** Stands for whatever is not words. */
const OTHER = '\ufffc';
/** The words of a paragraph, or of the line that begins there, as one string with a letter for each place in it. */
const plain = (parent: PMNode, from = 0, line = false) => {
  let s = '';
  for (let i = from; i < parent.childCount; i++) {
    const n = parent.child(i), ends = n.type.name === 'hardBreak';
    if (ends && line) break;
    s += ends ? '\n' : n.isText && !n.marks.some((m) => m.type.name === MARKS_LAST) ? n.text : OTHER.repeat(n.nodeSize);
  }
  return s;
};

/** A line break the way the file had it, with the indent after it, or null when it is new or no longer has words on both sides. */
export function asWritten(parent: PMNode, i: number): string | null {
  const source = parent.child(i).attrs.source as string | null, last = i ? parent.child(i - 1) : null;
  if (!source || !last || last.type === parent.child(i).type || (last.isText && (last.text!.endsWith(' ') || !last.text!.trim()))) return null;
  const next = plain(parent, i + 1, true), [sign, indent] = /^( *\\?\n)(.*)$/.exec(source)!.slice(1);
  return !/\S/.test(next) ? null : /^[ \t]*/.exec(next)![0] === indent ? source : sign;
}

/** Where the pieces of other apps are in these words: see kept.ts. */
function keptIn(parent: PMNode, o: InlineOptions): [number, number][] {
  // A no-break space at the start of a line is written as `&#160;`, and a formula cannot be on lines of its own behind that.
  const box = o.boxed ? '[ ] ' : '', words = box + plain(parent).replace(/^ *\u00a0(?=[ \u00a0]*\$\$)/gm, (x) => OTHER.repeat(x.length)), s = o.oneLine ? words.replace(/\n/g, OTHER) : words, out: [number, number][] = [];
  if (!/[$[^]/.test(s)) return out;
  const free = (at: number) => !parent.nodeAt(at - box.length)!.marks.some((m) => m.type.name === 'link');
  let close = -1; // the `]` of a note with styles in it
  for (let at = box.length; at < s.length; at++) {
    const keep = (long: number) => { out.push([at - box.length, at - box.length + long]); at += long - 1; };
    if (at === close) { keep(1); continue; }
    const long = keptAt(s, at, s.length, o.item), text = s.slice(at, at + long), marks: (readonly Mark[])[] = [];
    if (long && !text.includes(OTHER)) {
      let ours = false; // a line break of the app itself, which only a formula on its own lines goes without
      parent.nodesBetween(at - box.length, at - box.length + long, (n) => { if (n.isText) marks.push(n.marks); else ours ||= !n.attrs.source; });
      if (marks.every((m) => Mark.sameSet(m, marks[0])) && (!ours || (text.startsWith('$$') && (!at || s[at - 1] === '\n')))) { keep(long); continue; }
    }
    const end = at + styledNote(s, at) - 1;
    if (end > at && [at, at + 1, end].every(free)) { close = end; keep(2); }
  }
  return out;
}

interface Piece { node: PMNode | null; text: string; marks: readonly Mark[]; i: number; blank: boolean; kept?: boolean }
interface Out { s: string; kind: 'text' | 'open' | 'close' | 'other' }

export function writeInline(parent: PMNode, o: InlineOptions): string {
  const pieces: Piece[] = [], kept = keptIn(parent, o);
  let first = 0;
  parent.forEach((node, at, i) => {
    while (kept[first]?.[1] <= at) first++;
    let last = first;
    while (kept[last]?.[0] < at + node.nodeSize) last++;
    const mine = kept.slice(first, last);
    if (!node.isText) {
      if (mine.length) return void pieces.push({ ...pieces.at(-1)!, text: '\n' });
      return void pieces.push({ node, text: '', marks: node.marks, i, blank: node.type.name === 'hardBreak' });
    }
    const { marks } = node, words = node.text!;
    if (marks.some((m) => m.type.name === MARKS_LAST)) return void pieces.push({ node: null, text: words, marks, i, blank: false });
    let done = 0;
    for (const [from, to] of [...mine, [at + words.length, 0]]) {
      // Spaces by themselves, so bold can start after them.
      for (const text of words.slice(done, Math.max(done, from - at)).match(/^\s+|\s+$|\S(?:[\s\S]*\S)?/g) ?? []) pieces.push({ node: null, text, marks, i, blank: !/\S/.test(text) });
      if (to) pieces.push({ node: null, text: words.slice(Math.max(0, from - at), done = Math.min(words.length, to - at)), marks, i, blank: false, kept: true });
    }
  });
  // A pair of signs cannot begin or end at a space or a line break.
  const pairs = (p: Piece | undefined) => (p?.marks ?? []).filter((m) => m.type.name in PAIRS);
  for (let k = 0; k < pieces.length; k++) {
    if (!pieces[k].blank) continue;
    let end = k;
    while (pieces[end + 1]?.blank) end++;
    const run = pieces.slice(k, end + 1), beside = [pairs(pieces[k - 1]), pairs(pieces[end + 1]), ...run.map(pairs)];
    for (const p of run) p.marks = p.marks.filter((m) => !(m.type.name in PAIRS) || beside.every((l) => l.some((x) => x.eq(m))));
    k = end;
  }

  const out: Out[] = [], active: { mark: Mark; close: string }[] = [];
  const put = (kind: Out['kind'], s: string) => { if (s) out.push({ s, kind }); };
  const shut = (to: number, i: number) => {
    while (active.length > to) {
      const { mark, close } = active.pop()!;
      put(mark.type.name in PAIRS ? 'close' : 'other', mark.type.name === 'link' ? o.link(mark) : close || o.mark(mark, false, parent, i));
    }
  };
  /** "!" right before a link would make it a picture. */
  const noPicture = () => {
    const last = out.at(-1);
    if (last?.kind === 'text' && /(?:^|[^\\])(?:\\\\)*!$/.test(last.s)) last.s = last.s.replace(/!$/, '\\!');
  };
  const html: number[] = []; // where a line begins with some
  let lead: Piece | null = null; // spaces at the start of a line that leave room for a sign after them
  const lasts = (m: Mark, k: number) => { let n = k; while (n < pieces.length && pieces[n].marks.some((x) => x.eq(m))) n++; return n; };
  pieces.forEach((p, k) => {
    const code = p.marks.find((m) => m.type.name === MARKS_LAST);
    // At a space no pair of signs begins, and one that has to end right after it, or with a link that does, ends before it.
    let after = k;
    while (pieces[after]?.blank) after++;
    const next = pieces[after]?.marks ?? [];
    const goes = (l: readonly Mark[]) => (a: { mark: Mark }) => !l.some((m) => m.eq(a.mark));
    const keep = active.findIndex((a, i) => goes(p.marks)(a) || (a.mark.type.name in PAIRS && active.slice(0, i + 1).some(goes(next))));
    if (keep >= 0) shut(keep, p.i);
    const want = p.marks.filter((m) => m !== code && !(p.blank && m.type.name in PAIRS));
    const rank = (m: Mark) => (RANK.includes(m.type.name) ? RANK.indexOf(m.type.name) : RANK.length);
    for (const m of want.filter((x) => !active.some((a) => a.mark.eq(x))).sort((a, b) => lasts(b, k) - lasts(a, k) || rank(a) - rank(b))) {
      const pair = PAIRS[m.type.name];
      if (pair) {
        // The other sign right after a pair has ended, or inside a pair where this one could be taken for its end.
        const last = out.at(-1), inside = last && last.kind !== 'open' && !/\s$/.test(last.s) && active.findLast((a) => a.close && a.mark.type.name !== 'strike')?.close[0];
        const s = pair[[last?.kind === 'close' && last.s[0], inside].includes(pair[0][0]) ? 1 : 0];
        put('open', s);
        active.push({ mark: m, close: s });
      } else {
        const s = m.type.name === 'link' ? '[' : o.mark(m, true, parent, p.i);
        if (s === '[') noPicture();
        put('other', s);
        active.push({ mark: m, close: '' });
      }
    }
    if (p.node) {
      const s = o.node(p.node, parent, p.i);
      if (/^\[(?!\[)/.test(s)) noPicture();
      if (s.startsWith('<') && !o.oneLine && (out.length ? /\n {0,3}$/.test(out.at(-1)!.s) : !o.boxed)) html.push(out.length);
      return put('other', s);
    }
    if (code) {
      const most = Math.max(0, ...[...p.text.matchAll(/`+/g)].map((x) => x[0].length)), ticks = '`'.repeat(most + 1);
      const pad = /^`|`$|^ .*[^ ].* $/.test(p.text) ? ' ' : '';
      return put('other', ticks + pad + p.text + pad + ticks);
    }
    if (p.kept) return put('other', p.text);
    const begins = !o.oneLine && (k === 0 || pieces[k - 1].node?.type.name === 'hardBreak');
    // The ordinary spaces that the file had here were written with the line break.
    const had = begins && k ? /[ \t]*$/.exec(asWritten(parent, p.i - 1) ?? '')![0] : '';
    if (had) p.text = p.text.slice(had.length);
    const starts = (begins && !had) || (k > 0 && lead === pieces[k - 1]);
    if (had && !p.text && !had.startsWith('    ')) lead = p;
    let s = had ? escapeText(p.text) : escapeText(p.text, { starts });
    if (o.oneLine && k === 0) s = s.replace(/^[ \t\u00a0]/, number);
    if (o.heading && pieces.slice(k + 1).every((x) => x.blank)) s = s.replace(/(^|\s)(#+)$/, '$1\\$2');
    put('text', s);
  });
  shut(0, parent.childCount);

  // A pair of signs only counts beside the right letters. Where it would not, the letter outside becomes its number. That
  // begins and ends with a sign, so the pair on its other side has to look again.
  for (let more = true; more;) {
    more = false;
    for (let a = 0; a < out.length; a++) {
      const { kind, s } = out[a];
      if (kind !== 'open' && kind !== 'close') continue;
      let b = a;
      while (out[b + 1]?.kind === kind && out[b + 1].s[0] === s[0]) b++;
      const before = [...(out[a - 1]?.s ?? '')].at(-1) ?? '', after = [...(out[b + 1]?.s ?? '')][0] ?? '';
      const low = s[0] === '_', letter = (c: string) => !space(c) && !sign(c);
      if (kind === 'open' && letter(before) && (sign(after) || low) && out[a - 1].kind === 'text') { out[a - 1].s = out[a - 1].s.slice(0, -before.length).replace(/(?<!\\)_$/, '\\_') + number(before); more = true; }
      if (kind === 'close' && letter(after) && (sign(before) || low) && out[b + 1].kind === 'text') { out[b + 1].s = number(after) + out[b + 1].s.slice(after.length).replace(/^_/, '\\_'); more = true; }
      a = b;
    }
  }
  for (const a of html) if (o.html?.(out.slice(a).map((x) => x.s).join('').split('\n')[0], !a)) out[a].s = STILL_WORDS + out[a].s;
  // "$5 and 6$" is no formula here, so the reader must not see one either, nor look for the end of one further down.
  let all = out.map((x) => x.s).join(''), at = all.length;
  for (let a = out.length - 1; a >= 0; a--) {
    const { s, kind } = out[a];
    at -= s.length;
    if (kind !== 'text' || !s.includes('$')) continue;
    const mask = (i: number) => { all = `${all.slice(0, i)}\\${all.slice(i)}`; };
    for (let i = s.length - 1; i >= 0; i--) if (s[i] === '$' && keptAt(all, at + i)) mask(at + i);
    if (!o.oneLine && /^\$\$(?!\$)/.test(all.slice(at, at + 3)) && /^[ \t]*$/.test(all.slice(all.lastIndexOf('\n', at - 1) + 1, at))) mask(at);
  }
  return all;
}
