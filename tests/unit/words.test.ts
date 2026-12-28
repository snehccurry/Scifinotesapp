import { firstWords } from '../../src/core/peek';
import { describe, expect, it } from 'vitest';
import shared from '../shared/words.json';
import { findAll, finder } from '../../src/core/find';
import { isPageLink, isWebLink, linkTo, pageAt, placeOf } from '../../src/core/links';
import { readWords, tagsIn } from '../../src/core/words';
import type { NotebookNode, PageMeta } from '../../src/storage/types';

describe('the words of a page', () => {
  it.each(shared.cases)('reads as the app’s search does: %j', (c) => {
    const w = readWords((c.md ?? c.txt)!, c.md !== undefined);
    expect([w.text, w.tags]).toEqual([c.text, c.tags]);
  });
  it('finds links to pages only', () => {
    const w = readWords('[a](../Wave%20equation/page.md#p=18f) ![p](files/p.png) [m](files/x.mp4#t=3) [w](https://a.b) [m](mailto:a@b.c) [[Optics|x]] [b](../Doppler.txt)', true);
    expect(w.links).toEqual([{ id: '18f', path: '../Wave equation/page.md' }, { title: 'Optics' }, { id: null, path: '../Doppler.txt' }]);
  });
  it('gives the place of each tag', () => {
    expect(tagsIn('a #one, (#two/) x#no')).toEqual([{ tag: 'one', from: 2, to: 6 }, { tag: 'two', from: 9, to: 13 }]);
  });
});

describe('links between pages', () => {
  const page = (ref: string, id: string | null = null): PageMeta => ({ ref, id, title: ref.split('/')[2].replace('.txt', ''), kind: ref.endsWith('.txt') ? 'plain' : 'rich', created: 0, modified: 0 });
  const tree: NotebookNode[] = [{ ref: 'P', title: 'P', color: null, sections: [
    { ref: 'P/Waves', title: 'Waves', color: null, pages: [page('P/Waves/Wave equation', 'w1'), page('P/Waves/Doppler (2).txt')] },
    { ref: 'P/Optics', title: 'Optics', color: null, pages: [page('P/Optics/Lenses.txt', 'l1'), page('P/Optics/Wave equation', 'w2')] },
  ] }];
  it.each([
    ['P/Waves/Wave equation', 'P/Waves/Doppler (2).txt', '../Doppler%20%282%29.txt'],
    ['P/Waves/Doppler (2).txt', 'P/Waves/Wave equation', 'Wave%20equation/page.md#p=w1'],
    ['P/Waves/Wave equation', 'P/Optics/Wave equation', '../../Optics/Wave%20equation/page.md#p=w2'],
  ])('from %s to %s and back', (from, to, href) => {
    const meta = tree[0].sections.flatMap((s) => s.pages).find((p) => p.ref === to)!;
    expect(linkTo(from, meta)).toBe(href);
    expect(placeOf(from, href)).toBe(to);
    expect(pageAt(tree, from, href)).toBe(meta);
  });
  it('goes by id, then place, then the only page of that name', () => {
    const at = (href: string) => pageAt(tree, 'P/Optics/Lenses.txt', href)?.ref ?? null;
    expect(at('Gone/page.md#p=w1')).toBe('P/Waves/Wave equation');
    expect(at('../Waves/Wave%20equation/page.md#p=gone')).toBe('P/Waves/Wave equation');
    expect(at('../Elsewhere/Doppler%20%282%29.txt')).toBe('P/Waves/Doppler (2).txt');
    expect(at('[[wave equation]]')).toBe('P/Optics/Wave equation'); // the same section comes first
    expect(at('../../../../Windows/x')).toBeNull();
    expect(at('https://example.org/Lenses')).toBeNull();
  });
  it('stays inside a notebook that came back from a backup beside its original', () => {
    const copy = structuredClone(tree[0]) as typeof tree[0];
    copy.ref = 'P (backup)';
    for (const x of copy.sections) { x.ref = x.ref.replace('P/', 'P (backup)/'); for (const p of x.pages) p.ref = p.ref.replace('P/', 'P (backup)/'); }
    const at = (from: string, href: string) => pageAt([...tree, copy], from, href)?.ref;
    expect(at('P (backup)/Optics/Lenses.txt', '../Waves/Wave%20equation/page.md#p=w1')).toBe('P (backup)/Waves/Wave equation');
    expect(at('P (backup)/Optics/Lenses.txt', '../Old%20place/Wave%20equation/page.md#p=w1')).toBe('P (backup)/Waves/Wave equation');
    expect(at('P/Optics/Lenses.txt', '../Old%20place/Wave%20equation/page.md#p=w1')).toBe('P/Waves/Wave equation');
  });
  it('knows a page from a website from everything else', () => {
    expect(['../a/page.md', 'b.txt', '#p=x', 'https://a.b', 'files/a.png', 'javascript:x', '//a.b/c', 'c:/x', ''].map(isPageLink)).toEqual([true, true, true, false, false, false, false, false, false]);
    expect(['https://a.b', 'HTTP://a', 'mailto:a@b.c', 'file:///c:/x', 'javascript:x', 'ms-settings:x'].map(isWebLink)).toEqual([true, true, true, false, false, false]);
  });
});

describe('finding', () => {
  const all = (text: string, find: string, o = {}) => findAll(text, finder({ text: find, matchCase: false, wholeWords: false, ...o })!).map((s) => text.slice(s.from, s.to));
  it('takes every sign literally', () => {
    expect(all('a.c abc (a.c) A.C', 'a.c')).toEqual(['a.c', 'a.c', 'A.C']);
    for (const s of ['[x]', '\\d+', '$1', '-', '/', '(?=', '{2}']) expect(all(`x ${s} y`, s)).toEqual([s]);
  });
  it('case and whole words', () => {
    expect(all('Wave waves', 'wave', { matchCase: true })).toEqual(['wave']);
    expect(all('Wave waves', 'wave', { wholeWords: true })).toEqual(['Wave']);
    expect(all('Größe GRÖßE größer', 'größe', { wholeWords: true })).toEqual(['Größe', 'GRÖßE']);
  });
});

describe('the line about a page in the list', () => {
  it.each([
    ['| Item | Price |\n| --- | ---: |\n| Rent | 500 |\n|  | a \\| b |\n', 'Item, Price · Rent, 500 · a | b'],
    ['- [ ] Milk\n- [x] **Bread**\n- [ ] Eggs\n', 'Milk · Bread · Eggs'],
    ['---\n\nAfter a line\n\n* * *\n', 'After a line'],
    ['# Title\n\n```python\nx = 2 * pi * r\n| not | a table |\n---\n```\n', 'Title · x = 2 * pi * r · | not | a table | · ---'],
    ['T = 2 \\* pi \\* r and *good*\n', 'T = 2 * pi * r and good'],
    ['— 28 Dec 2026, 10:30 —\n\nWaves:\n\n> quoted\n\n1. one\n', 'Waves · quoted · one'],
    ['![A swing](files/a.png)<!--scifi {"width":60}-->\n\n[Next](../Next/page.md#p=a)\n', 'A swing · Next'],
    ['\u00a0\u00a0\u00a0\u00a0in\n', 'in'],
  ])('%j', (md, words) => expect(firstWords(md, false)).toBe(words));
  it('a plain page is shown as it is', () => expect(firstWords('— 28 Dec 2026, 10:30 —\nF = m * a\n    # note', true)).toBe('F = m * a · # note'));
});
