// @vitest-environment happy-dom
// What was wiped or deleted comes back: the drawing with its lines, its earlier versions, and the page they belong to.
import { resolveObjectURL } from 'node:buffer';
import { render } from 'preact';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { editors } from '../../src/app/PageView';
import { slots } from '../../src/app/slots';
import { App, type Tab } from '../../src/core/app';
import { WebHost } from '../../src/core/host';
import { richEditor, type RichEditor } from '../../src/editor/rich/rich';
import { history, openHistory, restore } from '../../src/features/history';
import { DRAWING, InkFile, lookOf as inkPicture, PICTURE, type Source } from '../../src/features/ink/drawing';
import { readInk, writeInk } from '../../src/features/ink/file';
import { add, EMPTY, stroke, type Ink } from '../../src/features/ink/model';
import { importing } from '../../src/features/media/add';
import { drawn } from '../../src/features/media/files';
import { bringBack } from '../../src/features/media/versions';
import { BLANK, Drawing } from '../../src/features/studio3d/drawing';
import { readScene } from '../../src/features/studio3d/file';
import { EMPTY as NONE, insert } from '../../src/features/studio3d/model';
import { trash } from '../../src/features/trash';
import { MemoryStorage } from '../../src/storage/memory';

const line = (y: number) => stroke('pen', 'white', 4, [100, y, 300, y + 40]);
const bare: Ink = { ...EMPTY, paper: 'none' };
const lines = (n: number): Ink => add(bare, Array.from({ length: n }, (_, i) => line(100 + i * 60)));
const over = { src: 'sea.png', w: 1200, h: 800, nth: 0 };
const INK = 'Ink on sea.ink.json', SVG = 'Ink on sea.ink.svg';

let store: MemoryStorage, app: App, page: string, tab: Tab, ed: RichEditor;
const names = async (p = page) => (await store.files(p)).map((f) => f.name);
const words = async (p = page) => (await store.readPage(p)).text;
const text = async (name: string, p = page) => (await fetch(store.fileUrl(p, name))).text();
const strokes = async (name = INK, p = page) => readInk(await text(name, p)).drawing.strokes.length;
const file = (o: Partial<Source> = {}) => new InkFile(app, { page, ...o });
/** The ink on the picture, opened again on another day. */
const again = () => file({ name: 'Ink on sea', over, file: INK, src: SVG });
const thrown = async () => Promise.all((await store.trashList()).filter((i) => i.title.endsWith('.json')).map(async (i) => [i.title, (await store.fileHistory(page, i.title)).length] as const));
const undo = () => { ed.editor.commands.undo(); };
/** Show the page in an editor, as an open tab does. */
async function show() {
  const t = (tab = app.active.value!);
  ed = richEditor({ text: await words(t.session.ref), page: { ref: () => t.session.ref, storage: store, fileUrl: (n) => n, target: () => null, address: () => '' }, label: 'P', onEdit: () => t.session.edit(() => ed.text()) }) as RichEditor;
  editors.set(t.key, ed);
}

beforeEach(async () => {
  vi.stubGlobal('fetch', async (url: string) => { const b = resolveObjectURL(url); return b ? new Response(await b.arrayBuffer()) : new Response(null, { status: 404 }); });
  drawn.push({ type: 'ink', name: 'Ink drawing', file: DRAWING, picture: PICTURE, look: async (_a, _p, t) => { const { drawing } = readInk(t); return { picture: inkPicture(drawing), empty: !drawing.strokes.length }; } });
  store = new MemoryStorage();
  app = new App(store, new WebHost());
  importing(app);
  const s = await store.createSection(await store.createNotebook('N'), 'S');
  page = (await store.createPage(s, 'P', 'rich', 'Words\n\n![](files/sea.png)\n')).ref;
  await store.writeFile(page, 'sea.png', 'sea', false);
  await app.start();
  for (const t of app.tabs.value) await app.closeTab(t.key);
  await app.openPage(page);
  await show();
});
afterEach(() => { editors.clear(); drawn.length = 0; });

describe('ink that was wiped off a picture', () => {
  /** Three lines on another day, and now all of them are taken away, with a save in between as the studio makes one. */
  async function wipe(saved = true) {
    const first = file({ name: 'Ink on sea', over, start: bare });
    await first.open();
    expect(await first.close(lines(3))).toBe(true);
    const d = again(), was = await d.open();
    d.change({ ...was, strokes: [] });
    if (saved) await d.save();
    expect(await d.close({ ...was, strokes: [] })).toBe(true);
    expect([await names(), ed.text()]).toEqual([['sea.png'], 'Words\n\n![](files/sea.png)\n']);
  }
  it.each([true, false])('comes back with its lines by Ctrl+Z (saved in between: %s)', async (saved) => {
    await wipe(saved);
    undo();
    await vi.waitFor(async () => expect(await names()).toEqual([INK, SVG, 'sea.png']));
    expect(await strokes()).toBe(3);
    expect((await text(SVG)).match(/<path/g)).toHaveLength(3);
    expect(ed.text()).toContain(`<!--scifi {"ink":"${INK}"}-->`);
    // Taken off again and brought back again, the files stay.
    ed.editor.commands.redo();
    undo();
    expect([await strokes(), await store.trashList()]).toEqual([3, []]);
  });
  it('lies in the trash with its lines, and the page still offers its earlier versions', async () => {
    await wipe();
    const item = (await store.trashList()).find((i) => i.title === INK)!;
    expect(await store.goneDrawings(page)).toEqual([{ name: INK, trash: item.id }]);
    expect(await store.trashRestore(item.id)).toBe(page);
    expect(await strokes()).toBe(3);
  });
  it('comes back as it was before the first line was rubbed out, not as the last line that was left', async () => {
    const first = file({ name: 'Ink on sea', over, start: bare });
    await first.open();
    await first.close(lines(4));
    const d = again(), was = await d.open();
    for (const n of [3, 2, 1, 0]) { d.change({ ...was, strokes: was.strokes.slice(0, n) }); await d.save(); }
    await d.close({ ...was, strokes: [] });
    undo();
    await vi.waitFor(async () => expect(await strokes()).toBe(4));
  });
  it('comes back when it was emptied in an earlier session already', async () => {
    const first = file({ name: 'Ink on sea', over, start: bare });
    await first.open();
    await first.close(lines(3));
    await store.writeFile(page, INK, writeInk(bare), true);
    const d = again();
    expect((await d.open()).strokes).toEqual([]);
    await d.close(bare);
    expect(await names()).toEqual(['sea.png']);
    undo();
    await vi.waitFor(async () => expect(await strokes()).toBe(3));
  });
  it('never writes over what somebody else drew meanwhile', async () => {
    const first = file({ name: 'Ink on sea', over, start: bare });
    await first.open();
    await first.close(lines(3));
    const d = again(), was = await d.open();
    await store.writeFile(page, INK, writeInk(lines(5)), true);
    await d.close({ ...was, strokes: [] });
    undo();
    await vi.waitFor(async () => expect(await strokes()).toBe(5));
  });
  it('comes back to its page under the new name of that', async () => {
    await wipe();
    await app.rename(page, 'Q');
    page = tab.session.ref;
    expect(page).toBe('N/S/Q');
    undo();
    await vi.waitFor(async () => expect(await names()).toEqual([INK, SVG, 'sea.png']));
    expect(await strokes()).toBe(3);
  });
  it('comes back with an earlier version of the page, also when the page was opened again and renamed since', async () => {
    await wipe();
    await store.rename(page, 'Q');
    page = page.replace(/P$/, 'Q');
    await app.reload();
    await app.openPage(page);
    editors.clear();
    await show();
    await restore(app, tab, { text: `Words\n\n![](files/sea.png)<!--scifi {"ink":"${INK}"}-->\n`, format: 'md' });
    expect([await names(), await strokes(), await store.trashList()]).toEqual([[INK, SVG, 'sea.png'], 3, []]);
    // A text that does not show it leaves it where it is.
    const [i] = await Promise.all([store.trashFile(page, INK), store.trashFile(page, SVG)]);
    await restore(app, tab, { text: 'Words about Ink on sea\n', format: 'md' });
    expect((await store.trashList()).map((x) => x.id)).toContain(i.id);
  });
  it('has nothing to do with new ink on the same picture', async () => {
    await wipe();
    const d = file({ name: 'Ink on sea', over, start: bare });
    await d.open();
    await d.close(lines(1));
    expect(await names()).toEqual(['Ink on sea 2.ink.json', 'Ink on sea 2.ink.svg', 'sea.png']);
    expect(await store.fileHistory(page, 'Ink on sea 2.ink.json')).toEqual([]);
    undo(); // the new ink goes from the page
    undo(); // and the old one is on it again
    await vi.waitFor(async () => expect(await names()).toContain(INK));
    expect([await strokes(), await strokes('Ink on sea 2.ink.json')]).toEqual([3, 1]);
  });
});

describe('a drawing that was left empty', () => {
  it('ink on a sheet: Ctrl+Z, the trash and the history have its lines', async () => {
    const d = file();
    await d.open();
    d.change(lines(3)); await d.save();
    d.change(EMPTY); await d.save();
    expect(await d.close(EMPTY)).toBe(true);
    expect([await names(), await thrown()]).toEqual([['sea.png'], [['Ink drawing.ink.json', 2]]]);
    undo();
    await vi.waitFor(async () => expect(await names()).toEqual(['Ink drawing.ink.json', 'Ink drawing.ink.svg', 'sea.png']));
    expect(await strokes('Ink drawing.ink.json')).toBe(3);
  });
  it('a 3D drawing: the same, with its picture', async () => {
    const two = insert(insert(NONE, [{ kind: 'box', at: [0, 1, 0], size: [2, 2, 2] }]).scene, [{ kind: 'ball', at: [4, 1, 0], size: [2, 2, 2] }]).scene, d = new Drawing(app, { page });
    d.picture = async () => (d.latest.things.length ? new Blob([Uint8Array.from([...BLANK, ...Array(60).fill(d.latest.things.length)])]) : null);
    await d.open();
    d.change(two); await d.save(true);
    d.change(NONE); await d.save(true);
    expect(await d.close(NONE)).toBe(true);
    expect([await names(), await thrown()]).toEqual([['sea.png'], [['3D drawing.scene.json', 2]]]);
    undo();
    await vi.waitFor(async () => expect(await names()).toEqual(['3D drawing.scene.json', '3D drawing.scene.png', 'sea.png']));
    expect(readScene(await text('3D drawing.scene.json')).scene.things).toEqual(two.things);
    expect((await store.files(page)).find((f) => f.name.endsWith('.png'))!.size).toBe(BLANK.length + 60);
  });
  it('and never had anything in it leaves nothing, in the trash either', async () => {
    const d = file();
    await d.open();
    await d.close(EMPTY);
    expect([await names(), await store.trashList()]).toEqual([['sea.png'], []]);
  });
});

describe('the panels', () => {
  let box: HTMLElement;
  const draw = () => { const P = slots.panels.get(app.panel.value ?? ''); render(P ? <P app={app} /> : null, box); };
  const see = (t: string | RegExp) => vi.waitFor(() => { draw(); expect(box.textContent).toMatch(t); });
  const button = (name: string | RegExp) => [...box.querySelectorAll('button')].find((b) => (typeof name === 'string' ? b.textContent === name : name.test(b.textContent!)))!;
  beforeAll(() => { const any = new App(new MemoryStorage(), new WebHost()); history(any); trash(any); });
  beforeEach(() => { box = document.body.appendChild(document.createElement('div')); });
  afterEach(() => { app.panel.value = null; render(null, box); box.remove(); });

  it('the history lists a drawing whose file is gone, and brings it back', async () => {
    await store.writeFile(page, 'Old.ink.json', writeInk(lines(3)), false);
    await store.writeFile(page, 'Old.ink.json', writeInk(EMPTY), true);
    await store.trashFile(page, 'Old.ink.json');
    // One without earlier versions has nothing to show.
    await store.writeFile(page, 'Young.ink.json', writeInk(lines(1)), false);
    await store.trashFile(page, 'Young.ink.json');
    openHistory(app, page);
    await see('Old');
    expect(box.textContent).not.toContain('Young');
    button('Old').click();
    await vi.waitFor(() => { draw(); expect(button('Bring this back')?.disabled).toBe(false); expect(box.querySelector('.past-drawing')).toBeTruthy(); });
    button('Bring this back').click();
    await vi.waitFor(async () => expect(await names()).toEqual(['Old.ink.json', 'Old.ink.svg', 'sea.png']));
    expect(await strokes('Old.ink.json')).toBe(3);
    await vi.waitFor(() => expect(app.toasts.value.at(-1)?.text).toBe('The earlier drawing is back. It is not on the page: you find it in “Files of this page”.'));
  });
  it('a drawing that was wiped begins with the last version that has something in it, and an empty one can still be looked at', async () => {
    for (const n of [3, 0, 2]) await store.writeFile(page, 'Old.ink.json', n ? writeInk(lines(n)) : writeInk(EMPTY), n !== 3);
    await store.writeFile(page, 'Old.ink.json', writeInk(EMPTY), true);
    await store.writeFile(page, 'Old.ink.json', writeInk(lines(1)), true);
    const list = await store.fileHistory(page, 'Old.ink.json'), sizes = await Promise.all(list.map(async (v) => readInk(await store.fileHistoryRead(page, 'Old.ink.json', v.id)).drawing.strokes.length));
    expect(sizes[0]).toBe(0);
    openHistory(app, page, 'Old.ink.json');
    await vi.waitFor(() => { draw(); expect(box.querySelector('.past-drawing')).toBeTruthy(); });
    const rows = () => [...box.querySelectorAll<HTMLElement>('[role=option]')], at = () => rows().findIndex((r) => r.getAttribute('aria-selected') === 'true');
    expect(at()).toBe(sizes.findIndex((n) => n > 0));
    rows()[0].click();
    await see('There is nothing in this version.');
    expect(at()).toBe(0);
  });
  it('Undo after bringing a drawing back also works when the page got another name', async () => {
    await store.writeFile(page, 'A.ink.json', writeInk(lines(3)), false);
    await store.writeFile(page, 'A.ink.json', writeInk(lines(1)), true);
    await bringBack(app, page, 'A.ink.json', (await store.fileHistory(page, 'A.ink.json'))[0].id);
    expect(await strokes('A.ink.json')).toBe(3);
    const back = app.toasts.value.at(-1)!;
    await app.rename(page, 'Q');
    page = page.replace(/P$/, 'Q');
    back.action!.run();
    await vi.waitFor(() => expect(app.toasts.value.at(-1)!.text).toMatch(/^As it was before\./));
    expect(await strokes('A.ink.json')).toBe(1);
    expect(app.toasts.value.some((t) => t.tone === 'bad')).toBe(false);
  });
  it.each([['Put back', 'is back in'], ['Delete for good', 'is deleted']])('the message with Undo goes when its thing is no more in the trash: %s', async (press, said) => {
    const other = (await store.createPage('N/S', 'Other', 'plain', 'x')).ref;
    await app.reload();
    await app.remove(page);
    await app.remove(other);
    const undos = () => app.toasts.value.filter((t) => t.action?.label === 'Undo').map((t) => t.text);
    expect(undos()).toEqual(['“P” is in the trash.', '“Other” is in the trash.']);
    app.panel.value = 'trash';
    await see('Other');
    button(new RegExp(`^${press}`)).click();
    if (press !== 'Put back') { await vi.waitFor(() => expect(app.question.value).not.toBeNull()); app.question.value!.answer(true); }
    await see(said);
    expect(undos()).toEqual(['“P” is in the trash.']);
    // The other thing is still there, and so is its Undo. Emptying the trash takes that away too.
    button('Empty the trash').click();
    await vi.waitFor(() => expect(app.question.value).not.toBeNull());
    app.question.value!.answer(true);
    await see('The trash is empty.');
    expect(undos()).toEqual([]);
  });
});
