// A title, a caption and a name that are being typed when their page goes away, and which page and which part of the window
// has the keyboard when something takes a moment, tried in the real window.
import { expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { throwaway } from '../../tools/launch.mjs';
import { act, peek, png, put, row, SMALL, start, test, title, words } from './help';

const DIR = 'Physics/Waves', HERE = { ...SMALL, section: DIR, motion: 'less' };
const at = (name: string) => `${DIR}/${name}`;
const file = (name: string) => `${DIR}/${name}/page.md`;
const plain = (...names: string[]) => Object.fromEntries(names.map((n) => [file(n), `${n} starts here\n\nand goes on\n`]));
/** Pages with a few words, and which of them are open. The first one is in front. */
const begin = async (pages: Record<string, string | Buffer>, tabs: string[]) => {
  const run = await start({ home: put(throwaway('notes'), pages), settings: { ...HERE, tabs: tabs.map(at), active: at(tabs[0]) } });
  await expect(title(run.page)).toHaveValue(tabs[0].replace(/\.txt$/, ''));
  const all = () => fs.readdirSync(path.join(run.home, DIR)).filter((n) => !n.startsWith('.')).sort();
  return { ...run, all };
};
const retitle = async (page: Page, to: string) => {
  await title(page).click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type(to);
};
/** What the taskbar and Alt+F4 do. */
const closeWindow = (pid: number) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `[void](Get-Process -Id ${pid}).CloseMainWindow()`], { windowsHide: true });

test('a title that was just typed is kept, whichever way its page goes away', async () => {
  const names = ['A', 'B', 'C', 'D', 'E', 'F'], { page, all, window } = await begin(plain(...names), names.slice(0, 5));
  const ways: [string, () => Promise<unknown>][] = [
    ['with Ctrl+Tab', () => page.keyboard.press('Control+Tab')],
    ['with Ctrl+W', () => page.keyboard.press('Control+w')],
    ['with the middle button', () => page.locator('.tab.is-here [role=tab]').click({ button: 'middle' })],
    ['with a row and the middle button', () => row(page, 'F').click({ button: 'middle' })],
    ['in its own window', () => page.keyboard.press('Control+Shift+O')],
  ];
  for (const [name, go] of ways) {
    await retitle(page, name);
    await go();
    await expect.poll(all, name).toContain(name);
    await expect(title(page), name).not.toHaveValue(name);
    await expect(page.locator('.toast.is-bad'), name).toHaveCount(0);
  }
  expect(all()).toHaveLength(names.length);
  const own = await window(at('in its own window'));
  await expect(title(own)).toHaveValue('in its own window');
});

test('closing the window from outside keeps the title of a new page', async () => {
  const { page, app, exit, all } = await begin(plain('A'), ['A']);
  await page.keyboard.press('Control+n');
  await expect(title(page)).toBeFocused();
  await page.keyboard.type('Biology week 3');
  closeWindow(app.pid!);
  await exit;
  expect(all()).toEqual(['A', 'Biology week 3']);
});

test('and a caption, with the words that were typed before it', async () => {
  const { page, app, exit } = await begin({ [file('Lab')]: 'Top\n\n![Old](files/wave.png)\n', [at('Lab/files/wave.png')]: png() }, ['Lab']);
  await words(page).locator('p').first().click();
  await page.keyboard.press('End');
  await page.keyboard.type(' words');
  await page.locator('.media-caption').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('A long wave');
  closeWindow(app.pid!);
  await exit;
  expect(peek(file('Lab'))).toBe('Top words\n\n![A long wave](files/wave.png)\n');
});

test('what is typed right after a click in the list goes where it was meant to go', async () => {
  const names = ['One', 'Two', 'Three', 'Four'], { page, all } = await begin(plain(...names), ['One']);
  const was = () => names.map((n) => peek(file(n))), before = was();
  for (const [name, ms] of [['Two', 0], ['Three', 100], ['Four', 200]] as const) {
    await row(page, name).click();
    await page.waitForTimeout(ms);
    await page.keyboard.press('Control+f');
    await page.keyboard.type('starts', { delay: 60 });
    await expect(title(page)).toHaveValue(name);
    await page.waitForTimeout(300);
    await expect(page.getByRole('textbox', { name: 'Find in this page' })).toBeFocused();
    await expect(page.getByRole('textbox', { name: 'Find in this page' })).toHaveValue('starts');
    await page.keyboard.press('Escape');
    await expect(words(page)).toBeFocused();
  }
  // Another wish ends the click that was still waiting.
  await row(page, 'Two').click();
  await page.waitForTimeout(80);
  await page.keyboard.press('Control+n');
  await page.keyboard.type('My plan for today', { delay: 40 });
  await page.waitForTimeout(400);
  await expect(title(page)).toBeFocused();
  expect(await title(page).inputValue()).toMatch(/plan for today$/); // keys that come before the page is there go nowhere
  await page.keyboard.press('Enter');
  await expect.poll(() => all().length).toBe(5);
  await row(page, 'Two').click();
  await page.waitForTimeout(80);
  await title(page).click();
  await page.waitForTimeout(500);
  await expect(title(page)).toBeFocused();
  await page.waitForTimeout(1000);
  expect(was()).toEqual(before);
});

test('from a name in the list, a click into the title puts the keyboard there', async () => {
  const { page, all } = await begin(plain('One', 'Two'), ['One']), before = peek(file('One'));
  await row(page, 'Two').focus();
  await page.keyboard.press('F2');
  await expect(page.locator('.name-field')).toBeFocused();
  await page.keyboard.type('Second');
  await title(page).click();
  await page.waitForTimeout(100);
  await expect(title(page)).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('First');
  await page.keyboard.press('Enter');
  await expect.poll(all).toEqual(['First', 'Second']);
  expect(peek(file('First'))).toBe(before);
});

test('a plain page that is turned into a page keeps the cursor where it was', async () => {
  const { page } = await begin({ [`${DIR}/List.txt`]: 'Shopping\r\n\r\nmilk\r\nbread and butter' }, ['List.txt']);
  await words(page).click();
  await page.keyboard.press('Control+End');
  await act(page, 'turn this plain page');
  await page.getByRole('button', { name: 'Turn into a page' }).click();
  await expect.poll(() => peek(file('List'))).toContain('Shopping');
  await expect(words(page)).toBeFocused();
  await page.keyboard.type('ZZ');
  await expect.poll(() => peek(file('List'))).toContain('bread and butterZZ');
});
