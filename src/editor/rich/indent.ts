// Python-style indenting in a page's paragraphs, as the first app had it: Enter keeps the indent and goes one level
// deeper after a colon, Tab goes to the next stop of four, and Backspace in the leading spaces takes a whole level.
// The indent is ordinary spaces at the start of a line. Lists, tables and code have their own way with these keys.
import { Extension, InputRule, type Editor } from '@tiptap/core';
import type { Node as PMNode, ResolvedPos } from '@tiptap/pm/model';
import { NodeSelection, TextSelection, type Command, type EditorState, type Transaction } from '@tiptap/pm/state';
import { INDENT } from '../plain/keys';

const STOP = INDENT.length;

/** The line a place is in: a paragraph can have several, with line breaks between them. */
function lineAt($p: ResolvedPos) {
  const text = $p.parent.textBetween(0, $p.parent.content.size, null, (n) => (n.type.name === 'hardBreak' ? '\n' : '￼')), at = $p.parentOffset;
  const from = text.lastIndexOf('\n', at - 1) + 1, end = text.indexOf('\n', at), to = end < 0 ? text.length : end;
  return { from: $p.start() + from, before: text.slice(from, at), after: text.slice(at, to) };
}
const spacesIn = (t: string) => /^ */.exec(t)![0].length;
const inParagraph = ($p: ResolvedPos) => $p.parent.type.name === 'paragraph';
/** A paragraph with nothing in it but the indent it was given. */
export const isVacant = (n: PMNode) => n.isTextblock && n.type.name !== 'codeBlock' && !/[^ ]/.test(n.textBetween(0, n.content.size, null, '￼'));

/** Enter, or with `soft` a line break in the same paragraph. */
export const pythonEnter = (soft: boolean): Command => (state, dispatch) => {
  if (!(state.selection instanceof TextSelection) || !inParagraph(state.selection.$from)) return false;
  const { $from } = state.selection, line = lineAt($from), whole = line.before + (state.selection.empty ? line.after : '');
  for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name.startsWith('table')) return false;
  const indent = Math.min(spacesIn(whole), line.before.length), deeper = line.before.trimEnd().endsWith(':'), next = indent + (deeper ? STOP : 0);
  if (!next) return false; // nothing special about it
  if (!dispatch) return true;
  const tr = state.tr.deleteSelection(), marks = state.storedMarks ?? $from.marks();
  let at = tr.selection.from;
  // Spaces on both sides of the cursor would only be left over. A line that is nothing but an indent becomes empty.
  const rest = spacesIn(lineAt(tr.doc.resolve(at)).after), left = /[ \t]*$/.exec(line.before)![0].length;
  if (rest) tr.delete(at, at + rest);
  if (left) { tr.delete(at - left, at); at -= left; }
  if (soft) { tr.insert(at, state.schema.nodes.hardBreak.create()); at += 1; } else { tr.split(at); at += 2; }
  tr.insert(at, state.schema.text(' '.repeat(next)));
  dispatch(tr.setSelection(TextSelection.create(tr.doc, at + next)).setStoredMarks(marks).scrollIntoView());
  return true;
};

/** Shift+Enter, asked by the line break itself: it takes that key before this file is asked. */
export const breakIndented = (e: Editor) => pythonEnter(true)(e.state, e.view.dispatch);

/** Where each line of a paragraph starts. */
function startsOf(n: PMNode, pos: number): number[] {
  const starts = [pos + 1];
  n.forEach((c, at) => { if (c.type.name === 'hardBreak') starts.push(pos + 1 + at + 1); });
  return starts;
}

/** The start of every line that is selected. Of several, only the ordinary ones with something in them: tables, lists and headings have no indent. */
function linesOf(state: EditorState): { lines: number[]; one: boolean } {
  const { from, to, $from, $to } = state.selection, all: { at: number; ordinary: boolean }[] = [], alone = $from.parent.isTextblock && $from.sameParent($to);
  state.doc.nodesBetween(from, to, (n, pos) => {
    if (!alone && /^(table|bulletList|orderedList|codeBlock)$/.test(n.type.name)) { all.push({ at: pos, ordinary: false }); return false; }
    if (!n.isTextblock || n.type.name === 'codeBlock') return !n.isTextblock;
    const starts = startsOf(n, pos);
    starts.forEach((s, i) => { const end = starts[i + 1] ? starts[i + 1] - 1 : pos + n.nodeSize - 1; if (end >= from && s <= to && (s < to || s === from)) all.push({ at: s, ordinary: n.type.name === 'paragraph' && end > s }); });
    return false;
  });
  const one = all.length < 2;
  return { lines: all.filter((l) => l.ordinary || (one && alone)).map((l) => l.at), one };
}

/** Tab and Shift+Tab. They never leave the page, and never take the place of several selected lines. */
export const indentBy = (by: 1 | -1): Command => (state, dispatch) => {
  const { selection } = state, { $from, $to, from, to } = selection, within = selection instanceof TextSelection && $from.sameParent($to);
  if (selection instanceof NodeSelection || (within && $from.parent.type.name === 'codeBlock')) return true;
  const { lines, one } = linesOf(state);
  if (by > 0 && one && within) { dispatch?.(state.tr.insertText(' '.repeat(STOP - (lineAt($from).before.length % STOP)), from, to).scrollIntoView()); return true; }
  const tr = state.tr;
  for (const at of lines.reverse()) {
    if (by > 0) { tr.insert(at, state.schema.text(INDENT)); continue; }
    const $p = state.doc.resolve(at), lead = Math.min(STOP, spacesIn(state.doc.textBetween(at, $p.end(), '\n', '\n')));
    if (lead) tr.delete(at, at + lead);
  }
  if (tr.docChanged) dispatch?.(tr.scrollIntoView());
  return true;
};

const levelBack: Command = (state, dispatch) => {
  const { selection } = state;
  if (!(selection instanceof TextSelection) || !selection.empty || !inParagraph(selection.$from)) return false;
  const { before } = lineAt(selection.$from);
  if (!/^ +$/.test(before)) return false;
  dispatch?.(state.tr.delete(selection.from - (before.length % STOP || STOP), selection.from).scrollIntoView());
  return true;
};

/** Take the indent away from an empty line, before something that is not text goes there. */
export function clearIndent(state: EditorState, dispatch: (tr: EditorState['tr']) => void) {
  const { $from } = state.selection;
  if (isVacant($from.parent) && $from.parent.content.size) dispatch(state.tr.delete($from.start(), $from.end()));
}

/**
 * A list, a heading and a quote start at their own edge, so the indent that lines were given goes when they become one.
 * Lines under each other keep their shape: those of one paragraph, and with `together` all that are selected.
 */
export function dropIndent(tr: Transaction, together: boolean, inLists: boolean) {
  const { from, to } = tr.selection, blocks: { at: number; lead: number }[][] = [];
  tr.doc.nodesBetween(from, to, (n, pos) => {
    if (n.type.name === 'table' || (!inLists && /^(bullet|ordered)List$/.test(n.type.name))) return false;
    if (n.type.name !== 'paragraph') return !n.isTextblock;
    const text = n.textBetween(0, n.content.size, null, (x) => (x.type.name === 'hardBreak' ? '\n' : '￼')).split('\n');
    blocks.push(startsOf(n, pos).map((at, i) => ({ at, lead: /[^ ]/.test(text[i]) || text.length < 2 ? spacesIn(text[i]) : Infinity })));
    return false;
  });
  for (const lines of (together ? [blocks.flat()] : blocks).reverse()) {
    const off = Math.min(...lines.map((l) => l.lead));
    if (off && off < Infinity) for (const l of lines.reverse()) if (l.lead < Infinity) tr.delete(l.at, l.at + off);
  }
}

/** Code that becomes a list: its lines stay lines. In words they are breaks, or the file would read as something else. */
export function codeToWords(tr: Transaction) {
  const { from, to } = tr.selection, { paragraph } = tr.doc.type.schema.nodes;
  tr.doc.nodesBetween(from, to, (n, pos) => { if (n.type.name === 'codeBlock') tr.setBlockType(pos + 1, pos + 1 + n.content.size, paragraph); });
}

/** `# `, `1. `, `> ` and the others also count on a line that was given an indent. */
export const alsoIndented = (rules: InputRule[]): InputRule[] => rules.map((r) => (r.find instanceof RegExp && r.find.source.startsWith('^') && !r.find.source.startsWith('^\\s*')
  ? new InputRule({ find: new RegExp(`^ *(?:${r.find.source.slice(1).replace(/\$$/, '')})$`, r.find.flags), handler: r.handler }) : r));

export const Indent = Extension.create({
  name: 'indent',
  addKeyboardShortcuts() {
    const with_ = (c: Command) => () => c(this.editor.state, this.editor.view.dispatch);
    return { Enter: with_(pythonEnter(false)), Backspace: with_(levelBack) };
  },
});
/** After lists, tables and code had their turn. */
export const Tabs = Extension.create({
  name: 'tabs',
  priority: 10,
  addKeyboardShortcuts() {
    const with_ = (c: Command) => () => c(this.editor.state, this.editor.view.dispatch);
    return { Tab: with_(indentBy(1)), 'Shift-Tab': with_(indentBy(-1)) };
  },
});
