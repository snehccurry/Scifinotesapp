// The first app's keys, move for move (notesapp.py: continue_bullet, tab, shift_block, backspace, toggle_bullet).
import { EditorSelection, type StateCommand } from '@codemirror/state';

export const INDENT = '    ';

/** Enter keeps the indent, goes one level deeper after a colon, and carries lists on. */
export const pythonEnter: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  dispatch(state.update(state.changeByRange((range) => {
    const line = state.doc.lineAt(range.from), tail = state.doc.lineAt(range.to);
    const before = line.text.slice(0, range.from - line.from), rest = tail.text.slice(range.to - tail.from);
    const whole = before + rest;
    let indent = /^[ \t]*/.exec(whole)![0];
    if (before.length < indent.length) indent = before;
    const deeper = before.trimEnd().endsWith(':');
    let marker = '';
    const m = /^([ \t]*)(• |- |\d+\. )/.exec(whole);
    if (m && before.length >= m[0].length) {
      if (/^\s*(•|-|\d+\.)\s*$/.test(whole)) { // an empty list line ends the list
        return { changes: { from: line.from, to: tail.to }, range: EditorSelection.cursor(line.from) };
      }
      const n = /^(\d+)\. /.exec(m[2]);
      marker = n ? (deeper ? '1. ' : `${Number(n[1]) + 1}. `) : m[2];
    }
    const kept = before.trim() ? before.replace(/[ \t]+$/, '') : before;
    const next = '\n' + indent + (deeper ? INDENT : '') + marker;
    return {
      changes: { from: line.from, to: tail.to, insert: kept + next + rest.replace(/^[ \t]+/, '') },
      range: EditorSelection.cursor(line.from + kept.length + next.length),
    };
  }), { scrollIntoView: true, userEvent: 'input' }));
  return true;
};

const shift = (by: 1 | -1): StateCommand => ({ state, dispatch }) => {
  const seen = new Set<number>(), changes: { from: number; to?: number; insert?: string }[] = [];
  for (const r of state.selection.ranges) {
    for (let pos = r.from; pos <= r.to; ) {
      const line = state.doc.lineAt(pos);
      const touched = r.empty || line.from < r.to || line.from === r.from;
      if (touched && !seen.has(line.number)) {
        seen.add(line.number);
        if (by > 0) changes.push({ from: line.from, insert: INDENT });
        else {
          const lead = /^(\t| {1,4})/.exec(line.text)?.[0] ?? '';
          if (lead) changes.push({ from: line.from, to: line.from + lead.length });
        }
      }
      pos = line.to + 1;
    }
  }
  if (changes.length) dispatch(state.update({ changes, userEvent: by > 0 ? 'input.indent' : 'delete.dedent' }));
  return true;
};
export const indentBlock = shift(1);
export const dedentBlock = shift(-1);

/** Tab goes to the next stop of four, or indents every selected line. */
export const tab: StateCommand = (view) => {
  const { state, dispatch } = view;
  const r = state.selection.main;
  if (state.doc.lineAt(r.from).number !== state.doc.lineAt(r.to).number) return indentBlock(view);
  dispatch(state.update(state.changeByRange((x) => {
    const gap = ' '.repeat(INDENT.length - ((x.from - state.doc.lineAt(x.from).from) % INDENT.length));
    return { changes: { from: x.from, to: x.to, insert: gap }, range: EditorSelection.cursor(x.from + gap.length) };
  }), { userEvent: 'input' }));
  return true;
};

/** In the leading spaces, Backspace removes a whole level. Anywhere else it is an ordinary Backspace. */
export const backspace: StateCommand = ({ state, dispatch }) => {
  const r = state.selection.main;
  if (!r.empty || state.selection.ranges.length > 1) return false;
  const line = state.doc.lineAt(r.from), before = line.text.slice(0, r.from - line.from);
  if (!/^ +$/.test(before)) return false;
  dispatch(state.update({ changes: { from: r.from - (before.length % INDENT.length || INDENT.length), to: r.from }, userEvent: 'delete.dedent' }));
  return true;
};

export const toggleBullet: StateCommand = ({ state, dispatch }) => {
  const line = state.doc.lineAt(state.selection.main.head);
  const has = line.text.startsWith('• ');
  dispatch(state.update({ changes: has ? { from: line.from, to: line.from + 2 } : { from: line.from, insert: '• ' }, userEvent: 'input' }));
  return true;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n: number) => String(n).padStart(2, '0');
export const stampText = (d = new Date()) => `— ${two(d.getDate())} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${two(d.getHours())}:${two(d.getMinutes())} —`;
export const insertStamp: StateCommand = ({ state, dispatch }) => {
  dispatch(state.update(state.replaceSelection(stampText() + '\n'), { scrollIntoView: true, userEvent: 'input' }));
  return true;
};
