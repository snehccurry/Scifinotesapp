// Signs that turn into a style while someone types: `**bold**`, `*italic*`, `~~gone~~`. A sign only counts right
// beside a word, as it does in Markdown. `2 * pi * r` and `2 ** 8` are sums, and stay as they were typed.
import { markInputRule, markPasteRule, type AnyExtension } from '@tiptap/core';
import type { MarkType } from '@tiptap/pm/model';
import { alsoIndented } from './indent';

const SIGNS: Record<string, string[]> = { bold: ['\\*\\*', '__'], italic: ['\\*', '_'], strike: ['~~'] };
const BLOCKS = new Set(['heading', 'orderedList', 'blockquote', 'horizontalRule']);
const pair = (s: string) => { const c = s.at(-1)!; return `(?<=^|[\\s([{"'“‘])${s}(?![\\s${c}])([^${c}\\n]*[^\\s${c}])${s}`; };

export const typedRules = (name: string) => SIGNS[name].map((s) => new RegExp(`${pair(s)}$`));
export const pastedRules = (name: string) => SIGNS[name].map((s) => new RegExp(`${pair(s)}(?![\\p{L}\\p{N}${s.at(-1)}])`, 'gu'));

/** The editor's own parts, with these rules in place of theirs. */
export const withSigns = (e: AnyExtension): AnyExtension => {
  if (SIGNS[e.name]) {
    return e.extend({
      addInputRules() { return typedRules(e.name).map((find) => markInputRule({ find, type: this.type as unknown as MarkType })); },
      addPasteRules() { return pastedRules(e.name).map((find) => markPasteRule({ find, type: this.type as unknown as MarkType })); },
    });
  }
  return BLOCKS.has(e.name) ? e.extend({ addInputRules() { return alsoIndented(this.parent?.() ?? []); } }) : e;
};
