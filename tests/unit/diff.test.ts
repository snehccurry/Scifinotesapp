import { describe, expect, it } from 'vitest';
import { around, lineDiff } from '../../src/core/diff';
import { fillIn } from '../../src/features/templates/built-in';

const show = (a: string, b: string) => lineDiff(a, b).map((l) => `${{ same: ' ', gone: '-', new: '+' }[l.kind]}${l.text}`);

describe('what changed', () => {
  it('shows the fewest lines', () => {
    expect(show('a\nb\nc', 'a\nx\nc')).toEqual([' a', '-b', '+x', ' c']);
    expect(show('a\nb\nc\nd', 'b\nd\ne')).toEqual(['-a', ' b', '-c', ' d', '+e']);
    expect(show('same', 'same')).toEqual([' same']);
    expect(show('', 'a')).toEqual(['-', '+a']);
  });
  it('both texts can be read from the answer, whatever they are', () => {
    let n = 7;
    const r = (m: number) => (n = (n * 1103515245 + 12345) % 2147483648) % m;
    for (let i = 0; i < 300; i++) {
      const a = Array.from({ length: r(12) }, () => 'abcd'[r(4)]).join('\n'), b = Array.from({ length: r(12) }, () => 'abcd'[r(4)]).join('\n');
      const d = lineDiff(a, b);
      expect(d.filter((l) => l.kind !== 'new').map((l) => l.text).join('\n')).toBe(a);
      expect(d.filter((l) => l.kind !== 'gone').map((l) => l.text).join('\n')).toBe(b);
    }
  });
  it('is quick on long texts with little in common, and leaves out what did not change', () => {
    const a = Array.from({ length: 6000 }, (_, i) => `a${i}`).join('\n'), b = Array.from({ length: 6000 }, (_, i) => `b${i}`).join('\n');
    expect(lineDiff(a, b)).toHaveLength(12000);
    expect(around(lineDiff('1\n2\n3\n4\n5\n6\n7', '1\n2\n3\n4\nx\n6\n7'), 1).map((l) => l && l.text)).toEqual([null, '4', '5', 'x', '6', null]);
    expect(around(lineDiff('a', 'a'))).toEqual([null]);
  });
});

it('a template gets the day it is used', () => {
  expect(fillIn('{{date}} {{ Day }} {{time}} {{other}}', new Date(2026, 11, 28, 9, 5))).toBe('28 December 2026 Monday 09:05 {{other}}');
});
