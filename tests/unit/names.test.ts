import { expect, it } from 'vitest';
import { cleanName, follow, splitExt } from '../../src/core/names';

// The same cases as `cleans_like_the_first_app` in src-tauri/store/src/names.rs.
it('cleans names like the store does', () => {
  const cases: [string, string][] = [
    ['  Lecture 4: waves?  ', 'Lecture 4 waves'], ['What is 5/7 at 10:30?', 'What is 5-7 at 10-30'], ['...', 'Untitled'], ['.hidden.', 'hidden'], ['con', 'con_'],
    ['COM1.txt', 'COM1_.txt'], ['काम की सूची', 'काम की सूची'], ['photo\u202egpj.exe', 'photogpj.exe'],
  ];
  for (const [typed, name] of cases) expect(cleanName(typed)).toBe(name);
  expect(cleanName('x'.repeat(200))).toHaveLength(80);
});

// The same cases as `a_drawing_has_an_ending_of_two_words` in names.rs.
it('knows that the ending of a drawing has two words', () => {
  const cases: [string, [string, string]][] = [
    ['Rocket.scene.json', ['Rocket', '.scene.json']], ['A.b.Scene.PNG', ['A.b', '.Scene.PNG']], ['Arrow.ink.svg', ['Arrow', '.ink.svg']], ['scene.json', ['scene', '.json']],
    ['.scene.json', ['.scene', '.json']], ['तस्वीर.png', ['तस्वीर', '.png']], ['none', ['none', '']],
  ];
  for (const [name, parts] of cases) expect(splitExt(name)).toEqual(parts);
});

it('follows a moved folder but not one with a similar name', () => {
  expect(follow('A/B/C.txt', 'A/B', 'A/D')).toBe('A/D/C.txt');
  expect(follow('A/Bee/C.txt', 'A/B', 'A/D')).toBe('A/Bee/C.txt');
});
