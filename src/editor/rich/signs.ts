// Signs that turn into a style while someone types: `**bold**`, `*italic*`, `~~gone~~`. A sign only counts right
// beside a word, as it does in Markdown. `2 * pi * r` and `2 ** 8` are sums, and stay as they were typed.
// `__` is left alone: `__init__` is a name. In a file it still reads as bold, as Markdown has it.
import { Extension, InputRule, markInputRule, markPasteRule, PasteRule, type AnyExtension, type Command, type CommandProps, type Mark, type Node } from '@tiptap/core';
import type { MarkType } from '@tiptap/pm/model';
import type { Transform } from '@tiptap/pm/transform';
import { alsoIndented, breakIndented, codeToWords, dropIndent } from './indent';
import { pasted } from './paste';

const SIGNS: Record<string, string[]> = { bold: ['\\*\\*'], italic: ['\\*', '_'], strike: ['~~'] };
const BLOCKS = new Set(['heading', 'bulletList', 'orderedList', 'blockquote', 'horizontalRule']);
const pair = (s: string) => { const c = s.at(-1)!; return `(?<=^|[\\s([{"'“‘])${s}(?![\\s${c}])([^${c}\\n]*[^\\s${c}])${s}`; };

export const typedRules = (name: string) => SIGNS[name].map((s) => new RegExp(`${pair(s)}$`));
export const pastedRules = (name: string) => SIGNS[name].map((s) => new RegExp(`${pair(s)}(?![\\p{L}\\p{N}${s.at(-1)}])`, 'gu'));

/** Signs in a paste only count where nobody has read them yet, and never in code. */
const onlyInWords = (rules: PasteRule[]) => rules.map((r) => new PasteRule({
  find: r.find,
  handler: (p) => (pasted.asItIs || p.state.doc.rangeHasMark(p.range.from, p.range.to, p.state.schema.marks.code) ? null : r.handler(p)),
}));

/** What is typed after the closing sign looks as the sign did: the new style ends there, and so does any other one inside it. */
const thenAsBefore = (rules: InputRule[], type: MarkType) => rules.map((r) => new InputRule({
  find: r.find,
  undoable: r.undoable,
  handler(p) {
    const { tr } = p.state, marks = type.removeFromSet(tr.doc.resolve(p.range.to).nodeBefore?.marks ?? []), done = r.handler(p);
    if (tr.steps.length) tr.setStoredMarks(marks);
    return done;
  },
}));

/**
 * Undo right after signs became a style: they come back as they were typed. The editor's own command writes the last
 * sign once more in the style of the word before it, so the last star of `*a **b***` came back bold.
 */
export const SignsBack = Extension.create({
  name: 'signsBack',
  addCommands: () => ({
    undoInputRule: () => ({ state, tr, dispatch }) => {
      const last = state.plugins.find((p) => (p.spec as { isInputRules?: boolean }).isInputRules)?.getState(state) as { transform: Transform } | null;
      if (last && dispatch) for (let i = last.transform.steps.length - 1; i >= 0; i--) tr.step(last.transform.steps[i].invert(last.transform.docs[i]));
      return !!last;
    },
  }),
});

/** The editor's own parts, with these rules in place of theirs. */
export const withSigns = (e: AnyExtension): AnyExtension => {
  if (SIGNS[e.name]) {
    return e.extend({
      addInputRules() { const type = this.type as unknown as MarkType; return thenAsBefore(typedRules(e.name).map((find) => markInputRule({ find, type })), type); },
      addPasteRules() { return onlyInWords(pastedRules(e.name).map((find) => markPasteRule({ find, type: this.type as unknown as MarkType }))); },
    });
  }
  // Code can be a link, or bold, as in Markdown.
  if (e.name === 'code') return (e as Mark).extend({
    excludes: '',
    addInputRules() { return thenAsBefore(this.parent?.() ?? [], this.type); },
    addPasteRules() { return onlyInWords(this.parent?.() ?? []); },
  });
  if (e.name === 'hardBreak') return (e as Node).extend({
    // How it was written in the file: see asWritten in format/inline.ts.
    addAttributes: () => ({ source: { default: null, rendered: false } }),
    addKeyboardShortcuts() {
      const keys = this.parent?.() ?? {};
      return { ...keys, 'Shift-Enter': (p) => breakIndented(this.editor) || (keys['Shift-Enter']?.(p) ?? false) };
    },
  });
  if (!BLOCKS.has(e.name)) return e;
  return e.extend({
    addInputRules() { return alsoIndented(this.parent?.() ?? []); },
    addCommands() {
      return Object.fromEntries(Object.entries(this.parent?.() ?? {}).map(([name, make]) => [name, !/^(toggle|set)/.test(name) ? make : (...a: never[]) => (p: CommandProps) => {
        const quote = e.name === 'blockquote';
        if (p.dispatch && !(quote && p.editor.isActive('blockquote'))) {
          if (e.name.endsWith('List') && !p.editor.isActive('listItem')) codeToWords(p.tr);
          dropIndent(p.tr, quote, e.name === 'heading');
          void p.state.tr; // asking for it brings the selection in `state` up to date
        }
        return (make as (...a: never[]) => Command)(...a)(p);
      }]));
    },
  });
};
