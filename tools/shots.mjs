// Pictures of every main screen.
//
//   npm run shots                  the built interface over a drawn slide, headless: nothing opens on the screen
//   npm run shots -- --real        the real window over a real slide, plus the check that the glass is see-through
//   npm run shots -- --strong      as Windows shows them with a contrast theme (--light: a light one)
//   npm run shots -- --audit       also names of controls, contrast and sizes on each screen (tools/audit.mjs)
//   npm run shots -- [--real] ghost,film   only the pictures whose name contains one of these
//
// They are saved in shots/ (or SCIFI_SHOTS). All notes in them are made up (src/dev/sample.ts).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { audit } from './audit.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = process.env.SCIFI_SHOTS ?? path.join(repo, 'shots');
const real = process.argv.includes('--real'), checking = process.argv.includes('--audit'), strong = process.argv.includes('--strong'), only = process.argv.slice(2).find((a) => !a.startsWith('--'))?.split(',');
fs.mkdirSync(out, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const page = async (p, title) => {
  await p.keyboard.press('Control+k');
  await p.keyboard.type(title);
  await p.keyboard.press('Enter');
  await p.waitForFunction((t) => document.querySelector('.page:not([hidden]) .page-title')?.value === t, title);
};
const RICH = 'Wave equation', LAB = 'Pendulum lab', FILM = 'Pendulum on film';
const words = (p) => p.getByRole('textbox', { name: 'Page text' }).filter({ visible: true });
/** A new line at the end of the page. */
const end = async (p) => { await words(p).press('Control+End'); await p.keyboard.press('Enter'); };
const run = async (p, action) => { await p.keyboard.press('Control+k'); await p.keyboard.type(action); await p.keyboard.press('Enter'); await sleep(200); };
/** Change the page, so there is an earlier version of it. */
const earlier = async (p) => {
  await page(p, LAB);
  await words(p).press('Control+End');
  await p.keyboard.type('The slope came out as 4.05, so g is 9.75.');
  await p.keyboard.press('Control+s');
  await sleep(300);
};

const block = (p, type) => p.locator(`.page:not([hidden]) [data-block=${type}]`);
const film_ = async (p) => { await page(p, FILM); await p.waitForFunction(() => document.querySelector('.page:not([hidden]) video')?.readyState > 1); await sleep(300); };
const crop = async (p) => { await film_(p); await block(p, 'image').first().click(); await p.getByRole('button', { name: 'Crop', exact: true }).click(); await p.getByRole('button', { name: 'Top left corner' }).press('Shift+ArrowRight'); for (const k of ['Shift+ArrowRight', 'Shift+ArrowDown', 'Shift+ArrowDown']) await p.keyboard.press(k); await p.getByRole('button', { name: 'Right side' }).press('Shift+ArrowLeft'); await sleep(200); };

/** The 3D studio over a page, with one of its examples. */
const studio = (example, more) => async (p) => {
  await page(p, RICH);
  await words(p).press('Control+End');
  await p.keyboard.press('Control+Shift+D');
  await p.waitForSelector('.start3d', { timeout: 30_000 });
  await sleep(500);
  if (example) { await p.locator('.start3d').getByRole('button', { name: example }).click(); await sleep(900); }
  await more?.(p);
};
const spot = async (p, x, y) => { const b = await p.locator('.studio-stage').boundingBox(); return [b.x + b.width * x, b.y + b.height * y]; };
const pull = async (p, points, let_go = true) => { for (const [i, q] of points.entries()) { await p.mouse.move(...(await spot(p, ...q)), { steps: 8 }); if (!i) await p.mouse.down(); } if (let_go) await p.mouse.up(); await sleep(400); };
const done3d = async (p) => { await p.getByRole('button', { name: 'Done' }).click(); await p.waitForSelector('.studio', { state: 'detached' }); await sleep(600); };

/** The ink studio over a page, with some ink drawn by a mouse. Points are in dots from the corner of the sheet. */
const ink = (more, draw = true) => async (p) => {
  await page(p, RICH);
  await words(p).press('Control+End');
  await p.keyboard.press('Control+Shift+I');
  await p.waitForSelector('.studio.is-ink .ink-sheet', { timeout: 30_000 });
  await sleep(300);
  if (draw) await sketch(p);
  await more?.(p);
  await sleep(300);
};
const line = async (p, points) => {
  const b = await p.locator('.ink-sheet').boundingBox(), k = Math.min(1, b.width / 860);
  for (const [i, [x, y]] of points.entries()) { await p.mouse.move(b.x + x * k, b.y + y * k, { steps: i ? 2 : 1 }); if (!i) await p.mouse.down(); }
  await p.mouse.up();
};
const curve = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
const sketch = async (p) => {
  await p.keyboard.press('h'); await line(p, curve(8, (t) => [96 + t * 200, 62 + Math.sin(t * 3) * 3]));
  await p.keyboard.press('s'); await p.locator('.options').getByRole('radio', { name: 'Arrow' }).click();
  await line(p, [[90, 240], [700, 240]]); await line(p, [[90, 330], [90, 120]]);
  await p.keyboard.press('p'); await p.keyboard.press('1'); await line(p, curve(90, (t) => [90 + t * 560, 240 - 78 * Math.exp(-t * 1.1) * Math.sin(t * 21)]));
  await p.keyboard.press('7');
  const w = (x, y, s, pts) => pts.map(([a, b]) => [x + a * s, y + b * s]);
  for (const l of [w(104, 44, 10, [[0, 0], [0.8, 3], [1.6, 0.8], [2.4, 3], [3.2, 0]]), w(142, 44, 10, [[2, 0.8], [1, 0.2], [0, 1.4], [0.6, 2.8], [1.8, 2.2], [2, 0.6], [2.1, 2.6], [2.8, 2.9]]), w(172, 44, 10, [[0, 0.2], [1, 3], [2, 0.2]]), w(196, 44, 10, [[0, 1.6], [1.8, 1.4], [1.4, 0.2], [0.3, 0.6], [0.1, 2.2], [1, 3], [2.2, 2.5]])]) await line(p, curve(l.length * 4, (t) => { const i = Math.min(l.length - 2, Math.floor(t * (l.length - 1))), f = t * (l.length - 1) - i; return [l[i][0] + (l[i + 1][0] - l[i][0]) * f, l[i][1] + (l[i + 1][1] - l[i][1]) * f]; }));
};
const doneInk = async (p) => { await p.getByRole('button', { name: 'Done' }).click(); await p.waitForSelector('.studio', { state: 'detached' }); await sleep(600); };

/** The trash with things in it: a page with files, a plain page, and a section. */
const trash = async (p) => {
  await page(p, LAB); await run(p, 'move this page to the trash'); await p.locator('.toast').getByRole('button', { name: 'Dismiss' }).click();
  await page(p, 'Doppler effect'); await run(p, 'move this page to the trash');
  await p.keyboard.press('Control+Shift+Delete'); await p.waitForSelector('.is-split .hit'); await sleep(500);
};
const backup = (more) => async (p) => { await p.keyboard.press('Control+Shift+B'); await more?.(p); await sleep(500); };
const first = (kind) => async (p) => { await p.goto(`${p.url()}&first=${kind}`); await p.waitForSelector('.is-welcome'); await sleep(400); };

/** name, width, height, look, opacity, slide, what to do first. A new screen gets a line here. `first`: not with --real. */
const SCREENS = [
  ['dark', 1160, 740, 'dark', 88, 'light'],
  ['glass', 1160, 740, 'glass', 72, 'light', (p) => page(p, RICH)],
  ['glass-on-dark', 1160, 740, 'glass', 72, 'dark'],
  ['ghost', 1160, 740, 'glass', 37, 'light', (p) => page(p, RICH)],
  ['solid', 1160, 740, 'dark', 100, 'light', (p) => page(p, RICH)],
  ['medium', 820, 620, 'glass', 72, 'light', (p) => page(p, RICH)],
  ['small', 460, 560, 'glass', 72, 'light'],
  ['small-drawer', 460, 560, 'dark', 88, 'light', (p) => p.getByRole('button', { name: /Show or hide/ }).click()],
  ['smallest', 360, 320, 'glass', 72, 'light'],
  ['palette', 1160, 740, 'dark', 88, 'light', async (p) => { await p.keyboard.press('Control+k'); await p.keyboard.type('wa'); }],
  ['palette-start', 1160, 740, 'glass', 72, 'light', async (p) => { await run(p, 'bigger'); await run(p, 'smaller'); await p.keyboard.press('Control+k'); }],
  ['palette-small', 460, 560, 'dark', 88, 'light', async (p) => { await p.keyboard.press('Control+k'); await p.keyboard.type('pa'); }],
  ['trash', 1160, 740, 'dark', 88, 'light', trash],
  ['trash-glass', 900, 700, 'glass', 72, 'light', async (p) => { await trash(p); await p.keyboard.press('ArrowDown'); await sleep(300); }],
  ['trash-small', 460, 560, 'dark', 88, 'light', trash],
  ['trash-question', 900, 700, 'glass', 72, 'light', async (p) => { await trash(p); await p.getByRole('button', { name: 'Delete for good' }).click(); }],
  ['trash-empty', 900, 700, 'dark', 88, 'light', (p) => p.keyboard.press('Control+Shift+Delete')],
  ['backup', 900, 700, 'glass', 72, 'light', backup()],
  ['backup-made', 900, 700, 'dark', 88, 'light', backup(async (p) => { await p.getByRole('button', { name: 'Back up now' }).click(); await p.getByText('It was read back').waitFor(); })],
  ['backup-pick', 900, 700, 'glass', 72, 'light', backup(async (p) => { await p.getByRole('button', { name: 'Back up now' }).click(); await p.getByRole('button', { name: 'Done' }).click(); await p.keyboard.press('Control+Shift+B'); await p.getByRole('button', { name: 'Bring notes back' }).click(); await p.waitForSelector('.picks'); })],
  ['backup-small', 360, 320, 'dark', 88, 'light', backup()],
  ['first', 1160, 740, 'dark', 88, 'light', first('new')],
  ['first-glass', 1160, 740, 'glass', 72, 'light', first('new')],
  ['first-old', 900, 700, 'dark', 88, 'light', first('upgrade')],
  ['first-small', 460, 560, 'glass', 72, 'light', first('new')],
  ['first-smallest', 360, 320, 'dark', 88, 'light', first('new')],
  ['settings-small', 460, 560, 'dark', 88, 'light', (p) => p.keyboard.press('Control+,')],
  ['shortcuts-small', 460, 560, 'glass', 72, 'light', async (p) => { await p.keyboard.press('F1'); await p.keyboard.type('ctrl'); }],
  ['settings', 900, 700, 'glass', 72, 'light', (p) => p.keyboard.press('Control+,')],
  ['shortcuts', 1160, 740, 'dark', 88, 'light', (p) => p.keyboard.press('F1')],
  ['licences', 900, 700, 'dark', 88, 'light', (p) => run(p, 'licences')],
  ['licences-small', 460, 560, 'glass', 72, 'light', (p) => run(p, 'licences')],
  ['menu', 1160, 740, 'glass', 72, 'light', (p) => p.locator('.row.is-section', { hasText: 'Waves' }).click({ button: 'right' })],
  ['undo', 820, 620, 'glass', 72, 'light', async (p) => { await p.locator('.row.is-page', { hasText: 'Doppler' }).focus(); await p.keyboard.press('Delete'); }],
  ['question', 820, 620, 'glass', 72, 'light', async (p) => { await p.locator('.row.is-section', { hasText: 'Waves' }).focus(); await p.keyboard.press('Delete'); }],
  ['lab', 1160, 740, 'dark', 88, 'light', (p) => page(p, LAB)],
  ['lab-glass', 1160, 740, 'glass', 72, 'light', (p) => page(p, LAB)],
  ['lab-small', 460, 560, 'glass', 72, 'light', (p) => page(p, LAB)],
  ['lab-end', 900, 700, 'glass', 72, 'light', async (p) => { await page(p, LAB); await words(p).press('Control+End'); }],
  ['table-bar', 900, 700, 'glass', 72, 'light', async (p) => { await page(p, LAB); await words(p).getByText('14.2 s').click(); }],
  ['word-bar', 900, 700, 'dark', 88, 'light', async (p) => { await page(p, LAB); await words(p).getByText('Measure three').dblclick(); }],
  ['insert', 900, 700, 'glass', 72, 'light', async (p) => { await page(p, RICH); await end(p); await p.keyboard.type('/'); }],
  ['insert-small', 460, 560, 'dark', 88, 'light', async (p) => { await page(p, RICH); await end(p); await p.keyboard.type('/he'); }],
  ['link', 900, 700, 'dark', 88, 'light', async (p) => { await page(p, RICH); await end(p); await p.keyboard.type('See [[pen'); }],
  ['link-panel', 900, 700, 'glass', 72, 'light', async (p) => { await page(p, RICH); await end(p); await p.keyboard.press('Control+l'); await p.keyboard.type('example.org'); }],
  ['bubble', 900, 700, 'dark', 88, 'light', async (p) => { await page(p, RICH); await end(p); await p.keyboard.type('[site](https://example.org/a/long/address) and [[Not there]] '); await words(p).getByText('Not there').click(); }],
  ['tags', 900, 700, 'dark', 88, 'light', async (p) => { await page(p, RICH); await end(p); await p.keyboard.type('#e'); }],
  ['find', 900, 700, 'glass', 72, 'light', async (p) => { await page(p, RICH); await p.keyboard.press('Control+h'); await p.keyboard.type('the'); await sleep(200); }],
  ['find-small', 460, 560, 'dark', 88, 'light', async (p) => { await page(p, RICH); await p.keyboard.press('Control+h'); await p.keyboard.type('the'); await sleep(200); }],
  ['search', 1160, 740, 'dark', 88, 'light', async (p) => { await p.keyboard.press('Control+Shift+F'); await p.keyboard.type('length'); await sleep(500); }],
  ['search-small', 460, 560, 'glass', 72, 'light', async (p) => { await p.keyboard.press('Control+Shift+F'); await p.keyboard.type('length'); await sleep(500); }],
  ['search-tags', 900, 700, 'glass', 72, 'light', async (p) => { await p.keyboard.press('Control+Shift+F'); await sleep(400); }],
  ['page-menu', 900, 700, 'glass', 72, 'light', async (p) => { await page(p, LAB); await p.getByRole('button', { name: 'This page' }).filter({ visible: true }).click(); }],
  ['history', 1160, 740, 'dark', 88, 'light', async (p) => { await earlier(p); await p.keyboard.press('Control+Shift+H'); await sleep(400); }],
  ['history-changes', 1160, 740, 'glass', 72, 'light', async (p) => { await earlier(p); await p.keyboard.press('Control+Shift+H'); await p.getByText('What changed since').click(); await sleep(200); }],
  ['history-small', 460, 560, 'dark', 88, 'light', async (p) => { await earlier(p); await p.keyboard.press('Control+Shift+H'); await sleep(400); }],
  ['templates', 1160, 740, 'dark', 88, 'light', async (p) => { await run(p, 'from a template'); await p.keyboard.press('ArrowDown'); await sleep(200); }],
  ['move', 900, 700, 'glass', 72, 'light', (p) => run(p, 'another section')],
  ['import', 900, 700, 'dark', 88, 'light', (p) => run(p, 'import files')],
  ['export', 900, 700, 'glass', 72, 'light', (p) => run(p, 'export this')],
  ['turn', 900, 700, 'glass', 72, 'light', async (p) => { await page(p, 'Doppler effect'); await run(p, 'turn this plain'); }],
  ['film', 1160, 740, 'dark', 88, 'light', film_],
  ['film-glass', 1160, 740, 'glass', 72, 'light', film_],
  ['film-small', 460, 560, 'glass', 72, 'light', film_],
  ['film-smallest', 360, 320, 'dark', 88, 'light', film_],
  ['film-bar', 900, 700, 'glass', 72, 'light', async (p) => { await film_(p); await block(p, 'video').locator('.player-time').click(); }],
  ['film-trim', 900, 700, 'dark', 88, 'light', async (p) => { await film_(p); await block(p, 'video').locator('.player-time').click(); await p.getByRole('button', { name: 'Choose what is played' }).click(); await p.getByRole('slider', { name: 'Start' }).press('ArrowRight'); await p.keyboard.press('ArrowRight'); }],
  ['film-keep', 900, 700, 'glass', 72, 'light', async (p) => { await film_(p); await p.getByRole('button', { name: 'Keep in view while the page scrolls' }).click(); await p.mouse.move(560, 500); for (let i = 0; i < 6; i++) await p.mouse.wheel(0, 100); await sleep(400); }],
  ['picture-bar', 900, 700, 'dark', 88, 'light', async (p) => { await film_(p); await block(p, 'image').first().click(); await sleep(200); }],
  ['picture-bar-small', 460, 560, 'glass', 72, 'light', async (p) => { await film_(p); await block(p, 'image').first().click(); await sleep(200); }],
  ['sound', 900, 700, 'glass', 72, 'light', async (p) => { await film_(p); await words(p).press('Control+End'); await sleep(900); }],
  ['view', 1160, 740, 'dark', 88, 'light', async (p) => { await film_(p); await block(p, 'image').first().dblclick(); await sleep(500); }],
  ['view-small', 460, 560, 'dark', 88, 'light', async (p) => { await film_(p); await block(p, 'image').first().dblclick(); await sleep(500); }],
  ['crop', 1160, 740, 'dark', 88, 'light', crop],
  ['crop-small', 460, 560, 'glass', 72, 'light', crop],
  ['files', 900, 700, 'glass', 72, 'light', async (p) => { await film_(p); await run(p, 'files of this page'); }],
  ['insert-media', 900, 700, 'dark', 88, 'light', async (p) => { await film_(p); await end(p); await p.keyboard.type('/pic'); }],
  ['3d-first', 1160, 740, 'dark', 88, 'light', studio()],
  ['3d-first-glass', 900, 700, 'glass', 72, 'light', studio()],
  ['3d-first-small', 460, 560, 'glass', 72, 'light', studio()],
  ['3d-first-smallest', 360, 320, 'dark', 88, 'light', studio()],
  ['3d-rocket', 1160, 740, 'dark', 88, 'light', studio('Rocket')],
  ['3d-rocket-glass', 1160, 740, 'glass', 72, 'light', studio('Rocket', async (p) => { await p.mouse.click(...(await spot(p, 0.5, 0.5))); await sleep(400); })],
  ['3d-rocket-small', 460, 560, 'dark', 88, 'light', studio('Rocket')],
  ['3d-spring-solid', 1160, 740, 'dark', 100, 'light', studio('Spring')],
  ['3d-planets-ghost', 1160, 740, 'glass', 37, 'light', studio('Planets')],
  ['3d-house-glass', 900, 700, 'glass', 72, 'dark', studio('House')],
  ['3d-draw', 900, 700, 'glass', 72, 'light', studio('', async (p) => { await p.keyboard.press('p'); await pull(p, [[0.25, 0.55], [0.35, 0.3], [0.45, 0.6], [0.55, 0.3], [0.65, 0.6], [0.75, 0.35]]); })],
  ['3d-pull', 900, 700, 'dark', 88, 'light', studio('', async (p) => { await p.keyboard.press('u'); await pull(p, [[0.35, 0.6], [0.42, 0.52], [0.5, 0.56], [0.58, 0.5], [0.66, 0.6], [0.56, 0.74], [0.42, 0.72], [0.355, 0.61]]); })],
  ['3d-spin', 900, 700, 'glass', 72, 'light', studio('', async (p) => { await p.keyboard.press('w'); await sleep(500); await pull(p, [[0.56, 0.68], [0.68, 0.55], [0.56, 0.4], [0.62, 0.28]], false); })],
  ['3d-help', 900, 700, 'glass', 72, 'light', studio('Rocket', async (p) => { await p.keyboard.press('F1'); await sleep(400); })],
  ['3d-page', 1160, 740, 'dark', 88, 'light', studio('Rocket', done3d)],
  ['3d-page-glass', 900, 700, 'glass', 72, 'light', studio('Spring', async (p) => { await done3d(p); await block(p, 'scene').locator('img').click(); await sleep(300); })],
  ['3d-page-small', 460, 560, 'glass', 72, 'light', studio('House', async (p) => { await done3d(p); await block(p, 'scene').locator('img').scrollIntoViewIfNeeded(); await block(p, 'scene').hover(); await block(p, 'scene').locator('.scene-look').click(); await sleep(700); })],
  ['ink-first', 1160, 740, 'dark', 88, 'light', ink(null, false)],
  ['ink-first-smallest', 360, 320, 'dark', 88, 'light', ink(null, false)],
  ['ink-draw', 1160, 740, 'dark', 88, 'light', ink()],
  ['ink-draw-glass', 900, 700, 'glass', 72, 'light', ink()],
  ['ink-draw-small', 460, 560, 'glass', 72, 'light', ink()],
  ['ink-white', 900, 700, 'dark', 88, 'light', ink(async (p) => { await p.getByRole('button', { name: 'Paper', exact: true }).click(); await p.getByRole('menuitemcheckbox', { name: 'White' }).click(); await p.getByRole('button', { name: 'Paper', exact: true }).click(); await p.getByRole('menuitemcheckbox', { name: 'Squares' }).click(); })],
  ['ink-picked', 900, 700, 'glass', 72, 'light', ink(async (p) => { await p.keyboard.press('v'); await line(p, [[84, 30], [250, 26], [260, 92], [88, 96], [80, 40]]); })],
  ['ink-erase', 900, 700, 'dark', 88, 'light', ink(async (p) => { await p.keyboard.press('e'); await line(p, [[330, 160], [330, 320]]); })],
  ['ink-help', 900, 700, 'glass', 72, 'light', ink(async (p) => { await p.keyboard.press('F1'); }, false)],
  ['ink-page', 1160, 740, 'dark', 88, 'light', ink(async (p) => { await doneInk(p); await block(p, 'ink').locator('img').click(); })],
  ['ink-page-glass', 900, 700, 'glass', 72, 'light', ink(doneInk)],
  ['ink-over', 900, 700, 'dark', 88, 'light', async (p) => { await film_(p); await block(p, 'image').nth(1).scrollIntoViewIfNeeded(); await sleep(400); await block(p, 'image').nth(1).locator('img').click(); await p.getByRole('button', { name: 'Draw on it' }).click(); await p.waitForSelector('.ink-sheet img'); await sleep(400); await p.keyboard.press('4'); await line(p, curve(40, (t) => [560 + 90 * Math.cos(t * 6.6), 180 + 60 * Math.sin(t * 6.6)])); await sleep(300); }],
  ['naming', 820, 620, 'dark', 88, 'light', (p) => p.keyboard.press('Control+n')],
  ['empty', 1160, 740, 'dark', 88, 'light', (p) => p.keyboard.press('Control+w')],
].filter(([name]) => (!only || only.some((o) => name.includes(o))) && !(real && name.startsWith('first')));

/** The film, the sound and the drawings of the sample page, made once. */
const { sampleFiles } = await import('./film.ts');
const files = await sampleFiles();

const problems = [];
const listen = (p, name) => {
  p.on('console', (m) => m.type() === 'error' && problems.push(`${name}: ${m.text()}`));
  p.on('pageerror', (e) => problems.push(`${name}: ${e}`));
};

async function headless() {
  const { chromium } = await import('@playwright/test');
  const { preview } = await import('vite');
  // SCIFI_URL: a server that runs already, such as `npm run dev`.
  const url = process.env.SCIFI_URL, server = url ? null : await preview({ root: repo, preview: { port: 5178, host: '127.0.0.1' }, logLevel: 'error' });
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
  const slide = (dark) => `<style>body{margin:0;background:${dark ? '#0c1016' : '#fff'};color:${dark ? '#ebf0f4' : '#111418'};font:600 58px 'Segoe UI'}p{margin:60px 40px 0}small{font:300 27px 'Segoe UI';position:fixed;left:40px;bottom:34px}</style>
    <p>Waves &amp; Oscillations</p><svg width="1400" height="420"><path fill="none" stroke="#c2410c" stroke-width="9" d="M${Array.from({ length: 350 }, (_, i) => `${i * 4} ${210 + 150 * Math.exp(-i / 200) * Math.sin(i / 16)}`).join('L')}"/></svg><small>Every oscillation loses a little energy each cycle</small>`;
  for (const [name, width, height, look, opacity, behind, act] of SCREENS) {
    const ctx = await browser.newContext({ viewport: { width, height }, ...(strong ? { forcedColors: 'active', contrast: 'more', reducedMotion: 'reduce', colorScheme: process.argv.includes('--light') ? 'light' : 'dark' } : {}) });
    const p = await ctx.newPage();
    await p.addInitScript((f) => { window.sampleFiles = f; }, files);
    listen(p, name);
    await p.goto(`${url ?? 'http://127.0.0.1:5178'}/?${new URLSearchParams({ look, opacity: String(opacity) })}`);
    await p.waitForSelector('.shell');
    await act?.(p);
    await sleep(400);
    if (checking) for (const w of await p.evaluate(audit, behind === 'dark' ? [12, 16, 22] : [255, 255, 255])) problems.push(`${name}: ${w}`);
    const front = await p.screenshot({ omitBackground: true });
    const q = await ctx.newPage();
    await q.setContent(slide(behind === 'dark'));
    await q.evaluate((src) => {
      const i = new Image();
      i.src = src;
      i.style.cssText = 'position:fixed;inset:0';
      document.body.append(i);
      return i.decode();
    }, `data:image/png;base64,${front.toString('base64')}`);
    await q.screenshot({ path: path.join(out, `${name}.png`) });
    await ctx.close();
  }
  await browser.close();
  await server?.close();
}

/** The sample notes as real files. */
async function notes(home) {
  const { fill } = await import('../src/dev/sample.ts');
  const clean = (t) => t.replace(/(?<=\w)[/\\|:](?=\w)/g, '-').replace(/[\\/:*?"<>|]/g, '').trim();
  const add = (dir, key, name, value) => {
    const f = path.join(home, dir, '.scifi.json');
    const m = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : { v: 1 };
    m[key] = { ...m[key], [name]: value };
    fs.writeFileSync(f, JSON.stringify(m));
  };
  const folder = async (ref) => { fs.mkdirSync(path.join(home, ref)); await sleep(15); return ref; };
  await fill({
    createNotebook: folder,
    createSection: (nb, title) => folder(`${nb}/${title}`),
    setColor: async (ref, color) => add(path.dirname(ref), 'colors', path.basename(ref), color),
    createPage: async (section, title, kind, text) => {
      const name = clean(title), ref = `${section}/${name}${kind === 'plain' ? '.txt' : ''}`;
      if (name !== title) add(section, 'titles', path.basename(ref), title);
      if (kind === 'rich') fs.mkdirSync(path.join(home, ref));
      fs.writeFileSync(path.join(home, kind === 'rich' ? `${ref}/page.md` : ref), text);
      await sleep(15);
      return { ref };
    },
    writeFile: async (ref, name, bytes) => {
      fs.mkdirSync(path.join(home, ref, 'files'), { recursive: true });
      fs.writeFileSync(path.join(home, ref, 'files', name), bytes);
    },
  }, files);
}

async function inWindow() {
  const { launch, sweep, throwaway } = await import('./launch.mjs');
  const { slide } = await import('./screen.mjs');
  // Windows adds an invisible 8 px edge for resizing, so the window can be seen from 8 px further right.
  const X = 60, Y = 60, EDGE = 8;
  for (const [name, w, h, look, opacity, behind, act] of SCREENS) {
    const home = throwaway('notes'); // new for every picture: some of them change the notes
    await notes(home);
    const back = await slide([X + EDGE, Y, w, h], behind);
    // Pinned, so it opens above the slide.
    const kept = throwaway('backup'), d = new Date(), zip = `Sci-fi Notes ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.zip`;
    const run = await launch({ home, env: { SCIFINOTES_SAVE_TO: kept, SCIFINOTES_OPEN: path.join(kept, zip) }, settings: { look, opacity, pinned: true, bounds: { x: X, y: Y, w, h } } });
    try {
      listen(run.page, name);
      await act?.(run.page);
      await sleep(500);
      await back.grab(path.join(out, `real-${name}.png`));
      if (name === 'glass' || name === 'ghost') {
        // One empty spot of the page, over red and then over black: the red must come through by what the meter says.
        const spot = async (kind) => {
          await back.kind(kind);
          await sleep(300);
          const [red] = await back.grab(path.join(out, 'check.png'));
          fs.rmSync(path.join(out, 'check.png'));
          return red;
        };
        const through = Math.round((((await spot('red')) - (await spot('black'))) / 255) * 100);
        const ok = Math.abs(through - (100 - opacity)) <= 2;
        console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${through} % of the slide comes through with the meter at ${opacity} %`);
        if (!ok) problems.push(`${name}: the glass is not see-through as the meter says`);
      }
    } finally {
      await run.close();
      await back.close();
      await sweep();
    }
  }
}

await (real ? inWindow() : headless());
console.log(`${SCREENS.length} pictures in ${out}`);
if (problems.length) {
  console.error(problems.join('\n'));
  process.exitCode = 1;
}
