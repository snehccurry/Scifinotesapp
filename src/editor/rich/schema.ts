import { Extension, Node, type Editor, type Extensions } from '@tiptap/core';
import { NodeSelection, Selection, TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { StarterKit } from '@tiptap/starter-kit';
import type { Embed } from '../../format/embed';
import type { MarkdownRule } from '../../format/markdown';
import { blockFor, views, type BlockContext, type BlockView } from '../blocks';
import type { PageContext } from '../types';
import { Code } from './code';
import { findMarks } from './find';
import { Indent, Tabs } from './indent';
import { isAddress, linkMarks, typedLinks, Wiki } from './links';
import { Item, toggleBullets, toggleTask, toggleTaskList } from './list';
import { Moves } from './moves';
import { SignsBack, withSigns } from './signs';
import { inTable, leaveTable, tableExtensions, tableMarkdown } from './table';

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
  // The page it was copied from comes along, so that its files can be found when it is pasted on another one.
  renderHTML({ node }) { return ['div', { 'data-scifi-embed': JSON.stringify(node.attrs), 'data-scifi-page': this.options.page?.ref() ?? null }]; },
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
        editor,
        pos: at,
        get editable() { return editor.isEditable; },
        select() {
          const pos = at();
          if (pos === undefined || !editor.isEditable) return;
          editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pos)));
          editor.view.focus();
        },
      };
      const type = node.attrs.type as string;
      const spec = blockFor(type);
      const view = spec.create(ctx);
      const dom = document.createElement('div');
      dom.className = 'block';
      dom.dataset.block = type;
      dom.append(view.dom);
      views.set(dom, view);
      // Sliders and fields in a block are dragged too: that must not carry the whole block away.
      let inside = false;
      dom.addEventListener('pointerdown', (e) => { inside = !!(e.target as Element).closest('button, input, textarea, [role=slider], [data-hold]'); }, true);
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
        stopEvent(e) {
          if (e.type === 'dragstart' && inside) { e.preventDefault(); return true; }
          return !e.type.startsWith('drag') && e.type !== 'drop' && e.target !== dom;
        },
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
export const markdownRules = () => [tableMarkdown, ...parts.flatMap((p) => p.markdown ?? [])];

/** The view of the selected block, if a block is what is selected. */
export function selectedBlock(view: EditorView): BlockView | null {
  const s = view.state.selection;
  const dom = s instanceof NodeSelection && s.node.type.name === 'embed' ? view.nodeDOM(s.from) : null;
  return (dom && views.get(dom)) ?? null;
}

/** To the first word of the page. The browser finds no way there when the page begins with a box to tick or with code. */
function toTop({ state, view }: Editor, select = false): boolean {
  const top = Selection.atStart(state.doc);
  if (!(top instanceof TextSelection)) return false;
  view.dispatch(state.tr.setSelection(select ? TextSelection.between(state.selection.$anchor, top.$from) : top).scrollIntoView());
  return true;
}

/** Keys the app gives to something else are taken away from the editor, and marks that follow the words are drawn. */
const Keys = Extension.create<{ page: PageContext | null }>({
  name: 'scifiKeys',
  priority: 200,
  addOptions: () => ({ page: null }),
  addKeyboardShortcuts() {
    return {
      'Mod-Enter': () => (inTable(this.editor) ? leaveTable(this.editor) : this.editor.isActive('codeBlock') ? this.editor.commands.exitCode() : toggleTask(this.editor)),
      // Right after signs became a style, a list or a heading, the first undo brings back what was typed.
      'Mod-z': () => this.editor.commands.undoInputRule(),
      'Mod-Home': () => toTop(this.editor),
      'Mod-Shift-Home': () => toTop(this.editor, true),
      'Mod-Alt-0': () => this.editor.commands.setParagraph(),
      'Mod-Shift-8': () => toggleBullets(this.editor),
      'Mod-Shift-9': () => toggleTaskList(this.editor),
      Tab: () => { const b = selectedBlock(this.editor.view); b?.enter?.(); return !!b?.enter; },
      Space: () => { const b = selectedBlock(this.editor.view); b?.open?.(); return !!b?.open; },
      'Mod-Shift-b': () => true, // the editor's own key for a quote; the app uses it for something else
    };
  },
  addProseMirrorPlugins() {
    return [linkMarks(this.options.page), findMarks()];
  },
});

export function richExtensions(page: PageContext | null): Extensions {
  return [
    Indent, // first, so that lists, tables and code are asked before it
    StarterKit.extend({ addExtensions() { return (this.parent?.() ?? []).map((e) => (e.name === 'link' ? typedLinks(e) : withSigns(e))); } }).configure({
      underline: false, // Markdown has no underline
      listItem: false, // ours have a box to tick
      codeBlock: false, // ours have colours and the keys of a plain page
      heading: { levels: [1, 2, 3, 4, 5, 6] },
      link: { openOnClick: false, autolink: false, shouldAutoLink: isAddress, defaultProtocol: 'https', HTMLAttributes: { target: null, rel: null } },
      dropcursor: { color: 'var(--accent)', width: 2 },
    }),
    Item,
    Code,
    ...tableExtensions,
    Wiki.configure({ page }),
    EmbedNode.configure({ page }),
    Keys.configure({ page }),
    SignsBack,
    Moves,
    Tabs,
    raw('rawBlock', false),
    raw('rawInline', true),
    ...parts.flatMap((p) => p.extensions?.(page) ?? []),
  ];
}
