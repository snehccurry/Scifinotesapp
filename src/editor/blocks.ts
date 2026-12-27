// The one place pictures, video, sound, 3D drawings and ink plug into a page. A feature calls
// `registerBlock` once; the editor then draws every embed of that type with it.
import type { Embed } from '../format/embed';
import type { PageContext } from './types';

export interface BlockContext {
  page: PageContext;
  /** The embed as it is now. */
  get(): Embed;
  /** Change the embed. One undo step in the page. */
  set(change: Partial<Embed>): void;
  remove(): void;
}

export interface BlockView {
  dom: HTMLElement;
  /** The embed changed, by this block, by undo or by a restore. */
  update?(e: Embed): void;
  selected?(on: boolean): void;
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
      if (/\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i.test(e.src)) {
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
