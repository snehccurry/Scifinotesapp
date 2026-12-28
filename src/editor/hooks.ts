// What editors tell the features that work on the words: menus that open while typing, the bars over a selection,
// links that are clicked. A feature adds itself to `hooks` once, in its `install`.
import type { Slice } from '@tiptap/pm/model';
import type { PageEditor } from './types';

export interface EditorHooks {
  /** A key, before the editor uses it. True when it was dealt with. */
  key?(ed: PageEditor, e: KeyboardEvent): boolean;
  /** The words, the cursor or the focus changed. */
  change?(ed: PageEditor, why: 'typed' | 'moved' | 'left'): void;
  /** Something was pasted. `slice` is what a page would make of it. True when it was dealt with. */
  paste?(ed: PageEditor, e: ClipboardEvent, slice?: Slice): boolean;
  /** Something from outside this page was dropped at a place in it. True when it was dealt with. */
  drop?(ed: PageEditor, e: DragEvent, at: number, slice?: Slice): boolean;
  /** A link or a tag was clicked. `straight` with Ctrl or the middle button: go there without asking. */
  follow?(ed: PageEditor, href: string, at: DOMRect, straight: boolean): void;
}
export const hooks: EditorHooks[] = [];
export const addEditorHooks = (h: EditorHooks) => void hooks.push(h);

export const tellKey = (ed: PageEditor, e: KeyboardEvent) => hooks.some((h) => h.key?.(ed, e) ?? false);
export const tellPaste = (ed: PageEditor, e: ClipboardEvent, slice?: Slice) => hooks.some((h) => h.paste?.(ed, e, slice) ?? false);
export const tellDrop = (ed: PageEditor, e: DragEvent, at: number, slice?: Slice) => hooks.some((h) => h.drop?.(ed, e, at, slice) ?? false);
export const tellChange = (ed: PageEditor, why: 'typed' | 'moved' | 'left') => hooks.forEach((h) => h.change?.(ed, why));
export const tellFollow = (ed: PageEditor, href: string, at: DOMRect, straight: boolean) => hooks.forEach((h) => h.follow?.(ed, href, at, straight));

/** The part of two texts that differs, so a change from outside moves nothing else. */
export function difference(a: string, b: string): { from: number; to: number; insert: string } | null {
  if (a === b) return null;
  const most = Math.min(a.length, b.length);
  let from = 0, end = 0;
  while (from < most && a[from] === b[from]) from++;
  while (end < most - from && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  return { from, to: a.length - end, insert: b.slice(from, b.length - end) };
}
