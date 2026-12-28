// Files that another program holds, work without a pause, and the page history in the smallest window, tried for real.
import { expect, type Page } from '@playwright/test';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { throwaway } from '../../tools/launch.mjs';
import { svgOf } from '../../src/features/ink/draw';
import { readInk, writeInk } from '../../src/features/ink/file';
import { add, EMPTY, stroke, strokesOf, type Ink } from '../../src/features/ink/model';
import { files, open, past, peek, png, put, read, SMALL, start, test, title, words } from './help';

const DIR = 'Physics/Waves', HERE = { ...SMALL, section: DIR, motion: 'less' };
const INK = 'Ink on sea.ink.json', SVG = 'Ink on sea.ink.svg', WITH = `Words\n\n![Sea](files/sea.png)<!--scifi {"ink":"${INK}"}-->\n`;
const lines = (n: number, on: Ink = { ...EMPTY, paper: 'none' }): Ink => add(on, Array.from({ length: n }, (_, i) => stroke('pen', 'rose', 8, [100, 100 + i * 60, 700, 130 + i * 60])));
const count = (text: string) => (text ? strokesOf(readInk(text).drawing).length : -1);
/** A page whose picture has three lines of ink. */
const sea = (ink = writeInk(lines(3))) => put(throwaway('notes'), { [`${DIR}/Sea/page.md`]: WITH, [`${DIR}/Sea/files/sea.png`]: png(480, 160), [`${DIR}/Sea/files/${INK}`]: ink, [`${DIR}/Sea/files/${SVG}`]: svgOf(lines(3)) });
const over = (page: Page) => page.locator('.page:not([hidden]) .ink-over');
async function change(page: Page) {
  await page.locator('.page:not([hidden]) .is-image img').first().click();
  await page.getByRole('button', { name: 'Change the ink' }).click();
}
/** Another program that has a file open and shares it with nobody, as a virus scanner or a sync program can. Gives the way to let go. */
async function hold(file: string) {
  const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "$f = [IO.File]::Open($env:HELD, 'Open', 'Read', 'None'); [Console]::Out.WriteLine('held'); [void][Console]::In.ReadLine(); $f.Close(); [Console]::Out.WriteLine('free')"], { env: { ...process.env, HELD: path.resolve(file) }, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  const says = (word: string) => new Promise<void>((ok, no) => { p.stdout.on('data', (d) => { if (String(d).includes(word)) ok(); }); p.once('exit', () => no(new Error(`nobody said “${word}”`))); });
  await says('held');
  return async () => { const free = says('free'); p.stdin.write('\n'); await free; };
}

test('ink that can’t be read for a moment stays on its picture, and nothing is changed', async () => {
  const { page, home } = await start({ home: sea(), settings: HERE }), at = path.join(home, DIR, 'Sea'), before = files(at);
  await open(page, 'Sea');
  await expect(over(page)).toBeVisible();
  const free = await hold(path.join(at, 'files', INK));
  await change(page);
  await expect(page.getByRole('heading', { name: 'This drawing can’t be opened' })).toBeVisible({ timeout: 20000 });
  await expect(page.locator('.sorry')).toContainText('Another program may be using it. Try again in a moment. Its file is still with the page, and nothing was changed.');
  await page.getByRole('button', { name: 'Back to the page' }).click();
  await expect(page.locator('.studio')).toHaveCount(0);
  await page.waitForTimeout(1500);
  await free();
  await expect(over(page)).toBeVisible();
  expect([read(`${DIR}/Sea/page.md`), files(at), count(read(`${DIR}/Sea/files/${INK}`)), files(path.join(home, '.trash'))]).toEqual([WITH, before, 3, []]);
  // And held so shortly that nobody has to hear about it.
  const soon = await hold(path.join(at, 'files', INK));
  await change(page);
  await page.waitForTimeout(700);
  await soon();
  await expect(page.locator('.ink-sheet')).toBeVisible({ timeout: 20000 });
  await expect(page.locator('.studio-stage')).toHaveAttribute('aria-label', /3 lines/);
});

test('ink with a damaged file stays on its picture', async () => {
  const { page, home } = await start({ home: sea('{"v":1,"strokes":[{"to'), settings: HERE }), at = path.join(home, DIR, 'Sea'), before = files(at);
  await open(page, 'Sea');
  await change(page);
  await expect(page.locator('.sorry')).toContainText('damaged', { timeout: 20000 });
  await page.getByRole('button', { name: 'Back to the page' }).click();
  await page.waitForTimeout(1500);
  await expect(over(page)).toBeVisible();
  expect([read(`${DIR}/Sea/page.md`), files(at), read(`${DIR}/Sea/files/${INK}`), files(path.join(home, '.trash'))]).toEqual([WITH, before, '{"v":1,"strokes":[{"to', []]);
});

test('somebody who types or draws without a pause has nearly all of it on the disk', async () => {
  const { page } = await start({ home: put(throwaway('notes'), { [`${DIR}/Lab/page.md`]: 'Start.\n', [`${DIR}/Sea/page.md`]: '![Sea](files/sea.png)\n', [`${DIR}/Sea/files/sea.png`]: png(480, 160) }), settings: HERE });
  await open(page, 'Lab');
  await words(page).click();
  await page.keyboard.press('Control+End');
  const typed: number[] = [];
  let oldest = 0;
  for (const begin = Date.now(); Date.now() - begin < 12_000; ) {
    await page.keyboard.type('x');
    typed.push(Date.now());
    const there = (peek(`${DIR}/Lab/page.md`).match(/x/g) ?? []).length;
    if (there < typed.length) oldest = Math.max(oldest, Date.now() - typed[there]);
    await page.waitForTimeout(120);
  }
  expect(oldest).toBeLessThan(4500);
  expect(past(`${DIR}/Lab/.history`)).toHaveLength(1);

  await open(page, 'Sea');
  await page.locator('.page:not([hidden]) .is-image img').first().click();
  await page.getByRole('button', { name: 'Draw on it' }).click();
  await expect(page.locator('.ink-sheet')).toBeVisible({ timeout: 20000 });
  const b = (await page.locator('.ink-sheet').boundingBox())!, first = Date.now();
  let n = 0;
  while (Date.now() - first < 7000) {
    const y = b.y + b.height * (0.1 + (n++ % 16) * 0.05);
    await page.mouse.move(b.x + b.width * 0.2, y);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width * 0.7, y + 4, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(350);
  }
  expect(count(peek(`${DIR}/Sea/files/${INK}`))).toBeGreaterThan(n / 3);
});

test('a page whose rename takes long is not gone', async () => {
  const { page, home } = await start({ home: put(throwaway('notes'), { [`${DIR}/Old/page.md`]: 'words\n' }), settings: { ...HERE, tabs: [`${DIR}/Old`], active: `${DIR}/Old` } });
  await expect(title(page)).toHaveValue('Old');
  const free = await hold(path.join(home, DIR, 'Old', 'page.md'));
  await title(page).click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('New title');
  await page.keyboard.press('Enter');
  await page.keyboard.type('typed ');
  await page.waitForTimeout(650);
  await free();
  await expect.poll(() => peek(`${DIR}/New title/page.md`)).toContain('typed');
  await page.waitForTimeout(1000);
  await expect(page.locator('.page:not([hidden]) .banner')).toHaveCount(0);
  expect(fs.readdirSync(path.join(home, DIR)).filter((n) => !n.startsWith('.'))).toEqual(['New title']);
});

test('the page history shows ink that is in the trash with the version it comes back with', async () => {
  const { page } = await start({ home: sea(), settings: HERE });
  await open(page, 'Sea');
  await change(page);
  await expect(page.locator('.ink-sheet')).toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(300);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.studio')).toHaveCount(0);
  await expect(over(page)).toHaveCount(0);
  await expect.poll(() => read(`${DIR}/Sea/page.md`)).not.toContain('"ink"');
  await page.keyboard.press('Control+Shift+h');
  const seen = page.locator('.preview-page .ink-over');
  await expect(seen).toBeVisible();
  await expect.poll(() => seen.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Bring this back' }).click();
  await expect(over(page)).toBeVisible();
});

test('in the smallest window the page history of a page with drawings can bring a version back', async () => {
  const sheet = (n: string) => ({ [`${DIR}/Lab/files/${n}.ink.json`]: writeInk(lines(1, EMPTY)), [`${DIR}/Lab/files/${n}.ink.svg`]: svgOf(lines(1, EMPTY)) });
  const { page } = await start({
    home: put(throwaway('notes'), { [`${DIR}/Lab/page.md`]: 'now\n', [`${DIR}/Lab/.history/20261101-101530-123.md`]: 'earlier words\n', ...sheet('House'), ...sheet('Ink drawing') }),
    settings: { ...HERE, bounds: { x: 900, y: 420, w: 360, h: 320 }, tabs: [`${DIR}/Lab`], active: `${DIR}/Lab` },
  });
  await expect(title(page)).toHaveValue('Lab');
  await page.keyboard.press('Control+Shift+h');
  await expect(page.locator('.split-top .chip')).toHaveCount(3);
  await expect(page.locator('.preview-page')).toContainText('earlier words');
  const back = page.getByRole('button', { name: 'Bring this back' });
  await expect(back).toBeInViewport({ ratio: 0.95 });
  const b = (await back.boundingBox())!;
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await expect.poll(() => read(`${DIR}/Lab/page.md`)).toBe('earlier words\n');
});
