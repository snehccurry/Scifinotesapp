// What every Storage must do. Run on MemoryStorage by vitest and on the real app by Playwright,
// so the test double cannot drift away from the real folder.
import type { Storage } from './types';
import { StoreError } from './types';

const same = (a: unknown, b: unknown, what: string) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
};
const fails = async (p: Promise<unknown>, code: string, what: string) => {
  const e = await p.then(() => null, (x) => x);
  if (!(e instanceof StoreError) || e.code !== code) throw new Error(`${what}: expected ${code}, got ${e?.code ?? e ?? 'success'}`);
  return e;
};

export interface ContractCase { name: string; run(s: Storage): Promise<void> }

const place = async (s: Storage) => {
  const nb = await s.createNotebook('Physics');
  return { nb, waves: await s.createSection(nb, 'Waves'), optics: await s.createSection(nb, 'Optics') };
};

export const contract: ContractCase[] = [
  { name: 'pages are listed in order, with exact titles', async run(s) {
    const { nb, waves } = await place(s);
    const a = await s.createPage(waves, 'What is 5/7?', 'rich', 'hello');
    const b = await s.createPage(waves, 'Notes', 'plain', 'SHM:\n    F = -kx');
    const c = await s.createPage(waves, 'Notes', 'plain');
    same([a.title, b.title, c.title], ['What is 5/7?', 'Notes', 'Notes (2)'], 'titles');
    same([a.ref.endsWith('/What is 5-7'), b.ref.endsWith('/Notes.txt')], [true, true], 'names on disk');
    const node = (await s.tree()).find((n) => n.ref === nb)!;
    same(node.sections.map((x) => x.title), ['Waves', 'Optics'], 'sections');
    same(node.sections[0].pages.map((p) => p.ref), [a.ref, b.ref, c.ref], 'pages');
    same(await s.peek([b.ref, `${waves}/None`]), { [b.ref]: 'SHM:\n    F = -kx' }, 'first words');
  } },
  { name: 'saving needs the version it started from', async run(s) {
    const { waves } = await place(s);
    const p = await s.createPage(waves, 'P', 'rich', 'one');
    const d = await s.readPage(p.ref);
    same([d.text, d.format], ['one', 'md'], 'read');
    const a = await s.savePage(p.ref, 'two', d.rev);
    same((await s.savePage(p.ref, 'two', a.rev)).changed, false, 'same words');
    const e = await fails(s.savePage(p.ref, 'three', d.rev), 'conflict', 'stale save');
    same([e.text, e.rev], ['two', a.rev], 'what is on disk');
    same((await s.readPage(p.ref)).text, 'two', 'nothing overwritten');
    await s.savePage(p.ref, 'three', a.rev, true);
    const h = await s.history(p.ref);
    same((await s.historyRead(p.ref, h[0].id)).text, 'two', 'newest version');
  } },
  { name: 'a page keeps its files when renamed, moved and copied', async run(s) {
    const { waves, optics } = await place(s);
    const p = await s.createPage(waves, 'P', 'rich');
    const f = await s.addFile(p.ref, new Blob([new Uint8Array([1, 2, 3])]), 'C:\\x\\Wave.PNG');
    same([f.name, f.size, f.kind], ['Wave.png', 3, 'image'], 'file');
    same((await s.writeFile(p.ref, 'Wave.png', 'x', false)).name, 'Wave (2).png', 'free name');
    same((await s.writeFile(p.ref, 'Wave.png', 'xy', true)).size, 2, 'replaced');
    const m = await s.move((await s.rename(p.ref, 'Q')).to, optics, 0);
    same(m.to.endsWith('Optics/Q'), true, 'moved');
    same((await s.files(m.to)).map((x) => x.name), ['Wave (2).png', 'Wave.png'], 'files after a move');
    const c = await s.copyPage(m.to, waves);
    same((await s.files(c.ref)).length, 2, 'files after a copy');
    same(c.id === p.id, false, 'a copy has its own id');
    same(await s.ensureId(m.to), p.id, 'the id stays');
  } },
  { name: 'cancelled and refused files leave nothing behind', async run(s) {
    const { waves } = await place(s);
    const p = await s.createPage(waves, 'P', 'rich');
    const stop = new AbortController();
    await fails(s.addFile(p.ref, new Blob([new Uint8Array(9_000_000)]), 'big.mp4', { signal: stop.signal, onProgress: () => stop.abort() }), 'cancelled', 'cancel');
    await fails(s.addFile(p.ref, new Blob(['x']), 'run.exe'), 'badRef', 'program');
    const t = await s.createPage(waves, 'T', 'plain');
    await fails(s.addFile(t.ref, new Blob(['x']), 'a.png'), 'plainPage', 'plain page');
    same(await s.files(p.ref), [], 'files');
  } },
  { name: 'a file comes along to another page, a recording grows, and one file goes to the trash', async run(s) {
    const { waves, optics } = await place(s);
    const a = (await s.createPage(waves, 'A', 'rich')).ref, b = (await s.createPage(optics, 'B', 'rich')).ref;
    await s.writeFile(a, 'Voice.webm', 'one', false);
    same((await s.appendFile(a, 'Voice.webm', new TextEncoder().encode(' two'), 3)).size, 7, 'grown');
    await fails(s.appendFile(a, 'Voice.webm', new Uint8Array(1), 3), 'io', 'a late piece');
    same((await s.fillFile(a, 'Voice.webm', new Uint8Array(2), 4)).size, 7, 'filled in');
    await fails(s.fillFile(a, 'Voice.webm', new Uint8Array(2), 6), 'badRef', 'past the end');
    await s.writeFile(b, 'Voice.webm', 'x', false);
    let seen = 0;
    const f = await s.copyFile(a, 'Voice.webm', b, { onProgress: (done, all) => { seen = done / all; } });
    same([f.name, f.size, f.kind, seen], ['Voice (2).webm', 7, 'video', 1], 'copy');
    await fails(s.copyFile(a, 'none.png', b), 'notFound', 'no such file');
    const stop = new AbortController();
    stop.abort();
    await fails(s.copyFile(a, 'Voice.webm', b, { signal: stop.signal }), 'cancelled', 'cancelled');
    same((await s.files(b)).map((x) => x.name), ['Voice (2).webm', 'Voice.webm'], 'files');
    const item = await s.trashFile(b, 'Voice (2).webm');
    same([item.kind, item.title, item.from], ['file', 'Voice (2).webm', `${b}/files/Voice (2).webm`], 'item');
    same((await s.files(b)).length, 1, 'one left');
    same([await s.trashRestore(item.id), (await s.files(b)).length], [b, 2], 'back');
    await fails(s.trashFile(b, 'none.png'), 'notFound', 'nothing to delete');
  } },
  { name: 'a file is replaced under the very name it has, and drawings keep what they were', async run(s) {
    const { waves } = await place(s);
    const p = (await s.createPage(waves, 'P', 'rich')).ref;
    const long = 'Ink on How the first steam engines changed the way people worked and travelled in towns';
    const one = (await s.writeFile(p, `${long} - page 1.ink.json`, 'one', false)).name, two = (await s.writeFile(p, `${long} - page 2.ink.json`, 'two', false)).name;
    same(one === two, false, 'two names');
    same((await s.writeFile(p, two, 'x'.repeat(900), true)).name, two, 'the same file');
    same((await s.files(p)).map((f) => f.size).sort(), [3, 900], 'the other one is as it was');
    await s.writeFile(p, two, '[]', true);
    const past = await s.fileHistory(p, two);
    same(past.map((v) => v.size), [900, 3], 'what it was before it was emptied');
    same(await s.fileHistoryRead(p, two, past[0].id), 'x'.repeat(900), 'read again');
    same(await s.fileHistory(p, one), [], 'never changed');
    const was = await s.fileRestore(p, two, past[0].id);
    same((await s.files(p)).map((f) => f.size).sort(), [3, 900], 'brought back');
    same(await s.fileHistoryRead(p, two, was!), '[]', 'and what was there is a version now');
    // The second time what is on the page is the newest version already, and it is not kept twice.
    const first = await s.fileRestore(p, two, past[0].id), kept = (await s.fileHistory(p, two)).map((v) => v.id);
    same([first, await s.fileRestore(p, two, past[0].id)], [kept[0], kept[0]], 'the version that is there');
    same((await s.fileHistory(p, two)).map((v) => v.id), kept, 'no second one');
    // One small thing in a drawing, and then nothing, a moment later.
    const small = (things: string) => `{ "v": 1, "light": ${'x'.repeat(300)}, "things": [${things}] }`, name = (await s.writeFile(p, 'Box.scene.json', small('1, 2, 3'), false)).name;
    for (const things of ['1, 2, 3, 4', '1, 2, 3', '1, 2', '']) await s.writeFile(p, name, small(things), true);
    same((await s.fileHistory(p, name)).map((v) => v.size), [small('1, 2').length, small('1, 2, 3').length], 'the first one, and the last one with something in it');
    await fails(s.writeFile(p, '../page.md', 'x', true), 'badRef', 'outside');
  } },
  { name: 'what was wiped is kept, however new and however small, and so is the sign that it was', async run(s) {
    const { waves } = await place(s);
    const p = (await s.createPage(waves, 'P', 'rich', 'a')).ref;
    for (const text of ['Buy milk', '', 'Call home']) await s.savePage(p, text, null);
    const past = await s.history(p);
    same(past.map((v) => v.size), [0, 8, 1], 'the empty page after the full one');
    same((await s.historyRead(p, past[1].id)).text, 'Buy milk', 'the words');
    await s.savePage(p, 'Call home now', null);
    same((await s.history(p)).length, 3, 'typing on makes no version');
  } },
  { name: 'the earlier versions of a drawing go to the trash and come back with it', async run(s) {
    const { waves } = await place(s);
    const p = (await s.createPage(waves, 'P', 'rich')).ref, ink = (n: number) => `{ "v": 1, "strokes": [${Array(n).fill('"a line"').join(', ')}] }`, name = 'Ink drawing.ink.json';
    const at = async (page: string, file: string) => (await s.fileHistory(page, file)).map((v) => v.size);
    for (const n of [1, 9, 0, 4]) await s.writeFile(p, name, ink(n), n !== 1);
    const past = [ink(0).length, ink(9).length, ink(1).length];
    same(await at(p, name), past, 'versions');
    same(await s.goneDrawings(p), [], 'nothing is gone');
    const gone = await s.trashFile(p, name);
    same([await s.goneDrawings(p), await at(p, name)], [[{ name, trash: gone.id }], past], 'they can still be looked at');
    same((await s.trashList()).filter((i) => i.from.startsWith(`${p}/`)).length, 1, 'one thing in the trash');
    // Another drawing that gets the same name has nothing to do with them.
    same((await s.writeFile(p, name, ink(2), false)).name, name, 'the name is free');
    same([await s.goneDrawings(p), await at(p, name)], [[], []], 'a new drawing has no earlier versions');
    await s.trashRestore(gone.id);
    const back = 'Ink drawing (2).ink.json';
    same([(await s.files(p)).map((f) => f.name), await at(p, back), await at(p, name)], [[back, name], past, []], 'back under a free name, with its own versions');
    // One of them is brought back while the drawing is in the trash.
    const again = await s.trashFile(p, back), full = (await s.fileHistory(p, back))[1];
    same(await s.fileRestore(p, back, full.id), null, 'nothing was there');
    same([(await s.files(p)).find((f) => f.name === back)!.size, await at(p, back)], [ink(9).length, past], 'the drawing and its versions');
    same((await s.trashList()).some((i) => i.id === again.id), true, 'what was deleted is still in the trash');
    same([await s.trashRestore(again.id), await at(p, 'Ink drawing (3).ink.json')], [p, []], 'and comes back beside it');
  } },
  { name: 'what was deleted finds its place after a rename', async run(s) {
    const { nb, waves } = await place(s);
    const p = (await s.createPage(waves, 'Seaside', 'rich')).ref, q = (await s.createPage(waves, 'Cliffs', 'rich')).ref;
    await s.writeFile(p, 'sea.png', 'x', false);
    const file = await s.trashFile(p, 'sea.png'), page = await s.trash(q);
    await s.rename(p, 'Better name');
    await s.createPage(waves, 'Seaside', 'rich');
    const now = (await s.rename(nb, 'Sea')).to;
    same(await s.trashRestore(file.id), `${now}/Waves/Better name`, 'the same page, not the one with its old name');
    same(await s.trashRestore(page.id), `${now}/Waves/Cliffs`, 'the same notebook');
    same((await s.readPage(`${now}/Waves/Cliffs`)).title, 'Cliffs', 'and it can be opened there');
    same((await s.tree()).filter((n) => n.ref === nb || n.ref === now).length, 1, 'no second notebook');
    // The trash says where a file goes: to the page under its present name, also when that comes back under another one.
    const better = `${now}/Waves/Better name`, from = async (id: string) => (await s.trashList()).find((i) => i.id === id)!.from;
    const mine = await s.trashFile(better, 'sea.png');
    await s.createPage(`${now}/Waves`, 'Lighthouse', 'rich');
    const other = await s.trash((await s.rename(better, 'Beach')).to);
    same(await from(mine.id), `${now}/Waves/Beach/files/sea.png`, 'after a rename');
    await s.rename(`${now}/Waves/Lighthouse`, 'Beach');
    const back = await s.trashRestore(other.id);
    same([back, await from(mine.id)], [`${now}/Waves/Beach (2)`, `${now}/Waves/Beach (2)/files/sea.png`], 'after a free name');
    same(await s.trashRestore(mine.id), back, 'its page');
    await s.rename(back, 'Better name');
    const again = await s.trashFile(`${now}/Waves/Better name`, 'sea.png');
    await s.trash(`${now}/Waves/Better name`);
    const e = await fails(s.trashRestore(again.id), 'notFound', 'its page is in the trash');
    same(/in the trash too/.test(e.message), true, 'and that is said');
  } },
  { name: 'the trash gives things back and replaces nothing', async run(s) {
    const { nb, waves } = await place(s);
    const p = await s.createPage(waves, 'P', 'plain', 'first');
    const item = await s.trash(p.ref);
    same([item.kind, item.title, item.from], ['page', 'P', p.ref], 'item');
    const look = await s.trashLook(item.id);
    same([look.text, look.format, look.files, look.size], ['first', 'txt', 0, 5], 'a look inside');
    await fails(s.readPage(p.ref), 'notFound', 'gone');
    await s.createPage(waves, 'P', 'plain', 'second');
    const back = await s.trashRestore(item.id);
    same(back.endsWith('/P (2).txt'), true, 'free name');
    same((await s.readPage(back)).text, 'first', 'words');
    const whole = await s.trash(nb);
    same((await s.tree()).some((n) => n.ref === nb), false, 'notebook gone');
    const inside = await s.trashLook(whole.id);
    same([inside.text, inside.pageCount, inside.pages.includes('Waves / P')], [null, 2, true], 'a look inside the notebook');
    same(await s.trashRestore(whole.id), nb, 'notebook back');
    same((await s.readPage(back)).text, 'first', 'pages back');
    const last = await s.trash(back);
    await s.trashDelete(last.id);
    await fails(s.trashRestore(last.id), 'notFound', 'deleted for good');
    await fails(s.trashLook(last.id), 'notFound', 'nothing to look at');
  } },
  { name: 'a plain page can grow a folder and keep its .txt', async run(s) {
    const { waves } = await place(s);
    const p = await s.createPage(waves, 'P', 'plain', 'a\nb');
    const r = await s.makeRich(p.ref, 'a\\\nb');
    same([r.kind, r.id, r.title], ['rich', p.id, 'P'], 'page');
    const h = await s.history(r.ref);
    same(await s.historyRead(r.ref, h[0].id), { text: 'a\nb', format: 'txt' }, 'first version');
    const txt = (await s.trashList()).find((i) => i.from === p.ref)!;
    same(!!txt, true, '.txt is in the trash');
    // Put back it is a page of its own, and has nothing to do with the drawings of the other one.
    await s.writeFile(r.ref, 'A.ink.json', '[1]', false);
    const old = await s.trashRestore(txt.id), ink = await s.trashFile(r.ref, 'A.ink.json');
    same((await s.ensureId(old)) === r.id, false, 'its own id');
    same((await s.goneDrawings((await s.makeRich(old, 'a')).ref)).length, 0, 'no drawings of the other page');
    same(await s.trashRestore(ink.id), r.ref, 'the drawing goes to its page');
  } },
  { name: 'order and colours', async run(s) {
    const { nb, waves } = await place(s);
    const refs = [];
    for (const t of ['A', 'B', 'C']) refs.push((await s.createPage(waves, t, 'rich')).ref);
    await s.move(refs[2], waves, 0);
    await s.setColor(waves, 'violet');
    const sec = async () => (await s.tree()).find((n) => n.ref === nb)!.sections[0];
    same((await sec()).pages.map((p) => p.title), ['C', 'A', 'B'], 'moved up');
    await s.setOrder(waves, ['B', 'C', 'A']);
    same((await sec()).pages.map((p) => p.title), ['B', 'C', 'A'], 'set order');
    same((await sec()).color, 'violet', 'colour');
  } },
  { name: 'search finds words, titles and tags, and jumps to the right place', async run(s) {
    const { nb, waves, optics } = await place(s);
    const a = await s.createPage(waves, 'Wave equation', 'rich', '## Speed\n\nA **wave** moves at speed `v`. #Exam\n\n![Tank](files/w.png)<!--scifi {"width":60}-->\n');
    const b = await s.createPage(optics, 'Lenses', 'plain', 'light is a wave\n    f = 5 #exam/1\nwave wave\n#include <x>');
    const find = async (text: string, o = {}) => (await s.search({ text, inside: nb, ...o })).hits;
    const hits = await find('wave');
    same(hits.map((h) => [h.ref, h.count]), [[a.ref, 1], [b.ref, 3]], 'titles first');
    same(hits[0].title, [['Wave', true], [' equation', false]], 'title');
    same(hits[1].lines[1], { parts: [['wave', true], [' ', false], ['wave', true]], word: 'wave', n: 1 }, 'second line');
    same((await find('light "is a"')).map((h) => h.ref), [b.ref], 'every word, and words in quotes');
    same([(await find('scifi')).length, (await find('WAVE', { matchCase: true })).length, (await find('wav', { wholeWords: true })).length], [0, 0, 0], 'not these');
    same((await find('#exam')).length, 2, 'a tag and what is under it');
    same((await find('wave', { inside: optics })).map((h) => h.ref), [b.ref], 'in one section');
    await s.savePage(b.ref, 'now about glass', null);
    same((await find('glass')).length, 1, 'a save is found at once');
    same((await s.tags()).filter((t) => /exam/i.test(t.tag)), [{ tag: 'Exam', count: 1 }], 'tags');
  } },
  { name: 'links are known from the other side', async run(s) {
    const { waves, optics } = await place(s);
    const a = await s.createPage(waves, 'Wave law', 'rich');
    await s.createPage(waves, 'By id', 'rich', `[x](../Old/page.md#p=${await s.ensureId(a.ref)})`);
    await s.createPage(optics, 'By place', 'rich', '[x](../../Waves/Wave%20law/page.md)');
    await s.createPage(optics, 'By title', 'plain', 'see [[wave law]]');
    await s.createPage(optics, 'Website', 'rich', '[x](https://example.org/Wave%20law)');
    same((await s.backlinks(a.ref)).map((b) => b.title), ['By id', 'By place', 'By title'], 'links here');
    same((await s.backlinks((await s.rename(a.ref, 'New name')).to)).map((b) => b.title), ['By id'], 'after a rename');
  } },
  { name: 'words of a page that vanished can be put back', async run(s) {
    const { waves } = await place(s);
    const p = await s.createPage(waves, 'P', 'plain', 'one');
    await s.trash(p.ref);
    await fails(s.savePage(p.ref, 'two', null), 'notFound', 'gone');
    same((await s.putBack(p.ref, 'two')).ref, p.ref, 'same place');
    same((await s.putBack(p.ref, 'three')).ref.endsWith('/P (2).txt'), true, 'nothing replaced');
    same((await s.readPage(p.ref)).text, 'two', 'words');
  } },
  { name: 'names that lead elsewhere are refused', async run(s) {
    for (const r of ['../x/y', 'a/../b', 'C:/x/y', '.trash/x/y', 'a/b/c\\d']) await fails(s.readPage(r), 'badRef', r);
  } },
];
