// Code in a page: colours, a language, Copy, and the same Python-style keys as a plain page.
import { moveLineDown, moveLineUp } from '@codemirror/commands';
import { indentUnit } from '@codemirror/language';
import { EditorState as CodeState, type StateCommand } from '@codemirror/state';
import type { Editor } from '@tiptap/core';
import { CodeBlock } from '@tiptap/extension-code-block';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { showMenu } from '../../app/Menu';
import { backspace, dedentBlock, INDENT, pythonEnter, tab } from '../plain/keys';
import { alsoIndented } from './indent';
import { languageOf, LANGUAGES, loadLanguage, paint } from './languages';

/** Run a command of the plain editor on the code the cursor is in, as one step of the page. */
function run(editor: Editor, command: StateCommand): boolean {
  const { state, view } = editor, { $from, $to } = state.selection;
  if ($from.parent.type.name !== 'codeBlock' || !$from.sameParent($to)) return false;
  const start = $from.start(), code = CodeState.create({
    doc: $from.parent.textContent,
    selection: { anchor: state.selection.anchor - start, head: state.selection.head - start },
    extensions: [indentUnit.of(INDENT), CodeState.tabSize.of(4), CodeState.lineSeparator.of('\n')],
  });
  return command({
    state: code,
    dispatch(t) {
      const tr = state.tr, edits: [number, number, string][] = [];
      t.changes.iterChanges((from, to, _a, _b, text) => edits.push([from, to, text.toString()]));
      for (const [from, to, text] of edits.reverse()) {
        if (text) tr.replaceWith(start + from, start + to, state.schema.text(text));
        else tr.delete(start + from, start + to);
      }
      const { anchor, head } = t.newSelection.main;
      view.dispatch(tr.setSelection(TextSelection.create(tr.doc, start + anchor, start + head)).scrollIntoView());
    },
  });
}

const key = new PluginKey<{ set: DecorationSet; done: WeakMap<PMNode, string> }>('code-colours');

/** Colours for every block whose code or language is new since last time. */
function colour(doc: PMNode, set: DecorationSet, done: WeakMap<PMNode, string>, again: () => void) {
  doc.descendants((n, pos) => {
    if (n.type.name !== 'codeBlock') return !n.isTextblock;
    const lang = languageOf(n.attrs.language), usable = lang !== null && loadLanguage(lang, again);
    const how = usable ? lang.name : '';
    if (done.get(n) === how) return false;
    done.set(n, how);
    set = set.remove(set.find(pos + 1, pos + n.nodeSize - 1));
    if (usable) set = set.add(doc, paint(lang, n.textContent).map((p) => Decoration.inline(pos + 1 + p.from, pos + 1 + p.to, { class: p.class })));
    return false;
  });
  return set;
}

function colours() {
  let view: EditorView | null = null;
  const again = () => { if (view && !view.isDestroyed) view.dispatch(view.state.tr.setMeta(key, true).setMeta('addToHistory', false)); };
  return new Plugin({
    key,
    state: {
      init: (_c, s) => { const done = new WeakMap<PMNode, string>(); return { done, set: colour(s.doc, DecorationSet.empty, done, again) }; },
      apply(tr: Transaction, now) {
        if (!tr.docChanged && !tr.getMeta(key)) return now;
        return { done: now.done, set: colour(tr.doc, now.set.map(tr.mapping, tr.doc), now.done, again) };
      },
    },
    props: { decorations: (s) => key.getState(s)?.set },
    view(v) { view = v; return { destroy() { view = null; } }; },
  });
}

/**
 * Code can become words in many ways: Backspace at its start, a style, a paste behind words, a key over a selection that
 * begins above it. Its lines stay lines then, on the page as in the file.
 */
const lines = () => new Plugin({
  appendTransaction(trs, old, { doc, schema, tr }) {
    if (!trs.some((t) => t.docChanged)) return null;
    const from = old.doc.content.findDiffStart(doc.content), to = old.doc.content.findDiffEnd(doc.content)?.b;
    if (from === null || to === undefined) return null;
    doc.nodesBetween(Math.min(from, to), Math.max(from, to), (n, pos, parent) => {
      if (n.isText && !parent!.type.spec.code) for (const m of n.text!.matchAll(/\n/g)) tr.replaceWith(pos + m.index, pos + m.index + 1, schema.nodes.hardBreak.create(null, null, n.marks));
      return !n.type.spec.code;
    });
    return tr.docChanged ? tr : null;
  },
});

export const Code = CodeBlock.extend({
  addInputRules() { return alsoIndented(this.parent?.() ?? []); },
  addKeyboardShortcuts() {
    const from = this.parent?.() ?? {}, inCode = () => this.editor.isActive('codeBlock'), either = (k: string, c: StateCommand) => () => run(this.editor, c) || (from[k]?.({ editor: this.editor }) ?? false);
    return {
      ...from,
      Enter: () => (inCode() && from.Enter?.({ editor: this.editor })) || run(this.editor, pythonEnter),
      Tab: either('Tab', tab),
      'Shift-Tab': either('Shift-Tab', dedentBlock),
      Backspace: () => run(this.editor, backspace) || (from.Backspace?.({ editor: this.editor }) ?? false),
      'Alt-ArrowUp': () => run(this.editor, moveLineUp),
      'Alt-ArrowDown': () => run(this.editor, moveLineDown),
      'Mod-a': () => {
        // First all of the code, then all of the page.
        const { state, view } = this.editor, { $from, $to } = state.selection;
        if (!inCode() || !$from.sameParent($to) || ($from.pos === $from.start() && $to.pos === $to.end())) return false;
        view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, $from.start(), $from.end())));
        return true;
      },
    };
  },
  addProseMirrorPlugins() {
    return [...(this.parent?.() ?? []), colours(), lines()];
  },
  addNodeView() {
    return ({ node, editor, getPos }) => {
      let now = node;
      const dom = document.createElement('div'), bar = document.createElement('div'), pre = document.createElement('pre'), contentDOM = document.createElement('code');
      dom.className = 'code';
      bar.className = 'code-bar';
      bar.contentEditable = 'false';
      const button = (label: string, run: () => void) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        b.addEventListener('mousedown', (e) => e.preventDefault());
        b.addEventListener('click', run);
        return b;
      };
      const set = (language: string | null) => {
        const pos = getPos();
        if (pos !== undefined) editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...now.attrs, language }));
        editor.view.focus();
      };
      const lang = button('', () => showMenu(lang, 'Language of this code', [
        { label: 'No colours', checked: !languageOf(now.attrs.language), run: () => set(null) },
        'line',
        ...LANGUAGES.map((l) => ({ label: l.label, checked: languageOf(now.attrs.language) === l, run: () => set(l.name) })),
      ]));
      lang.setAttribute('aria-haspopup', 'menu');
      lang.disabled = !editor.isEditable;
      const copy = button('Copy', () => {
        void navigator.clipboard.writeText(now.textContent).then(() => 'Copied', () => 'Not copied').then((t) => { copy.textContent = t; setTimeout(() => { copy.textContent = 'Copy'; }, 1400); });
      });
      copy.setAttribute('aria-label', 'Copy this code');
      const show = () => {
        const name = languageOf(now.attrs.language)?.label ?? (now.attrs.language ? String(now.attrs.language).split(/\s/)[0] : 'Text');
        if (lang.textContent !== name) lang.textContent = name;
        lang.setAttribute('aria-label', `Language: ${name}`);
      };
      show();
      contentDOM.spellcheck = false;
      bar.append(lang, copy);
      pre.append(contentDOM);
      dom.append(bar, pre);
      return {
        dom,
        contentDOM,
        update(next: PMNode) {
          if (next.type !== now.type) return false;
          now = next;
          show();
          return true;
        },
        stopEvent: (e: Event) => bar.contains(e.target as Node),
        ignoreMutation: (m) => m.type !== 'selection' && !contentDOM.contains(m.target),
      };
    };
  },
});
