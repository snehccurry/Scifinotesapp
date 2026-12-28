// Signs that turn into a style while someone types: `**bold**`, `*italic*`, `~~gone~~`. A sign only counts right
// beside a word, as it does in Markdown. `2 * pi * r` and `2 ** 8` are sums, and stay as they were typed.
// `__` is left alone: `__init__` is a name. In a file it still reads as bold, as Markdown has it.
import { markInputRule, markPasteRule, PasteRule, type AnyExtension, type Command, type CommandProps, type Mark, type Node } from '@tiptap/core';
import type { MarkType } from '@tiptap/pm/model';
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

/** The editor's own parts, with these rules in place of theirs. */
export const withSigns = (e: AnyExtension): AnyExtension => {
  if (SIGNS[e.name]) {
    return e.extend({
      addInputRules() { return typedRules(e.name).map((find) => markInputRule({ find, type: this.type as unknown as MarkType })); },
      addPasteRules() { return onlyInWords(pastedRules(e.name).map((find) => markPasteRule({ find, type: this.type as unknown as MarkType }))); },
    });
  }
  // Code can be a link, or bold, as in Markdown.
  if (e.name === 'code') return (e as Mark).extend({ excludes: '', addPasteRules() { return onlyInWords(this.parent?.() ?? []); } });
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
