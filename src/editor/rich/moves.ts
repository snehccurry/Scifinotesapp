// Moving blocks, and what Tab does outside lists, tables and code.
import { Extension } from '@tiptap/core';
import { Fragment } from '@tiptap/pm/model';
import { NodeSelection, TextSelection, type Command } from '@tiptap/pm/state';

const HOLDERS = new Set(['doc', 'bulletList', 'orderedList', 'blockquote', 'table']);

/** Alt+Up, Alt+Down: the line, list item, table row or block with the cursor changes places with the one beside it. */
export const moveBlock = (by: 1 | -1): Command => (state, dispatch) => {
  const { selection, doc } = state;
  let { $from, $to } = selection;
  if (selection instanceof NodeSelection) $to = $from = doc.resolve(selection.from);
  const depth = selection instanceof NodeSelection && HOLDERS.has($from.parent.type.name) ? $from.depth : (() => {
    const r = $from.blockRange($to, (n) => HOLDERS.has(n.type.name));
    return r ? r.depth : -1;
  })();
  if (depth < 0) return true;
  const parent = $from.node(depth), first = $from.index(depth), last = selection instanceof NodeSelection && depth === $from.depth ? first : Math.max(first, $to.indexAfter(depth) - 1);
  const other = by < 0 ? first - 1 : last + 1;
  // The heading row of a table stays where it is.
  if (other < (parent.type.name === 'table' ? 1 : 0) || other >= parent.childCount || (parent.type.name === 'table' && first === 0)) return true;
  if (!dispatch) return true;
  let from = $from.start(depth);
  for (let i = 0; i < Math.min(first, other); i++) from += parent.child(i).nodeSize;
  const moving: Fragment[] = [];
  let size = 0;
  for (let i = first; i <= last; i++) { moving.push(Fragment.from(parent.child(i))); size += parent.child(i).nodeSize; }
  const step = parent.child(other), block = moving.reduce((a, b) => a.append(b));
  const tr = state.tr.replaceWith(from, from + size + step.nodeSize, by < 0 ? block.append(Fragment.from(step)) : Fragment.from(step).append(block));
  const shift = by * step.nodeSize;
  tr.setSelection(selection instanceof NodeSelection ? NodeSelection.create(tr.doc, selection.from + shift) : TextSelection.create(tr.doc, selection.anchor + shift, selection.head + shift));
  dispatch(tr.scrollIntoView());
  return true;
};

const STOP = 4;
/** In a paragraph Tab goes to the next stop of four, as in a plain page. It never leaves the page. */
const indent = (by: 1 | -1): Command => (state, dispatch) => {
  const { $from, from, to } = state.selection;
  if (!$from.parent.isTextblock || $from.parent.type.name === 'codeBlock') return true;
  const line = $from.parent.textBetween(0, $from.parentOffset, null, (n) => (n.type.name === 'hardBreak' ? '\n' : 'x'));
  const col = line.length - line.lastIndexOf('\n') - 1;
  if (by > 0) dispatch?.(state.tr.insertText(' '.repeat(STOP - (col % STOP)), from, to).scrollIntoView());
  else {
    const start = from - col, lead = /^ {1,4}/.exec(state.doc.textBetween(start, $from.end(), '\n', '\n'))?.[0].length ?? 0;
    if (lead) dispatch?.(state.tr.delete(start, start + lead));
  }
  return true;
};

export const Moves = Extension.create({
  name: 'moves',
  priority: 10, // after lists, tables and code had their turn
  addKeyboardShortcuts() {
    const with_ = (c: Command) => () => c(this.editor.state, this.editor.view.dispatch);
    return { 'Alt-ArrowUp': with_(moveBlock(-1)), 'Alt-ArrowDown': with_(moveBlock(1)), Tab: with_(indent(1)), 'Shift-Tab': with_(indent(-1)) };
  },
});
