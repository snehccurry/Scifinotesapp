// What was pasted or dropped, sorted out without a screen: pictures, videos and sounds, blocks of another page, or
// nothing for this feature. Everything here comes from other programs, so it is only looked at, never run.
import { isMedia } from '../../core/kinds';
import type { Ref } from '../../storage/types';

export type Source = { file: Blob; name: string } | { page: Ref; name: string };

export interface Clip {
  media: { file: File; name: string }[];
  /** Files that a page cannot show. */
  other: string[];
  rest: File[];
  /** The page these blocks were copied from. */
  page: Ref | null;
  html: string;
  /** Pictures of a web page that stay behind, because nothing is ever loaded from the internet. */
  lost: number;
}

const two = (n: number) => String(n).padStart(2, '0');
/** A name for something that has none: "Picture 2026-12-28 10-41-07". */
export const stamped = (what: string, at = new Date()) => `${what} ${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}-${two(at.getMinutes())}-${two(at.getSeconds())}`;

const inert = (html: string) => new DOMParser().parseFromString(html, 'text/html');

/** Files, without folders. Read at once: the browser empties the list as soon as the event is over. */
function filesIn(dt: DataTransfer): File[] {
  const folders = new Set([...(dt.items ?? [])].filter((i) => i.kind === 'file' && i.webkitGetAsEntry?.()?.isDirectory).map((i) => i.getAsFile()?.name));
  return [...dt.files].filter((f) => !folders.has(f.name));
}

export function sort(dt: DataTransfer, pasted: boolean): Clip {
  const files = filesIn(dt), html = dt.getData('text/html'), text = dt.getData('text/plain').trim();
  const out: Clip = { media: [], other: [], rest: [], page: null, html, lost: 0 };
  const doc = html ? inert(html) : null;
  out.page = doc?.querySelector('[data-scifi-embed][data-scifi-page]')?.getAttribute('data-scifi-page') ?? null;
  if (out.page) return out;
  // Word and Excel put a picture of the words beside the words, and a web page puts one beside its text: the words win.
  const said = (doc?.body.textContent ?? '').trim() || (text && !/^\S+$/.test(text) ? text : '');
  if (files.length && !(pasted && doc && said)) {
    for (const f of files) {
      if (!isMedia(f.name)) { out.other.push(f.name); out.rest.push(f); }
      else out.media.push({ file: f, name: pasted && /^image\.\w+$/i.test(f.name) ? f.name.replace(/^image/i, stamped('Picture')) : f.name });
    }
  }
  if (!out.media.length && doc) out.lost = [...doc.querySelectorAll('img')].filter((i) => /^(https?:|data:)/i.test(i.getAttribute('src') ?? '')).length;
  return out;
}

/** "a.txt", or "a.txt and 3 more". */
export const some = (names: string[]) => `“${names[0]}”${names.length > 1 ? ` and ${names.length - 1} more` : ''}`;
