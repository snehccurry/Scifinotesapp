import { Editor } from '@tiptap/core';
import { Selection } from '@tiptap/pm/state';
import { makeCodec, splitFront } from '../../format/markdown';
import type { EditorOptions, PageEditor } from '../types';
import { stampText } from '../plain/keys';
import { markdownRules, richExtensions } from './schema';

export interface RichEditor extends PageEditor {
  readonly editor: Editor;
}

/** A page with headings, lists and blocks. On disk it is `page.md`. */
export function richEditor(o: EditorOptions): RichEditor {
  const [first, body] = splitFront(o.text);
  let front = first;
  const dom = document.createElement('div');
  dom.className = 'rich-editor';
  const editor = new Editor({
    element: dom,
    extensions: richExtensions(o.page),
    injectCSS: false, // the policy blocks it; the rules are in styles/editor.css
    editorProps: {
      attributes: { 'aria-label': o.label, role: 'textbox', 'aria-multiline': 'true', spellcheck: 'true' },
      handleKeyDown(view, e) {
        if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'd') {
          view.dispatch(view.state.tr.insertText(stampText()));
          return true;
        }
        return false;
      },
    },
  });
  const codec = makeCodec(editor.schema, markdownRules());
  const read = () => front + codec.serialize(editor.state.doc);
  const load = (text: string, undoable: boolean) => {
    const doc = codec.parse(text);
    const tr = editor.state.tr.replaceWith(0, editor.state.doc.content.size, doc.content);
    editor.view.dispatch(tr.setMeta('addToHistory', undoable).setMeta('loading', !undoable));
  };
  load(body, false);
  editor.on('update', ({ transaction }) => {
    if (!transaction.getMeta('loading')) o.onEdit(read);
  });
  return {
    dom,
    editor,
    text: read,
    setText(text) {
      const [f, b] = splitFront(text);
      front = f;
      load(b, true);
    },
    focus(where) {
      // Not TipTap's own focus command: it waits for the next frame, and keys typed until then would go elsewhere.
      const { state, view } = editor;
      if (where) view.dispatch(state.tr.setSelection(where === 'start' ? Selection.atStart(state.doc) : Selection.atEnd(state.doc)).scrollIntoView());
      view.focus();
    },
    destroy: () => editor.destroy(),
  };
}
