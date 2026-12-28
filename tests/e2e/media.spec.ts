// Pictures, videos and sounds in the real window. Every file here is made by code. The microphone is a pretend one,
// and no window of this PC is ever captured.
import { chromium, expect, type Locator, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { throwaway } from '../../tools/launch.mjs';
import { COLOURS, film, tune } from '../../tools/film';
import { act, files, make, open, peek, png, put, read, section, SMALL, snap, start, state, test, words } from './help';

const DIR = 'Physics/Waves', HERE = { ...SMALL, section: DIR };
const shelf = (more: Record<string, string | Buffer> = {}) => put(throwaway('notes'), { [`${DIR}/Doppler.txt`]: 'pitch\n', 'Physics/Optics/Lenses.txt': '', ...more });
const block = (page: Page, type: string) => page.locator(`.page:not([hidden]) [data-block=${type}]`);
const bar = (page: Page) => page.locator('.media-bar');
const player = (page: Page) => page.locator('.page:not([hidden]) .player');
const film_ = (page: Page) => page.locator('.page:not([hidden]) video');
const at = (v: Locator) => v.evaluate((e: HTMLVideoElement) => e.currentTime);
const ready = (page: Page) => expect.poll(() => film_(page).evaluate((e: HTMLVideoElement) => e.readyState), { timeout: 15000 }).toBeGreaterThan(1);
const own = (home: string, page: string) => files(path.join(home, page, 'files'));

/** Drop real files from the disk on a spot of the window, the way File Explorer does. */
async function drop(page: Page, list: string[], x: number, y: number) {
  const cdp = await page.context().newCDPSession(page), data = { items: [], files: list, dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'dragOver', 'drop'] as const) await cdp.send('Input.dispatchDragEvent', { type, x, y, data });
  await cdp.detach();
}
/** Answer Windows' file dialog. Through the debugging port, because Playwright itself stops at 50 MB. */
async function choose(page: Page, ask: () => Promise<unknown>, ...list: string[]) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), ask()]);
  const cdp = await page.context().newCDPSession(page);
  const { result } = await cdp.send('Runtime.evaluate', { expression: 'document.querySelector(".media-pick")' });
  await cdp.send('DOM.setFileInputFiles', { files: list, objectId: result.objectId });
  await cdp.detach();
  return chooser;
}
/**
 * As with a slow disk: every piece of a file takes a moment, so there is time to do something while it is copied.
 * It also keeps the test itself in step: the debugging port tells Playwright every piece that is handed over, and at
 * full speed Playwright falls seconds behind the window.
 */
const slowDisk = (page: Page) => page.evaluate(() => {
  const read = Blob.prototype.arrayBuffer;
  Blob.prototype.arrayBuffer = async function () { await new Promise((r) => setTimeout(r, 50)); return read.call(this); };
});
/** Paste a file the way a screenshot arrives, without touching the clipboard of this PC. */
const paste = (page: Page, o: { file?: Buffer; type?: string; html?: string; text?: string }) => page.evaluate(({ b64, type, html, text }) => {
  const dt = new DataTransfer();
  if (b64) dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'image.png', { type }));
  if (html) dt.setData('text/html', html);
  if (text) dt.setData('text/plain', text);
  document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
}, { b64: o.file?.toString('base64') ?? '', type: o.type ?? 'image/png', html: o.html ?? '', text: o.text ?? '' });

/** The colour in the middle of a picture or of the frame a video shows. */
const colour = (l: Locator) => l.evaluate((e: HTMLVideoElement | HTMLImageElement) => {
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const g = c.getContext('2d')!, w = 'videoWidth' in e ? e.videoWidth : e.naturalWidth, h = 'videoHeight' in e ? e.videoHeight : e.naturalHeight;
  g.drawImage(e, w / 2, h / 2, 1, 1, 0, 0, 1, 1);
  return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3);
});
const near = (a: number[], b: readonly number[]) => a.every((v, i) => Math.abs(v - b[i]) < 40);
const disk = (name: string, body: Buffer) => { const f = path.join(throwaway('from'), name); fs.writeFileSync(f, body); return f; };

test('pictures: drop, paste, pick, size, side, caption, crop and full view', async () => {
  const { page, home } = await start({ home: shelf(), settings: HERE }), dir = `${DIR}/Lab`;
  await open(page, 'Doppler');
  await make(page, 'Lab');
  await page.keyboard.type('Before');
  await page.keyboard.press('Enter');
  await page.keyboard.type('After');

  // Dropped between the two lines.
  const line = (await words(page).getByText('After').boundingBox())!;
  await drop(page, [disk('swing (1).png', png())], line.x + 4, line.y + 2);
  await expect(block(page, 'image')).toHaveCount(1);
  await expect.poll(() => peek(`${dir}/page.md`)).toBe('Before\n\n![](files/swing%20%281%29.png)\n\nAfter\n');
  await expect(state(page)).toContainText('Saved');

  // A pasted picture has no name of its own. The cursor stays below it.
  await page.keyboard.press('Control+End');
  await paste(page, { file: png(400, 300) });
  await expect(block(page, 'image')).toHaveCount(2);
  await page.keyboard.type('typed below');
  await expect.poll(() => peek(`${dir}/page.md`)).toMatch(/After\n\n!\[\]\(files\/Picture%20[\d%-]+\.png\)\n\ntyped below\n$/);
  // Two picked at once, one with a name that is taken.
  await choose(page, () => page.keyboard.press('Control+Shift+m'), disk('swing (1).png', png(100, 50)), disk('Tall.png', png(60, 500)));
  await expect(block(page, 'image')).toHaveCount(4);
  expect(own(home, dir)).toEqual(expect.arrayContaining(['swing (1).png', 'swing (1) (2).png', 'Tall.png']));

  // The bar: middle, bigger, a caption.
  const first = block(page, 'image').first();
  await first.click();
  await expect(bar(page)).toBeVisible();
  await bar(page).getByRole('button', { name: 'In the middle' }).click();
  await bar(page).getByRole('button', { name: 'Bigger' }).click();
  const md = () => peek(`${dir}/page.md`).split('\n')[2];
  await expect.poll(md).toMatch(/^!\[\]\(files\/swing%20%281%29\.png\)<!--scifi \{"align":"center","width":\d0\}-->$/);
  await bar(page).getByRole('button', { name: 'Caption' }).click();
  await page.keyboard.type('A slow swing');
  await page.keyboard.press('Enter');
  await expect.poll(md).toContain('![A slow swing](files/');
  // Pulling at the edge, and Undo.
  const edge = (await first.locator('.widen.is-right').boundingBox())!, wide = (await first.locator('img').boundingBox())!.width;
  await page.mouse.move(edge.x + 9, edge.y + edge.height / 2);
  await page.mouse.down();
  await page.mouse.move(edge.x + 90, edge.y + edge.height / 2, { steps: 5 });
  await page.mouse.up();
  expect((await first.locator('img').boundingBox())!.width).toBeGreaterThan(wide + 60);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => Math.round((await first.locator('img').boundingBox())!.width)).toBe(Math.round(wide));

  // Crop: only a note in the page. The file is the same, byte for byte.
  const before = fs.readFileSync(path.join(home, dir, 'files/swing (1).png'));
  await first.locator('img').click();
  await bar(page).getByRole('button', { name: 'Crop', exact: true }).click();
  // The panel rises a little while it opens, so measure when it stands still.
  await page.getByRole('dialog', { name: 'Crop the picture' }).evaluate((d) => Promise.all(d.getAnimations().map((a) => a.finished)));
  const handle = (await page.getByRole('button', { name: 'Bottom right corner' }).boundingBox())!, sheet = (await page.locator('.crop-sheet').boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(sheet.x + sheet.width / 2, sheet.y + sheet.height / 2, { steps: 5 });
  await page.mouse.up();
  await snap(page, 'crop');
  await page.getByRole('dialog', { name: 'Crop the picture' }).getByRole('button', { name: 'Save' }).click();
  await expect.poll(md).toMatch(/"crop":\[0,0,(49|50|51)(\.\d)?,(49|50|51)(\.\d)?\]/);
  expect(fs.readFileSync(path.join(home, dir, 'files/swing (1).png')).equals(before)).toBe(true);

  // Full view by the keyboard, to the next picture and back to the words.
  await expect(first).toHaveClass(/is-selected/);
  await page.keyboard.press('Space');
  const view = page.getByRole('dialog', { name: 'Picture' });
  await expect(view).toContainText('1 of 4');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('+');
  await expect(view).toContainText('2 of 4');
  await expect(view.locator('output')).toHaveText('140%');
  await page.keyboard.press('Escape');
  await expect(view).toHaveCount(0);

  // Removing it keeps the file, and the list of files says so.
  await first.locator('img').click();
  await page.keyboard.press('Delete');
  await expect(block(page, 'image')).toHaveCount(3);
  await act(page, 'files of this page');
  const list = page.getByRole('dialog', { name: 'Files of this page' });
  await expect(list.locator('li', { hasText: 'swing (1).png' })).toContainText('Not on the page');
  const gone = list.locator('li', { hasText: 'swing (1).png' });
  await gone.getByRole('button', { name: 'Move to the trash' }).click();
  await expect(gone).toContainText('In the trash');
  expect(own(home, dir)).not.toContain('swing (1).png');
  await snap(page, 'files');
  await gone.getByRole('button', { name: 'Put back' }).click();
  await expect.poll(() => own(home, dir)).toContain('swing (1).png');
  await gone.getByRole('button', { name: 'Put on the page' }).click();
  await expect(block(page, 'image')).toHaveCount(4);
});

test('a video: play, find a moment, note it, trim, speed, picture and cover', async () => {
  const { page, home } = await start({ home: shelf({ [`${DIR}/Film/page.md`]: '[Four colours](files/colours.webm)<!--scifi {"type":"video"}-->\n\nWords\n', [`${DIR}/Film/files/colours.webm`]: await film({ seconds: 4, sound: true }), [`${DIR}/Film/files/tone.weba`]: await tune(4) }), settings: HERE }), md = () => peek(`${DIR}/Film/page.md`);
  await open(page, 'Film');
  await ready(page);
  const v = film_(page);
  await expect(page.locator('.player-time')).toHaveText('0:00 / 0:04');
  await player(page).getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => at(v)).toBeGreaterThan(0.4);
  await player(page).getByRole('button', { name: 'Pause', exact: true }).click();
  // Another second has another colour: this is really the picture of that moment.
  const line = page.getByRole('slider', { name: 'Place in the video' }), box = (await line.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.62, box.y + box.height / 2);
  await expect.poll(() => at(v)).toBeCloseTo(2.48, 0);
  await expect.poll(async () => near(await colour(v), COLOURS[2])).toBe(true);

  // Note this moment, from the keyboard while writing.
  await words(page).getByText('Words').click();
  await page.keyboard.press('F9');
  await page.keyboard.type('blue starts');
  await expect.poll(md).toMatch(/files\/colours\.webm#t=2(\.\d)?\) blue starts/);
  await page.keyboard.press('F8');
  await expect.poll(() => v.evaluate((e: HTMLVideoElement) => e.paused)).toBe(false);
  await page.keyboard.press('F8');
  await line.press('Home');
  await expect.poll(() => at(v)).toBe(0);
  await words(page).getByRole('link', { name: '0:02' }).click();
  await expect.poll(() => at(v)).toBeGreaterThan(2);
  await expect.poll(() => v.evaluate((e: HTMLVideoElement) => e.paused)).toBe(false);
  await page.keyboard.press('F8');

  // A picture of a moment is as big as the video and shows that moment.
  await line.focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('c');
  const shot = block(page, 'image').locator('img');
  await expect(shot).toHaveJSProperty('naturalWidth', 320);
  expect(near(await colour(shot), COLOURS[0])).toBe(true);
  expect(own(home, `${DIR}/Film`)).toContain('colours at 0-00.png');

  // Trim: it starts and ends where it should, and the file stays the same.
  const whole = fs.readFileSync(path.join(home, DIR, 'Film/files/colours.webm'));
  await page.locator('.player-time').click();
  await bar(page).getByRole('button', { name: 'Choose what is played' }).click();
  for (const [name, part] of [['Start', 0.3], ['End', 0.55]] as const) {
    const h = (await page.getByRole('slider', { name, exact: true }).boundingBox())!, b = (await line.boundingBox())!;
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width * part, h.y + h.height / 2, { steps: 5 });
    await page.mouse.up();
  }
  await expect.poll(md).toMatch(/"start":1\.\d+,"end":2\.\d+/);
  await snap(page, 'trim');
  await player(page).getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.player-time')).toContainText('/ 0:02');
  await player(page).getByRole('button', { name: /^Speed/ }).click();
  await page.getByRole('menuitemcheckbox', { name: '2 times' }).click();
  await expect.poll(md).toContain('"speed":2');
  await player(page).getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => v.evaluate((e: HTMLVideoElement) => e.paused), { timeout: 5000 }).toBe(false);
  await expect.poll(() => v.evaluate((e: HTMLVideoElement) => e.paused), { timeout: 5000 }).toBe(true);
  expect(await at(v)).toBeCloseTo(2.2, 0);
  expect(await v.evaluate((e: HTMLVideoElement) => e.playbackRate)).toBe(2);
  expect(fs.readFileSync(path.join(home, DIR, 'Film/files/colours.webm')).equals(whole)).toBe(true);

  // A cover.
  await page.locator('.player-time').click();
  await bar(page).getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Use this moment as the cover' }).click();
  await expect.poll(md).toContain('"poster":"colours cover.jpg"');
  await expect(v).toHaveAttribute('poster', /colours%20cover\.jpg/);

  // The whole screen and back.
  await line.focus();
  await page.keyboard.press('f');
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await page.waitForTimeout(400);
  await snap(page, 'whole-screen');
  await page.keyboard.press('f');
  await expect.poll(() => page.evaluate(() => !document.fullscreenElement)).toBe(true);

  // Take the video off the page: the note still knows its file, and offers to put it back.
  await page.locator('.player-time').click();
  await page.keyboard.press('Delete');
  await expect(block(page, 'video')).toHaveCount(0);
  await words(page).getByRole('link', { name: '0:02' }).click();
  await page.getByRole('button', { name: 'Put it back' }).click();
  await expect(block(page, 'video')).toHaveCount(1);
});

test('big files: progress, cancel leaves nothing, and writing goes on meanwhile', async () => {
  test.setTimeout(180_000);
  const big = disk('Long lecture.webm', await film({ seconds: 6, pad: 90 })), { page, home } = await start({ home: shelf({ [`${DIR}/Lab/page.md`]: 'Top\n' }), settings: HERE }), dir = `${DIR}/Lab`;
  await slowDisk(page);
  await open(page, 'Lab');
  await words(page).click();
  await page.keyboard.press('Control+End');
  await choose(page, () => page.keyboard.press('Control+Shift+m'), big);
  const row_ = page.locator('.arriving');
  await expect(row_).toContainText('Long lecture.webm');
  await expect(row_).toContainText(/[1-9]\d?%/);
  await snap(page, 'arriving');
  await row_.getByRole('button', { name: /Cancel/ }).click();
  await expect(row_).toHaveCount(0);
  await expect.poll(() => own(home, dir)).toEqual([]); // no half file stays behind
  await expect(state(page)).toContainText('Saved');
  expect(read(`${dir}/page.md`)).toBe('Top\n');

  // Again, and this time to the end, while the words above it change and the page moves to another notebook place.
  await page.keyboard.press('Control+End');
  await choose(page, () => page.keyboard.press('Control+Shift+m'), big);
  await expect(row_).toContainText(/[1-9]\d?%/);
  await page.keyboard.press('Control+Home');
  await page.keyboard.type('Typed meanwhile. ');
  await act(page, 'move this page');
  await page.keyboard.type('optics');
  await page.keyboard.press('Enter');
  const now = 'Physics/Optics/Lab';
  await expect.poll(() => peek(`${now}/page.md`), { timeout: 60_000 }).toBe('Typed meanwhile. Top\n\n[Long lecture](files/Long%20lecture.webm)<!--scifi {"type":"video"}-->\n');
  expect(own(home, now)).toEqual(['Long lecture.webm']);
  expect(fs.statSync(path.join(home, now, 'files/Long lecture.webm')).size).toBe(fs.statSync(big).size);
  expect(fs.existsSync(path.join(home, dir))).toBe(false);
  // It plays, and its end can be reached at once.
  await ready(page);
  await page.getByRole('slider', { name: 'Place in the video' }).focus();
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => near(await colour(film_(page)), COLOURS[1]), { timeout: 10_000 }).toBe(true);
  fs.rmSync(big);
});

test('a copy goes on when its page is closed, and ends quietly when its page goes to the trash', async () => {
  test.setTimeout(120_000);
  const big = disk('Long.webm', await film({ seconds: 6, pad: 60 })), { page, home } = await start({ home: shelf({ [`${DIR}/Lab/page.md`]: 'Top\n', [`${DIR}/Other/page.md`]: 'Other\n' }), settings: HERE });
  const away = page.locator('.arriving-away .arriving');
  await slowDisk(page);
  await open(page, 'Lab');
  await words(page).click();
  await choose(page, () => page.keyboard.press('Control+Shift+m'), big);
  await expect(page.locator('.arriving')).toContainText('%');
  await open(page, 'Other'); // takes the place of the first page in its tab
  await expect(page.locator('.tab', { hasText: 'Lab' })).toHaveCount(0);
  await expect(away).toContainText('Long.webm');
  await snap(page, 'arriving-away');
  await expect.poll(() => peek(`${DIR}/Lab/page.md`), { timeout: 40_000 }).toBe('Top\n\n[Long](files/Long.webm)<!--scifi {"type":"video"}-->\n');
  await expect(away).toHaveCount(0);

  await words(page).click();
  await choose(page, () => page.keyboard.press('Control+Shift+m'), big);
  await expect(page.locator('.arriving')).toContainText('%');
  await act(page, 'move to the trash');
  await expect(page.locator('.toasts')).toContainText('was not added: its page is gone.', { timeout: 20_000 });
  await expect(page.locator('.arriving')).toHaveCount(0);
  expect(files(home).filter((f) => f.includes('.part'))).toEqual([]);
  await page.locator('.toasts').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => peek(`${DIR}/Other/page.md`)).toBe('Other\n');
  fs.rmSync(big);
});

test('pictures can be dragged to another line, and Undo brings back what was removed', async () => {
  const { page } = await start({ home: shelf({ [`${DIR}/Lab/page.md`]: 'One\n\n![Swing](files/a.png)\n\nTwo\n\nThree\n', [`${DIR}/Lab/files/a.png`]: png(160, 80) }), settings: HERE }), md = () => peek(`${DIR}/Lab/page.md`);
  await open(page, 'Lab');
  const pic = block(page, 'image'), from = (await pic.locator('img').boundingBox())!, to = (await words(page).getByText('Three').boundingBox())!;
  await page.mouse.move(from.x + 40, from.y + 30);
  await page.mouse.down();
  await page.mouse.move(from.x + 60, from.y + 60, { steps: 4 });
  await page.mouse.move(to.x + 10, to.y + 3, { steps: 6 });
  await page.mouse.up();
  await expect.poll(md).toBe('One\n\nTwo\n\n![Swing](files/a.png)\n\nThree\n');
  await pic.locator('img').click();
  await page.keyboard.press('Delete');
  await expect.poll(md).toBe('One\n\nTwo\n\nThree\n');
  await page.keyboard.press('Control+z');
  await expect(pic).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect.poll(md).toBe('One\n\n![Swing](files/a.png)\n\nTwo\n\nThree\n');
});

test('a page in a window of its own: files dropped beside the words, and its video', async () => {
  const run = await start({ home: shelf({ [`${DIR}/Film/page.md`]: 'Words\n' }), settings: HERE }), { page, home } = run;
  await open(page, 'Film');
  await page.keyboard.press('Control+Shift+o');
  const own_ = await run.window(`${DIR}/Film`);
  await expect(words(own_)).toHaveText('Words');
  const line = (await own_.getByRole('textbox', { name: 'Page title' }).filter({ visible: true }).boundingBox())!;
  await drop(own_, [disk('colours.webm', await film({ seconds: 2 }))], line.x + 60, line.y + 8);
  await ready(own_);
  await player(own_).getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => at(film_(own_))).toBeGreaterThan(0.2);
  await expect.poll(() => peek(`${DIR}/Film/page.md`)).toContain('[colours](files/colours.webm)<!--scifi {"type":"video"}-->');
  expect(own(home, `${DIR}/Film`)).toEqual(['colours.webm']);
});

test('an exported web page shows the cropped part, plays the trimmed part and has the cover', async () => {
  const out = throwaway('out'), half = Buffer.from(png(400, 200));
  const { page } = await start({
    home: shelf({ [`${DIR}/Film/page.md`]: '![Part](files/a.png)<!--scifi {"width":50,"align":"center","crop":[25,10,50,80]}-->\n\n[Colours](files/colours.webm)<!--scifi {"type":"video","start":1,"end":2.5,"poster":"cover.png","width":60}-->\n\n- [0:02](files/colours.webm#t=2) blue\n', [`${DIR}/Film/files/a.png`]: half, [`${DIR}/Film/files/cover.png`]: png(320, 180), [`${DIR}/Film/files/colours.webm`]: await film({ seconds: 4 }) }),
    settings: HERE, env: { SCIFINOTES_SAVE_TO: out },
  });
  await open(page, 'Film');
  const shape = async (l: Locator) => { const b = (await l.boundingBox())!; return b.width / b.height; };
  await expect(block(page, 'image').locator('img')).toHaveJSProperty('naturalWidth', 400);
  expect(await shape(block(page, 'image').locator('img'))).toBeCloseTo(200 / 160, 1);
  for (const kind of ['Web page', 'PDF']) {
    await act(page, 'export this');
    await page.getByRole('dialog').getByText(kind, { exact: true }).click();
    await page.getByRole('button', { name: 'Export…' }).click();
    await expect(page.getByText(/^Exported to/)).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Dismiss' }).click();
  }
  const browser = await chromium.launch(), ctx = await browser.newContext({ offline: true }), other = await ctx.newPage(), said: string[] = [];
  other.on('console', (m) => said.push(m.text()));
  await other.goto(pathToFileURL(path.join(out, 'Film.html')).href);
  await expect(other.getByRole('img', { name: 'Part' })).toHaveJSProperty('naturalWidth', 400);
  expect(await shape(other.locator('.crop'))).toBeCloseTo(200 / 160, 1);
  const v = other.locator('video');
  await expect(v).toHaveAttribute('src', /#t=1,2\.5$/);
  await expect.poll(() => at(v)).toBe(1);
  expect(await v.evaluate((e: HTMLVideoElement) => e.poster.startsWith('data:image/png'))).toBe(true);
  expect(said).toEqual([]);
  if (process.env.SCIFI_SHOTS) await other.screenshot({ path: path.join(process.env.SCIFI_SHOTS, 'export-media.png'), fullPage: true });
  await browser.close();
  if (process.env.SCIFI_SHOTS) fs.copyFileSync(path.join(out, 'Film.pdf'), path.join(process.env.SCIFI_SHOTS, 'export-media.pdf'));
});

test('files that cannot be shown stay with the page and say so', async () => {
  const { page, home } = await start({ home: shelf({ [`${DIR}/Gone/page.md`]: '[Was here](files/Old.webm)<!--scifi {"type":"video"}-->\n' }), settings: HERE }), dir = `${DIR}/Odd`;
  await open(page, 'Doppler');
  await make(page, 'Odd');
  const list = [disk('Old camera.avi', Buffer.from('RIFF....AVI LIST')), disk('Broken.png', Buffer.from('not a picture')), disk('Empty.mp3', Buffer.alloc(0)), disk('setup.exe', Buffer.from('MZ')), disk('Fine.png', png())];
  await choose(page, () => page.keyboard.press('Control+Shift+m'), ...list);
  await expect(page.locator('.toasts')).toContainText('“setup.exe” can’t go on a page');
  await expect(page.locator('.toasts')).toContainText('“Empty.mp3” can’t be added: the file is empty.');
  await expect(block(page, 'video')).toContainText('This .avi file can’t be played here. It may be damaged, or of a kind this PC can’t read.');
  await expect(block(page, 'image').first()).toContainText('This .png file can’t be shown here');
  await expect.poll(() => own(home, dir)).toEqual(['Broken.png', 'Fine.png', 'Old camera.avi']);
  await snap(page, 'odd');

  // A file taken away by another program, then put back.
  const fine = path.join(home, dir, 'files/Fine.png'), away = path.join(throwaway('away'), 'Fine.png');
  await expect(state(page)).toContainText('Saved');
  fs.renameSync(fine, away);
  await section(page, 'Optics').click();
  await page.locator('.tab', { hasText: 'Odd' }).getByRole('button', { name: /Close/ }).click();
  await section(page, 'Waves').click();
  await open(page, 'Odd');
  const card = page.getByRole('group', { name: '“Fine.png” is missing' });
  await expect(card).toBeVisible();
  await snap(page, 'missing');
  await card.getByRole('button', { name: 'Look again' }).click();
  await expect(page.getByText('“Fine.png” is still missing.')).toBeVisible();
  fs.renameSync(away, fine);
  await card.getByRole('button', { name: 'Look again' }).click();
  await expect(card).toHaveCount(0);
  // Gone for good: another file takes its place, and the words about it stay.
  await open(page, 'Gone');
  const lost = page.getByRole('group', { name: '“Old.webm” is missing' });
  await choose(page, () => lost.getByRole('button', { name: 'Pick a file' }).click(), disk('New.webm', await film({ seconds: 2 })));
  await expect.poll(() => peek(`${DIR}/Gone/page.md`)).toBe('[Was here](files/New.webm)<!--scifi {"type":"video"}-->\n');
  await expect(lost).toHaveCount(0);
  await ready(page);
});

test('a page moves to another notebook while its video plays, and blocks bring their files along', async () => {
  const { page, home } = await start({
    home: shelf({ 'Ideas/Later/Plan.txt': 'x\n', 'Ideas/Later/Copy/page.md': 'Here:\n', 'Ideas/Later/Copy/files/colours.webm': 'something else', [`${DIR}/Film/page.md`]: 'Top\n\n[Colours](files/colours.webm)<!--scifi {"type":"video","poster":"cover.png"}-->\n\n- [0:02](files/colours.webm#t=2) blue\n\nEnd\n', [`${DIR}/Film/files/colours.webm`]: await film({ seconds: 14 }), [`${DIR}/Film/files/cover.png`]: png() }), settings: HERE,
  });
  await open(page, 'Film');
  await ready(page);
  await player(page).getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => at(film_(page))).toBeGreaterThan(1);
  await act(page, 'move this page');
  await page.keyboard.type('later');
  await page.keyboard.press('Enter');
  await expect.poll(() => files(path.join(home, 'Ideas/Later/Film')).filter((f) => !f.startsWith('.'))).toEqual(['files/colours.webm', 'files/cover.png', 'page.md']);
  expect(fs.existsSync(path.join(home, DIR, 'Film'))).toBe(false);
  // It goes on where it was, from the new place.
  await expect.poll(() => film_(page).evaluate((e: HTMLVideoElement) => ({ on: !e.paused, late: e.currentTime > 1, from: decodeURIComponent(e.currentSrc).includes('Ideas') }))).toEqual({ on: true, late: true, from: true });
  await page.keyboard.press('F8');

  // Copy the video and the note about it, and paste them on a page where that name is taken.
  await words(page).getByText('Top').click();
  await page.keyboard.press('Control+a');
  const html = await words(page).evaluate((el: HTMLElement) => {
    const dt = new DataTransfer();
    el.dispatchEvent(new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true }));
    return dt.getData('text/html');
  });
  expect(html).toContain('data-scifi-page="Ideas/Later/Film"');
  await section(page, 'Later').click();
  await open(page, 'Copy');
  await words(page).click();
  await page.keyboard.press('Control+End');
  await paste(page, { html });
  await expect(block(page, 'video')).toHaveCount(1);
  await expect.poll(() => peek('Ideas/Later/Copy/page.md')).toContain('[Colours](files/colours%20%282%29.webm)<!--scifi {"type":"video","poster":"cover.png"}-->');
  expect(peek('Ideas/Later/Copy/page.md')).toContain('[0:02](files/colours%20%282%29.webm#t=2) blue');
  expect(own(home, 'Ideas/Later/Copy')).toEqual(['colours (2).webm', 'colours.webm', 'cover.png']);
  expect(read('Ideas/Later/Copy/files/colours.webm')).toBe('something else');
  await ready(page);
});

test('a picture on a plain page asks first, and web pages bring no pictures along', async () => {
  const { page, home } = await start({ home: shelf(), settings: HERE });
  await open(page, 'Doppler');
  await words(page).click();
  await paste(page, { file: png() });
  const ask = page.getByRole('dialog');
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Cancel' }).click();
  expect(files(path.join(home, DIR)).filter((f) => !f.startsWith('.'))).toEqual(['Doppler.txt']);
  expect(read(`${DIR}/Doppler.txt`)).toBe('pitch\n');
  await words(page).click();
  await paste(page, { file: png() });
  await ask.locator('.solid').click();
  await expect(block(page, 'image')).toHaveCount(1);
  await expect.poll(() => peek(`${DIR}/Doppler/page.md`)).toMatch(/^pitch\n\n!\[\]\(files\/Picture%20/);

  const asked: string[] = [];
  page.on('request', (r) => { if (!/localhost|^(data|blob):/.test(r.url())) asked.push(r.url()); });
  await paste(page, { html: '<p>From the web <img src="https://example.com/a.png" onerror="document.title=1"><script>document.title=2</script></p>', text: 'From the web' });
  await expect(words(page)).toContainText('From the web');
  await expect(page.locator('.toasts')).toContainText('Pictures from other apps stayed behind.');
  await expect(block(page, 'image')).toHaveCount(1);
  expect(asked).toEqual([]);
  // The three words that Excel copies come with a picture of themselves. The words win.
  await paste(page, { file: png(), html: '<table><tr><td>length</td><td>1.00</td></tr></table>', text: 'length\t1.00' });
  await expect(words(page).locator('table')).toHaveCount(1);
  await expect(block(page, 'image')).toHaveCount(1);
});

test('a voice note grows on the disk, can be paused, and plays with its length', async () => {
  test.setTimeout(90_000);
  const { page, home } = await start({ home: shelf({ [`${DIR}/Lab/page.md`]: 'Top\n' }), settings: HERE, browserArgs: '--use-fake-device-for-media-stream' });
  await open(page, 'Lab');
  await words(page).click();
  // Asking for the microphone without Record gets a no, whatever a page would say.
  expect(await page.evaluate(() => navigator.mediaDevices.getUserMedia({ audio: true }).then(() => 'yes', (e) => e.name))).toBe('NotAllowedError');
  await page.keyboard.press('Control+Alt+r');
  await page.getByRole('dialog').getByRole('button', { name: 'Record' }).click();
  const light = page.getByRole('group', { name: 'Recording a voice note' });
  await expect(light).toBeVisible();
  await expect(block(page, 'audio')).toContainText('Recording', { timeout: 10_000 });
  const [name] = own(home, `${DIR}/Lab`), size = () => fs.statSync(path.join(home, DIR, 'Lab/files', name)).size, one = size();
  expect(name).toMatch(/^Voice note [\d -]+\.webm$/);
  await expect.poll(size, { timeout: 10_000 }).toBeGreaterThan(one);
  await snap(page, 'recording');
  await light.getByRole('button', { name: 'Pause' }).click();
  const still = await light.locator('b').textContent();
  await page.waitForTimeout(1200);
  await expect(light.locator('b')).toHaveText(still!);
  // Move the page meanwhile. The rest goes to its new place.
  await act(page, 'move this page');
  await page.keyboard.type('optics');
  await page.keyboard.press('Enter');
  await expect.poll(() => fs.existsSync(path.join(home, 'Physics/Optics/Lab/files', name))).toBe(true);
  await light.getByRole('button', { name: 'Go on' }).click();
  await page.waitForTimeout(1500);
  await light.getByRole('button', { name: 'Stop' }).click();
  await expect(light).toHaveCount(0);
  expect(own(home, 'Physics/Optics/Lab')).toEqual([name]);
  await ready(page);
  const long = await film_(page).evaluate((e: HTMLVideoElement) => e.duration);
  expect(long).toBeGreaterThan(4);
  expect(long).toBeLessThan(15);
  await player(page).getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => at(film_(page))).toBeGreaterThan(0.5);
  await player(page).getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.locator('.track.has-peaks')).toBeVisible();
  await snap(page, 'voice-note');

  // Closing the window in the middle of the next one keeps what was said.
  await words(page).getByText('Top').click();
  await page.keyboard.press('Control+Alt+r');
  await expect(light).toBeVisible();
  await expect.poll(() => own(home, 'Physics/Optics/Lab').length, { timeout: 10_000 }).toBe(2);
  await page.locator('.titlebar').getByRole('button', { name: 'Close', exact: true }).click();
  await expect.poll(() => (peek('Physics/Optics/Lab/page.md').match(/"type":"audio"/g) ?? []).length, { timeout: 10_000 }).toBe(2);
});

test('a picture of a window: one picture, then the stream ends, and the crop opens', async () => {
  const { page, home } = await start({ home: shelf({ [`${DIR}/Lab/page.md`]: 'Top\n' }), settings: HERE });
  await open(page, 'Lab');
  await words(page).click();
  // The list of windows is the browser engine's own, and a test must never capture somebody's screen: a drawn one instead.
  await page.evaluate(() => {
    const c = document.createElement('canvas'), g = c.getContext('2d')!, w = window as any;
    [c.width, c.height] = [500, 320];
    const draw = () => { g.fillStyle = 'rgb(200 40 40)'; g.fillRect(0, 0, 500, 320); };
    navigator.mediaDevices.getDisplayMedia = () => new Promise((ok, no) => {
      w.refuse = () => no(new DOMException('', 'NotAllowedError'));
      w.pick = () => { draw(); setInterval(draw, 50); w.stream = c.captureStream(20); ok(w.stream); };
    });
  });
  // Closing the list without picking is not an error, and the window does not close while it is open.
  await act(page, 'picture of a window');
  await expect.poll(() => page.evaluate(() => typeof (window as any).refuse)).toBe('function');
  await page.locator('.titlebar').getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('.toasts')).toContainText('Pick a window first');
  await page.evaluate(() => { (window as any).refuse(); delete (window as any).pick; });
  await act(page, 'picture of a window');
  await expect.poll(() => page.evaluate(() => typeof (window as any).pick)).toBe('function');
  await page.evaluate(() => (window as any).pick());
  const crop = page.getByRole('dialog', { name: 'Crop the picture' });
  await expect(crop).toBeVisible();
  await crop.getByRole('button', { name: 'Cancel' }).click();
  expect(await page.evaluate(() => (window as any).stream.getTracks().every((t: MediaStreamTrack) => t.readyState === 'ended'))).toBe(true);
  const img = block(page, 'image').locator('img');
  await expect(img).toHaveJSProperty('naturalWidth', 500);
  expect(near(await colour(img), [200, 40, 40])).toBe(true);
  expect(own(home, `${DIR}/Lab`)).toEqual([expect.stringMatching(/^Screen [\d -]+\.png$/)]);
});

test('closing while a file is on its way asks, and stopping it leaves nothing', async () => {
  test.setTimeout(120_000);
  const big = disk('Long.webm', await film({ seconds: 6, pad: 90 })), run = await start({ home: shelf({ [`${DIR}/Lab/page.md`]: 'Top\n' }), settings: HERE }), { page, home } = run;
  await slowDisk(page);
  await open(page, 'Lab');
  await words(page).click();
  await choose(page, () => page.keyboard.press('Control+Shift+m'), big);
  await expect(page.locator('.arriving')).toContainText('%');
  await page.locator('.titlebar').getByRole('button', { name: 'Close', exact: true }).click();
  const ask = page.getByRole('dialog', { name: 'Stop copying “Long.webm”?' });
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Stop and close' }).click();
  await run.exit;
  expect(own(home, `${DIR}/Lab`)).toEqual([]);
  expect(peek(`${DIR}/Lab/page.md`)).toBe('Top\n');
  fs.rmSync(big);
});

