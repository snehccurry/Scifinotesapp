// The one place pictures, video, sound, 3D drawings and ink plug into a page. A feature calls
// `registerBlock` once; the editor then draws every embed of that type with it.
import type { Editor } from '@tiptap/core';
import { kindOf } from '../core/kinds';
import type { Embed } from '../format/embed';
import type { PageContext } from './types';

export interface BlockContext {
  page: PageContext;
  /** The embed as it is now. */
  get(): Embed;
  /** Change the embed. One undo step in the page. */
  set(change: Partial<Embed>): void;
  remove(): void;
  /** The page it is on, for blocks that add words or pictures beside themselves. */
  readonly editor: Editor;
  /** Where it is in the page. */
  pos(): number | undefined;
  /** False in history and other places where a page is only looked at. */
  readonly editable: boolean;
  /** Make it the selected block, as a click on it should. The page does not see clicks inside a block. */
  select(): void;
}

export interface BlockView {
  dom: HTMLElement;
  /** The embed changed, by this block, by undo or by a restore. */
  update?(e: Embed): void;
  selected?(on: boolean): void;
  /** Tab on the selected block: take the keyboard to its own buttons. */
  enter?(): void;
  /** Space on the selected block: play it, or show it large. */
  open?(): void;
  /** Stop videos, free 3D contexts and listeners. */
  destroy?(): void;
}

export interface BlockSpec {
  /** The `type` in the Markdown comment. */
  type: string;
  /** Short name for menus and screen readers, such as "3D drawing". */
  name: string;
  create(ctx: BlockContext): BlockView;
}

/** The view behind each block on the screen, by its element in the page. */
export const views = new WeakMap<Node, BlockView>();

const specs = new Map<string, BlockSpec>();
export function registerBlock(s: BlockSpec) {
  if (specs.has(s.type)) throw new Error(`Two blocks are called ${s.type}`);
  specs.set(s.type, s);
}
export const blockFor = (type: string): BlockSpec => specs.get(type) ?? fallback(type);

/** Until a feature is installed its blocks show their picture or file name, and are kept exactly as they were. */
const fallback = (type: string): BlockSpec => ({
  type,
  name: 'File',
  create(ctx) {
    const dom = document.createElement('figure');
    dom.className = 'block-fallback';
    const draw = (e: Embed) => {
      const parts: HTMLElement[] = [];
      if (kindOf(e.src) === 'image') {
        const img = document.createElement('img');
        img.src = ctx.page.fileUrl(e.src);
        img.alt = e.alt;
        parts.push(img);
      }
      const cap = document.createElement('figcaption');
      cap.textContent = e.alt || e.src;
      parts.push(cap);
      dom.replaceChildren(...parts);
    };
    draw(ctx.get());
    return { dom, update: draw };
  },
});
