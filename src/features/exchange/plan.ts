// What files and folders from outside become: worked out before anything is written, so it can be shown first.
import { unescapeUrl } from '../../core/words';

/** A file that was picked or dropped, with its place under the folder it came in: `Physics/Waves/Notes.md`. */
export interface Incoming { path: string; file: File }

export interface PlanPage {
  title: string;
  kind: 'plain' | 'rich';
  source: Incoming;
  /** Pictures and other files it uses, by the address written on the page. */
  own: Incoming[];
}
export interface PlanSection { notebook: string | null; section: string | null; pages: PlanPage[] }
export interface Plan {
  sections: PlanSection[];
  pages: number;
  /** Files that are no pages. The ones a page shows still come with it. */
  left: string[];
  byPath: Map<string, Incoming>;
}

const low = (s: string) => s.toLowerCase();
const PAGE = /\.(txt|md|markdown)$/i;
/** Hidden files and what editors and systems leave behind. */
const HIDDEN = /^(\.|~\$|desktop\.ini$|thumbs\.db$)/i;

const compare = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare;

export function planImport(files: Incoming[]): Plan {
  const all = files.map((f) => ({ ...f, path: f.path.replace(/\\/g, '/').replace(/^\/+/, '') })).filter((f) => !f.path.split('/').some((p) => HIDDEN.test(p)))
    .sort((a, b) => compare(a.path, b.path));
  const byPath = new Map(all.map((f) => [low(f.path), f]));
  const used = new Set<Incoming>(), found: { at: string[]; page: PlanPage }[] = [];

  for (const f of all) {
    const parts = f.path.split('/'), name = parts.pop()!;
    if (!PAGE.test(name) || parts.at(-1)?.toLowerCase() === 'files' && byPath.has(low([...parts.slice(0, -1), 'page.md'].join('/')))) continue;
    used.add(f);
    // A folder with page.md in it is one page: its own files come along under the same names.
    if (low(name) === 'page.md' && parts.length) {
      const dir = low(`${parts.join('/')}/files/`), own = all.filter((x) => low(x.path).startsWith(dir) && !x.path.slice(dir.length).includes('/'));
      own.forEach((x) => used.add(x));
      found.push({ at: parts.slice(0, -1), page: { title: parts.at(-1)!, kind: 'rich', source: f, own } });
    } else found.push({ at: parts, page: { title: name.replace(PAGE, ''), kind: /\.txt$/i.test(name) ? 'plain' : 'rich', source: f, own: [] } });
  }

  // Folders around the notebooks, such as the whole notes folder: the pages are three deep or more, all of them.
  const tops = new Map<string, number>();
  for (const { at } of found) if (at.length) tops.set(at[0], Math.min(tops.get(at[0]) ?? 99, at.length));
  const peel = (at: string[]): string[] => (at.length && tops.get(at[0])! >= 3 ? at.slice(tops.get(at[0])! - 2) : at);
  // A folder with folders in it is a notebook; one with only pages is a section.
  const peeled = found.map((x) => ({ ...x, at: peel(x.at) })), deep = new Set(peeled.filter((x) => x.at.length > 1).map((x) => x.at[0]));
  const sections = new Map<string, PlanSection>();
  for (const { at, page } of peeled) {
    const [a, ...rest] = at;
    const notebook = a !== undefined && deep.has(a) ? a : null, section = a === undefined ? null : notebook === null ? a : rest.join(' – ') || 'Notes';
    const key = `${notebook ?? ''}/${section ?? ''}`;
    if (!sections.has(key)) sections.set(key, { notebook, section, pages: [] });
    sections.get(key)!.pages.push(page);
  }
  return { sections: [...sections.values()], pages: found.length, left: all.filter((f) => !used.has(f)).map((f) => f.path), byPath };
}

/** Text from any time: UTF-8, UTF-16 with its mark, or the old Windows letters. */
export function decode(bytes: Uint8Array): string {
  const mark = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  try {
    return new TextDecoder(mark, { fatal: true }).decode(bytes).replace(/\r\n?/g, '\n');
  } catch {
    return new TextDecoder('windows-1252').decode(bytes).replace(/\r\n?/g, '\n');
  }
}

/** The place an address on the page `from` names, among the files that came in. */
export function resolve(from: string, href: string): string | null {
  if (/^[a-z][a-z\d+.-]*:|^[/#]|^\/\//i.test(href)) return null;
  const at = from.split('/').slice(0, -1);
  for (const p of href.split(/[?#]/)[0].split('/').map(unescapeUrl)) {
    if (p === '' || p === '.') continue;
    if (p === '..') { if (!at.pop()) return null; } else at.push(p);
  }
  return low(at.join('/'));
}

export interface Address { from: number; to: number; href: string; picture: boolean }
/** Every address in Markdown text, outside code. `![[picture.png]]`, as some apps write it, counts too. */
export function addresses(md: string): Address[] {
  const out: Address[] = [];
  let at = 0, fence = '';
  for (const line of md.split('\n')) {
    const f = /^\s*(?:>\s*|[-*+]\s+|\d+[.)]\s+)*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) { if (f && f[0] === fence[0] && f.length >= fence.length) fence = ''; } else if (f) fence = f;
    else {
      // Code words are blanked out, at the same length.
      const clean = line.replace(/(`+)(?!`)(.+?)(?<!`)\1(?!`)/g, (c) => ' '.repeat(c.length));
      for (const m of clean.matchAll(/(?<!\\)(!?)\[((?:\\.|\[[^\]]*\]|[^\\\]])*)\]\(\s*(<[^<>]*>|[^\s()]*(?:\([^\s()]*\)[^\s()]*)*)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g)) {
        const raw = m[3], start = m.index + m[0].indexOf('](', m[1].length + 1 + m[2].length) + 2 + /^\s*/.exec(m[0].slice(m[0].indexOf('](', m[1].length + 1 + m[2].length) + 2))![0].length;
        if (raw) out.push({ from: at + start, to: at + start + raw.length, href: raw.startsWith('<') ? raw.slice(1, -1) : raw, picture: m[1] === '!' });
      }
      for (const m of clean.matchAll(/!\[\[([^[\]|]+)(?:\|[^[\]]*)?\]\]/g)) out.push({ from: at + m.index, to: at + m.index + m[0].length, href: `[[${m[1].trim()}`, picture: true });
    }
    at += line.length + 1;
  }
  return out.sort((a, b) => a.from - b.from);
}
