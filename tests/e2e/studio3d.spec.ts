// The 3D studio in the real window: drawn with real mouse movements, saved to real files, and read back.
import { expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { throwaway } from '../../tools/launch.mjs';
import { EXAMPLES } from '../../src/features/studio3d/examples';
import { readScene, writeScene } from '../../src/features/studio3d/file';
import { EMPTY, insert, room, type Scene, type Shape, type Sketch } from '../../src/features/studio3d/model';
import { act, files, make, open, peek, png, put, read, SMALL, snap, start, state, test, words } from './help';

const DIR = 'Physics/Waves', HERE = { ...SMALL, section: DIR };
const shelf = (more: Record<string, string | Buffer> = {}) => put(throwaway('notes'), { [`${DIR}/Doppler.txt`]: 'pitch\n', ...more });
const studio = (page: Page) => page.locator('.studio');
const stage = (page: Page) => page.locator('.studio-stage');
const tool = (page: Page, id: string) => page.locator(`.studio-tools [data-tool=${id}]`);
const scenes = (page: Page) => page.locator('.page:not([hidden]) .is-scene');
const box = (s: Scene = EMPTY) => insert(s, [{ kind: 'box', at: [0, 1, 0], size: [2, 2, 2] }]).scene;
const line = (name: string) => `![${name}](files/${encodeURI(name)}.scene.png)<!--scifi {"type":"scene","file":"${name}.scene.json"}-->\n`;
/** A page with one drawing on it. */
const drawn = (page: string, s: Scene, name = 'Thing') => ({ [`${DIR}/${page}/page.md`]: line(name), [`${DIR}/${page}/files/${name}.scene.json`]: writeScene(s), [`${DIR}/${page}/files/${name}.scene.png`]: png() });
const sceneOf = (ref: string) => readScene(read(ref)).scene;
/** A place on the stage, from 0 to 1. */
async function spot(page: Page, x: number, y: number): Promise<[number, number]> { const b = (await stage(page).boundingBox())!; return [b.x + b.width * x, b.y + b.height * y]; }
async function drag(page: Page, points: [number, number][], steps = 6) {
  await page.mouse.move(...points[0]);
  await page.mouse.down();
  for (const p of points.slice(1)) await page.mouse.move(...p, { steps });
  await page.mouse.up();
}
const ready = (page: Page) => expect(page.locator('.studio-ball')).toBeVisible({ timeout: 20000 });
const leave = async (page: Page) => { await page.getByRole('button', { name: 'Done' }).click(); await expect(studio(page)).toHaveCount(0); };
/** Count every 3D picture the window opens from now on, and those that still hold on to the graphics card. */
const watch = (page: Page) => page.evaluate(() => {
  const all: WebGLRenderingContext[] = ((window as any).seen3d = []), was = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...more: unknown[]) {
    const c = (was as any).call(this, kind, ...more);
    if (/^webgl/.test(kind) && c && !all.includes(c)) all.push(c);
    return c;
  } as never;
});
const alive = (page: Page) => page.evaluate(() => { const l = (window as any).seen3d as WebGLRenderingContext[]; return { all: l.length, alive: l.filter((c) => !c.isContextLost()).length }; });
/** How many different colours a picture has: a black or empty one has few. */
const colours = (page: Page, css: string) => page.locator(css).evaluate((e: HTMLImageElement) => { const c = document.createElement('canvas'); c.width = 60; c.height = 40; const g = c.getContext('2d')!; g.drawImage(e, 0, 0, 60, 40); const d = g.getImageData(0, 0, 60, 40).data, s = new Set<number>(); for (let i = 0; i < d.length; i += 4) s.add((d[i] >> 4) << 12 | (d[i + 1] >> 4) << 8 | (d[i + 2] >> 4) << 4 | d[i + 3] >> 4); return s.size; });

test('draw, pull up, save, see it in the page, open it again unchanged, and take it out as a model', async () => {
  const out = throwaway('out'), bad: string[] = [];
  const { page, home } = await start({ home: shelf(), settings: HERE, env: { SCIFINOTES_SAVE_TO: out } });
  page.on('console', (m) => { if (m.type() === 'error') bad.push(m.text()); });
  page.on('pageerror', (e) => bad.push(String(e)));
  await open(page, 'Doppler');
  await make(page, 'Lab');
  await page.keyboard.type('Before');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/3d');
  await page.keyboard.press('Enter');
  await ready(page);
  await snap(page, '3d-first');
  // An outline on the ground becomes a solid by itself.
  await page.getByRole('button', { name: 'Pull a sketch up' }).click();
  await page.getByRole('radio', { name: 'Rectangle' }).click();
  await drag(page, [await spot(page, 0.35, 0.62), await spot(page, 0.5, 0.6), await spot(page, 0.65, 0.62)]);
  const top = page.locator('[data-handle=pull]');
  await expect(top).toBeVisible();
  await expect(tool(page, 'select')).toHaveAttribute('aria-pressed', 'true');
  const file = `${DIR}/Lab/files/3D drawing.scene.json`;
  await expect.poll(() => peek(file)).toContain('"sketch"');
  const before = (sceneOf(file).things[0] as Sketch).pull, b = (await top.boundingBox())!, at: [number, number] = [b.x + b.width / 2, b.y + b.height / 2];
  await drag(page, [at, [at[0], at[1] - 90]], 10);
  await page.getByRole('textbox', { name: 'Name of the drawing' }).fill('Tower');
  await page.keyboard.press('Enter');
  await snap(page, '3d-pulled');
  await leave(page);
  // On the page it is a picture, on the disk two files anybody can read.
  await expect(scenes(page).locator('img')).toBeInViewport({ ratio: 0.6 });
  await expect.poll(() => colours(page, '.page:not([hidden]) .is-scene img')).toBeGreaterThan(8);
  await expect(words(page)).toBeFocused();
  await expect(state(page)).toHaveText(/^Saved/);
  expect(read(`${DIR}/Lab/page.md`)).toMatch(/^Before\n\n!\[Tower\]\(files\/3D%20drawing\.scene\.png\)<!--scifi \{"type":"scene","file":"3D drawing\.scene\.json"/);
  const s = sceneOf(file), solid = s.things[0] as Sketch, size = room(solid)!;
  expect(solid.pull).toBeGreaterThan(before + 0.5);
  expect((solid.pull * 2) % 1).toBe(0);
  const text = read(file), png_ = fs.readFileSync(path.join(home, DIR, 'Lab/files/3D drawing.scene.png'));
  expect(text).toMatch(/^\{\n {2}"v": 1,\n {2}"unit": "cm"/);
  await snap(page, '3d-in-page');
  // Opened and closed again, nothing is written.
  await scenes(page).locator('img').dblclick();
  await ready(page);
  await expect(page.getByRole('button', { name: 'Undo (Ctrl+Z)' })).toBeDisabled();
  await page.getByRole('button', { name: 'Save as another file' }).click();
  await page.getByRole('menuitem', { name: /for other apps/ }).click();
  await expect.poll(() => files(out)).toEqual(['Tower.glb']);
  await page.getByRole('button', { name: 'Save as another file' }).click();
  await page.getByRole('menuitem', { name: /3D printing/ }).click();
  await expect.poll(() => files(out).sort()).toEqual(['Tower.glb', 'Tower.stl']);
  await leave(page);
  expect(read(file)).toBe(text);
  expect(fs.readFileSync(path.join(home, DIR, 'Lab/files/3D drawing.scene.png')).equals(png_)).toBe(true);
  // The .glb says the same size as the drawing, in metres; the .stl in millimetres with Z up.
  const g = fs.readFileSync(path.join(out, 'Tower.glb')), n = g.readUInt32LE(12), j = JSON.parse(g.toString('utf8', 20, 20 + n));
  expect([g.toString('latin1', 0, 4), g.readUInt32LE(4), g.readUInt32LE(8)]).toEqual(['glTF', 2, g.length]);
  const scale = (n: number): number => { const up = j.nodes.findIndex((o: { children?: number[] }) => o.children?.includes(n)); return Math.hypot(...(j.nodes[n].matrix ?? [1]).slice(0, 3)) * (up < 0 ? 1 : scale(up)); };
  const p = j.accessors[j.meshes[0].primitives[0].attributes.POSITION], by = scale(j.nodes.findIndex((o: { mesh?: number }) => o.mesh === 0)), wide = [0, 1, 2].map((i) => (p.max[i] - p.min[i]) * by).sort((x, y) => x - y), want = [0, 1, 2].map((i) => (size.max[i] - size.min[i]) / 100).sort((x, y) => x - y);
  wide.forEach((v, i) => expect(v).toBeCloseTo(want[i], 5));
  const t = fs.readFileSync(path.join(out, 'Tower.stl')), z: number[] = [];
  expect(t.length).toBe(84 + t.readUInt32LE(80) * 50);
  for (let i = 0; i < t.readUInt32LE(80); i++) for (let k = 0; k < 3; k++) z.push(t.readFloatLE(84 + i * 50 + 12 + k * 12 + 8));
  expect(Math.max(...z) - Math.min(...z)).toBeCloseTo((size.max[1] - size.min[1]) * 10, 2);
  expect(bad).toEqual([]);
});

test('every tool, with the mouse and with the keyboard, and Undo back to nothing', async () => {
  const { page } = await start({ home: shelf({ [`${DIR}/Lab/page.md`]: 'x\n' }), settings: HERE });
  await open(page, 'Lab');
  await page.keyboard.press('Control+Shift+d');
  await ready(page);
  const file = `${DIR}/Lab/files/3D drawing.scene.json`, count = async (n: number) => expect.poll(() => (peek(file) ? sceneOf(file).things.length : 0)).toBe(n);
  // A shape by a click, one from the keyboard, moved by arrows.
  await page.keyboard.press('b');
  await page.mouse.click(...(await spot(page, 0.4, 0.62)));
  await count(1);
  await page.keyboard.press('b');
  await page.keyboard.press('Enter');
  await count(2);
  const was = sceneOf(file).things[1].at;
  for (let i = 0; i < 4; i++) await page.keyboard.press('PageUp');
  await expect.poll(() => sceneOf(file).things[1].at[1]).toBe(was[1] + 2);
  await page.keyboard.press('d'); // put it down again
  await expect.poll(() => sceneOf(file).things[1].at[1]).toBe(was[1]);
  // A line in the air, a turned vase, a label.
  await page.keyboard.press('p');
  await drag(page, [await spot(page, 0.2, 0.3), await spot(page, 0.25, 0.2), await spot(page, 0.3, 0.32), await spot(page, 0.36, 0.2)]);
  await count(3);
  await page.keyboard.press('w');
  const yellow = await spot(page, 0.5, 0.5);
  await drag(page, [[yellow[0] + 60, yellow[1] + 60], [yellow[0] + 90, yellow[1] + 20], [yellow[0] + 50, yellow[1] - 30], [yellow[0] + 80, yellow[1] - 90]], 8);
  await count(4);
  await page.keyboard.press('Escape');
  await page.keyboard.press('t');
  await page.mouse.click(...(await spot(page, 0.4, 0.6)));
  await expect(page.getByRole('textbox', { name: 'Words of the label' })).toBeFocused();
  await page.keyboard.type('Ctrl letters bpe are words here');
  await page.keyboard.press('Enter');
  await count(5);
  expect((sceneOf(file).things[4] as { text: string }).text).toBe('Ctrl letters bpe are words here');
  await snap(page, '3d-tools');
  // Everything into one group, a colour, a copy; and all the way back.
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+g');
  await count(1);
  await page.keyboard.press('Control+d');
  await count(2);
  const undo = page.locator('.studio-top').getByRole('button', { name: /^Undo/ });
  let steps = 0;
  while (await undo.isEnabled()) { await page.keyboard.press('Control+z'); if (++steps > 40) throw new Error('Undo never ends'); }
  await count(0);
  expect(steps).toBeGreaterThanOrEqual(9); // four steps up in a row count as one
  for (let i = 0; i < steps; i++) await page.keyboard.press('Control+y');
  await expect(page.locator('.studio-top').getByRole('button', { name: /^Redo/ })).toBeDisabled();
  await count(2);
  await page.keyboard.press('Control+Enter');
  await expect(studio(page)).toHaveCount(0);
  await expect.poll(() => peek(`${DIR}/Lab/page.md`)).toContain('3D drawing.scene.json');
});

test('ten drawings in one page never use more than one 3D picture at a time', async () => {
  const list = Array.from({ length: 10 }, (_, i) => `Shape ${i + 1}`), things: Record<string, string | Buffer> = { [`${DIR}/Many/page.md`]: list.map(line).join('\n') };
  for (const n of list) { things[`${DIR}/Many/files/${n}.scene.json`] = writeScene(EXAMPLES[1].make()); things[`${DIR}/Many/files/${n}.scene.png`] = png(); }
  const { page } = await start({ home: shelf(things), settings: HERE });
  await open(page, 'Many');
  await expect(scenes(page)).toHaveCount(10);
  await watch(page);
  expect(await alive(page)).toEqual({ all: 0, alive: 0 });
  for (let i = 0; i < 10; i++) {
    const s = scenes(page).nth(i);
    await s.scrollIntoViewIfNeeded();
    await s.hover();
    await s.locator('.scene-look').click();
    await expect(s.locator('.scene-live canvas')).toBeVisible();
    await expect(page.locator('canvas.stage-3d')).toHaveCount(1);
    expect((await alive(page)).alive).toBeLessThanOrEqual(1);
  }
  const b = (await scenes(page).nth(9).locator('.scene-live').boundingBox())!;
  await drag(page, [[b.x + 60, b.y + 60], [b.x + 120, b.y + 50]]);
  await snap(page, '3d-look-around');
  await expect(state(page)).toHaveText(/^Saved/);
  // From there straight into the studio, and back: nothing is left behind.
  await scenes(page).nth(9).locator('.scene-live').dblclick();
  await ready(page);
  expect((await alive(page)).alive).toBe(1);
  await leave(page);
  await expect.poll(async () => (await alive(page)).alive).toBe(0);
  expect((await alive(page)).all).toBeGreaterThan(10);
  expect(read(`${DIR}/Many/page.md`)).toBe(things[`${DIR}/Many/page.md`]);
});

test('closing the window saves the open drawing, and a crash keeps the last good one', async () => {
  const home = shelf(drawn('Lab', box())), file = `${DIR}/Lab/files/Thing.scene.json`, first = await start({ home, settings: HERE });
  await open(first.page, 'Lab');
  await scenes(first.page).locator('img').dblclick();
  await ready(first.page);
  await first.page.keyboard.press('b');
  await first.page.keyboard.press('Enter');
  await first.close(); // at once, before it was saved by itself
  expect(readScene(fs.readFileSync(path.join(home, file), 'utf8')).scene.things).toHaveLength(2);
  const picture = fs.readFileSync(path.join(home, DIR, 'Lab/files/Thing.scene.png'));
  expect(picture.equals(png())).toBe(false);
  const again = await start({ home, settings: HERE });
  await open(again.page, 'Lab');
  await scenes(again.page).locator('img').dblclick();
  await ready(again.page);
  await again.page.keyboard.press('b');
  await again.page.keyboard.press('Enter');
  await expect.poll(() => sceneOf(file).things.length).toBe(3);
  await again.page.keyboard.press('Enter');
  await again.kill();
  expect([3, 4]).toContain(readScene(fs.readFileSync(path.join(home, file), 'utf8')).scene.things.length);
  expect(files(path.join(home, DIR, 'Lab/files')).filter((f) => !/^Thing\.scene\.(json|png)$/.test(f))).toEqual([]);
});

test('models from other programs: in by the picker, refused when they are damaged, and along with a copy to another page', async () => {
  const cube = 'o Cube\nv 0 0 0\nv 4 0 0\nv 4 2 0\nv 0 2 0\nv 0 0 3\nv 4 0 3\nv 4 2 3\nv 0 2 3\nf 4 3 2 1\nf 5 6 7 8\nf 1 2 6 5\nf 3 4 8 7\nf 2 3 7 6\nf 1 5 8 4\n';
  const from = throwaway('from'), good = path.join(from, 'gear.obj'), bad = path.join(from, 'broken.glb');
  fs.writeFileSync(good, cube);
  fs.writeFileSync(bad, Buffer.from('glTF this is no model at all, only words'));
  const { page, home } = await start({ home: shelf({ [`${DIR}/Lab/page.md`]: 'Text\n', [`${DIR}/Other/page.md`]: 'Other\n' }), settings: HERE });
  await open(page, 'Lab');
  await page.keyboard.press('Control+Shift+d');
  await ready(page);
  const choose = async (f: string) => { const [c] = await Promise.all([page.waitForEvent('filechooser'), tool(page, 'model').click()]); await c.setFiles(f); };
  await choose(bad);
  await expect(page.locator('.toast')).toContainText('broken.glb');
  await choose(good);
  const file = `${DIR}/Lab/files/3D drawing.scene.json`;
  await expect.poll(() => (peek(file) ? sceneOf(file).things.map((t) => [t.kind, (t as Shape).size, (t as { file?: string }).file]) : 0)).toEqual([['model', [4, 2, 3], 'gear.obj']]);
  expect(files(path.join(home, DIR, 'Lab/files'))).not.toContain('broken.glb');
  await snap(page, '3d-model');
  await leave(page);
  expect(read(`${DIR}/Lab/files/gear.obj`)).toBe(cube);
  // The list of files shows one drawing, and says what the model is for.
  await act(page, 'files of this page');
  const list = page.getByRole('dialog').locator('li');
  await expect(list).toHaveCount(2);
  await expect(list.filter({ hasText: 'gear.obj' })).toContainText('Part of the drawing “3D drawing”');
  await snap(page, '3d-files');
  await page.keyboard.press('Escape');
  // Cut out of this page, pasted on another one: the drawing, its picture and the model go along.
  await scenes(page).locator('img').click();
  const html = await page.evaluate(() => { const d = new DataTransfer(); document.activeElement!.dispatchEvent(new ClipboardEvent('copy', { clipboardData: d, bubbles: true, cancelable: true })); return { html: d.getData('text/html'), text: d.getData('text/plain') }; });
  await open(page, 'Other');
  await words(page).click();
  await words(page).evaluate((e, { html, text }) => { const d = new DataTransfer(); d.setData('text/html', html); d.setData('text/plain', text); e.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, html);
  await expect.poll(() => files(path.join(home, DIR, 'Other/files')).sort()).toEqual(['3D drawing.scene.json', '3D drawing.scene.png', 'gear.obj']);
  await expect(scenes(page).locator('img')).toBeVisible();
  await scenes(page).locator('img').dblclick();
  await ready(page);
  await expect(page.locator('.thing')).toHaveCount(1);
  await expect(page.locator('.studio')).not.toContainText('missing');
  await leave(page);
});

test('a damaged drawing is left alone, a newer one is only shown, and a lost picture is made again', async () => {
  const newer = `${JSON.stringify({ v: 99, unit: 'cm', things: [{ id: 't1', name: 'Box', kind: 'box', at: [0, 1, 0], size: [2, 2, 2] }, { id: 't2', kind: 'hologram', at: [0, 0, 0] }] }, null, 2)}\n`;
  const home = shelf({ ...drawn('Bad', box()), ...drawn('Lost', box()), ...drawn('Newer', box()) });
  put(home, { [`${DIR}/Bad/files/Thing.scene.json`]: '{ "v": 1, "things": [ {', [`${DIR}/Newer/files/Thing.scene.json`]: newer });
  fs.rmSync(path.join(home, DIR, 'Lost/files/Thing.scene.png'));
  const { page } = await start({ home, settings: HERE });
  await open(page, 'Bad');
  await scenes(page).locator('img').dblclick();
  await expect(page.getByRole('heading', { name: 'This drawing can’t be opened' })).toBeVisible({ timeout: 20000 });
  await snap(page, '3d-damaged');
  await page.getByRole('button', { name: 'Back to the page' }).click();
  expect(read(`${DIR}/Bad/files/Thing.scene.json`)).toBe('{ "v": 1, "things": [ {');
  await open(page, 'Newer');
  await scenes(page).locator('img').dblclick();
  await ready(page);
  await expect(page.locator('.studio-state')).toHaveText('Only to look at');
  await expect(page.locator('.studio-tools')).toHaveCount(0);
  await snap(page, '3d-newer');
  await page.keyboard.press('Delete');
  await leave(page);
  expect(read(`${DIR}/Newer/files/Thing.scene.json`)).toBe(newer);
  await open(page, 'Lost');
  await expect(scenes(page)).toContainText('The picture of this drawing is missing');
  await snap(page, '3d-lost');
  await page.getByRole('button', { name: 'Open the drawing' }).click();
  await ready(page);
  await leave(page);
  await expect(scenes(page).locator('img')).toBeVisible();
  expect(fs.existsSync(path.join(home, DIR, 'Lost/files/Thing.scene.png'))).toBe(true);
});

test('with fingers: one places and draws, two look around', async () => {
  const { page } = await start({ home: shelf(drawn('Lab', box())), settings: { bounds: { x: 900, y: 420, w: 460, h: 560 }, section: DIR } });
  await act(page, 'Lab');
  await scenes(page).locator('img').dblclick();
  await ready(page);
  const cdp = await page.context().newCDPSession(page), touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', l: [number, number][]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: l.map(([x, y], id) => ({ x, y, id })) });
  const file = `${DIR}/Lab/files/Thing.scene.json`, [x, y] = await spot(page, 0.5, 0.5);
  await touch('touchStart', [[x - 40, y]]);
  await touch('touchStart', [[x - 40, y], [x + 40, y]]);
  for (let i = 1; i <= 6; i++) await touch('touchMove', [[x - 40 - i * 8, y + i * 3], [x + 40 + i * 8, y + i * 3]]);
  await touch('touchEnd', []);
  await expect(page.locator('.studio-top').getByRole('button', { name: /^Undo/ })).toBeDisabled();
  await tool(page, 'draw').click();
  const a = await spot(page, 0.2, 0.75);
  await touch('touchStart', [a]);
  for (let i = 1; i <= 8; i++) await touch('touchMove', [[a[0] + i * 20, a[1] - (i % 2) * 30]]);
  await touch('touchEnd', []);
  await expect.poll(() => sceneOf(file).things.length).toBe(2);
  await snap(page, '3d-fingers');
  await leave(page);
});
