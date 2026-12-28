// @vitest-environment happy-dom
// Nothing is done with a drawing that did not open, work without a pause is on the disk soon, and a page that is on its
// way to another name is not gone.
import { resolveObjectURL } from 'node:buffer';
import { render } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { editors } from '../../src/app/PageView';
import { slots } from '../../src/app/slots';
import { App, type Tab } from '../../src/core/app';
import { WebHost } from '../../src/core/host';
import { PageSession, SAVE_AFTER, SAVE_BY, saveBy } from '../../src/core/session';
import { richEditor, type RichEditor } from '../../src/editor/rich/rich';
import { ink } from '../../src/features/ink';
import { InkFile, type Source } from '../../src/features/ink/drawing';
import { readInk, writeInk } from '../../src/features/ink/file';
import { add, EMPTY, stroke, type Ink } from '../../src/features/ink/model';
import { history, openHistory } from '../../src/features/history';
import { importing } from '../../src/features/media/add';
import { drawBlock } from '../../src/features/media/block';
import { drawn } from '../../src/features/media/files';
import { Picture } from '../../src/features/media/picture';
import { registerBlock } from '../../src/editor/blocks';
import { whyShut, type DrawingSource, type PageDrawing } from '../../src/features/media/drawing';
import { Drawing } from '../../src/features/studio3d/drawing';
import { writeScene } from '../../src/features/studio3d/file';
import { EMPTY as NONE, insert } from '../../src/features/studio3d/model';
import { MemoryStorage } from '../../src/storage/memory';
import { StoreError } from '../../src/storage/types';

const bare: Ink = { ...EMPTY, paper: 'none' };
const lines = (n: number, on = bare): Ink => add(on, Array.from({ length: n }, (_, i) => stroke('pen', 'white', 4, [100, 100 + i * 9, 300, 140 + i * 9])));
const over = { src: 'sea.png', w: 1200, h: 800, nth: 0 };

let store: MemoryStorage, app: App, page: string, tab: Tab, ed: RichEditor;
/** Files that another program holds. */
let held: Set<string>, asked: number;
const names = async () => (await store.files(page)).map((f) => f.name);
const text = async (name: string) => { const f = (store as unknown as { rich(p: string): { files: Map<string, Uint8Array> } }).rich(page).files.get(name); return f ? new TextDecoder().decode(f) : null; };
async function show(words: string) {
  const s = await store.createSection(await store.createNotebook('N'), 'S');
  page = (await store.createPage(s, 'P', 'rich', words)).ref;
  await store.writeFile(page, 'sea.png', 'sea', false);
  await app.start();
  for (const t of app.tabs.value) await app.closeTab(t.key);
  await app.openPage(page);
  const t = (tab = app.active.value!);
  ed = richEditor({ text: words, page: { ref: () => t.session.ref, storage: store, fileUrl: (n) => n, target: () => null, address: () => '' }, label: 'P', onEdit: () => t.session.edit(() => ed.text()) }) as RichEditor;
  editors.set(t.key, ed);
}
beforeEach(() => {
  held = new Set();
  asked = 0;
  store = new MemoryStorage();
  vi.stubGlobal('fetch', async (url: string) => {
    asked++;
    // As in the window: a refused file gives no reason, not even a status.
    for (const n of held) if (store.fileUrl(page, n) === url) throw new TypeError('Failed to fetch');
    const b = resolveObjectURL(url);
    return b ? new Response(await b.arrayBuffer()) : new Response(null, { status: 404 });
  });
  app = new App(store, new WebHost());
  importing(app);
});
afterEach(() => { editors.clear(); drawn.length = 0; vi.useRealTimers(); vi.restoreAllMocks(); });

describe('a drawing that did not open', () => {
  type Any = PageDrawing<any>;
  const KINDS: [string, string, string, string, string, (o: DrawingSource<any>) => Any, unknown][] = [
    ['ink on a picture', 'Ink on sea.ink.json', 'Ink on sea.ink.svg', '![](files/sea.png)<!--scifi {"ink":"Ink on sea.ink.json"}-->', writeInk(lines(3)), (o) => new InkFile(app, { ...o, over } as Source), lines(1)],
    ['an ink sheet', 'House.ink.json', 'House.ink.svg', '![House](files/House.ink.svg)<!--scifi {"type":"ink","file":"House.ink.json"}-->', writeInk(lines(3, EMPTY)), (o) => new InkFile(app, o as Source), lines(1, EMPTY)],
    ['a 3D drawing', 'Box.scene.json', 'Box.scene.png', '![Box](files/Box.scene.png)<!--scifi {"type":"scene","file":"Box.scene.json"}-->', writeScene(insert(NONE, [{ kind: 'box', at: [0, 1, 0], size: [2, 2, 2] }]).scene), (o) => new Drawing(app, o), insert(NONE, [{ kind: 'ball', at: [0, 1, 0], size: [2, 2, 2] }]).scene],
  ];
  describe.each(KINDS)('%s', (_n, file, picture, line, whole, make, other) => {
    let d: Any, before: unknown;
    const now = async () => [await names(), await text(file), await text(picture), ed.text(), (await store.trashList()).length, (await store.fileHistory(page, file)).length];
    const begin = async (body: string | null) => {
      await show(`Words\n\n${line}\n`);
      if (body !== null) await store.writeFile(page, file, body, false);
      await store.writeFile(page, picture, 'picture', false);
      d = make({ page, file, src: picture, name: 'Mine' });
      before = await now();
    };
    /** Everything the studio could do with it. */
    const all = async () => {
      d.change(other); d.rename('Other name');
      expect(await d.save(true)).toBe(true);
      expect(d.dirty).toBe(false);
      d.letGo();
      expect(await d.close(other)).toBe(true);
      await new Promise((go) => setTimeout(go, 30));
      expect(await now()).toEqual(before);
    };
    it('because another program holds it: it is tried again, then a plain sentence says so', async () => {
      await begin(whole);
      held.add(file);
      const start = performance.now(), why = await d.open().then(() => null, (e: unknown) => e);
      expect(performance.now() - start).toBeGreaterThan(1900);
      expect(performance.now() - start).toBeLessThan(3500);
      expect(whyShut(app, why)).toBe(`“${file}” can’t be read right now. Another program may be using it. Try again in a moment. Its file is still with the page, and nothing was changed.`);
      held.clear();
      await all();
    });
    it('because its file is damaged', async () => {
      await begin(whole.slice(0, 60));
      const why = await d.open().then(() => null, (e: unknown) => e);
      expect(whyShut(app, why)).toBe('The file of this drawing is damaged. Its file is still with the page, and nothing was changed.');
      await all();
    });
    it('because its file is missing: that is known at once', async () => {
      await begin(null);
      const why = await d.open().then(() => null, (e: unknown) => e);
      expect(whyShut(app, why)).toBe(`“${file}” is missing. Nothing was changed.`);
      expect(asked).toBe(0);
      await all();
    });
    it('because somebody left before it was read', async () => {
      await begin(whole);
      held.add(file);
      const opening = d.open().catch(() => {});
      d.letGo();
      held.clear();
      await opening;
      await new Promise((go) => setTimeout(go, 30));
      expect(await now()).toEqual(before);
    });
    it('opens when the other program lets go in time', async () => {
      await begin(whole);
      held.add(file);
      setTimeout(() => held.clear(), 500);
      const got = await d.open();
      expect((got.strokes ?? got.things).length).toBeGreaterThan(0);
      expect(await d.close(got)).toBe(true);
      expect(await text(file)).toBe(whole);
    });
  });
});

describe('somebody who goes on without a pause', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  const words = async () => (await store.readPage(page)).text;
  it('has words on the disk after three seconds at the latest, and not a version for every save', async () => {
    await show('Start\n');
    editors.clear();
    const s = tab.session, saves = vi.spyOn(store, 'savePage');
    let typed = '';
    const at: number[] = [];
    for (let i = 0; i < 100; i++) { // 15 seconds, a letter every 150 ms
      typed += 'x';
      at.push(performance.now());
      s.edit(() => typed);
      await vi.advanceTimersByTimeAsync(150);
      const there = (await words()).replace('Start\n', '').length;
      if (there < typed.length) expect(performance.now() - at[there]).toBeLessThanOrEqual(SAVE_BY + 150);
    }
    expect(saves.mock.calls.length).toBeGreaterThanOrEqual(4);
    expect(saves.mock.calls.length).toBeLessThanOrEqual(6);
    expect(await store.history(page)).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(SAVE_AFTER);
    expect([await words(), s.state.value.is]).toEqual([typed, 'saved']);
  });
  it('is not held up again and again on a page that takes long to save', async () => {
    expect([saveBy(0), saveBy(8), saveBy(65), saveBy(5000)]).toEqual([SAVE_BY, SAVE_BY, 6500, 10_000]);
    await show('Start\n');
    editors.clear();
    let took = 0, typed = '';
    const clock = performance.now.bind(performance), saves = vi.spyOn(store, 'savePage');
    vi.spyOn(performance, 'now').mockImplementation(() => clock() + took);
    const read = () => { took += 65; return typed; };
    for (let i = 0; i < 200; i++) { typed += 'x'; tab.session.edit(read); await vi.advanceTimersByTimeAsync(150); } // 30 seconds
    expect(saves.mock.calls.length).toBeGreaterThanOrEqual(4);
    expect(saves.mock.calls.length).toBeLessThanOrEqual(5);
  });
  it('hears about a full disk while typing, and the words are put aside', async () => {
    await show('Start\n');
    editors.clear();
    const s = tab.session, aside: (string | null)[] = [], seen = new Set<string>();
    s.onStuck = async (t) => { aside.push(t); return true; };
    store.failSaves = new StoreError('io', 'The disk is full.');
    let typed = '';
    for (let i = 0; i < 80; i++) { typed += 'x'; s.edit(() => typed); if (i > 40) seen.add(s.state.value.is); await vi.advanceTimersByTimeAsync(150); }
    expect(typed.length - aside.at(-1)!.length).toBeLessThanOrEqual(22);
    expect([...seen]).toEqual(['failed']); // the message does not come and go with every letter
    store.failSaves = null;
    await vi.advanceTimersByTimeAsync(5000);
    expect([await words(), s.state.value.is, aside.at(-1)]).toEqual([typed, 'saved', null]);
  });
  it('has the words put aside while a question about the page waits for an answer', async () => {
    await show('Start\n');
    editors.clear();
    const s = tab.session, aside: (string | null)[] = [];
    s.onStuck = async (t) => { aside.push(t); return true; };
    await store.savePage(page, 'theirs', null);
    s.edit(() => 'mine');
    await s.flush();
    expect(s.state.value.is).toBe('conflict');
    let typed = 'mine';
    for (let i = 0; i < 60; i++) { typed += 'x'; s.edit(() => typed); await vi.advanceTimersByTimeAsync(150); }
    expect(typed.length - aside.at(-1)!.length).toBeLessThanOrEqual(22);
    expect(await words()).toBe('theirs');
  });
  it('keeps the full drawing when it is rubbed out line by line without a pause, and no version for a small Undo', async () => {
    await show('Start\n');
    const d = new InkFile(app, { page, name: 'Notes' });
    await d.open();
    for (let i = 1; i <= 6; i++) { d.change(lines(i * 40, EMPTY)); await vi.advanceTimersByTimeAsync(1500); }
    const count = async () => Promise.all((await store.fileHistory(page, 'Notes.ink.json')).map(async (v) => readInk(await store.fileHistoryRead(page, 'Notes.ink.json', v.id)).drawing.strokes.length));
    const before = (await count()).length;
    for (const n of [239, 240, 238, 240]) { d.change(lines(n, EMPTY)); await vi.advanceTimersByTimeAsync(1500); }
    expect(await count()).toHaveLength(before);
    for (let n = 239; n >= 1; n--) { d.change(lines(n, EMPTY)); await vi.advanceTimersByTimeAsync(100); }
    await vi.advanceTimersByTimeAsync(1500);
    expect(await count()).toContain(240);
    expect((await count()).length).toBeLessThanOrEqual(before + 8); // a fifth gone in one save is kept as well
    expect(readInk((await text('Notes.ink.json'))!).drawing.strokes).toHaveLength(1);
    d.end();
  });
  it('has the lines of a drawing on the disk too', async () => {
    await show('Start\n');
    const d = new InkFile(app, { page, name: 'Notes' });
    await d.open();
    const writes = vi.spyOn(store, 'writeFile');
    for (let i = 1; i <= 24; i++) { // 12 seconds, a line every half second
      d.change(lines(i, EMPTY));
      await vi.advanceTimersByTimeAsync(500);
      const t = await text('Notes.ink.json'), there = t ? readInk(t).drawing.strokes.length : 0;
      expect(i - there, `after line ${i}`).toBeLessThanOrEqual(7);
    }
    expect(writes.mock.calls.filter(([, n]) => n.endsWith('.json')).length).toBeLessThanOrEqual(5);
    expect(await store.fileHistory(page, 'Notes.ink.json')).toHaveLength(1);
    expect(ed.text()).toContain('Notes.ink.svg');
    d.end();
  });
});

describe('a page on its way to another name', () => {
  const setUp = async () => { await show('Start\n'); editors.clear(); vi.useFakeTimers(); return tab.session; };
  const pages = async () => (await store.tree())[0].sections[0].pages.map((p) => p.ref);
  it('is not gone when the rename takes longer than the next save waits', async () => {
    const s = await setUp(), { rename, savePage } = store;
    // The real store does one thing at a time.
    let busy: Promise<unknown> = Promise.resolve();
    const inTurn = <T,>(ms: number, f: () => Promise<T>) => { const r = busy.then(async () => { await new Promise((go) => setTimeout(go, ms)); return f(); }); busy = r.catch(() => {}); return r; };
    store.rename = (r, t) => inTurn(900, () => rename.call(store, r, t));
    store.savePage = (...a) => inTurn(5, () => savePage.apply(store, a));
    const states: string[] = [], stop = s.state.subscribe((x) => states.push(x.is));
    const done = app.rename(page, 'Lab');
    await vi.advanceTimersByTimeAsync(20);
    s.edit(() => 'typed');
    await vi.advanceTimersByTimeAsync(3000);
    await done;
    stop();
    expect(states).not.toContain('gone');
    expect([s.ref, s.dirty, s.state.value.is, await pages(), (await store.readPage('N/S/Lab')).text]).toEqual(['N/S/Lab', false, 'saved', ['N/S/Lab'], 'typed']);
  });
  it('is found again when the answers come the other way round', async () => {
    const s = await setUp(), { rename } = store;
    store.rename = async (r, t) => { const m = await rename.call(store, r, t); await new Promise((go) => setTimeout(go, 1000)); return m; };
    const done = app.rename(page, 'Lab');
    await vi.advanceTimersByTimeAsync(20);
    s.edit(() => 'typed');
    await vi.advanceTimersByTimeAsync(800);
    expect(s.state.value.is).toBe('gone');
    await vi.advanceTimersByTimeAsync(2000);
    await done;
    expect([s.dirty, s.state.value.is, await pages(), (await store.readPage('N/S/Lab')).text]).toEqual([false, 'saved', ['N/S/Lab'], 'typed']);
  });
  it('is still gone when its file is really gone, and its words are never written into a page of another kind', async () => {
    const s = await setUp();
    await store.trash(page);
    s.edit(() => 'typed');
    await s.flush();
    expect(s.state.value.is).toBe('gone');
    const plain = await store.createPage('N/S', 'Old', 'plain', 'same'), p = new PageSession(store, await store.readPage(plain.ref));
    const now = await store.makeRich(plain.ref, 'same');
    p.edit(() => 'later');
    await p.flush();
    p.ref = now.ref;
    await vi.advanceTimersByTimeAsync(5000);
    expect([(await store.readPage(now.ref)).text, p.take()]).toEqual(['same', 'later']);
  });
});

it('a late look at the file never puts older words over what was saved since', async () => {
  await show('Start\n');
  const s = tab.session, { readPage } = store;
  let go = () => {};
  store.readPage = async (r) => { const d = await readPage.call(store, r); await new Promise<void>((ok) => { go = ok; }); return d; };
  const look = s.refresh();
  await Promise.resolve();
  s.edit(() => 'Start important\n');
  await s.flush();
  await vi.waitFor(() => { go(); });
  expect(await Promise.race([look, new Promise((r) => setTimeout(() => { go(); r(look); }, 20))])).toBeNull();
  store.readPage = readPage;
  s.edit(() => 'Start important, and more\n');
  await s.flush();
  expect([s.state.value.is, (await store.readPage(page)).text]).toEqual(['saved', 'Start important, and more\n']);
});

it('the page history shows a version with its ink while that is in the trash', async () => {
  const box = document.body.appendChild(document.createElement('div'));
  ink(app);
  history(app);
  registerBlock(drawBlock(app, 'image', 'Picture', Picture));
  const with_ = 'Words\n\n![](files/sea.png)<!--scifi {"ink":"Ink on sea.ink.json"}-->\n';
  await show(with_);
  await store.writeFile(page, 'Ink on sea.ink.json', writeInk(lines(3)), false);
  await store.writeFile(page, 'Ink on sea.ink.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>', false);
  const d = new InkFile(app, { page, file: 'Ink on sea.ink.json', src: 'Ink on sea.ink.svg', over }), was = await d.open();
  await d.close({ ...was, strokes: [] });
  await tab.session.settle();
  expect(await names()).toEqual(['sea.png']);
  const inBin = (await store.trashList()).find((i) => i.title === 'Ink on sea.ink.svg')!;
  openHistory(app, page);
  const P = slots.panels.get('history')!;
  await vi.waitFor(() => { render(<P app={app} />, box); expect(box.querySelector<HTMLImageElement>('.preview-page img.ink-over')?.getAttribute('src')).toBe(store.trashUrl(inBin.id)); });
  app.panel.value = null;
  render(null, box);
  box.remove();
});
