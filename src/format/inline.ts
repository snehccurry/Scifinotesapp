// Writes the words of one paragraph, heading or table cell as Markdown that reads back as exactly the same words.
// The library's own writer adds spaces where bold or italic meets other letters ("**Note:**text"), and misses some
// signs that mean something at the start of a line. Words are never changed here: a letter that would confuse a
// reader is written as its number instead ("&#116;"), which every Markdown reader shows as the letter.
import type { Mark, Node as PMNode } from '@tiptap/pm/model';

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
}

const space = (c: string) => c === '' || /\s/.test(c);
const sign = (c: string) => /[\p{P}\p{S}]/u.test(c);
/** A space that does not break. */
const HARD = '\u00a0';
const number = (c: string) => `&#${c.codePointAt(0)};`;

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

interface Piece { node: PMNode | null; text: string; marks: Mark[]; i: number; blank: boolean }
interface Out { s: string; kind: 'text' | 'open' | 'close' | 'other' }

export function writeInline(parent: PMNode, o: InlineOptions): string {
  const pieces: Piece[] = [];
  parent.forEach((node, _at, i) => {
    if (!node.isText) return void pieces.push({ node, text: '', marks: [...node.marks], i, blank: node.type.name === 'hardBreak' });
    const marks = [...node.marks];
    if (marks.some((m) => m.type.name === MARKS_LAST)) return void pieces.push({ node: null, text: node.text!, marks, i, blank: false });
    // Spaces by themselves, so bold can start after them.
    for (const text of node.text!.match(/^\s+|\s+$|\S(?:[\s\S]*\S)?/g) ?? []) pieces.push({ node: null, text, marks, i, blank: !/\S/.test(text) });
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
  const lasts = (m: Mark, k: number) => { let n = k; while (n < pieces.length && pieces[n].marks.some((x) => x.eq(m))) n++; return n; };
  pieces.forEach((p, k) => {
    const code = p.marks.find((m) => m.type.name === MARKS_LAST);
    // At a space nothing new begins, and whatever has to end right after it ends before it.
    const next = p.blank ? (pieces.slice(k).find((x) => !x.blank)?.marks ?? []) : p.marks;
    const keep = active.findIndex((a) => ![p.marks, next].every((l) => l.some((m) => m.eq(a.mark))));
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
        // "!" right before a link would make it a picture.
        if (s === '[' && out.at(-1)?.kind === 'text' && /(?:^|[^\\])(?:\\\\)*!$/.test(out.at(-1)!.s)) out.at(-1)!.s = out.at(-1)!.s.replace(/!$/, '\\!');
        put('other', s);
        active.push({ mark: m, close: '' });
      }
    }
    if (p.node) return put('other', o.node(p.node, parent, p.i));
    if (code) {
      const most = Math.max(0, ...[...p.text.matchAll(/`+/g)].map((x) => x[0].length)), ticks = '`'.repeat(most + 1);
      const pad = /^`|`$|^ .*[^ ].* $/.test(p.text) ? ' ' : '';
      return put('other', ticks + pad + p.text + pad + ticks);
    }
    const starts = !o.oneLine && (k === 0 || pieces[k - 1].node?.type.name === 'hardBreak');
    let s = escapeText(p.text, { starts });
    if (o.oneLine && k === 0) s = s.replace(/^[ \t\u00a0]/, number);
    if (o.heading && pieces.slice(k + 1).every((x) => x.blank)) s = s.replace(/(^|\s)(#+)$/, '$1\\$2');
    put('text', s);
  });
  shut(0, parent.childCount);

  // A pair of signs only counts beside the right letters. Where it would not, the letter outside becomes its number.
  for (let a = 0; a < out.length; a++) {
    const { kind, s } = out[a];
    if (kind !== 'open' && kind !== 'close') continue;
    let b = a;
    while (out[b + 1]?.kind === kind && out[b + 1].s[0] === s[0]) b++;
    const before = [...(out[a - 1]?.s ?? '')].at(-1) ?? '', after = [...(out[b + 1]?.s ?? '')][0] ?? '';
    const low = s[0] === '_', letter = (c: string) => !space(c) && !sign(c);
    if (kind === 'open' && letter(before) && (sign(after) || low) && out[a - 1].kind === 'text') out[a - 1].s = out[a - 1].s.slice(0, -before.length).replace(/(?<!\\)_$/, '\\_') + number(before);
    if (kind === 'close' && letter(after) && (sign(before) || low) && out[b + 1].kind === 'text') out[b + 1].s = number(after) + out[b + 1].s.slice(after.length).replace(/^_/, '\\_');
    a = b;
  }
  return out.map((x) => x.s).join('');
}
