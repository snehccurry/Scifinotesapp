// The app as a whole: the first minute, trash, backup, another folder, one running copy, and going on where you were.
import { chromium, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { exe, throwaway } from '../../tools/launch.mjs';
import { act, files, oldNotes, open, peek, png, put, read, row, SMALL, snap, start, test, title, words } from './help';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const panel = (page: import('@playwright/test').Page) => page.locator('dialog[open]').last();
const today = () => { const d = new Date(); return `Sci-fi Notes ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.zip`; };
const lab = () => put(throwaway('notes'), {
  'Physics/Waves/Lab/page.md': 'Three swings.\n\n![Set-up](files/set-up.png)\n',
  'Physics/Waves/Lab/files/set-up.png': png(),
  'Physics/Waves/Plan.txt': 'Buy string',
  'Maths/Sets/Union.txt': 'A or B',
});

test('the first minute: a greeting, and pages with ink, a clip and a 3D drawing that all work', async () => {
  const { page, home } = await start({ first: true });
  await expect(panel(page)).toContainText('Notes you can see through');
  await expect(page.getByRole('tab', { name: 'Welcome' })).toBeVisible();
  await snap(page, 'first');
  await panel(page).getByText('Glass', { exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-look', 'glass');
  await sleep(300);
  await snap(page, 'first-glass');
  await page.keyboard.press('Escape');
  const loaded = (at: string) => expect.poll(() => page.locator(`.page:not([hidden]) ${at}`).evaluateAll((l) => l.length > 0 && l.every((i) => (i as HTMLImageElement).naturalWidth > 0))).toBe(true);
  await loaded('.is-image img');
  await sleep(300);
  await snap(page, 'first-page');
  await open(page, 'Clips and ink');
  await loaded('.is-ink img');
  await expect.poll(() => page.locator('.page:not([hidden]) video').evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThan(1);
  await page.getByRole('button', { name: 'Play', exact: true }).first().click();
  await expect.poll(() => page.locator('.page:not([hidden]) video').evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0.4);
  await page.keyboard.press('F8');
  await snap(page, 'first-clips');
  await open(page, 'A 3D drawing');
  await loaded('.is-scene img');
  await snap(page, 'first-3d');
  await open(page, 'A plain page');
  await snap(page, 'first-plain');
  expect(files(home).filter((f) => f.includes('/files/'))).toHaveLength(8);
  // Looking at them changes nothing.
  expect(files(home).some((f) => f.includes('.history'))).toBe(false);
});

test('people who come from the first app are told that nothing was changed, and nothing was', async () => {
  const home = oldNotes(), before = files(home).map((f) => [f, fs.readFileSync(path.join(home, f), 'latin1')]);
  const { page } = await start({ home, first: true });
  await expect(panel(page)).toContainText('1 notebook with 3 pages');
  await snap(page, 'first-old');
  await page.getByRole('button', { name: 'Go to my notes' }).click();
  await expect(title(page)).toHaveValue('Doppler effect');
  expect(files(home).map((f) => [f, fs.readFileSync(path.join(home, f), 'latin1')])).toEqual(before);
  await act(page, 'first steps');
  await expect(title(page)).toHaveValue('Welcome');
  expect(peek('Physics/First steps/Welcome/page.md')).toContain('Five things to try');
});

test('a page with its picture goes to the trash, is looked at there, and comes back whole', async () => {
  const home = lab();
  const { page } = await start({ home, settings: SMALL });
  await open(page, 'Lab');
  await act(page, 'move this page to the trash');
  await expect(row(page, 'Lab')).toHaveCount(0);
  await page.keyboard.press('Control+Shift+Delete');
  await expect(panel(page)).toContainText('Three swings.');
  await expect(panel(page)).toContainText('1 file');
  await snap(page, 'trash');
  await panel(page).getByRole('button', { name: 'Delete for good' }).click();
  await expect(panel(page)).toContainText('With it goes 1 file.');
  await page.keyboard.press('Escape'); // only the question goes away
  await expect(panel(page).getByRole('heading', { name: 'Trash' })).toBeVisible();
  await panel(page).getByRole('option').press('Enter');
  await expect(panel(page)).toContainText('“Lab” is back in Waves.');
  await panel(page).getByRole('button', { name: 'Open it' }).click();
  await expect(title(page)).toHaveValue('Lab');
  await expect.poll(() => page.locator('.page:not([hidden]) .is-image img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(240);
  expect(files(home).filter((f) => f.startsWith('.trash'))).toEqual([]);

  await act(page, 'move this page to the trash');
  await page.keyboard.press('Control+Shift+Delete');
  await panel(page).getByRole('button', { name: 'Delete for good' }).click();
  await panel(page).getByRole('button', { name: 'Delete for good' }).last().click();
  await expect(panel(page)).toContainText('The trash is empty.');
  expect(files(home).filter((f) => f.includes('Lab'))).toEqual([]);
});

test('everything goes into one file, and a lost notebook comes back beside the others', async () => {
  const home = lab(), kept = throwaway('backup'), zip = path.join(kept, today());
  const { page } = await start({ home, settings: SMALL, env: { SCIFINOTES_SAVE_TO: kept, SCIFINOTES_OPEN: zip } });
  await open(page, 'Plan');
  await words(page).press('Control+End');
  await page.keyboard.type(' and glue');
  await page.keyboard.press('Control+Shift+B'); // before it was saved
  await panel(page).getByRole('button', { name: 'Back up now' }).click();
  await expect(panel(page)).toContainText('3 pages and 1 file from 2 notebooks');
  await snap(page, 'backup-made');
  expect(files(kept)).toEqual([today()]);
  await page.keyboard.press('Escape');

  // Something goes wrong with the notes.
  fs.rmSync(path.join(home, 'Maths'), { recursive: true });
  fs.writeFileSync(path.join(home, 'Physics/Waves/Plan.txt'), 'spoiled');
  await page.keyboard.press('Control+Shift+B');
  await panel(page).getByRole('button', { name: 'Bring notes back' }).click();
  await expect(panel(page).getByRole('checkbox')).toHaveCount(2);
  const [maths, physics] = [panel(page).getByRole('checkbox', { name: /Maths/ }), panel(page).getByRole('checkbox', { name: /Physics/ })];
  await expect(maths).toBeChecked();
  await expect(physics).not.toBeChecked();
  await physics.check();
  await snap(page, 'backup-pick');
  await panel(page).getByRole('button', { name: 'Bring back 2 notebooks' }).click();
  await expect(panel(page)).toContainText('are back.');
  const beside = fs.readdirSync(home).find((f) => f.startsWith('Physics (backup'))!;
  expect([read('Maths/Sets/Union.txt'), read('Physics/Waves/Plan.txt'), read(`${beside}/Waves/Plan.txt`)]).toEqual(['A or B', 'spoiled', 'Buy string and glue']);
  expect(fs.readFileSync(path.join(home, beside, 'Waves/Lab/files/set-up.png')).equals(png())).toBe(true);
  await panel(page).getByRole('button', { name: 'Go to the first' }).click();
  await expect(page.locator('.row.is-section', { hasText: 'Sets' })).toBeVisible();

  // Half a backup, as after a copy that was cut off.
  fs.writeFileSync(zip, fs.readFileSync(zip).subarray(0, 900));
  await page.keyboard.press('Control+Shift+B');
  await panel(page).getByRole('button', { name: 'Bring notes back' }).click();
  await expect(panel(page)).toContainText('its end is missing');
  await snap(page, 'backup-cut-off');
});

test('starting it again brings the open window to the front and makes no second one', async () => {
  const run = await start({ home: lab(), settings: SMALL });
  await run.page.evaluate(() => { (window as any).same = true; });
  const again = () => new Promise<number | null>((done) => {
    const p = spawn(exe, [], { stdio: 'ignore', env: { ...process.env, SCIFINOTES_HOME: run.home, SCIFINOTES_SETTINGS: run.config, SCIFINOTES_NO_FOCUS: '1' } });
    const late = setTimeout(() => p.kill(), 15_000);
    p.once('exit', (code) => { clearTimeout(late); done(code); });
  });
  expect(await again()).toBe(0);
  expect(run.context.pages()).toHaveLength(1);
  expect(await run.page.evaluate(() => (window as any).same)).toBe(true);
});

test('another notes folder: a question first, then the app opens again with it', async () => {
  const home = lab(), other = put(throwaway('other'), { 'Garden/Plants/Beans.txt': 'water them' });
  const run = await start({ home, settings: SMALL, env: { SCIFINOTES_OPEN: other } }), { page } = run;
  await open(page, 'Plan');
  await words(page).press('Control+End');
  await page.keyboard.type(' now');
  await page.keyboard.press('Control+,');
  await panel(page).getByRole('button', { name: 'Change…' }).click();
  await expect(panel(page)).toContainText('It has 1 notebook with 1 page.');
  await snap(page, 'folder');
  await panel(page).getByRole('button', { name: 'Use it' }).click();
  await run.exit;
  await run.browser.close().catch(() => {});
  expect(fs.readFileSync(path.join(home, 'Physics/Waves/Plan.txt'), 'utf8')).toBe('Buy string now');
  // The new copy was started by the app itself, with the same port for the test.
  let next;
  for (let i = 0; i < 80 && !next; i++) { await sleep(250); next = await chromium.connectOverCDP(`http://127.0.0.1:${run.port}`).catch(() => undefined); }
  const p = next!.contexts()[0].pages()[0];
  await expect(row(p, 'Beans')).toBeVisible();
  expect(JSON.parse(fs.readFileSync(path.join(run.config, 'settings.json'), 'utf8')).folder).toBe(other);
  await p.locator('.titlebar').getByRole('button', { name: 'Close', exact: true }).click();
  await expect.poll(async () => { try { await fetch(`http://127.0.0.1:${run.port}/json/version`); return 'open'; } catch { return 'closed'; } }, { timeout: 15_000 }).toBe('closed');
  expect(files(other)).toEqual(['Garden/Plants/Beans.txt']);
});

test('a page opens where you left it, also the next time', async () => {
  const long = (n: number) => Array.from({ length: n }, (_, i) => `Line ${i + 1} of a long page about waves.`).join('\n\n');
  const home = put(throwaway('notes'), { 'N/S/Rich one/page.md': long(300), 'N/S/Flat one.txt': long(300), 'N/S/Elsewhere.txt': 'x' });
  let run = await start({ home, settings: SMALL }), { page } = run;
  const top = () => page.locator('.page:not([hidden]) .page-scroll').evaluate((e) => Math.round(e.scrollTop));
  // A page that has the keyboard may move by a line when it measures the lines that come into view, so where it stands after
  // that is the place to come back to.
  const go = async (name: string, y: number) => {
    await open(page, name);
    await page.locator('.page:not([hidden]) .page-scroll').evaluate((e, y) => { e.scrollTop = y; }, y);
    await sleep(150);
    const at = await top();
    expect(Math.abs(at - y)).toBeLessThan(60);
    return at;
  };
  const rich = await go('Rich one', 4000), flat = await go('Flat one', 2500);
  await open(page, 'Elsewhere');
  await open(page, 'Rich one');
  await expect.poll(top).toBe(rich);
  await open(page, 'Flat one');
  await expect.poll(top).toBe(flat);
  await run.close();
  run = await start({ home, config: run.config });
  page = run.page;
  await expect(title(page)).toHaveValue('Flat one');
  await expect.poll(top).toBe(flat);
  await open(page, 'Rich one');
  await expect.poll(top).toBe(rich);
});

test('ink and 3D work in a page’s own window', async () => {
  const run = await start({ home: lab(), settings: SMALL });
  await open(run.page, 'Lab');
  await run.page.keyboard.press('Control+Shift+O');
  const own = await run.window('Physics/Waves/Lab');
  await words(own).press('Control+End');
  await own.keyboard.press('Control+Shift+I');
  await own.waitForSelector('.studio.is-ink .ink-sheet');
  const b = (await own.locator('.ink-sheet').boundingBox())!;
  await own.mouse.move(b.x + 60, b.y + 60);
  await own.mouse.down();
  await own.mouse.move(b.x + 200, b.y + 140, { steps: 8 });
  await own.mouse.up();
  await own.getByRole('button', { name: 'Done' }).click();
  await expect(own.locator('.is-ink img')).toBeVisible();
  await expect.poll(() => peek('Physics/Waves/Lab/page.md')).toContain('.ink.svg');
  await own.keyboard.press('Control+Shift+D');
  await own.locator('.start3d').getByRole('button', { name: 'House' }).click({ timeout: 30_000 });
  await sleep(800);
  await own.getByRole('button', { name: 'Done' }).click();
  await expect(own.locator('.is-scene img')).toBeVisible();
  await expect.poll(() => peek('Physics/Waves/Lab/page.md')).toContain('.scene.png');
  await snap(own, 'own-window');
  // Trashed from the main window, its window goes too.
  await row(run.page, 'Lab').focus();
  await run.page.keyboard.press('Delete');
  await expect.poll(() => run.context.pages().length).toBe(1);
  expect(fs.existsSync(path.join(run.home, 'Physics/Waves/Lab'))).toBe(false);
});

test('a notes folder that is away for a moment is not an empty one', async () => {
  const run = await start({ home: lab(), settings: SMALL }), { page, home } = run, away = `${home}-away`;
  await open(page, 'Plan');
  fs.renameSync(home, away);
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await expect(page.locator('.toast')).toContainText('can’t be reached');
  await expect(row(page, 'Lab')).toBeVisible();
  // Started again meanwhile, the app says so instead of showing nothing.
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('can’t be reached');
  await snap(page, 'cannot-start');
  expect(fs.readFileSync(path.join(run.config, 'problems.txt'), 'utf8')).toContain('can’t be reached');
  fs.renameSync(away, home);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(row(page, 'Lab')).toBeVisible();
  expect(peek('Physics/Waves/Plan.txt')).toBe('Buy string');
});
