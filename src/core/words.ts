// What can be read on a page without the Markdown around it, its tags, and its links to other pages. The app's
// search does this in Rust (src-tauri/store/src/words.rs); both are checked with tests/shared/words.json.

export type WordLink = { id: string | null; path: string } | { title: string };
export interface Words { text: string; tags: string[]; links: WordLink[] }

const TAG = /(?<=^|[\s([“"',;])#([\p{Alphabetic}\p{N}_][\p{Alphabetic}\p{M}\p{N}_/-]*)/gu;
/** `#include` and friends at the start of a line are code, not tags. */
const CODE = /^(include|define|ifdef|ifndef|endif|pragma|undef)$/;

/** Every tag in a piece of text, without the `#`, and where it is. `lines` when code such as `#include` may be in it. */
export function tagsIn(text: string, lines = false): { tag: string; from: number; to: number }[] {
  const out = [];
  if (!text.includes('#')) return [];
  for (const m of text.matchAll(TAG)) {
    const tag = m[1].replace(/[-/]+$/, '');
    if (!/\p{Alphabetic}/u.test(tag) || [...tag].length > 60) continue;
    if (/^([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(tag) && /\d/.test(tag)) continue; // a colour
    if (lines && CODE.test(tag) && (m.index === 0 || text[m.index - 1] === '\n')) continue;
    out.push({ tag, from: m.index, to: m.index + 1 + tag.length });
  }
  return out;
}

const FRONT = /^---\n([\s\S]*?)\n---\n*/;
const PUNCT = /[!-/:-@[-`{-~]/;
const once = (list: string[]) => [...new Set(list)];

/** Where the formula ends that begins at this `$`, or 0. Its `*` and `_` are its own: `format/kept.ts` has the whole rule. */
function formula(s: string, at: number, row: boolean): number {
  const sign = s[at + 1] === '$' ? '$$' : '$', from = at + sign.length, gap = (c: string | undefined) => c === undefined || /\s/.test(c);
  if (s[at - 1] === '$' || s[from] === '$' || (sign === '$' && gap(s[from]))) return 0;
  for (let i = from; i < s.length; i++) {
    if (s[i] === '\\') { i++; continue; }
    if (row && s[i] === '|') return 0;
    if (!s.startsWith(sign, i)) continue;
    const end = i + sign.length;
    return s[end] === '$' || (sign === '$' && (gap(s[i - 1]) || /\d/.test(s[end] ?? ''))) || /`|\*\*|~~|\]\(|<br/.test(s.slice(at, end)) ? 0 : end;
  }
  return 0;
}

export function readWords(text: string, md: boolean): Words {
  if (!md) {
    const links = [...text.matchAll(/\[\[([^\]\n]*)\]\]/g)].map((m) => ({ title: m[1].split('|')[0].trim() }));
    return { text: text.trimEnd(), tags: once(tagsIn(text, true).map((t) => t.tag)), links };
  }
  const tags: string[] = [], links: WordLink[] = [], out: string[] = [];
  const front = FRONT.exec(text);
  if (front && /^[^\s:]+:/m.test(front[1])) text = text.slice(front[0].length);
  let fence: { mark: string; n: number } | null = null, comment = false;

  /** `[words](address "title")` at `[`. */
  const target = (s: string, open: number) => {
    let depth = 0, i = open;
    for (; i < s.length; i++) {
      if (s[i] === '\\') i++;
      else if (s[i] === '[') depth++;
      else if (s[i] === ']' && --depth === 0) break;
    }
    if (s[i] !== ']' || s[i + 1] !== '(') return null;
    const end = s.indexOf(')', i + 2);
    if (end < 0) return null;
    const inside = s.slice(i + 2, end).trim();
    return { close: i, href: inside.startsWith('<') ? inside.slice(1).split('>')[0] : (inside.split(/\s+/)[0] ?? ''), end: end + 1 };
  };
  const link = (href: string) => {
    if (/^[^/?#]*:|^\/\/|^files\//.test(href)) return;
    const [path, tail = ''] = [href.split('#')[0], href.split('#')[1]];
    links.push({ id: tail.startsWith('p=') ? tail.slice(2) || null : null, path: unescapeUrl(path) });
  };
  const inline = (s: string, row: boolean): string => {
    let t = '';
    for (let i = 0; i < s.length; ) {
      if (comment) {
        const end = s.indexOf('-->', i);
        if (end < 0) return t;
        comment = false;
        i = end + 3;
        continue;
      }
      const c = s[i];
      if (c === '\\') {
        if (i + 1 < s.length) t += PUNCT.test(s[i + 1]) ? s[i + 1] : `\\${s[i + 1]}`;
        i += 2;
      } else if (c === '`') {
        const n = /^`+/.exec(s.slice(i))![0].length;
        const end = [...s.slice(i + n).matchAll(/`+/g)].find((m) => m[0].length === n);
        const code = end ? s.slice(i + n, i + n + end.index) : s.slice(i, i + n);
        t += row ? code.replaceAll('\\|', '|') : code; // in a table a bar has a backslash, in code as well
        i += end ? n * 2 + end.index : n;
      } else if (c === '&' && /^&#\d{1,7};/.test(s.slice(i, i + 11))) {
        const n = /^&#(\d+);/.exec(s.slice(i, i + 11))!; // a letter written as its number
        const code = Number(n[1]);
        t += code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : n[0];
        i += n[0].length;
      } else if (c === '$' && formula(s, i, row)) {
        const end = formula(s, i, row), it = s.slice(i, end);
        t += row ? it.replaceAll('\\|', '|') : it;
        i = end;
      } else if (s.startsWith('<!--', i)) {
        comment = true;
        i += 4;
      } else if (c === '<' && /[a-z/]/i.test(s[i + 1] ?? '') && s.includes('>', i)) {
        const end = s.indexOf('>', i), tag = s.slice(i + 1, end);
        t += tag.includes('://') ? tag : tag.startsWith('br') ? ' ' : '';
        i = end + 1;
      } else if (c === '!' && s[i + 1] === '[' && target(s, i + 1)) i++;
      else if (s.startsWith('[[', i) && s.includes(']]', i)) {
        const end = s.indexOf(']]', i), [title, shown = title] = s.slice(i + 2, end).split('|');
        links.push({ title: title.trim() });
        t += shown.trim();
        i = end + 2;
      } else if (c === '[') {
        const to = target(s, i);
        if (to) {
          t += inline(s.slice(i + 1, to.close), row);
          if (s[i - 1] !== '!') link(to.href);
          i = to.end;
        } else { t += '['; i++; }
      } else if (c === '|' && row) {
        t = `${t.trimEnd()}  `;
        i++;
        while (s[i] === ' ') i++;
      } else if (c === '*' || c === '_' || c === '~') {
        let n = 1;
        while (s[i + n] === c) n++;
        const word = (x: string | undefined) => x !== undefined && /[\p{Alphabetic}\p{N}]/u.test(x), gap = (x: string | undefined) => x === undefined || /\s/.test(x);
        const literal = c === '~' ? n !== 2 : c === '_' ? word(s[i - 1]) && word(s[i + n]) : gap(s[i - 1]) && gap(s[i + n]);
        if (literal) t += s.slice(i, i + n);
        i += n;
      } else {
        if (c === '#') {
          const start = i > 0 ? s[i - 1] : '';
          const hit = tagsIn(start + s.slice(i))[0];
          if (hit && hit.from === start.length) tags.push(hit.tag);
        }
        t += c;
        i++;
      }
    }
    return t;
  };

  const lines = text.split('\n'), bare = (l: string | undefined) => l?.replace(/^[\s>]+/, '').trimEnd() ?? '';
  let math = -1; // the last line of a formula that has more than one
  for (const [n, line] of lines.entries()) {
    if (n <= math) { out.push(bare(line)); continue; }
    const body = line.trimStart();
    if (fence) {
      const m = /^(`+|~+)\s*$/.exec(body);
      if (m && m[1][0] === fence.mark && m[1].length >= fence.n) fence = null;
      else out.push(line);
      continue;
    }
    const rest = stripMarks(body), open = /^(`{3,}|~{3,})([^`]*)$/.exec(rest);
    if (open) {
      fence = { mark: open[1][0], n: open[1].length };
      continue;
    }
    if (rest.startsWith('$$') && !rest.includes('$$', 2)) {
      let end = n + 1;
      while (bare(lines[end]) && !lines[end].includes('$$')) end++;
      if (bare(lines[end])) { math = end; out.push(rest.trimEnd()); continue; }
    }
    const row = rest.startsWith('|');
    if (row && /^[|\-: ]+$/.test(rest)) continue;
    out.push(inline(row ? rest.trimEnd().replace(/^\|+|\|+$/g, '').trim() : rest.trimEnd(), row).replace(/ +$/, ''));
  }
  return { text: out.join('\n').trimEnd(), tags: once(tags), links };
}

function stripMarks(s: string): string {
  for (;;) {
    s = s.trimStart();
    if (s.startsWith('>')) { s = s.slice(1); continue; }
    const item = /^(?:[-*+]|\d{1,9}[.)])(?= |$)/.exec(s);
    if (item) { s = s.slice(item[0].length).trimStart().replace(/^\[[ xX]\] /, ''); continue; }
    return s.replace(/^#{1,6} +/, '');
  }
}

export function unescapeUrl(s: string): string {
  try { return decodeURIComponent(s); } catch { return s; }
}

/** The tag at a place in a line, with its `#`, or null. */
export function tagAt(line: string, at: number): string | null {
  const t = tagsIn(line).find((x) => x.from <= at && at <= x.to);
  return t ? `#${t.tag}` : null;
}
