import { Editor } from '@tiptap/core';
import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, Selection, TextSelection, type Transaction } from '@tiptap/pm/state';
import { isPageLink } from '../../core/links';
import { tagAt } from '../../core/words';
import { makeCodec, splitFront, type MarkdownCodec } from '../../format/markdown';
import { tellChange, tellDrop, tellFollow, tellKey, tellPaste } from '../hooks';
import type { EditorOptions, PageEditor } from '../types';
import { stampText } from '../plain/keys';
import * as finding from './find';
import { isVacant } from './indent';
import { linkAt, linkPlugin, renamed } from './links';
import { looksLikeCode, looksLikeMarkdown, outside, paragraphs, pasted } from './paste';
import { markdownRules, richExtensions } from './schema';

export interface RichEditor extends PageEditor {
  readonly kind: 'rich';
  readonly editor: Editor;
  readonly codec: MarkdownCodec;
  /** Put blocks where the cursor is: in place of an empty line, or after the block the cursor is in. */
  insertBlocks(nodes: PMNode[], back?: number): void;
}
export const isRich = (e: PageEditor | null | undefined): e is RichEditor => e?.kind === 'rich';

/** Where the cursor starts: in the first words, also when a picture is above them. */
function firstWords(doc: PMNode): Selection {
  let at = Selection.atStart(doc);
  if (at instanceof NodeSelection) doc.descendants((n, pos) => { if (at instanceof NodeSelection && n.isTextblock) at = TextSelection.create(doc, pos + 1); return at instanceof NodeSelection; });
  return at;
}

/** Something whole that was clicked, such as a picture or a piece that is kept as it is: what comes now goes below or behind it, never in its place. */
function beside(tr: Transaction): Transaction {
  const s = tr.selection;
  if (!(s instanceof NodeSelection) || !s.node.isAtom) return tr;
  if (!s.node.isInline) tr.insert(s.to, tr.doc.type.schema.nodes.paragraph.create());
  return tr.setSelection(TextSelection.create(tr.doc, s.node.isInline ? s.to : s.to + 1));
}

/** A page with headings, lists and blocks. On disk it is `page.md`. */
export function richEditor(o: EditorOptions): RichEditor {
  const [first, body] = splitFront(o.text);
  let front = first, typing = false;
  const dom = document.createElement('div');
  dom.className = 'rich-editor';
  const editor = new Editor({
    element: dom,
    editable: !o.readOnly,
    extensions: richExtensions(o.page),
    injectCSS: false, // the policy blocks it; the rules are in styles/editor.css
    editorProps: {
      attributes: { 'aria-label': o.label, role: 'textbox', 'aria-multiline': 'true', spellcheck: o.readOnly ? 'false' : 'true' },
      handleKeyDown(view, e) {
        if (o.readOnly) return false;
        if (tellKey(self, e)) return true;
        typing = e.key === 'Backspace' || e.key === 'Delete';
        if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'd') {
          view.dispatch(beside(view.state.tr).insertText(stampText()));
          return true;
        }
        return false;
      },
      handleTextInput(view, _from, _to, text) {
        typing = true;
        const tr = beside(view.state.tr);
        if (!tr.selectionSet) return false;
        view.dispatch(tr.insertText(text).scrollIntoView());
        return true;
      },
      handlePaste(view, e, slice) {
        if (o.readOnly || tellPaste(self, e, slice)) return !o.readOnly;
        const tr = beside(view.state.tr);
        if (!tr.selectionSet) return false;
        view.dispatch(tr.replaceSelection(slice).scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'));
        return true;
      },
      handleDrop: (v, e, slice, moved) => !o.readOnly && !moved && tellDrop(self, e, v.posAtCoords({ left: e.clientX, top: e.clientY })?.pos ?? v.state.doc.content.size, slice),
      handleDOMEvents: {
        // Ctrl+click opens a link and nothing else: the editor would select the whole paragraph, and the next key replace it.
        mousedown(_v, e) { if (e.button === 0 && e.ctrlKey && linkUnder(e)) e.preventDefault(); return e.defaultPrevented; },
        click: (_v, e) => follow(e),
        auxclick: (_v, e) => (e.button === 1 ? follow(e) : false),
        blur: () => { tellChange(self, 'left'); return false; },
        // A page that begins with a box to tick, code or HTML: the browser gives it the keyboard, but no place to type.
        focus: (v) => { if (!o.readOnly && !getSelection()?.rangeCount) v.focus(); return false; },
      },
      transformPastedHTML(html) {
        pasted.asItIs = false;
        return html;
      },
      clipboardParser: outside,
      clipboardTextParser(text, _c, plain) {
        const t = text.replace(/\r\n?/g, '\n'), md = !plain && looksLikeMarkdown(t);
        pasted.asItIs = plain || md || looksLikeCode(t);
        const nodes = md ? codec.parse(t).content : Fragment.from(paragraphs(t, editor.schema));
        const open = (n: PMNode | null) => (n?.type.name === 'paragraph' ? 1 : 0);
        return new Slice(nodes, open(nodes.firstChild), open(nodes.lastChild));
      },
      // Several blocks are copied as Markdown, so lists and tables arrive whole. Words from one line are just words.
      clipboardTextSerializer(slice) {
        const only = slice.content.childCount === 1 ? slice.content.firstChild! : null;
        if (only?.isTextblock || slice.content.firstChild?.isInline) return slice.content.textBetween(0, slice.content.size, '\n', (n) => (n.type.name === 'hardBreak' ? '\n' : (n.type.spec.renderText ? String(n.attrs.source ?? '') : '')));
        try {
          // Other programs, such as one for Python, want an indent of ordinary spaces.
          return codec.serialize(editor.schema.topNodeType.create(null, slice.content)).trimEnd().replace(/^((?:> |[-*] |\d+[.)] | )*)(\u00a0+)/gm, (_m, marks: string, lead: string) => marks + ' '.repeat(lead.length));
        } catch {
          return slice.content.textBetween(0, slice.content.size, '\n\n', '\n');
        }
      },
    },
  });
  const { view } = editor;
  const codec = makeCodec(editor.schema, markdownRules(), {
    href(h) {
      const to = isPageLink(h) && /#p=/.test(h) ? o.page.target(h) : null;
      return to ? o.page.address(to) : h;
    },
  });
  const read = () => front + codec.serialize(editor.state.doc);
  const quiet = (tr: Transaction) => tr.setMeta('loading', true);

  function linkUnder(e: MouseEvent): HTMLElement | null {
    const a = (e.target as HTMLElement).closest<HTMLElement>('a[href], .wiki, .tag-word');
    return a && view.dom.contains(a) ? a : null;
  }
  function follow(e: MouseEvent): boolean {
    const a = linkUnder(e);
    if (!a) return false;
    e.preventDefault();
    const tag = a.classList.contains('tag-word'), straight = e.ctrlKey || e.button === 1;
    if (!straight && !editor.state.selection.empty && !(editor.state.selection instanceof NodeSelection)) return false; // someone is selecting words
    if (tag && !straight) return false;
    tellFollow(self, tag ? a.textContent! : (a.dataset.wiki ?? a.getAttribute('href')!), a.getBoundingClientRect(), straight);
    return true;
  }

  const here = () => editor.state.selection.$from;
  const beforeCursor = () => {
    const $p = here();
    return $p.parent.textBetween(0, $p.parentOffset, null, (n) => (n.type.name === 'hardBreak' ? '\n' : '￼')).split('\n').pop()!;
  };
  /** Put blocks in, and leave the cursor at the end of them. */
  const insertBlocks = (nodes: PMNode[], back = 0) => {
    const tr = editor.state.tr;
    if (back) tr.delete(tr.selection.from - back, tr.selection.from);
    else beside(tr).deleteSelection();
    let $p = tr.selection.$from, at: number, end: number;
    // Out of a table cell: a block does not fit there.
    for (let d = $p.depth; d > 0; d--) if ($p.node(d).type.name === 'table') $p = tr.doc.resolve($p.after(d));
    const content = Fragment.from(nodes);
    if (isVacant($p.parent) && $p.node(-1).canReplace($p.index(-1), $p.indexAfter(-1), content)) {
      [at, end] = [$p.before(), $p.after()];
    } else {
      let d = $p.parent.isTextblock ? $p.depth - 1 : $p.depth;
      while (d > 0 && !$p.node(d).canReplace($p.indexAfter(d), $p.indexAfter(d), content)) d--;
      at = end = $p.depth > d ? $p.after(d + 1) : $p.pos;
    }
    tr.replaceWith(at, end, content);
    const last = at + content.size;
    if (!tr.doc.resolve(last).nodeAfter && nodes.at(-1)?.type.name !== 'paragraph') tr.insert(last, editor.schema.nodes.paragraph.create());
    const inside = nodes.at(-1)!.isTextblock || nodes.at(-1)!.isAtom ? (nodes.at(-1)!.isAtom ? last : last - 1) : at + 1;
    tr.setSelection(Selection.near(tr.doc.resolve(inside), nodes.at(-1)!.isTextblock ? -1 : 1));
    view.dispatch(tr.scrollIntoView());
  };

  const self: RichEditor = {
    kind: 'rich',
    page: o.page,
    dom,
    editor,
    codec,
    text: read,
    setText(text) {
      const [f, b] = splitFront(text), next = codec.parse(b), old = editor.state.doc;
      front = f;
      const from = old.content.findDiffStart(next.content);
      if (from === null) return;
      let { a, b: to } = old.content.findDiffEnd(next.content as never)!;
      const overlap = from - Math.min(a, to);
      if (overlap > 0) { a += overlap; to += overlap; }
      let tr = editor.state.tr.replace(from, a, next.slice(from, to));
      // Halves of a table do not always fit into each other, and words would be left out: then all of it is put in.
      if (!tr.doc.eq(next)) tr = editor.state.tr.replaceWith(0, old.content.size, next.content);
      view.dispatch(quiet(tr));
      self.freshLinks();
    },
    focus(where) {
      // Not TipTap's own focus command: it waits for the next frame, and keys typed until then would go elsewhere.
      const { state } = editor;
      if (where) view.dispatch(state.tr.setSelection(where === 'start' ? firstWords(state.doc) : Selection.atEnd(state.doc)).scrollIntoView());
      view.focus();
    },
    destroy: () => editor.destroy(),
    undo: () => void editor.commands.undo(),
    insertBlocks,
    freshLinks() {
      const tr = quiet(editor.state.tr).setMeta('addToHistory', false).setMeta(linkPlugin, true);
      for (const r of renamed(editor.state.doc, o.page)) tr.replaceWith(r.from, r.to, editor.schema.text(r.text, r.marks));
      view.dispatch(tr);
    },

    cursor: () => editor.state.selection.head,
    setCursor(at) {
      const { doc, tr } = editor.state;
      view.dispatch(quiet(tr).setSelection(TextSelection.near(doc.resolve(Math.max(0, Math.min(at, doc.content.size))))));
    },
    selection() {
      const { from, to } = editor.state.selection;
      return editor.state.doc.textBetween(from, to, '\n', (n) => (n.type.name === 'hardBreak' ? '\n' : ''));
    },
    before() {
      const s = editor.state.selection;
      return s.empty && s instanceof TextSelection && s.$from.parent.type.name !== 'codeBlock' && !editor.isActive('code') ? beforeCursor() : null;
    },
    caret() {
      try {
        const { left, top, bottom } = view.coordsAtPos(editor.state.selection.head);
        return new DOMRect(left, top, 0, bottom - top);
      } catch {
        return null;
      }
    },
    insert(text, back = 0) {
      const doc = codec.parse(text), only = doc.childCount === 1 && doc.firstChild!.type.name === 'paragraph' ? doc.firstChild! : null;
      if (!only) return insertBlocks(doc.content.content as PMNode[], back);
      const tr = beside(editor.state.tr), { from, to } = tr.selection;
      // Spaces at the ends are what someone typed, though Markdown has no use for them.
      const t = editor.state.schema, lead = /^ +/.exec(text)?.[0], tail = /\S( +)$/.exec(text)?.[1];
      const parts = [...(lead ? [t.text(lead)] : []), ...only.content.content, ...(tail ? [t.text(tail)] : [])];
      view.dispatch(tr.replaceWith(from - back, to, parts).scrollIntoView());
    },
    insertLink(to, back = 0) {
      const s = editor.schema, words = back ? '' : self.selection();
      const tr = beside(editor.state.tr), { from, to: end } = tr.selection;
      tr.replaceWith(from - back, end, s.text(words || to.title, [s.marks.link.create({ href: o.page.address(to) })]));
      const at = from - back + (words || to.title).length;
      view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at)).setStoredMarks([]).scrollIntoView());
    },
    linkHere() {
      const s = editor.state.selection, $p = s.$from;
      if (s instanceof NodeSelection && s.node.type.name === 'wiki') return s.node.attrs.source;
      const near = linkAt($p) ?? $p.nodeAfter?.marks.find((m) => m.type.name === 'link');
      if (near) return near.attrs.href;
      const wiki = [$p.nodeBefore, $p.nodeAfter].find((n) => n?.type.name === 'wiki');
      if (wiki) return wiki.attrs.source;
      return tagAt($p.parent.textBetween(0, $p.parent.content.size, null, ' '), $p.parentOffset);
    },

    find: (q, stay) => finding.find(view, q, stay),
    findGo: (to) => finding.findGo(view, to),
    findNow: () => finding.stateOf(view),
    replace: (by) => finding.replace(view, by),
    replaceAll: (by) => finding.replaceAll(view, by),
  };

  view.dispatch(quiet(editor.state.tr.replaceWith(0, editor.state.doc.content.size, codec.parse(body).content)).setMeta('addToHistory', false));
  view.dispatch(quiet(editor.state.tr.setSelection(firstWords(editor.state.doc))).setMeta('addToHistory', false));
  self.freshLinks();
  if (!o.readOnly) {
    editor.on('transaction', ({ transaction: t }) => {
      if (t.docChanged && !t.getMeta('loading')) o.onEdit(read);
      const why = typing && t.docChanged ? 'typed' : 'moved';
      if (t.docChanged) typing = false;
      if (t.docChanged || t.selectionSet) tellChange(self, why);
    });
  }
  return self;
}
