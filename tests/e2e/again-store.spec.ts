// What was wiped, deleted or lost comes back, tried in the real window the way a person would try it.
import { expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { throwaway } from '../../tools/launch.mjs';
import { svgOf } from '../../src/features/ink/draw';
import { readInk, writeInk } from '../../src/features/ink/file';
import { add, EMPTY, stroke, strokesOf, type Ink } from '../../src/features/ink/model';
import { EXAMPLES } from '../../src/features/studio3d/examples';
import { readScene, writeScene } from '../../src/features/studio3d/file';
import { TauriStorage } from '../../src/storage/tauri';
import { act, files, invokeIn, make, open, past, peek, png, put, read, row, SMALL, snap, start, state, test, words } from './help';

const DIR = 'Physics/Waves', HERE = { ...SMALL, section: DIR, motion: 'less' };
const shelf = (more: Record<string, string | Buffer> = {}) => put(throwaway('notes'), { [`${DIR}/Doppler.txt`]: 'pitch\n', ...more });
const lines = (n: number): Ink => add(EMPTY, Array.from({ length: n }, (_, i) => stroke('pen', 'white', 4, [100, 80 + i * 40, 300, 100 + i * 40])));
const count = (text: string) => (text ? strokesOf(readInk(text).drawing).length : -1);
const panel = (page: Page) => page.locator('.dialog');
const done = async (page: Page) => { await page.getByRole('button', { name: 'Done' }).click(); await expect(page.locator('.studio')).toHaveCount(0); };
async function drawLine(page: Page, y: number) {
  const b = (await page.locator('.ink-sheet').boundingBox())!;
  await page.mouse.move(b.x + b.width * 0.2, b.y + b.height * y);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 0.5, b.y + b.height * (y + 0.05), { steps: 4 });
  await page.mouse.move(b.x + b.width * 0.8, b.y + b.height * y, { steps: 4 });
  await page.mouse.up();
}
/** Take everything away in a studio, and give it the time to save that too. */
async function wipe(page: Page) {
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await page.waitForTimeout(1200);
}
/** A time some days ago by the clock of the versions, and the name of a version of that time. */
const when = (days: number, h: number, m: number) => { const d = new Date(Date.now() - days * 86_400_000); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h, m)); };
const stamp = (d: Date, ext: string) => { const s = d.toISOString(); return `${s.slice(0, 10).replaceAll('-', '')}-${s.slice(11, 19).replaceAll(':', '')}-000.${ext}`; };

test('ink from another day that was wiped off a picture comes back by Ctrl+Z, and from the page history', async () => {
  const home = shelf({ [`${DIR}/Sea/page.md`]: 'Words\n\n![Sea](files/sea.png)\n', [`${DIR}/Sea/files/sea.png`]: png(480, 160) });
  const file = `${DIR}/Sea/files/Ink on sea.ink.json`;
  const ink = async (page: Page) => {
    await page.locator('.page:not([hidden]) .is-image img').first().click();
    await page.getByRole('button', { name: /Draw on it|Change the ink/ }).click();
    await expect(page.locator('.ink-sheet')).toBeVisible({ timeout: 20000 });
  };
  const first = await start({ home, settings: HERE });
  await open(first.page, 'Sea');
  await ink(first.page);
  for (const y of [0.2, 0.4, 0.6]) { await drawLine(first.page, y); await first.page.waitForTimeout(1100); }
  await done(first.page);
  await expect.poll(() => count(peek(file))).toBe(3);
  await first.close();

  const { page } = await start({ home, settings: HERE }), over = page.locator('.page:not([hidden]) .ink-over');
  await open(page, 'Sea');
  await expect(over).toBeVisible();
  await ink(page);
  await page.waitForTimeout(300);
  await wipe(page);
  await done(page);
  await expect(over).toHaveCount(0);
  await expect.poll(() => files(path.join(home, DIR, 'Sea/files'))).toEqual(['sea.png']);
  // In the trash it has its lines.
  const thrown = files(path.join(home, '.trash')).find((f) => /^[^/]+Ink on sea\.ink\.json$/.test(f))!;
  expect(count(read(`.trash/${thrown}`))).toBe(3);
  await page.keyboard.press('Control+z');
  await expect.poll(() => count(peek(file))).toBe(3);
  await expect(over).toBeVisible();
  await expect.poll(() => over.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  await expect(state(page)).toHaveText(/^Saved/);
  expect(read(`${DIR}/Sea/page.md`)).toContain('"ink":"Ink on sea.ink.json"');
  await snap(page, 'ink-back');

  // Wiped once more. The page history lists the drawing, though its file is gone.
  await ink(page);
  await page.waitForTimeout(300);
  await wipe(page);
  await done(page);
  await expect.poll(() => peek(file)).toBe('');
  await page.keyboard.press('Control+Shift+h');
  await panel(page).getByRole('button', { name: 'Ink on sea' }).click();
  await expect(panel(page).locator('.past-drawing')).toBeVisible();
  await snap(page, 'history-gone-drawing');
  await panel(page).getByRole('button', { name: 'Bring this back' }).click();
  await expect.poll(() => count(peek(file))).toBe(3);
  await expect(page.locator('.toast')).toContainText('It is not on the page: you find it in “Files of this page”.');
});

test('a new 3D drawing that was emptied and closed comes back by Ctrl+Z, with its picture', async () => {
  const { name, make: build } = EXAMPLES.find((e) => e.id === 'house')!, house = build();
  const { page, home } = await start({ home: shelf(), settings: HERE });
  await make(page, 'Lab');
  await page.keyboard.type('Before');
  await act(page, 'new 3D drawing');
  await expect(page.locator('.studio-ball')).toBeVisible({ timeout: 20000 });
  await page.locator('.start3d').getByRole('button', { name, exact: true }).click();
  const file = `${DIR}/Lab/files/${name}.scene.json`, things = () => (peek(file) ? readScene(read(file)).scene.things.length : -1);
  await expect.poll(things).toBe(house.things.length);
  await wipe(page);
  await expect.poll(things).toBe(0);
  await done(page);
  await expect.poll(() => files(path.join(home, DIR, 'Lab/files'))).toEqual([]);
  await page.keyboard.press('Control+z');
  await expect.poll(things).toBe(house.things.length);
  const img = page.locator('.page:not([hidden]) .is-scene img');
  await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(400);
});

test('the last full version before a wipe two days ago is still there after typing today', async () => {
  const full = 'My lecture notes. '.repeat(60) + '\n', at = when(2, 10, 20), ink = `${DIR}/Lab/.history/files/A.ink.json/`;
  const home = shelf({
    [`${DIR}/Lab/page.md`]: '\n', [`${DIR}/Lab/.history/${stamp(when(5, 9, 0), 'md')}`]: 'My\n', [`${DIR}/Lab/.history/${stamp(when(2, 10, 5), 'md')}`]: full,
    [`${DIR}/Lab/files/A.ink.json`]: writeInk(EMPTY), [ink + stamp(when(5, 9, 0), 'json')]: writeInk(lines(1)), [ink + stamp(when(2, 10, 5), 'json')]: writeInk(lines(9)),
  });
  for (const f of ['page.md', 'files/A.ink.json']) fs.utimesSync(path.join(home, DIR, 'Lab', f), at, at);
  const { page } = await start({ home, settings: HERE });
  await open(page, 'Lab');
  await words(page).click();
  await page.keyboard.type('hello');
  await expect.poll(() => read(`${DIR}/Lab/page.md`)).toBe('hello\n');
  expect(past(`${DIR}/Lab/.history`)).toEqual(['\n', full, 'My\n']);
  await new TauriStorage(invokeIn(page)).writeFile(`${DIR}/Lab`, 'A.ink.json', writeInk(lines(2)), true);
  expect(past(`${DIR}/Lab/.history/files/A.ink.json`).map(count)).toEqual([0, 9, 1]);
  // The panel offers the words of that day.
  await page.keyboard.press('Control+Shift+h');
  await panel(page).getByRole('option').nth(1).click();
  await expect(panel(page)).toContainText('My lecture notes.');
  await panel(page).getByRole('button', { name: 'Bring this back' }).click();
  await expect(words(page)).toContainText('My lecture notes.');
});

test('a picture goes back to its page when the list of the section was lost', async () => {
  const { page, home } = await start({ home: shelf({ [`${DIR}/Sea/page.md`]: 'Words\n', [`${DIR}/Sea/files/sea.png`]: png() }), settings: HERE });
  await new TauriStorage(invokeIn(page)).trashFile(`${DIR}/Sea`, 'sea.png');
  expect(files(path.join(home, DIR, 'Sea/files'))).toEqual([]);
  fs.rmSync(path.join(home, DIR, '.scifi.json'));
  await page.keyboard.press('Control+Shift+Delete');
  await panel(page).getByRole('button', { name: 'Put back' }).click();
  await expect(panel(page)).toContainText('“sea.png” is back in the files of “Sea”.');
  expect(files(path.join(home, DIR, 'Sea/files'))).toEqual(['sea.png']);
});

test('the Undo of a drawing works after its page got another name, and an Undo that can do nothing goes away', async () => {
  const house = EXAMPLES.find((e) => e.id === 'house')!.make(), of = (n: number) => writeInk(lines(n));
  const home = shelf({
    [`${DIR}/Lab/page.md`]: '![A](files/A.ink.svg)<!--scifi {"type":"ink","file":"A.ink.json"}-->\n', [`${DIR}/Lab/files/A.ink.json`]: of(1), [`${DIR}/Lab/files/A.ink.svg`]: svgOf(lines(1)),
    [`${DIR}/Lab/.history/files/A.ink.json/${stamp(when(2, 10, 5), 'json')}`]: of(3), [`${DIR}/Lab/files/House.scene.json`]: writeScene(house),
  });
  const { page } = await start({ home, settings: HERE });
  await open(page, 'Lab');
  await page.keyboard.press('Control+Shift+h');
  await panel(page).getByRole('button', { name: 'A', exact: true }).click();
  await expect(panel(page).locator('.past-drawing')).toBeVisible();
  await panel(page).getByRole('button', { name: 'Bring this back' }).click();
  await expect.poll(() => count(peek(`${DIR}/Lab/files/A.ink.json`))).toBe(3);
  const undo = page.locator('.toast').getByRole('button', { name: 'Undo' });
  await expect(undo).toBeVisible();
  const field = page.getByRole('textbox', { name: 'Page title' }).filter({ visible: true });
  await field.fill('Better name');
  await field.press('Enter');
  await expect.poll(() => count(peek(`${DIR}/Better name/files/A.ink.json`))).toBe(3);
  await undo.click();
  await expect.poll(() => count(read(`${DIR}/Better name/files/A.ink.json`))).toBe(1);

  await row(page, 'Doppler').focus();
  await page.keyboard.press('Delete');
  const said = page.locator('.toast', { hasText: '“Doppler” is in the trash.' });
  await expect(said).toBeVisible();
  await page.keyboard.press('Control+Shift+Delete');
  await panel(page).getByRole('button', { name: 'Put back' }).click();
  await expect(panel(page)).toContainText('“Doppler” is back in Waves.');
  await expect(said).toHaveCount(0);
});
