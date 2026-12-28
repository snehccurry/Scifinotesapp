// @vitest-environment happy-dom
// A drawing and its files on a page: when they are written, what happens when something goes wrong, and taking a
// drawing to another page.
import { resolveObjectURL } from 'node:buffer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/core/app';
import { WebHost } from '../../src/core/host';
import { splitExt } from '../../src/core/names';
import { importing } from '../../src/features/media/add';
import { drawn, rows } from '../../src/features/media/files';
import { bringBack, drawingsIn } from '../../src/features/media/versions';
import { carryModels } from '../../src/features/studio3d/copies';
import { BLANK, Drawing, NOTHING, type Source } from '../../src/features/studio3d/drawing';
import { EXAMPLES } from '../../src/features/studio3d/examples';
import { modelsNamed, readScene, writeScene } from '../../src/features/studio3d/file';
import { EMPTY, insert, remove, setFlag, type Scene } from '../../src/features/studio3d/model';
import { opening, openStudio } from '../../src/features/studio3d/open';
import { MemoryStorage } from '../../src/storage/memory';
import { StoreError } from '../../src/storage/types';

/** Stands for a real picture, which is bigger than the signs for none. */
const PNG = Uint8Array.from([...BLANK, ...Array(60).fill(0)]);
const one: Scene = insert(EMPTY, [{ kind: 'box', at: [0, 1, 0], size: [2, 2, 2] }]).scene;
const two: Scene = insert(one, [{ kind: 'ball', at: [4, 1, 0], size: [2, 2, 2] }]).scene;
let store: MemoryStorage, app: App, page: string, pictures: number;
const drawing = (o: Partial<Source> = {}) => { const d = new Drawing(app, { page, ...o }); d.picture = async () => { pictures++; return new Blob([PNG]); }; return d; };
const names = async (p = page) => (await store.files(p)).map((f) => f.name);
const text = async (name: string, p = page) => (await fetch(store.fileUrl(p, name))).text();
const words = async (p = page) => (await store.readPage(p)).text;

beforeEach(async () => {
  vi.stubGlobal('fetch', async (url: string) => { const b = resolveObjectURL(url); return b ? new Response(await b.arrayBuffer()) : new Response(null, { status: 404 }); });
  store = new MemoryStorage();
  pictures = 0;
  app = new App(store, new WebHost());
  importing(app);
  const s = await store.createSection(await store.createNotebook('N'), 'S');
  page = (await store.createPage(s, 'P', 'rich', 'Words\n')).ref;
  await app.start();
  for (const t of app.tabs.value) await app.closeTab(t.key);
});
afterEach(() => { vi.useRealTimers(); });

describe('a new drawing', () => {
  it('that stays empty leaves nothing', async () => {
    const d = drawing();
    await d.open();
    expect(await d.close(EMPTY)).toBe(true);
    expect([await names(), await words()]).toEqual([[], 'Words\n']);
  });
  it('is written once there is something in it: the drawing, its picture, and a line on the page', async () => {
    const d = drawing();
    await d.open();
    d.rename('My  rocket');
    d.change(one);
    expect(await d.save()).toBe(true);
    expect(await names()).toEqual(['My rocket.scene.json', 'My rocket.scene.png']);
    expect(await words()).toBe('Words\n\n![My rocket](files/My%20rocket.scene.png)<!--scifi {"type":"scene","file":"My rocket.scene.json","width":50}-->\n');
    expect(readScene(await text('My rocket.scene.json')).scene.things).toEqual(one.things);
    await d.close(one);
  });
  it('emptied again before it is closed is taken back into the trash', async () => {
    const d = drawing();
    await d.open();
    d.change(one);
    await d.save();
    expect(await d.close(remove(one, [one.things[0].id]))).toBe(true);
    expect(await names()).toEqual([]);
    expect((await store.trashList()).map((t) => t.from.split('/').pop()).sort()).toEqual(['3D drawing.scene.json', '3D drawing.scene.png']);
  });
  it('with a long name never takes the files of another', async () => {
    const long = 'Ink on How the first steam engines changed the way people worked and travelled in towns', all = [one, two, insert(two, [{ kind: 'cone', at: [9, 1, 0], size: [2, 2, 2] }]).scene];
    const files = [];
    for (const [i, s] of all.entries()) {
      const d = drawing({ name: `${long} - page ${i + 1}` });
      await d.open();
      d.change(one);
      await d.save();
      d.change(s);
      await d.save();
      expect(await d.close(s)).toBe(true);
      files.push(d.saved!);
    }
    expect(new Set(files).size).toBe(3);
    expect(await names()).toHaveLength(6);
    for (const [i, f] of files.entries()) expect(readScene(await text(f)).scene.things, f).toEqual(all[i].things);
    expect(app.toasts.value).toEqual([]);
  });
  it('gets a name that is free', async () => {
    for (let i = 0; i < 2; i++) { const d = drawing(); await d.open(); d.change(one); await d.close(one); }
    expect(await names()).toEqual(['3D drawing 2.scene.json', '3D drawing 2.scene.png', '3D drawing.scene.json', '3D drawing.scene.png']);
  });
});

describe('a drawing that is there', () => {
  const file = 'A.scene.json', src = 'A.scene.png';
  beforeEach(async () => { await store.writeFile(page, file, writeScene(one), false); await store.writeFile(page, src, PNG, false); });
  it('opened and closed without a change is not written', async () => {
    const write = vi.spyOn(store, 'writeFile'), d = drawing({ file, src });
    const s = await d.open();
    expect(await d.close(s)).toBe(true);
    expect([write.mock.calls.length, pictures]).toEqual([0, 0]);
  });
  it('saves by itself a moment after the last change, and the picture later', async () => {
    const d = drawing({ file, src });
    await d.open();
    vi.useFakeTimers();
    d.change(two); vi.advanceTimersByTime(500); d.change(one); d.change(two);
    await vi.advanceTimersByTimeAsync(1000);
    vi.useRealTimers();
    expect(await d.save()).toBe(true);
    expect([readScene(await text(file)).scene.things.length, pictures]).toEqual([2, 0]);
    expect(await d.close(two)).toBe(true);
    expect(pictures).toBe(1);
  });
  it('makes its picture again when that is missing', async () => {
    await store.trashFile(page, src);
    const d = drawing({ file, src }), s = await d.open();
    await d.close(s);
    expect(await names()).toEqual([file, src]);
  });
  it('that is emptied no longer shows what it was, also when only hidden things are left', async () => {
    const empty = remove(one, [one.things[0].id]), hidden = setFlag(one, [one.things[0].id], 'hidden', true);
    for (const s of [empty, hidden]) {
      await store.writeFile(page, src, PNG, true);
      const d = drawing({ file, src });
      await d.open();
      d.picture = async () => null;
      expect(await d.close(s)).toBe(true);
      expect(new Uint8Array(await (await fetch(store.fileUrl(page, src))).arrayBuffer())).toEqual(NOTHING);
    }
  });
  it('keeps its picture when 3D stops working, and makes the picture again when it was never made', async () => {
    const d = drawing({ file, src });
    await d.open();
    d.picture = async () => null;
    await d.close(two);
    expect((await store.files(page)).find((f) => f.name === src)!.size).toBe(PNG.length);
    await store.writeFile(page, src, BLANK, true);
    const again = drawing({ file, src });
    await again.close(await again.open());
    expect((await store.files(page)).find((f) => f.name === src)!.size).toBe(PNG.length);
  });
  it('comes back from its earlier versions together with its picture, and that can be undone', async () => {
    drawn.push({ type: 'scene', name: '3D drawing', file: '.scene.json', picture: '.scene.png', look: async (_a, _p, t) => ({ picture: new Blob([`picture of ${readScene(t).scene.things.length}`]), empty: false }) });
    const count = async () => [readScene(await text(file)).scene.things.length, await text(src)];
    await store.writeFile(page, file, writeScene(two), true);
    await store.writeFile(page, file, writeScene(EMPTY), true);
    const past = await store.fileHistory(page, file);
    await bringBack(app, page, file, past[0].id);
    expect(await count()).toEqual([2, 'picture of 2']);
    app.toasts.value.at(-1)!.action!.run();
    await vi.waitFor(async () => expect(await count()).toEqual([0, 'picture of 0']));
    expect(drawingsIn(await store.files(page))).toEqual([{ file, title: 'A', what: '3D drawing' }]);
    drawn.pop();
    await bringBack(app, page, 'sea.png', 'x');
    expect(await count()).toEqual([0, 'picture of 0']);
  });
  it('changed by somebody else meanwhile: both stay', async () => {
    await store.savePage(page, `![A](files/${src})<!--scifi {"type":"scene","file":"${file}"}-->\n`, (await store.readPage(page)).rev);
    const d = drawing({ file, src });
    await d.open();
    await store.writeFile(page, file, writeScene(insert(one, [{ kind: 'cone', at: [9, 1, 0], size: [2, 2, 2] }]).scene), true);
    d.change(two);
    expect(await d.close(two)).toBe(true);
    const all = await names();
    expect(all).toHaveLength(4);
    const mine = all.find((n) => /my changes\.scene\.json$/.test(n))!;
    expect(readScene(await text(file)).scene.things.map((t) => t.kind)).toEqual(['box', 'cone']);
    expect(readScene(await text(mine)).scene.things.map((t) => t.kind)).toEqual(['box', 'ball']);
    expect(app.toasts.value.at(-1)!.text).toMatch(/changed in another place/);
  });
  it('that can’t be saved says why, keeps trying, and does not close', async () => {
    const d = drawing({ file, src });
    await d.open();
    const write = vi.spyOn(store, 'writeFile').mockRejectedValue(new StoreError('io', 'The disk is full.'));
    d.change(two);
    expect(await d.close(two)).toBe(false);
    expect([d.state.value, d.why.value]).toEqual(['failed', 'The disk is full.']);
    write.mockRestore();
    expect(await d.close(two)).toBe(true);
    expect(readScene(await text(file)).scene.things).toHaveLength(2);
  });
  it('follows its page to another name', async () => {
    const d = drawing({ file, src });
    await d.open();
    await app.rename(page, 'Q');
    d.change(two);
    expect(await d.close(two)).toBe(true);
    expect(readScene(await text(file, 'N/S/Q')).scene.things).toHaveLength(2);
  });
  it('whose page is gone gets a page of its own', async () => {
    app.section.value = 'N/S';
    const d = drawing({ file, src, name: 'A' });
    await d.open();
    await app.change(() => store.trash(page));
    d.change(two);
    expect(await d.close(two)).toBe(true);
    expect((await names('N/S/A')).sort()).toEqual([file, src]);
    expect(await words('N/S/A')).toContain('"file":"A.scene.json"');
  });
  it('from a newer app is only shown', async () => {
    await store.writeFile(page, file, JSON.stringify({ v: 99, things: [{ kind: 'box', id: 'a', at: [0, 1, 0], size: [2, 2, 2] }] }), true);
    const write = vi.spyOn(store, 'writeFile'), d = drawing({ file, src });
    await d.open();
    expect(d.readOnly).toBe(true);
    d.change(two);
    expect(await d.close(two)).toBe(true);
    expect(write).not.toHaveBeenCalled();
  });
  it('that is no drawing says so and is left alone', async () => {
    await store.writeFile(page, file, 'not a drawing', true);
    await expect(drawing({ file, src }).open()).rejects.toThrow();
    expect(await text(file)).toBe('not a drawing');
  });
});

it('a copy on another page knows its models by the names they have there', async () => {
  const s = insert(one, [{ kind: 'model', at: [0, 1, 0], size: [2, 2, 2], file: 'gear.glb' }]).scene, other = (await store.createPage('N/S', 'Other', 'rich', '')).ref;
  await store.writeFile(page, 'A.scene.json', writeScene(s), false);
  expect(await carryModels.named(app, page, 'A.scene.json', modelsNamed)).toEqual(['gear.glb']);
  await store.writeFile(other, 'A (2).scene.json', writeScene(s), false);
  await carryModels.rename(app, other, new Map([['A.scene.json', 'A (2).scene.json'], ['gear.glb', 'gear (2).glb']]));
  expect(modelsNamed(await text('A (2).scene.json', other))).toEqual(['gear (2).glb']);
  expect(modelsNamed(await text('A.scene.json'))).toEqual(['gear.glb']);
  expect(splitExt('A.b.scene.json')).toEqual(['A.b', '.scene.json']);
});

it('a page that gets its name while the studio is still loading keeps its drawing', async () => {
  openStudio(app, { page });
  await app.rename(page, 'Lab');
  const d = new Drawing(app, opening.value!), now = page.replace(/[^/]+$/, 'Lab');
  opening.value = null;
  d.picture = async () => new Blob([PNG]);
  await d.open();
  expect(await d.close(one)).toBe(true);
  expect(now).not.toBe(page);
  expect(await names(now)).toEqual(['3D drawing.scene.json', '3D drawing.scene.png']);
});

it('the list of files shows a drawing and its picture as one thing', () => {
  const off = drawn.push({ type: 'scene', name: '3D drawing', file: '.scene.json', picture: '.scene.png', look: async () => ({ picture: new Blob(), empty: true }) });
  const f = (name: string, kind: 'image' | 'drawing' | 'model') => ({ name, size: 10, kind, mime: '' });
  const l = rows([f('A.scene.json', 'drawing'), f('A.scene.png', 'image'), f('B.scene.json', 'drawing'), f('gear.obj', 'model'), f('sea.png', 'image'), f('Left.scene.png', 'image')]);
  drawn.splice(off - 1, 1);
  expect(l.map((r) => [r.title, r.files.length, r.size, r.block?.type])).toEqual([['A', 2, 20, 'scene'], ['B', 1, 10, 'scene'], ['gear.obj', 1, 10, undefined], ['sea.png', 1, 10, 'image'], ['Left.scene.png', 1, 10, 'image']]);
  expect(l[0].block).toEqual({ type: 'scene', src: 'A.scene.png', alt: 'A', data: { file: 'A.scene.json' } });
});

it('the examples are ordinary drawings that stand on the ground and read back the same', () => {
  for (const e of EXAMPLES) {
    const s = e.make(), back = readScene(writeScene(s));
    expect(back.odd).toBe(0);
    expect(back.scene.things).toEqual(s.things);
    expect(writeScene(back.scene)).toBe(writeScene(s));
  }
});
