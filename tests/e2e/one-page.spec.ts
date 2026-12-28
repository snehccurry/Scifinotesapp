// The promise of the whole app in one test: write a page with everything on it, close, start again, and it is all there.
// Run it against the file people download with SCIFINOTES_EXE=package/SciFiNotes.exe.
import { expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { throwaway } from '../../tools/launch.mjs';
import { film } from '../../tools/film';
import { readInk } from '../../src/features/ink/file';
import { strokesOf } from '../../src/features/ink/model';
import { readScene } from '../../src/features/studio3d/file';
import { files, make, open, peek, png, read, SMALL, snap, start, state, test, title, words } from './help';

const DIR = 'Physics/Waves', PAGE = `${DIR}/Everything on one page`;
const here = (page: Page, css: string) => page.locator(`.page:not([hidden]) ${css}`);
async function drop(page: Page, list: string[]) {
  const b = (await words(page).boundingBox())!, cdp = await page.context().newCDPSession(page), data = { items: [], files: list, dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'dragOver', 'drop'] as const) await cdp.send('Input.dispatchDragEvent', { type, x: b.x + 60, y: b.y + b.height - 4, data });
  await cdp.detach();
}
/** Really seen: the picture has loaded, and the video has a frame. */
async function whole(page: Page) {
  await expect(words(page)).toContainText('What we saw');
  await expect(words(page)).toContainText('and the words after it');
  for (const css of ['.is-image img', '.is-ink img', '.is-scene img']) await expect.poll(() => here(page, css).first().evaluate((i: HTMLImageElement) => i.naturalWidth), { timeout: 15000 }).toBeGreaterThan(50);
  await expect.poll(() => here(page, 'video').evaluate((v: HTMLVideoElement) => v.readyState), { timeout: 15000 }).toBeGreaterThan(1);
}

test('a page with words, a picture, a video, ink and a 3D drawing is whole after closing and starting again', async () => {
  test.setTimeout(120_000);
  const home = throwaway('notes'), config = throwaway('settings'), from = throwaway('from');
  fs.mkdirSync(path.join(home, DIR), { recursive: true });
  fs.writeFileSync(path.join(home, DIR, 'Old page.txt'), 'SHM:\r\n    F = -kx\r\n');
  fs.writeFileSync(path.join(from, 'the sea.png'), png(480, 240));
  fs.writeFileSync(path.join(from, 'swing.webm'), await film({ seconds: 3, swing: true }));
  const first = await start({ home, config, settings: { ...SMALL, section: DIR } }), { page } = first;
  await make(page, 'Everything on one page');
  await page.keyboard.type('What we saw');
  await page.keyboard.press('Enter');
  await drop(page, [path.join(from, 'the sea.png')]);
  await expect(here(page, '.is-image')).toHaveCount(1);
  await drop(page, [path.join(from, 'swing.webm')]);
  await expect(here(page, 'video')).toHaveCount(1);
  // Ink: one stroke.
  await page.keyboard.press('Control+Shift+i');
  const sheet = page.locator('.ink-sheet');
  await expect(sheet).toBeVisible({ timeout: 20000 });
  const b = (await sheet.boundingBox())!;
  await page.mouse.move(b.x + 80, b.y + 80);
  await page.mouse.down();
  await page.mouse.move(b.x + 300, b.y + 160, { steps: 6 });
  await page.mouse.up();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.studio')).toHaveCount(0);
  await expect(here(page, '.is-ink img')).toHaveCount(1);
  // 3D: a box from the keyboard, and a ball that stands somewhere else.
  await page.keyboard.press('Control+Shift+d');
  await expect(page.locator('.studio-ball')).toBeVisible({ timeout: 20000 });
  const stage = (await page.locator('.studio-stage').boundingBox())!;
  await page.keyboard.press('b');
  await page.mouse.click(stage.x + stage.width * 0.4, stage.y + stage.height * 0.6);
  await page.keyboard.press('b');
  await page.keyboard.press('Enter');
  await expect(page.locator('.studio')).toContainText('Saved');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.studio')).toHaveCount(0);
  await expect(words(page)).toBeFocused();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('and the words after it');
  await expect(state(page)).toHaveText(/^Saved/);
  await whole(page);
  await snap(page, 'everything');
  await first.close();

  const list = files(path.join(home, PAGE)).filter((f) => !f.startsWith('.history'));
  expect(list).toEqual(['files/3D drawing.scene.json', 'files/3D drawing.scene.png', 'files/Ink drawing.ink.json', 'files/Ink drawing.ink.svg', 'files/swing.webm', 'files/the sea.png', 'page.md']);
  const bytes = () => list.map((f) => fs.readFileSync(path.join(home, PAGE, f)).toString('base64')).join('|'), was = bytes(), md = fs.readFileSync(path.join(home, PAGE, 'page.md'), 'utf8');
  expect(md).toMatch(/^What we saw\n\n!\[[^\]]*\]\(files\/the%20sea\.png\)\n\n\[[^\]]*\]\(files\/swing\.webm\)[^\n]*\n\n!\[[^\]]*\]\(files\/Ink%20drawing\.ink\.svg\)[^\n]*\n\n!\[[^\]]*\]\(files\/3D%20drawing\.scene\.png\)[^\n]*\n\nand the words after it\n$/);

  const again = await start({ home, config, first: true }), p = again.page;
  await expect(title(p)).toHaveValue('Everything on one page'); // where it was left
  await whole(p);
  expect(readScene(read(`${PAGE}/files/3D drawing.scene.json`)).scene.things).toHaveLength(2);
  expect(strokesOf(readInk(read(`${PAGE}/files/Ink drawing.ink.json`)).drawing)).toHaveLength(1);
  // The video plays, and the drawing opens with both things in it.
  await here(p, 'video').evaluate((v: HTMLVideoElement) => { v.muted = true; return v.play(); });
  await expect.poll(() => here(p, 'video').evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0.3);
  await here(p, 'video').evaluate((v: HTMLVideoElement) => v.pause());
  await here(p, '.is-scene img').scrollIntoViewIfNeeded();
  await snap(p, 'everything-again');
  await here(p, '.is-scene img').dblclick();
  await expect(p.locator('.studio-ball')).toBeVisible({ timeout: 20000 });
  await p.getByRole('button', { name: 'Done' }).click();
  await expect(p.locator('.studio')).toHaveCount(0);
  expect(bytes()).toBe(was); // looking changed nothing
  // The old page is as it was.
  await open(p, 'Old page');
  expect(peek(`${DIR}/Old page.txt`)).toBe('SHM:\r\n    F = -kx\r\n');
});
