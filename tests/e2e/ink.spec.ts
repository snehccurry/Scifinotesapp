// Ink in the real window: drawn with real mouse movements, saved to real files, and read back.
import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { throwaway } from '../../tools/launch.mjs';
import { readInk, writeInk } from '../../src/features/ink/file';
import { add, EMPTY, stroke, strokesOf } from '../../src/features/ink/model';
import { files, make, open, peek, png, put, read, SMALL, snap, start, state, title, words } from './help';

const DIR = 'Physics/Waves', HERE = { ...SMALL, section: DIR };
const shelf = (more: Record<string, string | Buffer> = {}) => put(throwaway('notes'), { [`${DIR}/Doppler.txt`]: 'pitch\n', ...more });
const studio = (page: Page) => page.locator('.studio.is-ink');
const inks = (page: Page) => page.locator('.page:not([hidden]) .is-ink');
const inkOf = (ref: string) => strokesOf(readInk(read(ref)).drawing);
const ready = (page: Page) => expect(page.locator('.ink-sheet')).toBeVisible({ timeout: 20000 });
const leave = async (page: Page) => { await page.getByRole('button', { name: 'Done' }).click(); await expect(studio(page)).toHaveCount(0); };
/** Points are in pixels from the corner of the sheet. */
async function draw(page: Page, points: number[][]) {
  const b = (await page.locator('.ink-sheet').boundingBox())!;
  for (const [i, [x, y]] of points.entries()) { await page.mouse.move(b.x + x, b.y + y, { steps: 4 }); if (!i) await page.mouse.down(); }
  await page.mouse.up();
}
/** What is on the glass itself: how many of its points have colour. */
const wet = (page: Page) => page.locator('.ink-canvas').first().evaluate((c: HTMLCanvasElement) => { const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 40) n++; return n; });

test('draw, rub out, undo, save, see it in the page, and open it again unchanged', async () => {
  const bad: string[] = [];
  const { page, home } = await start({ home: shelf(), settings: HERE });
  page.on('console', (m) => { if (m.type() === 'error') bad.push(m.text()); });
  page.on('pageerror', (e) => bad.push(String(e)));
  await make(page, 'Lab');
  await page.keyboard.type('Before');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/ink');
  await page.keyboard.press('Enter');
  await ready(page);
  const file = `${DIR}/Lab/files/Ink drawing.ink.json`;
  await draw(page, [[60, 60], [160, 100], [260, 60], [360, 100]]);
  await draw(page, [[60, 200], [360, 200]]);
  await expect.poll(() => (peek(file) ? inkOf(file).length : 0)).toBe(2);
  expect(await wet(page)).toBeGreaterThan(500);
  // Rub across the second line: it falls into two. Undo makes it one again.
  await page.keyboard.press('e');
  await draw(page, [[200, 170], [200, 230]]);
  await expect.poll(() => inkOf(file).length).toBe(3);
  await page.keyboard.press('Control+z');
  await expect.poll(() => inkOf(file).length).toBe(2);
  // A box, held square by Shift, then moved by the keyboard.
  await page.keyboard.press('s');
  await page.locator('.options').getByRole('radio', { name: 'Rectangle' }).click();
  await page.keyboard.down('Shift');
  await draw(page, [[420, 60], [500, 130]]);
  await page.keyboard.up('Shift');
  await expect.poll(() => inkOf(file).length).toBe(3);
  const [x1, y1, x2, y2] = inkOf(file)[2].at;
  expect(Math.abs(x2 - x1)).toBeCloseTo(Math.abs(y2 - y1), 1);
  // A loop round it takes hold of it alone.
  await page.keyboard.press('v');
  await draw(page, [[400, 40], [540, 40], [540, 160], [400, 160], [402, 50]]);
  await expect(page.locator('.ink-picked')).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => inkOf(file)[2].at[1]).toBeGreaterThan(y1);
  await snap(page, 'ink-studio');
  await page.getByRole('textbox', { name: 'Name of the drawing' }).fill('Beats');
  await page.keyboard.press('Enter');
  await leave(page);
  // On the page it is a picture without paper; on the disk two files anybody can read.
  await expect(inks(page).locator('img')).toBeInViewport({ ratio: 0.6 });
  await expect(words(page)).toBeFocused();
  await expect(state(page)).toHaveText(/^Saved/);
  expect(read(`${DIR}/Lab/page.md`)).toMatch(/^Before\n\n!\[Beats\]\(files\/Ink%20drawing\.ink\.svg\)<!--scifi \{"type":"ink","file":"Ink drawing\.ink\.json"\}-->\n/);
  expect(files(path.join(home, DIR, 'Lab/files'))).toEqual(['Ink drawing.ink.json', 'Ink drawing.ink.svg']);
  // Opened and closed without a change, both files stay byte for byte.
  const was = [read(file), read(file.replace('.json', '.svg'))];
  await inks(page).locator('img').dblclick();
  await ready(page);
  expect(await wet(page)).toBeGreaterThan(500);
  await page.keyboard.press('Control+Enter');
  await expect(studio(page)).toHaveCount(0);
  expect([read(file), read(file.replace('.json', '.svg'))]).toEqual(was);
  await snap(page, 'ink-in-page');
  expect(bad).toEqual([]);
});

test('ink on a picture lies over it, follows its crop, and comes off again; the picture itself never changes', async () => {
  const pic = png(400, 200);
  const { page, home } = await start({ home: shelf({ [`${DIR}/Sea/page.md`]: '![Sea](files/sea.png)\n\nend\n', [`${DIR}/Sea/files/sea.png`]: pic }), settings: HERE });
  await open(page, 'Sea');
  const block = page.locator('.page:not([hidden]) .is-image');
  await block.locator('img').click();
  await page.getByRole('button', { name: 'Draw on it' }).click();
  await ready(page);
  await draw(page, [[80, 60], [200, 120], [300, 60]]);
  await leave(page);
  const file = `${DIR}/Sea/files/Ink on sea.ink.json`;
  expect(inkOf(file)).toHaveLength(1);
  await expect.poll(() => read(`${DIR}/Sea/page.md`)).toContain('"ink":"Ink on sea.ink.json"');
  const over = block.locator('.ink-over');
  await expect(over).toBeVisible();
  const [a, b] = [(await block.locator('img').first().boundingBox())!, (await over.boundingBox())!];
  for (const k of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(a[k] - b[k])).toBeLessThan(1);
  await snap(page, 'ink-over');
  // In the full view too.
  await block.locator('img').first().dblclick();
  await expect(page.locator('.viewer .ink-over')).toBeVisible();
  await page.keyboard.press('Escape');
  await block.locator('img').first().click();
  await page.getByRole('toolbar', { name: 'Picture' }).getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Take the ink off' }).click();
  await expect(over).toHaveCount(0);
  await expect.poll(() => read(`${DIR}/Sea/page.md`)).not.toContain('ink');
  expect(fs.readFileSync(path.join(home, DIR, 'Sea/files/sea.png')).equals(pic)).toBe(true);
});

test('from the keyboard alone, on a page that gets its name while the studio opens', async () => {
  const { page } = await start({ home: shelf(), settings: HERE });
  await page.keyboard.press('Control+n');
  await expect(title(page)).toBeFocused();
  await page.keyboard.type('Keys');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+Shift+I');
  await ready(page);
  await page.keyboard.press('s');
  await page.keyboard.press('Enter');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Control+ArrowUp');
  await page.keyboard.press('4');
  await page.keyboard.press('Control+d');
  await page.keyboard.press('Control+Enter');
  await expect(studio(page)).toHaveCount(0);
  const l = inkOf(`${DIR}/Keys/files/Ink drawing.ink.json`);
  expect(l.map((s) => s.color)).toEqual(['rose', 'rose']);
  await expect(words(page)).toBeFocused();
});

test('a damaged drawing is left alone, and a lost picture is made again', async () => {
  const good = writeInk(add(EMPTY, [stroke('pen', 'white', 4, [50, 50, 200, 90, 300, 50])]));
  const line = (n: string) => `![${n}](files/${n}.ink.svg)<!--scifi {"type":"ink","file":"${n}.ink.json"}-->\n\n`;
  const { page } = await start({ home: shelf({ [`${DIR}/Old/page.md`]: line('A') + line('B'), [`${DIR}/Old/files/A.ink.json`]: '{"v":1,"strokes":[{"to', [`${DIR}/Old/files/B.ink.json`]: good }), settings: HERE });
  await open(page, 'Old');
  await expect(inks(page).locator('.media-card')).toHaveCount(2);
  await inks(page).first().getByRole('button', { name: 'Open the drawing' }).click();
  await expect(page.getByText(/damaged|can’t be read|can’t be opened/i).first()).toBeVisible();
  await snap(page, 'ink-damaged');
  expect(read(`${DIR}/Old/files/A.ink.json`)).toBe('{"v":1,"strokes":[{"to');
  await page.keyboard.press('Escape');
  await expect(studio(page)).toHaveCount(0);
  await inks(page).nth(1).getByRole('button', { name: 'Open the drawing' }).click();
  await ready(page);
  await leave(page);
  await expect(inks(page).nth(1).locator('img')).toBeVisible();
  expect(peek(`${DIR}/Old/files/B.ink.svg`)).toContain('<svg');
  expect(read(`${DIR}/Old/files/B.ink.json`)).toBe(good);
});
