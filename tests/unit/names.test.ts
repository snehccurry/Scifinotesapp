import { expect, it } from 'vitest';
import { cleanName, follow } from '../../src/core/names';

// The same cases as `cleans_like_the_first_app` in src-tauri/store/src/names.rs.
it('cleans names like the store does', () => {
  const cases: [string, string][] = [
    ['  Lecture 4: waves?  ', 'Lecture 4 waves'], ['What is 5/7 at 10:30?', 'What is 5-7 at 10-30'], ['...', 'Untitled'], ['.hidden.', 'hidden'], ['con', 'con_'],
    ['COM1.txt', 'COM1.txt_'], ['काम की सूची', 'काम की सूची'], ['photo\u202egpj.exe', 'photogpj.exe'],
  ];
  for (const [typed, name] of cases) expect(cleanName(typed)).toBe(name);
  expect(cleanName('x'.repeat(200))).toHaveLength(80);
});

it('follows a moved folder but not one with a similar name', () => {
  expect(follow('A/B/C.txt', 'A/B', 'A/D')).toBe('A/D/C.txt');
  expect(follow('A/Bee/C.txt', 'A/B', 'A/D')).toBe('A/Bee/C.txt');
});
