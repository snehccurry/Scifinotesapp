// @vitest-environment happy-dom
// Ink: the sums, the file, the picture of it, and what happens to its files on a page.
import { resolveObjectURL } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { editors } from '../../src/app/PageView';
import { App } from '../../src/core/app';
import { COLORS, HEX, ON_WHITE } from '../../src/core/colors';
import { WebHost } from '../../src/core/host';
import { richEditor } from '../../src/editor/rich/rich';
import { inkHex, lookOf, svgOf } from '../../src/features/ink/draw';
import { InkFile, type Source } from '../../src/features/ink/drawing';
import { readInk, writeInk } from '../../src/features/ink/file';
import { add, boxOf, boxOfAll, change, EMPTY, erase, find, hits, inside, isStroke, meant, move, rub, scale, shownPart, simplify, squared, stroke, strokesOf, swap, TALLEST, type Ink, type Stroke } from '../../src/features/ink/model';
import { InkStudio, sheetFor } from '../../src/features/ink/state';
import { importing } from '../../src/features/media/add';
import { MemoryStorage } from '../../src/storage/memory';
import { StoreError } from '../../src/storage/types';

const pen = (...at: number[]) => stroke('pen', 'white', 4, at);
const sheet = (...l: Stroke[]): Ink => add(EMPTY, l);
const wave = (n = 100, x = 100, y = 200) => Array.from({ length: n * 2 }, (_, i) => (i % 2 ? y + 30 * Math.sin((i - 1) / 12) : x + i * 2));
const path = (l: number[]) => l.reduce((n, _v, i) => (i % 2 || i < 2 ? n : n + Math.hypot(l[i] - l[i - 2], l[i + 1] - l[i - 1])), 0);

describe('a line', () => {
  it('keeps only the points it needs and stays where it was', () => {
    const at = wave(300), s = simplify(at, undefined);
    expect(s.at.length).toBeLessThan(at.length * 0.8);
    for (let i = 0; i < at.length; i += 2) {
      let near = Infinity;
      for (let k = 0; k + 3 < s.at.length; k += 2) { const [ax, ay, bx, by] = s.at.slice(k, k + 4), l2 = (bx - ax) ** 2 + (by - ay) ** 2, t = Math.max(0, Math.min(1, ((at[i] - ax) * (bx - ax) + (at[i + 1] - ay) * (by - ay)) / l2)); near = Math.min(near, Math.hypot(at[i] - ax - t * (bx - ax), at[i + 1] - ay - t * (by - ay))); }
      expect(near).toBeLessThan(0.2);
    }
  });
  it('keeps how hard it was pressed, and says nothing about it when it was the same everywhere', () => {
    expect(stroke('pen', 'white', 4, [0, 0, 10, 0, 20, 0], [0.5, 0.5, 0.5])).toEqual({ tool: 'pen', color: 'white', size: 4, at: [0, 0, 20, 0] });
    expect(stroke('pen', 'white', 4, [0, 0, 10, 0, 20, 0], [0.2, 0.9, 0.2]).press).toEqual([0.2, 0.9, 0.2]);
    expect(stroke('marker', 'amber', 20, [0, 0, 10, 0, 20, 0], [0.2, 0.9, 0.2]).press).toBeUndefined();
  });
  it('can be a single dot', () => {
    const d = pen(50, 50);
    expect(boxOf(d)).toEqual({ x: 48, y: 48, w: 4, h: 4 });
    expect(lookOf(d).d).toMatch(/^M48 50a2 2/);
    expect(find(sheet(d), 51, 51, 3)).toBe(d);
  });
  it('with Shift goes straight, and a box is as wide as high', () => {
    expect(squared('line', 0, 0, 100, 4).map(Math.round)).toEqual([100, 0]);
    expect(squared('arrow', 0, 0, 80, 78)[0]).toBeCloseTo(squared('arrow', 0, 0, 80, 78)[1]);
    expect(squared('box', 10, 10, 60, -20)).toEqual([60, -40]);
  });
  it('that was only a slip of the hand is no shape', () => { expect([meant(stroke('box', 'white', 3, [5, 5, 6, 7])), meant(stroke('line', 'white', 3, [5, 5, 40, 7])), meant(pen(5, 5))]).toEqual([false, true, true]); });
});

describe('the sheet', () => {
  it('grows at the bottom, but never without end', () => {
    expect(sheet(pen(10, 10, 90, 90)).h).toBe(700);
    expect(sheet(pen(10, 600, 90, 680)).h).toBeGreaterThan(880);
    expect(sheet(pen(10, 19_000, 90, 19_990)).h).toBe(TALLEST);
    expect(add({ ...EMPTY, paper: 'none' }, [pen(10, 600, 90, 680)]).h).toBe(700);
  });
  it('does not keep what was drawn beside it', () => { expect(sheet(pen(-50, 10, -20, 90))).toBe(EMPTY); expect(sheet(pen(-50, 10, 20, 90)).strokes).toHaveLength(1); });
  it('is shown on the page as big as the drawing, or as wide as its paper', () => {
    const d = sheet(pen(300, 200, 400, 260));
    expect(shownPart(d)).toEqual({ x: 284, y: 184, w: 132, h: 92 });
    expect(shownPart({ ...d, lines: 'lines' })).toEqual({ x: 0, y: 0, w: 1200, h: 280 });
    expect(shownPart({ ...d, paper: 'none' })).toEqual({ x: 0, y: 0, w: 1200, h: 700 });
  });
  it('is as wide as there is room for', () => { expect([sheetFor(1100, 600, 'clear', 'plain').w, sheetFor(300, 200, 'clear', 'plain').w, sheetFor(5000, 600, 'clear', 'plain').w]).toEqual([1060, 360, 1600]); });
});

describe('rubbing out', () => {
  it('cuts a line in two, and both ends stay where they were', () => {
    const s = pen(100, 100, 300, 100), l = rub(s, 200, 80, 200, 120, 10) as Stroke[];
    expect(l.map((x) => [x.tool, x.at[0], x.at.at(-2)])).toEqual([['pen', 100, expect.closeTo(190, -1)], ['pen', expect.closeTo(210, -1), 300]]);
    expect(l[0].at.at(-2)!).toBeLessThanOrEqual(190);
    expect(l[1].at[0]).toBeGreaterThanOrEqual(210);
    expect(path([...l[0].at]) + path([...l[1].at])).toBeCloseTo(180, -1);
  });
  it('does not touch what it did not reach', () => { const s = pen(100, 100, 300, 100); expect(rub(s, 200, 130, 220, 130, 10)).toBe(s); const d = sheet(s); expect(erase(d, 0, 0, 50, 50, 10, false)).toBe(d); });
  it('takes the pressure along', () => {
    const s = stroke('pen', 'white', 6, wave(80), Array.from({ length: 80 }, (_, i) => i / 80)), l = rub(s, 250, 100, 250, 300, 8) as Stroke[];
    expect(l).toHaveLength(2);
    for (const x of l) expect(x.press).toHaveLength(x.at.length / 2);
    expect(l[0].press![0]).toBeLessThan(l[1].press![0]);
  });
  it('makes lines of a shape, and leaves a gap in it', () => {
    const l = rub(stroke('box', 'rose', 3, [100, 100, 200, 200]), 150, 90, 150, 110, 12) as Stroke[];
    expect(l.length).toBeGreaterThan(0);
    expect(l.every((x) => x.tool === 'pen')).toBe(true);
    expect(l.some((x) => hits(x, 150, 100, 150, 100, 2))).toBe(false);
    expect(l.some((x) => hits(x, 150, 200, 150, 200, 2))).toBe(true);
  });
  it('by whole lines takes only the ones it touches, and keeps their order', () => {
    const [a, b, c] = [pen(0, 100, 300, 100), pen(0, 200, 300, 200), pen(0, 300, 300, 300)];
    expect(erase(sheet(a, b, c), 150, 180, 150, 220, 5, true).strokes).toEqual([a, c]);
  });
  it('everything of a line leaves nothing', () => { expect(erase(sheet(pen(100, 100, 120, 100)), 90, 100, 130, 100, 20, false).strokes).toEqual([]); });
});

describe('selecting', () => {
  const [a, b, c] = [pen(100, 100, 200, 100), stroke('oval', 'cyan', 3, [300, 100, 400, 200]), stroke('marker', 'amber', 30, [80, 100, 420, 100])], d = sheet(a, b, c);
  it('by a loop takes what lies mostly inside', () => {
    expect(inside(d, [80, 60, 230, 60, 230, 140, 80, 140])).toEqual([a]);
    expect(inside(d, [280, 80, 420, 80, 420, 220, 280, 220])).toEqual([b]);
    expect(inside(d, [0, 0, 600, 0, 600, 400, 0, 400])).toEqual([a, b, c]);
    expect(inside(d, [0, 0, 5, 5])).toEqual([]);
  });
  it('by a click takes the pen line before the highlighter over it', () => { expect(find(d, 150, 101, 4)).toBe(a); expect(find(d, 250, 105, 4)).toBe(c); expect(find(d, 350, 150, 4)).toBeNull(); });
  it('moves and scales, and everything else stays the same', () => {
    const r = change(d, [a], (s) => move(s, 10, 20));
    expect(r.ink.strokes[0]).toBe(r.picked[0]);
    expect(r.ink.strokes.slice(1)).toEqual([b, c]);
    expect(r.picked[0].at).toEqual([110, 120, 210, 120]);
    const k = scale(a, 100, 100, 2);
    expect([k.at, k.size]).toEqual([[100, 100, 300, 100], 8]);
    expect(swap(d, new Map([[a, null]])).strokes).toEqual([b, c]);
    expect(boxOfAll([])).toBeNull();
  });
});

describe('the file', () => {
  const some = (): Ink => ({ ...sheet(stroke('pen', 'white', 3, wave(40), Array.from({ length: 40 }, (_, i) => 0.2 + i / 60)), stroke('marker', '#ff7a3d', 22, [10, 10, 90, 12]), stroke('arrow', 'lime', 3, [5, 5, 80, 60])), paper: 'dark', lines: 'dots' });
  it('opens and saves without changing a letter', () => {
    const text = writeInk(some()), r = readInk(text);
    expect([r.odd, r.newer]).toEqual([0, false]);
    expect(r.drawing).toEqual(some());
    expect(writeInk(r.drawing)).toBe(text);
    expect(text.split('\n').filter((l) => l.includes('"tool"'))).toHaveLength(3); // one stroke, one line
  });
  it('keeps what it does not understand', () => {
    const raw = { v: 1, w: 500, h: 400, mood: 'calm', strokes: [{ tool: 'spray', at: [1, 2] }, { tool: 'pen', color: 'white', size: 3, at: [1, 2, 3, 4], made: 'today' }, { tool: 'pen', color: 'white', size: 3, at: [1, 2, 3] }, 7] };
    const r = readInk(JSON.stringify(raw)), back = JSON.parse(writeInk(r.drawing));
    expect([r.odd, strokesOf(r.drawing).length]).toEqual([3, 1]);
    expect(back.strokes).toEqual(raw.strokes);
    expect(back.mood).toBe('calm');
  });
  it('says when it is damaged, too big, or not ink at all', () => {
    for (const bad of ['', '{"v":1,"strokes":[', '[]', '{"v":1}', '{"strokes":[]}']) expect(() => readInk(bad)).toThrow();
    expect(() => readInk(JSON.stringify({ v: 1, strokes: Array(50_001).fill(0) }))).toThrow(/too many/);
  });
  it('from a newer app keeps its number', () => { const r = readInk('{"v":7,"strokes":[]}'); expect(r.newer).toBe(true); expect(JSON.parse(writeInk(r.drawing)).v).toBe(7); });
  it('puts wild numbers back in bounds', () => { const r = readInk(JSON.stringify({ v: 1, w: 1e9, h: -4, strokes: [{ tool: 'pen', color: 'white', size: 1e9, at: [1e12, 0, 2, 3], press: [9, -1] }] })).drawing; expect([r.w, r.h]).toEqual([TALLEST, 20]); expect(strokesOf(r)[0]).toMatchObject({ size: 400, at: [1e5, 0, 2, 3], press: [1, 0] }); });
});

describe('the picture for other apps', () => {
  it('has paper behind light ink, clear paper on request, and darker colours for print', () => {
    const svg = svgOf(sheet(pen(10, 10, 90, 90)), 'A <b> & "c"');
    expect(svg).toContain('A &lt;b&gt; &amp; &quot;c&quot;, 1 line');
    expect(svg).toContain('class="sheet"');
    expect(svg).toContain(`#print:target~.white{color:${ON_WHITE.white}}`);
    expect(svg).not.toMatch(/<script|href|on\w+=/);
    expect(new DOMParser().parseFromString(svg, 'image/svg+xml').querySelectorAll('path')).toHaveLength(1);
  });
  it('over a picture is as big as the picture and has no paper', () => { const svg = svgOf({ ...sheet(pen(10, 10, 90, 90)), paper: 'none' }); expect(svg).toContain('viewBox="0 0 1200 700"'); expect(svg).not.toContain('rect'); });
  it('is dark ink on white paper, and highlighter stays bright', () => { expect([inkHex(pen(0, 0), true), inkHex(pen(0, 0), false), inkHex({ tool: 'marker', color: 'amber' }, true)]).toEqual([ON_WHITE.white, HEX.white, HEX.amber]); });
  it('uses the colours of the app', () => { const css = readFileSync('src/styles/tokens.css', 'utf8'); for (const c of COLORS) expect(css).toContain(`--c-${c}: ${HEX[c]};`); });
});

describe('the studio', () => {
  let s: InkStudio, got: Ink | null;
  beforeEach(() => { got = null; s = new InkStudio(new App(new MemoryStorage(), new WebHost()), EMPTY, { onChange: (d) => { got = d; } }); s.screen.value = { w: 1000, h: 600 }; s.fit(); });
  it('takes back every step and does it again', () => {
    const all = [writeInk(s.now)], does = [() => s.draw(pen(100, 100, 200, 100)), () => s.draw(pen(100, 200, 200, 200)), () => { s.all(); s.moveBy(10, 0); }, () => s.paint('rose'), () => s.thicker(1), () => s.duplicate(), () => s.resize(1.5), () => s.layer(false), () => s.delete(), () => s.sheet({ paper: 'white', lines: 'lines' }), () => s.clear()];
    for (const f of does) { f(); all.push(writeInk(s.now)); expect(all.at(-1)).not.toBe(all.at(-2)); }
    for (let i = all.length - 2; i >= 0; i--) { s.undo(); expect(writeInk(s.now)).toBe(all[i]); }
    s.undo();
    for (let i = 1; i < all.length; i++) { s.redo(); expect(writeInk(s.now)).toBe(all[i]); }
    expect(got).toBe(s.now);
  });
  it('pastes beside the copy, and in the middle when that is far away', () => {
    s.draw(pen(100, 100, 200, 100));
    s.all(); s.copy(); s.paste();
    expect(strokesOf(s.now)[1].at).toEqual([124, 124, 224, 124]);
    s.setView({ x: 0, y: -4000, zoom: 1 });
    s.sheet({ lines: 'dots' });
    s.commit({ ...s.now, h: 9000 }, 'Longer');
    s.setView({ x: 0, y: -5000, zoom: 1 });
    s.paste();
    expect(boxOf(s.picked.value[0]).y).toBeGreaterThan(5000);
  });
  it('draws a shape and works on it with the keyboard alone', () => {
    s.use('shape', 'box'); s.place('box');
    expect([strokesOf(s.now)[0].tool, s.picked.value.length, s.tool.value]).toEqual(['box', 1, 'select']);
    s.draw(pen(10, 10, 20, 20)); s.next(1);
    expect(s.picked.value).toEqual([strokesOf(s.now)[0]]);
    s.next(1); expect(s.picked.value).toEqual([strokesOf(s.now)[1]]);
    s.next(1); expect(s.picked.value).toEqual([strokesOf(s.now)[0]]);
  });
  it('comes nearer around the pointer and never loses the sheet', () => {
    const before = s.at(300, 200);
    s.zoomAt(2, 300, 200);
    expect(s.at(300, 200).map(Math.round)).toEqual(before.map(Math.round));
    s.setView({ x: 1e6, y: -1e6, zoom: 1e4 });
    expect(s.view.value.x).toBeLessThan(1000);
    expect(s.view.value.y + s.now.h * s.view.value.zoom).toBeGreaterThan(0);
  });
  it('that may only look changes nothing', () => { const r = new InkStudio(s.app, sheet(pen(1, 1, 50, 50)), { readOnly: true }); r.all(); r.delete(); r.sheet({ paper: 'dark' }); r.clear(); r.use('pen'); expect([r.now.strokes.length, r.now.paper, r.tool.value]).toEqual([1, 'clear', 'select']); });
});

describe('on a page', () => {
  let store: MemoryStorage, app: App, page: string;
  const names = async (p = page) => (await store.files(p)).map((f) => f.name);
  const words = async (p = page) => (await store.readPage(p)).text;
  const text = async (name: string, p = page) => (await fetch(store.fileUrl(p, name))).text();
  const file = (o: Partial<Source> = {}) => new InkFile(app, { page, ...o });
  const one = sheet(pen(100, 100, 200, 160)), two = add(one, [pen(100, 300, 200, 360)]);
  beforeEach(async () => {
    vi.stubGlobal('fetch', async (url: string) => { const b = resolveObjectURL(url); return b ? new Response(await b.arrayBuffer()) : new Response(null, { status: 404 }); });
    store = new MemoryStorage();
    app = new App(store, new WebHost());
    importing(app);
    const s = await store.createSection(await store.createNotebook('N'), 'S');
    page = (await store.createPage(s, 'P', 'rich', 'Words\n\n![](files/sea.png)\n\n![](files/sea.png)\n')).ref;
    await app.start();
    for (const t of app.tabs.value) await app.closeTab(t.key);
  });
  afterEach(() => { editors.clear(); });

  it('is two files and a line, and its picture is saved with every change', async () => {
    const d = file();
    await d.open();
    d.rename('Heat flow');
    d.change(one);
    expect(await d.save()).toBe(true);
    expect(await names()).toEqual(['Heat flow.ink.json', 'Heat flow.ink.svg']);
    expect(await words()).toMatch(/\n!\[Heat flow\]\(files\/Heat%20flow\.ink\.svg\)<!--scifi \{"type":"ink","file":"Heat flow\.ink\.json"\}-->\n$/);
    d.change(two);
    await d.save();
    expect((await text('Heat flow.ink.svg')).match(/<path/g)).toHaveLength(2);
    expect(readInk(await text('Heat flow.ink.json')).drawing).toEqual(two);
    expect(await d.close(two)).toBe(true);
  });
  it('left empty it is nothing', async () => {
    const d = file();
    await d.open();
    d.change(one); await d.save();
    expect(await d.close({ ...one, strokes: [] })).toBe(true);
    expect(await names()).toEqual([]);
    expect(await store.trashList()).toHaveLength(2);
  });
  it('over a picture belongs to that one, and goes when it is wiped off', async () => {
    await app.openPage(page);
    const tab = app.active.value!, ed = richEditor({ text: await words(), page: { ref: () => page, storage: store, fileUrl: (n) => n, target: () => null, address: () => '' }, label: 'P', onEdit: () => tab.session.edit(() => ed.text()) });
    editors.set(tab.key, ed);
    const over = { src: 'sea.png', w: 1200, h: 800, nth: 1 }, blank: Ink = { ...EMPTY, paper: 'none' }, d = file({ name: 'Ink on sea', over, start: blank });
    await d.open();
    const drawn = add(blank, [pen(10, 10, 90, 90)]);
    expect(await d.close(drawn)).toBe(true);
    const lines = () => ed.text().split('\n').filter((l) => l.startsWith('!'));
    expect(lines()).toEqual(['![](files/sea.png)', '![](files/sea.png)<!--scifi {"ink":"Ink on sea.ink.json"}-->']);
    expect(await names()).toEqual(['Ink on sea.ink.json', 'Ink on sea.ink.svg']);
    const again = file({ name: 'Ink on sea', over, file: 'Ink on sea.ink.json', src: 'Ink on sea.ink.svg' });
    const was = await again.open();
    expect(was.strokes.filter(isStroke)).toHaveLength(1);
    expect(await again.close({ ...was, strokes: [] })).toBe(true);
    expect(lines()).toEqual(['![](files/sea.png)', '![](files/sea.png)']);
    expect(await names()).toEqual([]);
  });
  it('changed in another window: both stay', async () => {
    const d = file();
    await d.open(); d.change(one); await d.save(); await d.close(one);
    const e = file({ file: 'Ink drawing.ink.json', src: 'Ink drawing.ink.svg' });
    await e.open();
    await store.writeFile(page, 'Ink drawing.ink.json', writeInk(sheet(stroke('oval', 'rose', 3, [10, 10, 90, 90]))), true);
    expect(await e.close(two)).toBe(true);
    expect((await names()).filter((n) => n.endsWith('.json')).sort()).toEqual([expect.stringMatching(/my changes\.ink\.json$/), 'Ink drawing.ink.json']);
  });
  it('that can’t be saved stays open and says why', async () => {
    const d = file();
    await d.open();
    const write = vi.spyOn(store, 'writeFile').mockRejectedValue(new StoreError('io', 'The disk is full.'));
    expect(await d.close(one)).toBe(false);
    expect(d.why.value).toBe('The disk is full.');
    write.mockRestore();
    expect(await d.close(one)).toBe(true);
  });
});

it('on a picture the pen starts in a colour that is seen there, and each place keeps its own', () => {
  const app = new App(new MemoryStorage(), new WebHost()), over = new InkStudio(app, { ...EMPTY, paper: 'none' });
  expect(over.habits.value.pen.color).toBe('rose');
  over.set('pen', { color: 'lime' });
  expect([new InkStudio(app, EMPTY).habits.value.pen.color, new InkStudio(app, { ...EMPTY, paper: 'none' }).habits.value.pen.color]).toEqual(['white', 'lime']);
});
