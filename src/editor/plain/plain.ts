import { defaultKeymap, history, historyKeymap, moveLineDown, moveLineUp } from '@codemirror/commands';
import { indentUnit } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { drawSelection, EditorView, highlightActiveLine, keymap, placeholder } from '@codemirror/view';
import type { EditorOptions, PageEditor } from '../types';
import { backspace, dedentBlock, INDENT, insertStamp, pythonEnter, tab, toggleBullet } from './keys';

/** The nonce the content policy allows, so CodeMirror can add its own style sheet and nothing else can. */
const NONCE = 'scifi-editor';

/** A plain page: one .txt file, a fixed-width font and Python-style indenting. */
export function plainEditor(o: EditorOptions): PageEditor {
  const read = () => view.state.doc.toString();
  const view = new EditorView({
    state: EditorState.create({
      doc: o.text,
      extensions: [
        EditorView.cspNonce.of(NONCE),
        EditorView.darkTheme.of(true),
        EditorView.editorAttributes.of({ class: 'plain-editor' }),
        history(),
        drawSelection(),
        highlightActiveLine(),
        placeholder('Start writing'),
        EditorView.lineWrapping,
        EditorState.tabSize.of(4),
        EditorState.lineSeparator.of('\n'),
        indentUnit.of(INDENT),
        EditorView.contentAttributes.of({ 'aria-label': o.label, spellcheck: 'true' }),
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
        EditorView.updateListener.of((u) => u.docChanged && o.onEdit(read)),
      ],
    }),
  });
  return {
    dom: view.dom,
    text: read,
    setText: (text) => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } }),
    focus(where) {
      if (where) view.dispatch({ selection: { anchor: where === 'start' ? 0 : view.state.doc.length } });
      view.focus();
    },
    destroy: () => view.destroy(),
  };
}
