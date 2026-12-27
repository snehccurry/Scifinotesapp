import { Node, type Extensions } from '@tiptap/core';
import { StarterKit } from '@tiptap/starter-kit';
import type { Embed } from '../../format/embed';
import type { MarkdownRule } from '../../format/markdown';
import { blockFor, type BlockContext } from '../blocks';
import type { PageContext } from '../types';

/** A picture, video, sound, 3D drawing or ink. What it looks like is up to the block registered for its type. */
export const EmbedNode = Node.create<{ page: PageContext | null }>({
  name: 'embed',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  addOptions: () => ({ page: null }),
  addAttributes: () => ({
    type: { default: 'image', rendered: false },
    src: { default: '', rendered: false },
    alt: { default: '', rendered: false },
    data: { default: {}, rendered: false },
  }),
  // Copy and paste inside the app only. The words of other apps' HTML never become an embed.
  parseHTML: () => [{
    tag: 'div[data-scifi-embed]',
    getAttrs: (el) => {
      try {
        const e = JSON.parse(el.getAttribute('data-scifi-embed') ?? '') as Embed;
        const ok = typeof e.src === 'string' && !/[/\\:]/.test(e.src) && typeof e.type === 'string';
        return ok ? { type: e.type, src: e.src, alt: String(e.alt ?? ''), data: e.data && typeof e.data === 'object' ? e.data : {} } : false;
      } catch {
        return false;
      }
    },
  }],
  renderHTML: ({ node }) => ['div', { 'data-scifi-embed': JSON.stringify(node.attrs) }],
  addNodeView() {
    const page = this.options.page!;
    return ({ node, editor, getPos }) => {
      let now = node;
      const at = () => (typeof getPos === 'function' ? getPos() : undefined);
      const ctx: BlockContext = {
        page,
        get: () => now.attrs as Embed,
        set(change) {
          const pos = at();
          if (pos === undefined) return;
          editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...now.attrs, ...change }));
        },
        remove() {
          const pos = at();
          if (pos !== undefined) editor.view.dispatch(editor.state.tr.delete(pos, pos + now.nodeSize));
        },
      };
      const type = node.attrs.type as string;
      const spec = blockFor(type);
      const view = spec.create(ctx);
      const dom = document.createElement('div');
      dom.className = 'block';
      dom.dataset.block = type;
      dom.append(view.dom);
      return {
        dom,
        update(next) {
          if (next.type !== now.type || next.attrs.type !== type) return false;
          now = next;
          view.update?.(next.attrs as Embed);
          return true;
        },
        selectNode() { dom.classList.add('is-selected'); view.selected?.(true); },
        deselectNode() { dom.classList.remove('is-selected'); view.selected?.(false); },
        // A block handles its own keys and pointer; the page only hears about drags of the whole block.
        stopEvent: (e) => !e.type.startsWith('drag') && e.target !== dom,
        ignoreMutation: () => true,
        destroy: () => view.destroy?.(),
      };
    };
  },
});

const raw = (name: string, inline: boolean) => Node.create({
  name,
  group: inline ? 'inline' : 'block',
  inline,
  atom: true,
  selectable: true,
  addAttributes: () => ({ source: { default: '', rendered: false } }),
  renderHTML: ({ node }) => [inline ? 'span' : 'pre', { class: 'raw', title: 'Kept exactly as written' }, node.attrs.source],
  renderText: ({ node }) => node.attrs.source,
});

/** Parts a feature adds to pages: editor extensions with the Markdown that goes with them. */
export interface RichPart { extensions?: (page: PageContext | null) => Extensions; markdown?: MarkdownRule }
const parts: RichPart[] = [];
export const registerRichPart = (p: RichPart) => void parts.push(p);
export const markdownRules = () => parts.flatMap((p) => p.markdown ?? []);

export function richExtensions(page: PageContext | null): Extensions {
  return [
    StarterKit.configure({
      underline: false, // Markdown has no underline
      heading: { levels: [1, 2, 3, 4, 5, 6] },
      link: { openOnClick: false, autolink: true, defaultProtocol: 'https', HTMLAttributes: { target: null, rel: null } },
      dropcursor: { color: 'var(--accent)', width: 2 },
    }),
    EmbedNode.configure({ page }),
    raw('rawBlock', false),
    raw('rawInline', true),
    ...parts.flatMap((p) => p.extensions?.(page) ?? []),
  ];
}
