// Links between pages: `[Wave equation](../Wave%20equation/page.md#p=<id>)`. The path makes them work in other
// apps, the id makes them survive a rename or a move. See docs/DESIGN.md, "Markdown".
import type { NotebookNode, PageMeta, Ref } from '../storage/types';
import { kindOf } from './kinds';
import { depthOf, isPlainName, parentOf } from './names';
import { unescapeUrl } from './words';

const escapePart = (s: string) => encodeURIComponent(s).replace(/[()'*!]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** Folder a page's relative addresses start from. A page folder is one itself, a single file sits in its section. */
const base = (page: Ref) => (isPlainName(page) ? parentOf(page) : page).split('/');

/** The address of `to` as written on the page `from`. */
export function linkTo(from: Ref, to: Pick<PageMeta, 'ref' | 'kind' | 'id'>): string {
  const a = base(from), b = to.ref.split('/');
  let same = 0;
  while (same < a.length && same < b.length - 1 && a[same] === b[same]) same++;
  const path = [...a.slice(same).map(() => '..'), ...b.slice(same).map(escapePart), ...(to.kind === 'rich' ? ['page.md'] : [])].join('/');
  return path + (to.id ? `#p=${to.id}` : '');
}

/** Does this address lead to another page, as far as its form goes? Websites, mail and the page's files do not. */
export const isPageLink = (href: string) => !/^[^/?#]*:|^\/\/|^files\/|^#(?!p=)/.test(href) && href !== '';
/** A moment in one of the page's own videos or sounds: `files/lecture.mp4#t=42.5`. */
export function momentIn(href: string): { file: string; at: number | null } | null {
  const m = /^files\/([^/?#]+)(?:#t=(\d+(?:\.\d+)?))?$/.exec(href), file = m ? unescapeUrl(m[1]) : '';
  return m && !/[/\\:]/.test(file) && ['video', 'audio'].includes(kindOf(file) ?? '') ? { file, at: m[2] === undefined ? null : Number(m[2]) } : null;
}
export const momentLink = (file: string, at: number) => `files/${escapePart(file)}#t=${Math.round(at * 10) / 10}`;
export const isWebLink = (href: string) => /^(https?:\/\/|mailto:)\S/i.test(href);
export const idIn = (href: string) => /#p=([\w-]+)$/.exec(href)?.[1] ?? null;

/** The place a relative address names, whether or not a page is there. */
export function placeOf(from: Ref, href: string): Ref | null {
  const at = base(from);
  for (const p of href.split('#')[0].split('/').map(unescapeUrl)) {
    if (p === '' || p === '.') continue;
    if (p === '..') { if (!at.pop()) return null; } else at.push(p);
  }
  if (at.length === 4 && at[3].toLowerCase() === 'page.md') at.pop();
  return at.length === 3 ? at.join('/') : null;
}

export function pagesOf(tree: NotebookNode[]): PageMeta[] {
  return tree.flatMap((n) => n.sections.flatMap((s) => s.pages));
}

/** The page with this title: the one in the same section first, then the only one there is. */
export function byTitle(tree: NotebookNode[], from: Ref, title: string): PageMeta | null {
  const t = title.trim().toLowerCase();
  const all = pagesOf(tree).filter((p) => p.title.toLowerCase() === t);
  const here = parentOf(depthOf(from) === 3 ? from : `${from}/x`);
  return all.find((p) => parentOf(p.ref) === here) ?? (all.length === 1 ? all[0] : null);
}

/** Follow a link: by its id, else by its place, else to the only page with that title. */
export function pageAt(tree: NotebookNode[], from: Ref, href: string): PageMeta | null {
  const wiki = /^\[\[([^|\]]+)/.exec(href);
  if (wiki) return byTitle(tree, from, wiki[1]);
  if (!isPageLink(href)) return null;
  const all = pagesOf(tree), id = idIn(href);
  const known = id ? all.filter((p) => p.id === id) : [];
  if (known.length === 1) return known[0];
  const place = placeOf(from, href)?.toLowerCase();
  // A notebook brought back from a backup stands beside the one it was made of, with the same ids: links stay inside it.
  if (known.length) return known.find((p) => p.ref.toLowerCase() === place) ?? known.find((p) => p.ref.split('/')[0] === from.split('/')[0]) ?? known[0];
  const there = place && all.find((p) => p.ref.toLowerCase() === place);
  if (there) return there;
  const parts = href.split('#')[0].split('/').map(unescapeUrl).filter((p) => p.toLowerCase() !== 'page.md');
  return byTitle(tree, from, (parts.at(-1) ?? '').replace(/\.(txt|md)$/i, ''));
}
