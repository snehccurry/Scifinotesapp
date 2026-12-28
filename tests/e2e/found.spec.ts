// What two careful reviews of the new app found, each tried in the real window the way it was found.
import { expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { throwaway } from '../../tools/launch.mjs';
import { readInk } from '../../src/features/ink/file';
import { strokesOf } from '../../src/features/ink/model';
import { EXAMPLES } from '../../src/features/studio3d/examples';
import { readScene, writeScene } from '../../src/features/studio3d/file';
import { files, make, open, past, peek, png, put, read, row, section, SMALL, snap, start, state, test, title, words } from './help';

const DIR = 'Physics/Waves', HERE = { ...SMALL, section: DIR };
const shelf = (more: Record<string, string | Buffer> = {}) => put(throwaway('notes'), { [`${DIR}/Doppler.txt`]: 'pitch\n', ...more });
const pages = (page: Page) => page.locator('.row.is-page .row-title').allTextContents();
const done = async (page: Page) => { await page.getByRole('button', { name: 'Done' }).click(); await expect(page.locator('.studio')).toHaveCount(0); };
const ready3d = (page: Page) => expect(page.locator('.studio-ball')).toBeVisible({ timeout: 20000 });
const readyInk = (page: Page) => expect(page.locator('.ink-sheet')).toBeVisible({ timeout: 20000 });
async function ink(page: Page, y: number) {
  const b = (await page.locator('.ink-sheet').boundingBox())!;
  await page.mouse.move(b.x + b.width * 0.2, b.y + b.height * y);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 0.5, b.y + b.height * (y + 0.05), { steps: 4 });
  await page.mouse.move(b.x + b.width * 0.8, b.y + b.height * y, { steps: 4 });
  await page.mouse.up();
}

test('deleting a page from the list never lets Ctrl+Z change another page', async () => {
  const { page } = await start({ home: shelf(), settings: HERE });
  await make(page, 'Keep me');
  await page.keyboard.type('Important words that must stay.');
  await make(page, 'Throw away');
  await page.keyboard.type('x');
  await expect(state(page)).toHaveText(/^Saved/);
  await row(page, 'Throw away').click();
  await row(page, 'Throw away').focus();
  await page.keyboard.press('Delete');
  await expect(row(page, 'Throw away')).toHaveCount(0);
  await expect(title(page)).toHaveValue('Keep me');
  // The keyboard is still in the list, on the row that took its place.
  await expect(row(page, 'Keep me').or(row(page, 'Doppler')).and(page.locator(':focus'))).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(row(page, 'Throw away')).toBeFocused();
  await page.waitForTimeout(900);
  expect(read(`${DIR}/Keep me/page.md`)).toBe('Important words that must stay.\n');
  expect(read(`${DIR}/Throw away/page.md`)).toBe('x\n');
  // By its command, from the middle of the page: the same key right after it brings the page back.
  await open(page, 'Keep me');
  await open(page, 'Throw away');
  await words(page).click();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('move this page to the trash');
  await page.keyboard.press('Enter');
  await expect(row(page, 'Throw away')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(row(page, 'Throw away')).toHaveCount(1);
  await page.waitForTimeout(900);
  expect(read(`${DIR}/Keep me/page.md`)).toBe('Important words that must stay.\n');
});

test('new names from the keyboard: it goes on from the row', async () => {
  const { page } = await start({ home: shelf(), settings: HERE });
  await page.keyboard.press('Control+k');
  await page.keyboard.type('new notebook');
  await page.keyboard.press('Enter');
  await expect(page.locator('.name-field')).toBeFocused();
  await page.keyboard.type('Chemistry');
  await page.keyboard.press('Enter');
  const nb = page.locator('.row.is-notebook', { hasText: 'Chemistry' });
  await expect(nb).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(section(page, 'Notes')).toBeFocused();
  await page.keyboard.press('F2');
  await page.keyboard.type('Atoms');
  await page.keyboard.press('Enter');
  await expect(section(page, 'Atoms')).toBeFocused();
  // F2 on a page in the list is for that page, not for the one that is open.
  await make(page, 'Open one');
  await make(page, 'Other');
  await open(page, 'Open one');
  await row(page, 'Other').focus();
  await page.keyboard.press('F2');
  await page.keyboard.type('New name');
  await page.keyboard.press('Enter');
  await expect(row(page, 'New name')).toBeFocused();
  expect((await pages(page)).sort()).toEqual(['New name', 'Open one']);
});

test('a page indents like Python, keeps the signs in sums, and is the same after a restart', async () => {
  const home = shelf(), first = await start({ home, settings: HERE });
  const { page } = first, file = `${DIR}/Lab/page.md`;
  await make(page, 'Lab');
  for (const l of ['for x in y:', 'if x:', 'print(2 * x * 3)']) { await page.keyboard.type(l); await page.keyboard.press('Enter'); }
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('T = 2 * pi * sqrt(L / g), 2 ** 8 and 3 ** 2, *really*');
  const n = '\u00a0'.repeat(4);
  await expect.poll(() => peek(file)).toBe(`for x in y:\n\n${n}if x:\n\n${n}${n}print(2 \\* x \\* 3)\n\nT = 2 \\* pi \\* sqrt(L / g), 2 \\*\\* 8 and 3 \\*\\* 2, *really*\n`);
  await expect(words(page).locator('em')).toHaveText('really');
  // One Undo, and the signs are signs again.
  await page.keyboard.press('Control+z');
  await expect(words(page).locator('em')).toHaveCount(0);
  await expect.poll(() => read(file)).toContain('\\*really\\*\n');
  await snap(page, 'indent');
  // Really indented on the screen too.
  const left = (t: string) => words(page).locator('p', { hasText: t }).evaluate((p) => { const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT).nextNode()!, at = w.textContent!.search(/\S/), r = document.createRange(); r.setStart(w, at); r.setEnd(w, at + 1); return r.getBoundingClientRect().left; });
  const [a, b, c] = [await left('for x'), await left('if x'), await left('print')];
  expect(b - a).toBeGreaterThan(10);
  expect(c - b).toBeCloseTo(b - a, 0);
  const saved = read(file);
  await first.close();
  const again = await start({ home, settings: HERE });
  await open(again.page, 'Lab');
  await words(again.page).click();
  await again.page.keyboard.press('Control+End');
  await again.page.keyboard.type('!');
  await expect.poll(() => read(file)).toBe(saved.replace(/\n$/, '!\n'));
  await expect(row(again.page, 'Lab').locator('small')).toHaveText(/^for x in y · if x · print\(2 \* x \* 3\) · T = 2 \* pi/);
});

test('the insert menu shows everything, finds a to-do, and fits where it is', async () => {
  const { page } = await start({ home: shelf(), settings: HERE });
  await make(page, 'Lab');
  await page.keyboard.type('/');
  const list = page.locator('.suggest');
  for (const t of ['3D drawing', 'Ink drawing', 'Voice note', 'Heading 1', 'Table']) await expect(list.getByRole('option', { name: t })).toHaveCount(1);
  await snap(page, 'insert-all');
  // The last one can be reached with the keys, and is in sight.
  await page.keyboard.press('ArrowUp');
  await expect(list.locator('[aria-selected=true]')).toBeInViewport({ ratio: 1 });
  await expect(list.locator('[aria-selected=true]')).toContainText('Date and time');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('/to-do');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Milk');
  await page.keyboard.press('Control+Enter');
  await expect.poll(() => peek(`${DIR}/Lab/page.md`)).toBe('- [x] Milk\n');
  // A tick: a long and a short side, turned by 45 degrees and by nothing else.
  const box = words(page).locator('li.task input');
  expect(await box.evaluate((i) => { const s = getComputedStyle(i, '::after'), r = i.getBoundingClientRect(); return { turned: `${s.rotate} ${s.transform}`, long: parseFloat(s.width) > parseFloat(s.height) * 1.5, fits: parseFloat(s.width) > r.width * 0.4 && parseFloat(s.width) < r.width * 0.75 }; })).toEqual({ turned: '-45deg none', long: true, fits: true });
  await snap(page, 'tick');
  if (process.env.SCIFI_SHOTS) { const b = (await box.boundingBox())!; await page.screenshot({ path: path.join(process.env.SCIFI_SHOTS, 'test-tick-near.png'), clip: { x: b.x - 6, y: b.y - 6, width: 60, height: 30 } }); }
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/table');
  await page.keyboard.press('Enter');
  await page.keyboard.type('keep /code');
  await expect(list).toHaveCount(0);
  await page.keyboard.press('Control+Enter');
  await page.keyboard.type('out');
  await expect.poll(() => peek(`${DIR}/Lab/page.md`)).toMatch(/\| keep \/code +\|[\s\S]+\|\n\nout\n$/);
});

test('ink on two pictures whose long names differ only at the end', async () => {
  const long = 'How the first steam engines changed the way people worked and travelled in towns - page ';
  const { page, home } = await start({ home: shelf({ [`${DIR}/Towns/page.md`]: [1, 2].map((n) => `![${n}](<files/${long}${n}.png>)\n`).join('\n'), [`${DIR}/Towns/files/${long}1.png`]: png(480, 160), [`${DIR}/Towns/files/${long}2.png`]: png(480, 160) }), settings: HERE });
  await open(page, 'Towns');
  const pictures = page.locator('.page:not([hidden]) .is-image'), inks = () => files(path.join(home, DIR, 'Towns/files')).filter((f) => f.endsWith('.ink.json'));
  const drawOn = async (i: number, lines: number) => {
    await pictures.nth(i).locator('img').first().click();
    await page.getByRole('button', { name: /Draw on it|Change the ink/ }).click();
    await readyInk(page);
    for (let k = 0; k < lines; k++) { await ink(page, 0.2 + k * 0.2); await page.waitForTimeout(1100); } // each line gets a save of its own
    await done(page);
  };
  await drawOn(0, 1);
  await drawOn(1, 3);
  expect(inks()).toHaveLength(2);
  expect(inks().map((f) => strokesOf(readInk(read(`${DIR}/Towns/files/${f}`)).drawing).length).sort()).toEqual([1, 3]);
  await expect(page.locator('.toast', { hasText: 'changed in another place' })).toHaveCount(0);
  const named = [...read(`${DIR}/Towns/page.md`).matchAll(/"ink":"([^"]+)"/g)].map((m) => m[1]);
  expect(new Set(named).size).toBe(2);
  expect(strokesOf(readInk(read(`${DIR}/Towns/files/${named[0]}`)).drawing)).toHaveLength(1);
});

test('an emptied 3D drawing says so, and comes back from its earlier versions', async () => {
  const house = EXAMPLES.find((e) => e.id === 'house')!.make(), file = `${DIR}/Lab/files/House.scene.json`;
  const home = shelf({ [`${DIR}/Lab/page.md`]: 'Before\n\n![House](files/House.scene.png)<!--scifi {"type":"scene","file":"House.scene.json"}-->\n', [file]: writeScene(house), [`${DIR}/Lab/files/House.scene.png`]: png() });
  const first = await start({ home, settings: HERE }), { page } = first;
  const block = page.locator('.page:not([hidden]) .is-scene'), card = block.locator('.media-card');
  await open(page, 'Lab');
  await block.locator('img').dblclick();
  await ready3d(page);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await done(page);
  await expect(card).toContainText('This drawing is empty.');
  await snap(page, '3d-empty');
  expect(readScene(read(file)).scene.things).toHaveLength(0);
  await first.close();

  const again = await start({ home, settings: HERE }), p = again.page, here = p.locator('.page:not([hidden]) .is-scene');
  await open(p, 'Lab');
  await expect(here.locator('.media-card')).toContainText('This drawing is empty.');
  await here.getByRole('button', { name: 'Earlier versions' }).click();
  const panel = p.locator('.dialog.is-split');
  await expect(panel.locator('.past-drawing')).toBeVisible({ timeout: 15000 });
  expect(await panel.locator('.past-drawing').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(400);
  await expect(panel.getByRole('button', { name: 'House' })).toHaveAttribute('aria-pressed', 'true');
  await snap(p, '3d-history');
  await panel.getByRole('button', { name: 'Bring this back' }).click();
  await expect.poll(() => readScene(read(file)).scene.things.length).toBe(house.things.length);
  await expect(here.locator('img')).toBeVisible();
  await expect.poll(() => here.locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(400);
  expect(read(`${DIR}/Lab/page.md`)).toContain('"file":"House.scene.json"');
  // And back again.
  await p.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect(here.locator('.media-card')).toContainText('This drawing is empty.');
  await expect.poll(() => readScene(read(file)).scene.things.length).toBe(0);
  expect(past(`${DIR}/Lab/.history/files/House.scene.json`).length).toBeGreaterThanOrEqual(2);
});

test('F shows all of a 3D drawing, and the studio leads to its earlier versions', async () => {
  const house = EXAMPLES.find((e) => e.id === 'house')!.make();
  const { page } = await start({ home: shelf({ [`${DIR}/Lab/page.md`]: '![House](files/House.scene.png)<!--scifi {"type":"scene","file":"House.scene.json"}-->\n', [`${DIR}/Lab/files/House.scene.json`]: writeScene(house), [`${DIR}/Lab/files/House.scene.png`]: png() }), settings: { ...HERE, motion: 'less' } });
  await open(page, 'Lab');
  await page.locator('.page:not([hidden]) .is-scene img').dblclick();
  await ready3d(page);
  const thing = page.locator('.thing-pick').last();
  if (!(await thing.isVisible())) await page.getByRole('button', { name: 'Show the details' }).click();
  await thing.click();
  const b = (await page.locator('.studio-stage').boundingBox())!, look = async () => { await page.mouse.move(5, 200); await page.waitForTimeout(300); return page.screenshot({ clip: { x: b.x + 20, y: b.y + 120, width: b.width * 0.6, height: b.height - 180 } }); };
  // The key does what its button says, also with something selected.
  await page.getByRole('button', { name: 'See all of it (F)' }).click();
  const all = await look();
  await page.keyboard.press('Shift+F');
  const near = await look();
  await page.keyboard.press('f');
  await expect.poll(async () => (await look()).equals(all), { timeout: 8000 }).toBe(true);
  const again = await look();
  if (process.env.SCIFI_SHOTS) for (const [n, b] of Object.entries({ all, near, again })) fs.writeFileSync(path.join(process.env.SCIFI_SHOTS, `test-3d-fit-${n}.png`), b);
  expect([near.equals(all), again.equals(near)]).toEqual([false, false]);
  await page.getByRole('button', { name: 'Earlier versions' }).click();
  // Only where we looked from changed since, and that is a version too.
  await expect(page.locator('.dialog .past-drawing')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.studio')).toHaveCount(0);
});

test('drawings that were closed leave nothing behind in memory', async () => {
  test.setTimeout(240_000);
  const rocket = EXAMPLES.find((e) => e.id === 'rocket')!.make();
  const { page } = await start({ home: shelf({ [`${DIR}/Lab/page.md`]: '![R](files/R.scene.png)<!--scifi {"type":"scene","file":"R.scene.json"}-->\n', [`${DIR}/Lab/files/R.scene.json`]: writeScene(rocket), [`${DIR}/Lab/files/R.scene.png`]: png() }), settings: { ...HERE, motion: 'less' } });
  await open(page, 'Lab');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const count = async () => {
    for (let i = 0; i < 3; i++) { await cdp.send('HeapProfiler.collectGarbage'); await page.waitForTimeout(150); }
    const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value])), h = (await cdp.send('Runtime.getHeapUsage')) as { usedSize: number; backingStorageSize?: number };
    return { nodes: m.Nodes, listeners: m.JSEventListeners, heap: Math.round(h.usedSize / 1024), buffers: Math.round((h.backingStorageSize ?? 0) / 1024) };
  };
  // Only locators: `waitForSelector` keeps hold of every element it returns, which looks like a leak of the app.
  const times = async (go: () => Promise<void>) => {
    for (let i = 0; i < 3; i++) await go(); // what is loaded once and kept
    const a = await count();
    for (let i = 0; i < 6; i++) await go();
    const b = await count();
    return { nodes: (b.nodes - a.nodes) / 6, listeners: (b.listeners - a.listeners) / 6, buffers: (b.buffers - a.buffers) / 6 };
  };
  const three = await times(async () => { await page.locator('.page:not([hidden]) .is-scene img').dblclick(); await ready3d(page); await done(page); });
  // One ink drawing, opened again and again.
  await page.keyboard.press('Control+Shift+i');
  await readyInk(page);
  await ink(page, 0.4);
  await done(page);
  const pen = await times(async () => { await page.locator('.page:not([hidden]) .is-ink img').dblclick(); await readyInk(page); await done(page); });
  expect.soft(three.nodes).toBeLessThan(25);
  expect.soft(three.listeners).toBeLessThan(10);
  expect.soft(three.buffers).toBeLessThan(60);
  expect.soft(pen.nodes).toBeLessThan(25);
  expect.soft(pen.listeners).toBeLessThan(10);
});

test('in the smallest window every button can be reached, and nothing runs out of the search', async () => {
  const longest = `${'A long paragraph about spring light and how it changes through the day. '.repeat(12)}\n`;
  const { page } = await start({ home: shelf({ [`${DIR}/Long/page.md`]: longest }), settings: { bounds: { x: 900, y: 420, w: 360, h: 320 }, section: DIR, tabs: [`${DIR}/Doppler.txt`], active: `${DIR}/Doppler.txt` } });
  await expect(title(page)).toHaveValue('Doppler');
  const size = await page.evaluate(() => [innerWidth, innerHeight]);
  /** The buttons that are not whole inside the window, or are covered. */
  const lost = (css: string) => page.locator(css).evaluateAll((l) => l.filter((b) => { const r = b.getBoundingClientRect(); return r.width && (r.left < 0 || r.right > innerWidth + 0.5 || r.top < 0 || r.bottom > innerHeight + 0.5); }).map((b) => `${b.getAttribute('aria-label') ?? b.textContent} ${Math.round(b.getBoundingClientRect().left)}-${Math.round(b.getBoundingClientRect().right)}`));
  expect(await lost('.titlebar button'), `${size}`).toEqual([]);
  await words(page).click();
  await page.keyboard.press('Control+h');
  await expect(page.locator('.find-bar')).toBeVisible();
  expect(await lost('.find-bar button, .find-bar input')).toEqual([]);
  await snap(page, 'small-find');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+,');
  const settings = page.locator('.settings');
  await expect(settings).toBeVisible();
  expect(await settings.evaluate((s) => { const b = s.closest('.dialog-body')!; return b.scrollWidth - b.clientWidth; })).toBe(0);
  await snap(page, 'small-settings');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Shift+f');
  await page.keyboard.type('spring light');
  await expect(page.locator('.found-page .hit').first()).toBeVisible();
  expect(await page.locator('#search-list').evaluate((l) => l.scrollWidth - l.clientWidth)).toBe(0);
  expect(await page.locator('.found-page .hit > span').first().evaluate((s) => s.scrollWidth > s.clientWidth), 'cut with dots, not by the edge').toBe(true);
  await snap(page, 'small-search');
});

test('many tabs keep names that can be read', async () => {
  const { page } = await start({ home: shelf(), settings: { ...HERE, bounds: { x: 700, y: 420, w: 1100, h: 640 } } });
  for (let i = 1; i <= 10; i++) await make(page, `Interesting ${i}`);
  const wide = await page.locator('.tab').evaluateAll((l) => l.map((t) => t.getBoundingClientRect().width));
  expect(Math.min(...wide)).toBeGreaterThan(108);
  await expect(page.locator('.tab.is-here')).toBeInViewport({ ratio: 0.99 });
  await snap(page, 'tabs');
  const other = page.locator('.tab').nth(9);
  await other.hover();
  await expect(other.locator('.tab-close')).toBeVisible();
  await other.locator('.tab-close').click();
  await expect(page.locator('.tab', { hasText: 'Interesting 9' })).toHaveCount(0);
});

test('old pages with the names of devices are there', async () => {
  const { page } = await start({ home: put(throwaway('notes'), { 'English/Grammar/Ordinary.txt': 'a\n', 'English/Grammar/Aux. verbs.txt': 'have, be, do\n', 'English/Grammar/Con.txt': 'con\n', 'English/Aux/a.txt': 'x\n' }), first: true });
  await expect(page.locator('.is-welcome')).toContainText('1 notebook with 4 pages');
  await page.locator('.is-welcome .solid').click();
  await section(page, 'Grammar').click();
  await expect.poll(async () => (await pages(page)).sort()).toEqual(['Aux. verbs', 'Con', 'Ordinary']);
  await open(page, 'Aux. verbs');
  await words(page).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('will');
  await expect.poll(() => peek('English/Grammar/Aux. verbs.txt')).toBe('have, be, do\nwill');
  await expect(section(page, 'Aux')).toHaveCount(1);
});
