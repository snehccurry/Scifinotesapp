// Writing in the real window: what is typed is what is in the files.
import { chromium, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { throwaway } from '../../tools/launch.mjs';
import { act, files, make, open, past, peek, png, put, read, row, section, SMALL, snap, start, test, title, wav, words } from './help';

const DIR = 'Physics/Waves';
const shelf = () => put(throwaway('notes'), {
  [`${DIR}/Pendulum/page.md`]: 'A weight on a string. #lab\n\n![Swing](files/swing%201.png)<!--scifi {"width":50}-->\n\n[Tone](files/tone.wav)<!--scifi {"type":"audio"}-->\n',
  [`${DIR}/Pendulum/files/swing 1.png`]: png(),
  [`${DIR}/Pendulum/files/tone.wav`]: wav(),
  [`${DIR}/Doppler.txt`]: 'pitch rises\r\n    then falls #exam\r\n',
  'Physics/Optics/Lenses/page.md': 'Thin lenses.\n',
});

test('a link between pages still leads there after the page got a new name and a new place', async () => {
  const { page, home } = await start({ home: shelf(), settings: SMALL });
  await open(page, 'Doppler');
  await make(page, 'Lab');
  await page.keyboard.type('See [[pend');
  await expect(page.getByRole('option', { name: /Pendulum/ })).toBeVisible();
  await page.keyboard.press('Enter');
  await page.keyboard.type(' first.');
  await expect.poll(() => peek(`${DIR}/Lab/page.md`)).toMatch(/^See \[Pendulum\]\(\.\.\/Pendulum\/page\.md#p=[a-z0-9]+\) first\.\n$/);
  const link = words(page).getByText('Pendulum', { exact: true });
  await link.click();
  await expect(title(page)).toHaveValue('Pendulum');
  await expect(page.getByRole('complementary', { name: 'Linked from' }).getByRole('button', { name: 'Lab' })).toBeVisible();

  // A new title, then another section.
  await title(page).fill('Simple pendulum');
  await page.keyboard.press('Enter');
  await expect(row(page, 'Simple pendulum')).toBeVisible();
  await act(page, 'move this page');
  await page.keyboard.type('optics');
  await page.keyboard.press('Enter');
  await expect.poll(() => files(path.join(home, 'Physics/Optics/Simple pendulum')).filter((f) => !f.startsWith('.'))).toEqual(['files/swing 1.png', 'files/tone.wav', 'page.md']);

  await section(page, 'Waves').click();
  await open(page, 'Lab');
  await words(page).getByText('Simple pendulum', { exact: true }).click(); // it shows the new title
  await expect(title(page)).toHaveValue('Simple pendulum');
  await expect(page.getByRole('img', { name: 'Swing' })).toHaveJSProperty('naturalWidth', 240);
  // The file itself was not touched for that: the id in the address is enough.
  expect(read(`${DIR}/Lab/page.md`)).toContain('[Pendulum](../Pendulum/page.md#p=');
});

test('the insert menu, a table, a to-do list and code', async () => {
  const run = await start({ home: shelf(), settings: SMALL }), { page } = run;
  await open(page, 'Doppler');
  await make(page, 'All kinds');
  await page.keyboard.type('/tab');
  await expect(page.getByRole('listbox', { name: 'Insert' }).getByRole('option').first()).toHaveText(/Table/);
  await page.keyboard.press('Enter');
  await page.keyboard.type('L');
  await page.keyboard.press('Tab');
  await page.keyboard.type('T | s');
  await page.waitForTimeout(50); // the editor puts the cursor in its place again 20 ms after it gets the keyboard, and only a robot is quicker
  await page.keyboard.press('Control+End');
  await page.keyboard.type('[ ] weigh it');
  await page.keyboard.press('Enter');
  await page.keyboard.type('time it');
  await page.keyboard.press('Control+Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('```python');
  await page.keyboard.press('Enter');
  await page.keyboard.type('def f(x):');
  await page.keyboard.press('Enter');
  await page.keyboard.type('return x');
  await expect(page.locator('.page:not([hidden]) .tok-keyword').first()).toHaveText('def');
  await page.keyboard.press('Control+Enter');
  await page.keyboard.type('done');
  await expect.poll(() => peek(`${DIR}/All kinds/page.md`)).toContain('done');
  const text = read(`${DIR}/All kinds/page.md`);
  expect(text).toMatch(/^\| L +\| T \\\| s \|/);
  expect(text).toContain('- [ ] weigh it\n- [x] time it\n');
  expect(text).toContain('```python\ndef f(x):\n    return x\n```\n\ndone\n');
});

test('finds and replaces in the page, and finds words in every page', async () => {
  const { page } = await start({ home: shelf(), settings: SMALL });
  await open(page, 'Doppler');
  await page.keyboard.press('Control+h');
  await page.keyboard.type('falls');
  await expect(page.getByText('1 of 1')).toBeVisible();
  await page.getByRole('textbox', { name: 'Replace with' }).fill('drops');
  await page.getByRole('button', { name: 'Replace all' }).click();
  await expect.poll(() => read(`${DIR}/Doppler.txt`)).toBe('pitch rises\r\n    then drops #exam\r\n');
  await page.keyboard.press('Escape');

  await page.keyboard.press('Control+Shift+f');
  await page.keyboard.type('string');
  await expect(page.getByRole('group', { name: 'Pendulum' })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(title(page)).toHaveValue('Pendulum');
  await expect(page.locator('.page:not([hidden]) .found.is-now')).toHaveText('string');

  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Shift+f');
  await expect(page.getByRole('combobox')).toHaveValue('string'); // the last search is still there, ready to be typed over
  await page.keyboard.press('Backspace');
  await page.getByRole('button', { name: /exam/ }).click();
  await expect(page.getByRole('group', { name: 'Doppler' })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(title(page)).toHaveValue('Doppler');
});

test('an earlier version comes back, and so does the later one', async () => {
  const { page } = await start({ home: shelf(), settings: SMALL });
  await section(page, 'Optics').click();
  await open(page, 'Lenses');
  await words(page).press('Control+End');
  await page.keyboard.type(' They bend light.');
  await page.keyboard.press('Control+s');
  const at = 'Physics/Optics/Lenses';
  await expect.poll(() => read(`${at}/page.md`)).toBe('Thin lenses. They bend light.\n');
  await page.keyboard.press('Control+Shift+h');
  await expect(page.getByRole('dialog').getByText('Thin lenses.', { exact: true })).toBeVisible();
  await page.getByText('What changed since').click();
  await expect(page.locator('.changes [data-kind=new]')).toContainText('They bend light.');
  await page.getByRole('button', { name: 'Bring this back' }).click();
  await expect.poll(() => read(`${at}/page.md`)).toBe('Thin lenses.\n');
  await expect(words(page)).toHaveText('Thin lenses.');
  expect(past(`${at}/.history`)).toContain('Thin lenses. They bend light.\n');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => read(`${at}/page.md`)).toBe('Thin lenses. They bend light.\n');
});

test('a page with a picture and a sound goes out as files, as a web page and as a PDF', async () => {
  const out = throwaway('out');
  const { page } = await start({ home: shelf(), settings: SMALL, env: { SCIFINOTES_SAVE_TO: out } });
  await open(page, 'Pendulum');
  const send = async (kind: string) => {
    await act(page, 'export this');
    await page.getByRole('dialog').getByText(kind, { exact: true }).click();
    await page.getByRole('button', { name: 'Export…' }).click();
    await expect(page.getByText(/^Exported to/)).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Dismiss' }).click();
  };
  await send('Files');
  expect(files(path.join(out, 'Pendulum'))).toEqual(['files/swing 1.png', 'files/tone.wav', 'page.md']);
  expect(fs.readFileSync(path.join(out, 'Pendulum/page.md'), 'utf8')).toBe(read(`${DIR}/Pendulum/page.md`));

  await send('Web page');
  const html = path.join(out, 'Pendulum.html');
  // Seen by a browser that has never heard of this app, with the network shut.
  const browser = await chromium.launch(), ctx = await browser.newContext({ offline: true }), other = await ctx.newPage(), said: string[] = [];
  other.on('console', (m) => said.push(m.text()));
  await other.goto(pathToFileURL(html).href);
  await expect(other.locator('h1')).toHaveText('Pendulum');
  await expect(other.getByRole('img', { name: 'Swing' })).toHaveJSProperty('naturalWidth', 240);
  await expect.poll(() => other.locator('audio').evaluate((a: HTMLAudioElement) => a.duration)).toBeCloseTo(0.5, 1);
  expect(said).toEqual([]);
  if (process.env.SCIFI_SHOTS) await other.screenshot({ path: path.join(process.env.SCIFI_SHOTS, 'export-html.png') });
  await browser.close();

  await send('PDF');
  const pdf = fs.readFileSync(path.join(out, 'Pendulum.pdf'));
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  expect(pdf.length).toBeGreaterThan(5000); // the words and the picture
  expect(files(out).filter((f) => f.includes('.part') || f.startsWith('.'))).toEqual([]);
  if (process.env.SCIFI_SHOTS) fs.copyFileSync(path.join(out, 'Pendulum.pdf'), path.join(process.env.SCIFI_SHOTS, 'export.pdf'));
});

test('brings in a folder from another app, with its pictures and links', async () => {
  const from = put(throwaway('from'), {
    'Trip/Day 1.md': '# Day 1\n\n![[sea.png]]\n\nThen [day two](Day%202.md).\n',
    'Trip/Day 2.md': 'Rain.\n',
    'Trip/img/sea.png': png(),
    'Trip/old.txt': 'caf\u00e9 plan\r\n',
  });
  const run = await start({ home: shelf(), settings: SMALL }), { page } = run;
  await act(page, 'import files');
  await page.getByLabel('Folder to import').setInputFiles(path.join(from, 'Trip'));
  await expect(page.getByText('This makes 3 pages:')).toBeVisible();
  await snap(page, 'import-plan');
  await page.getByRole('button', { name: 'Bring them in' }).click();
  await expect(page.getByText('Brought in 3 pages.')).toBeVisible();
  const day = files(run.home).find((f) => f.endsWith('Day 1/page.md'))!, dir = path.dirname(day);
  expect(read(day)).toContain('![sea](files/sea.png)');
  expect(read(day)).toMatch(/\[day two\]\(\.\.\/Day%202\/page\.md#p=[a-z0-9]+\)/);
  expect(files(path.join(run.home, dir, 'files'))).toEqual(['sea.png']);
  expect(files(from)).toHaveLength(4);
});

test('a template, a plain page that becomes a page, and a page dragged to another section', async () => {
  const run = await start({ home: shelf(), settings: SMALL }), { page } = run;
  await open(page, 'Doppler');
  await act(page, 'turn this plain');
  await page.getByRole('button', { name: 'Turn into a page' }).click();
  await expect.poll(() => peek(`${DIR}/Doppler/page.md`)).toContain('pitch rises');
  await expect.poll(() => fs.existsSync(path.join(run.home, `${DIR}/Doppler.txt`))).toBe(false); // the old file goes once the new one is safe
  expect(past(`${DIR}/Doppler/.history`)).toContain('pitch rises\r\n    then falls #exam\r\n');

  await act(page, 'from a template');
  await page.getByRole('option', { name: /Meeting/ }).click();
  await page.getByRole('button', { name: 'Make the page' }).click();
  await expect(title(page)).toBeFocused();
  await page.keyboard.type('Lab meeting');
  await page.keyboard.press('Enter');
  await expect.poll(() => peek(`${DIR}/Lab meeting/page.md`)).toContain('## Decided');

  const a = (await row(page, 'Pendulum').boundingBox())!, b = (await section(page, 'Optics').boundingBox())!;
  await page.mouse.move(a.x + 40, a.y + 20);
  await page.mouse.down();
  await page.mouse.move(a.x + 60, a.y + 10, { steps: 4 });
  await page.mouse.move(b.x + 50, b.y + b.height / 2, { steps: 6 });
  await snap(page, 'drag');
  await page.mouse.up();
  await expect.poll(() => fs.existsSync(path.join(run.home, 'Physics/Optics/Pendulum/files/swing 1.png'))).toBe(true);
  expect(fs.existsSync(path.join(run.home, `${DIR}/Pendulum`))).toBe(false);
});
