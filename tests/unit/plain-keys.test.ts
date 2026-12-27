import { EditorSelection, EditorState, type StateCommand } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { backspace, dedentBlock, pythonEnter, tab, toggleBullet } from '../../src/editor/plain/keys';

/** `|` is the cursor, `[` and `]` are the ends of a selection. */
function press(cmd: StateCommand, text: string): string {
  const sel = text.includes('[') ? EditorSelection.single(text.indexOf('['), text.indexOf(']') - 1) : EditorSelection.single(text.indexOf('|'));
  let state = EditorState.create({ doc: text.replace(/[|[\]]/g, ''), selection: sel });
  const ran = cmd({ state, dispatch: (tr) => { state = tr.state; } });
  const s = state.doc.toString(), at = state.selection.main.head;
  return ran ? s.slice(0, at) + '|' + s.slice(at) : 'default';
}

describe('Enter, as in the first app', () => {
  it.each([
    ['keeps the indent', '    a|', '    a\n    |'],
    ['goes deeper after a colon', 'if x:|', 'if x:\n    |'],
    ['goes deeper from where it is', '    for y in z:|', '    for y in z:\n        |'],
    ['splits a line and drops the spaces around the cut', '    one | two', '    one\n    |two'],
    ['does not grow the indent from inside it', '  |  a', '  \n  |a'],
    ['carries a bullet on', '• a|', '• a\n• |'],
    ['counts on', '  2. b|', '  2. b\n  3. |'],
    ['starts a new count one level deeper', '1. b:|', '1. b:\n    1. |'],
    ['ends the list on an empty bullet', 'a\n    • |', 'a\n|'],
    ['ends the list on an empty number', '4. |', '|'],
    ['replaces the selection', 'a[b\nc]d', 'a\n|d'],
  ])('%s', (_n, before, after) => expect(press(pythonEnter, before)).toBe(after));
});

it('Tab goes to the next stop, or indents every selected line', () => {
  expect(press(tab, 'ab|')).toBe('ab  |');
  expect(press(tab, '[a\nb]')).toBe('    a\n    b|');
});
it('Shift+Tab takes one level away', () => {
  expect(press(dedentBlock, '      a|')).toBe('  a|');
  expect(press(dedentBlock, '\ta|')).toBe('a|');
});
it('Backspace in the indent removes a level', () => {
  expect(press(backspace, '        |a')).toBe('    |a');
  expect(press(backspace, '      |a')).toBe('    |a');
  expect(press(backspace, 'a |')).toBe('default');
});
it('turns a bullet on and off', () => {
  expect(press(toggleBullet, 'a|')).toBe('• a|');
  expect(press(toggleBullet, '• a|')).toBe('a|');
});
