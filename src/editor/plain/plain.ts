import { defaultKeymap, history, historyKeymap, moveLineDown, moveLineUp, undo } from '@codemirror/commands';
import { indentUnit } from '@codemirror/language';
import { Annotation, EditorState } from '@codemirror/state';
import { drawSelection, EditorView, highlightActiveLine, keymap, placeholder } from '@codemirror/view';
import { difference, tellChange, tellDrop, tellFollow, tellKey, tellPaste } from '../hooks';
import type { EditorOptions, PageEditor } from '../types';
import { backspace, dedentBlock, INDENT, insertStamp, pythonEnter, tab, toggleBullet } from './keys';
import * as marks from './marks';

/** The nonce the content policy allows, so CodeMirror can add its own style sheet and nothing else can. */
const NONCE = 'scifi-editor';
/** The words came from the disk: there is nothing to save. */
const loading = Annotation.define<boolean>();

export interface PlainEditor extends PageEditor { readonly kind: 'plain'; readonly view: EditorView }

/** A plain page: one .txt file, a fixed-width font and Python-style indenting. */
export function plainEditor(o: EditorOptions): PlainEditor {
  const read = () => view.state.doc.toString();
  const follow = (e: MouseEvent) => {
    if (!e.ctrlKey && e.button !== 1) return false;
    const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }), s = pos === null ? null : marks.spotAt(view.state, pos);
    if (!s) return false;
    e.preventDefault();
    tellFollow(self, s.href, new DOMRect(e.clientX, e.clientY, 0, 0), true);
    return true;
  };
  const view = new EditorView({
    state: EditorState.create({
      doc: o.text,
      extensions: [
        EditorView.cspNonce.of(NONCE),
        EditorView.darkTheme.of(true),
        EditorView.editorAttributes.of({ class: 'plain-editor' }),
        history(),
        drawSelection(),
        o.readOnly ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : [highlightActiveLine(), placeholder('Start writing')],
        EditorView.lineWrapping,
        EditorState.tabSize.of(4),
        EditorState.lineSeparator.of('\n'),
        indentUnit.of(INDENT),
        marks.findField,
        marks.linkMarks(o.page),
        EditorView.contentAttributes.of({ 'aria-label': o.label, spellcheck: o.readOnly ? 'false' : 'true' }),
        EditorView.domEventHandlers({
          keydown: (e) => !o.readOnly && tellKey(self, e),
          mousedown: follow,
          paste: (e) => !o.readOnly && tellPaste(self, e),
          drop: (e, v) => !o.readOnly && tellDrop(self, e, v.posAtCoords({ x: e.clientX, y: e.clientY }) ?? v.state.doc.length),
          blur: () => { if (!o.readOnly) tellChange(self, 'left'); return false; },
        }),
        keymap.of([
          { key: 'Enter', run: pythonEnter },
          { key: 'Tab', run: tab, shift: dedentBlock },
          { key: 'Backspace', run: backspace },
          { key: 'Alt-ArrowUp', run: moveLineUp },
          { key: 'Alt-ArrowDown', run: moveLineDown },
          { key: 'Mod-d', run: insertStamp, preventDefault: true },
          { key: 'Mod-.', run: toggleBullet, preventDefault: true },
          ...historyKeymap,
          ...defaultKeymap,
        ]),
        EditorView.updateListener.of((u) => {
          if (o.readOnly) return;
          if (u.docChanged && !u.transactions.some((t) => t.annotation(loading))) o.onEdit(read);
          if (u.docChanged || u.selectionSet) tellChange(self, u.transactions.some((t) => t.isUserEvent('input.type') || t.isUserEvent('delete')) ? 'typed' : 'moved');
        }),
      ],
    }),
  });
  const self: PlainEditor = {
    kind: 'plain',
    page: o.page,
    dom: view.dom,
    view,
    text: read,
    setText(text) {
      const d = difference(read(), text);
      if (d) view.dispatch({ changes: d, annotations: loading.of(true) });
    },
    focus(where) {
      if (where) view.dispatch({ selection: { anchor: where === 'start' ? 0 : view.state.doc.length } });
      view.focus();
    },
    destroy: () => view.destroy(),
    undo: () => void undo(view),
    freshLinks: () => view.dispatch({ effects: marks.redrawLinks }),

    cursor: () => view.state.selection.main.head,
    setCursor: (at) => view.dispatch({ selection: { anchor: Math.max(0, Math.min(at, view.state.doc.length)) } }),
    selection: () => view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to),
    before() {
      const r = view.state.selection.main, line = view.state.doc.lineAt(r.head);
      return r.empty ? line.text.slice(0, r.head - line.from) : null;
    },
    caret() {
      const r = view.coordsAtPos(view.state.selection.main.head);
      return r && new DOMRect(r.left, r.top, 0, r.bottom - r.top);
    },
    insert(text, back = 0) {
      const { from, to } = view.state.selection.main;
      view.dispatch({ changes: { from: from - back, to, insert: text }, selection: { anchor: from - back + text.length }, scrollIntoView: true, userEvent: 'input' });
    },
    insertLink: (to, back) => self.insert(`[[${to.title}]]`, back),
    linkHere: () => marks.spotAt(view.state, view.state.selection.main.head)?.href ?? null,

    find: (q, stay) => marks.find(view, q, stay),
    findGo: (to) => marks.findGo(view, to),
    findNow: () => marks.stateOf(view),
    replace: (by) => marks.replace(view, by),
    replaceAll: (by) => marks.replaceAll(view, by),
  };
  return self;
}
