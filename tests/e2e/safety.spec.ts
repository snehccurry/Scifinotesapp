// The promise that no word is lost, in the real window: a killed app, a folder that cannot be written, another
// program on the same files, two windows, odd names and very many pages.
import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { throwaway } from '../../tools/launch.mjs';
import { act, files, make, open, past, peek, put, read, row, section, SMALL, snap, start, state, title, words } from './help';

const shelf = () => put(throwaway('notes'), {
  'N/S/Rich/page.md': 'First words.\n',
  'N/S/Plain.txt': 'one\r\ntwo\r\n',
  'N/T/Other.txt': 'x',
});

test('killed in the middle of typing: the page is whole, and what was saved is still there', async () => {
  const home = shelf();
  let run = await start({ home, settings: SMALL });
  await open(run.page, 'Rich');
  await words(run.page).press('Control+End');
  const sentence = ' The quick brown fox jumps over the lazy dog.';
  for (let i = 0; i < 6; i++) {
    await run.page.keyboard.type(sentence, { delay: 8 });
    if (i === 3) await expect.poll(() => read('N/S/Rich/page.md')).toContain(sentence);
  }
  const onDisk = read('N/S/Rich/page.md');
  await run.kill();
  const after = read('N/S/Rich/page.md'), all = `First words.${sentence.repeat(6)}\n`;
  expect(all.startsWith(after.trimEnd())).toBe(true); // a beginning of what was typed, never half a file
  expect(after.length).toBeGreaterThanOrEqual(onDisk.length);
  run = await start({ home, config: run.config });
  await expect(words(run.page)).toHaveText(after.trimEnd());
  expect(files(home).filter((f) => f.includes('.~') || f.endsWith('.tmp'))).toEqual([]);
});

test('a folder that cannot be written: it says so, keeps the words, and gives them back after a kill', async () => {
  const home = shelf();
  let run = await start({ home, settings: SMALL });
  let { page } = run;
  await open(page, 'Rich');
  // Take away the right to write in this throwaway folder, and give it back whatever happens.
  const right = (...how: string[]) => execFileSync('icacls', [home, ...how], { stdio: 'ignore' });
  right('/deny', '*S-1-1-0:(OI)(CI)(WD,AD,WEA,WA,DC,DE)');
  try {
    await words(page).press('Control+End');
    await page.keyboard.type(' Not on the disk.');
    await expect(page.getByRole('alert')).toContainText('Your words are still here');
    await expect(state(page)).toHaveText('Not saved yet');
    await snap(page, 'not-saved');
    expect(read('N/S/Rich/page.md')).toBe('First words.\n');
    // Closing asks first, and staying is possible.
    await page.locator('.titlebar').getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 8000 });
    await snap(page, 'leave');
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    await expect(words(page)).toHaveText('First words. Not on the disk.');
    await run.kill();
  } finally {
    right('/remove:d', '*S-1-1-0', '/T', '/C', '/Q');
  }
  run = await start({ home, config: run.config });
  ({ page } = run);
  await expect(page.getByRole('dialog', { name: 'Some words were not saved' })).toContainText('Not on the disk.');
  await snap(page, 'rescue');
  await page.getByRole('button', { name: 'Keep as a page' }).click();
  await expect(title(page)).toHaveValue('Rich (not saved before)');
  expect(read('N/S/Rich (not saved before)/page.md')).toBe('First words. Not on the disk.\n');
  expect(read('N/S/Rich/page.md')).toBe('First words.\n');
  await run.close();
  run = await start({ home, config: run.config });
  await expect(title(run.page)).toHaveValue('Rich (not saved before)');
  await expect(run.page.getByRole('dialog')).toHaveCount(0); // it does not ask twice
});

test('files changed, renamed and deleted by another program', async () => {
  const run = await start({ home: shelf(), settings: SMALL }), { page, home } = run, file = path.join(home, 'N/S/Rich/page.md');
  await open(page, 'Rich');
  // Nothing typed here: the new words simply appear.
  fs.writeFileSync(file, 'Second words.\n');
  await expect(words(page)).toHaveText('Second words.', { timeout: 8000 });
  // Typed here and changed there: both are kept.
  await words(page).press('Control+End');
  fs.writeFileSync(file, 'Theirs.\n');
  await page.keyboard.type(' Mine.');
  await expect(page.getByRole('alert')).toContainText('also changed outside');
  expect(read('N/S/Rich/page.md')).toBe('Theirs.\n');
  await snap(page, 'conflict');
  await page.getByRole('button', { name: 'Keep what’s here' }).click();
  await expect.poll(() => read('N/S/Rich/page.md')).toBe('Second words. Mine.\n');
  expect(past('N/S/Rich/.history')).toContain('Theirs.\n');
  // Deleted there: the page can be made again.
  fs.renameSync(path.join(home, 'N/S/Rich'), path.join(home, 'gone'));
  await expect(page.getByRole('alert')).toContainText('file is gone', { timeout: 12_000 });
  await snap(page, 'gone');
  await page.getByRole('button', { name: 'Make the page again' }).click();
  await expect.poll(() => peek('N/S/Rich/page.md')).toBe('Second words. Mine.\n');
});

test('one page in two windows is one page', async () => {
  const run = await start({ home: shelf(), settings: SMALL }), { page } = run;
  await open(page, 'Rich');
  await page.keyboard.press('Control+Shift+O');
  const own = await run.window('N/S/Rich');
  await words(own).press('Control+End');
  await own.keyboard.type(' From the small window.');
  await expect.poll(() => read('N/S/Rich/page.md')).toBe('First words. From the small window.\n');
  // The main window does not open it a second time.
  await row(page, 'Rich').click();
  await expect(page.getByRole('tab', { name: 'Rich' })).toHaveCount(0);
  // Moved in the main window while words are being typed in the other: the words go along.
  await own.keyboard.type(' And more');
  await row(page, 'Rich').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Move to…' }).click();
  await page.keyboard.press('Enter');
  await expect.poll(() => fs.existsSync(path.join(run.home, 'N/T/Rich'))).toBe(true);
  await words(own).press('Control+End');
  await own.keyboard.type(' words.');
  await expect.poll(() => peek('N/T/Rich/page.md')).toBe('First words. From the small window. And more words.\n');
  expect(fs.existsSync(path.join(run.home, 'N/S/Rich'))).toBe(false);
});

test('long and odd names', async () => {
  const run = await start({ home: shelf(), settings: SMALL }), { page, home } = run;
  await open(page, 'Plain');
  const names = ['CON', 'a/b\\c: "what?" <now> | *', '.hidden', 'Ends with a dot.', '日本語 ünï 🚀', 'x'.repeat(190), 'plain', '100% [done] (yes) #1'];
  for (const [i, n] of names.entries()) {
    await make(page, n);
    await page.keyboard.type(`words ${i}`);
    await expect(state(page)).toHaveAttribute('data-state', 'saved');
    await expect(title(page)).toHaveValue(n);
  }
  const made = files(path.join(home, 'N/S')).filter((f) => f.endsWith('page.md') && !f.includes('.history'));
  expect(made).toHaveLength(names.length + 1);
  await expect.poll(() => made.map((f) => /words (\d)/.exec(read(`N/S/${f}`))?.[1]).filter(Boolean).sort()).toEqual([...names.keys()].map(String));
  expect(read('N/S/Plain.txt')).toBe('one\r\ntwo\r\n'); // "plain" is another page than "Plain"
  await snap(page, 'names');
  for (const n of [names[1], names[7]]) await expect(row(page, n)).toBeVisible();
});

test('five thousand pages stay quick', async () => {
  const home = throwaway('notes');
  for (let s = 0; s < 5; s++) {
    const dir = path.join(home, 'Big', `Section ${s}`);
    fs.mkdirSync(dir, { recursive: true });
    const n = s === 0 ? 3000 : 500;
    for (let i = 0; i < n; i++) fs.writeFileSync(path.join(dir, `Page ${String(i).padStart(4, '0')}.txt`), `Page ${i} of section ${s}\r\n    some words to fill it\r\n${i === 1234 ? 'needle' : ''}`);
  }
  const t0 = Date.now(), run = await start({ home, settings: SMALL }), { page } = run;
  await expect(row(page, 'Page 0000')).toBeVisible();
  const up = Date.now() - t0;
  await expect(section(page, 'Section 0').locator('.count')).toHaveText('3000');
  expect(await page.locator('.row.is-page').count()).toBeLessThan(80); // only what can be seen is drawn
  await row(page, 'Page 0000').focus();
  await page.keyboard.press('End');
  await expect(row(page, 'Page 2999')).toBeInViewport();
  const t1 = Date.now();
  await page.keyboard.press('Control+Shift+f');
  await page.keyboard.type('needle');
  await expect(page.getByRole('group', { name: 'Page 1234' })).toBeVisible({ timeout: 15_000 });
  const found = Date.now() - t1;
  await page.keyboard.press('Enter');
  await expect(title(page)).toHaveValue('Page 1234');
  const t2 = Date.now();
  await words(page).press('Control+End');
  await page.keyboard.type(' found');
  await expect.poll(() => read('Big/Section 0/Page 1234.txt')).toMatch(/needle found$/);
  const saved = Date.now() - t2;
  await act(page, 'page 2718');
  await expect(title(page)).toHaveValue('Page 2718');
  console.log(`5,000 pages: open ${up} ms, first search ${found} ms, typed and saved ${saved} ms`);
  expect(up).toBeLessThan(15_000);
  expect(found).toBeLessThan(8000);
  expect(saved).toBeLessThan(4000);
});
