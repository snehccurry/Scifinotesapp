// The store double keeps the rules of the real one, and the line under a page's title reads a table as people see it.
import { describe, expect, it } from 'vitest';
import { firstWords } from '../../src/core/peek';
import { readWords } from '../../src/core/words';
import { MemoryStorage } from '../../src/storage/memory';

describe('a bar in a table', () => {
  it('is a bar in the list of pages, in code as well', () => {
    const line = (md: string) => firstWords(md, false);
    expect(line('| `a\\|b` | p\\|q |\n| - | - |\n| 1 | 2 |')).toBe('a|b, p|q · 1, 2');
    expect(line('| $\\|v\\|$ | `x` |\n| - | - |')).toBe('$|v|$, x');
    expect(line('| \\|x\\| | **b** |\n| - | - |')).toBe('|x|, b');
    expect(line('`a\\|b` in a line')).toBe('a\\|b in a line');
  });
  it('is found by the search as it is seen', () => {
    expect(readWords('| `a\\|b` | [`c\\|d`](https://e.f) |', true).text).toBe('a|b  c|d');
  });
});

describe('the store double', () => {
  const place = async () => {
    const s = new MemoryStorage(), sec = await s.createSection(await s.createNotebook('N'), 'S');
    return { s, sec };
  };
  it('gives a .txt that comes back beside its page an id of its own', async () => {
    const { s, sec } = await place(), p = await s.createPage(sec, 'P', 'plain', 'words'), rich = await s.makeRich(p.ref, 'words');
    await s.writeFile(rich.ref, 'A.ink.json', '[1]', false);
    const old = await s.trashRestore((await s.trashList())[0].id), gone = await s.trashFile(rich.ref, 'A.ink.json');
    expect((await s.readPage(old)).id).not.toBe(rich.id);
    expect(await s.goneDrawings((await s.makeRich(old, 'words')).ref)).toEqual([]);
    expect(await s.trashRestore(gone.id)).toBe(rich.ref);
  });
  it('keeps the same drawing only once when a version is brought back twice', async () => {
    const { s, sec } = await place(), p = (await s.createPage(sec, 'P', 'rich')).ref, name = 'A.ink.json';
    for (const t of ['"strokes": [1]', '"strokes": []', '"strokes": [2]']) await s.writeFile(p, name, t, true);
    const full = (await s.fileHistory(p, name))[1].id, first = await s.fileRestore(p, name, full), n = (await s.fileHistory(p, name)).length;
    const again = await s.fileRestore(p, name, full), last = await s.fileRestore(p, name, full);
    expect([first === again, again === last, (await s.fileHistory(p, name)).length]).toEqual([false, true, n + 1]);
  });
  it('keeps what is left when more than a third of a page went, as the real one does', async () => {
    const { s, sec } = await place(), p = (await s.createPage(sec, 'P', 'plain', 'a'.repeat(1000))).ref;
    for (const n of [600, 610, 620]) await s.savePage(p, 'b'.repeat(n), null);
    expect((await s.history(p)).map((v) => v.size)).toEqual([600, 1000]);
  });
});
