// Where the next key goes, what the middle mouse button does, and what goes away with a page, tried in the real window.
import { expect, type Locator, type Page } from '@playwright/test';
import { throwaway } from '../../tools/launch.mjs';
import { act, peek, png, put, row, SMALL, start, test, title, words } from './help';

const DIR = 'Physics/Waves', HERE = { ...SMALL, section: DIR, motion: 'less' };
const at = (name: string) => `${DIR}/${name}`;
const file = (name: string) => `${DIR}/${name}/page.md`;
/** Pages with a few words, and which of them are open. The first one is in front. */
const begin = async (pages: Record<string, string | Buffer>, tabs: string[], more: object = {}) => {
  const { page } = await start({ home: put(throwaway('notes'), pages), settings: { ...HERE, tabs: tabs.map(at), active: at(tabs[0]), ...more } });
  await expect(title(page)).toHaveValue(tabs[0]);
  return page;
};
const plain = (...names: string[]) => Object.fromEntries(names.map((n) => [file(n), `words of ${n}\n`]));
const inFront = async (page: Page, name: string) => { await expect(title(page)).toHaveValue(name); await expect(words(page)).toBeFocused(); };
/** With the mouse itself: a click made by code never starts to scroll. */
async function press(page: Page, what: Locator, button: 'left' | 'middle') {
  await what.scrollIntoViewIfNeeded();
  const b = (await what.boundingBox())!;
  await page.mouse.move(b.x + Math.min(40, b.width / 2), b.y + b.height / 2, { steps: 3 });
  await page.mouse.down({ button });
  await page.waitForTimeout(60);
  await page.mouse.up({ button });
}

test('whichever way a page comes to the front, what is typed next goes into it', async () => {
  const page = await begin({ ...plain('Beta', 'Gamma', 'Delta'), [file('Alpha')]: 'Go to [the next one](../Beta/page.md) now\n' }, ['Alpha', 'Gamma', 'Delta']);
  const tab = (name: string) => page.locator('.tab', { hasText: name });
  await words(page).click();
  await page.keyboard.press('Control+End');
  const says: Record<string, string> = { Alpha: '', Beta: '', Gamma: '', Delta: '' };
  let n = 0;
  /** Do it, and type at once. */
  const then = async (name: string, how: () => Promise<unknown>) => {
    await how();
    await inFront(page, name);
    await page.keyboard.press('Control+End');
    const word = ` way${++n}`;
    await page.keyboard.type(word);
    says[name] += word;
    await expect(words(page)).toContainText(says[name].trim());
  };
  for (const name of ['Gamma', 'Delta', 'Alpha', 'Gamma']) await then(name, () => page.keyboard.press('Control+Tab'));
  await then('Alpha', () => page.keyboard.press('Control+Shift+Tab'));
  await then('Delta', () => tab('Delta').click());
  await then('Delta', () => tab('Delta').click());
  await then('Alpha', () => tab('Alpha').click());
  await then('Beta', () => words(page).locator('a').click({ modifiers: ['Control'] }));
  await then('Delta', () => page.keyboard.press('Control+w'));
  await then('Gamma', async () => { await page.keyboard.press('Control+k'); await page.keyboard.type('Gamma'); await expect(page.locator('.hit').first()).toContainText('Gamma'); await page.keyboard.press('Control+Enter'); });
  await then('Beta', () => row(page, 'Beta').click());
  await then('Delta', () => row(page, 'Delta').dblclick());
  await then('Beta', async () => { await tab('Alpha').hover(); await tab('Alpha').locator('.tab-close').click(); await tab('Beta').click(); });
  await page.waitForTimeout(1200);
  for (const [name, word] of Object.entries(says)) expect(peek(file(name)), name).toContain(word.trim());
});

test('keys right after Ctrl+Tab are never lost, also when they come at once', async () => {
  const names = ['A', 'B', 'C', 'D'];
  const page = await begin(plain(...names), names);
  await words(page).click();
  for (let round = 1; round <= 3; round++) {
    for (const name of ['B', 'C', 'D', 'A']) {
      await page.keyboard.press('Control+Tab');
      await page.keyboard.type(`${name}${round}`);
    }
  }
  await page.waitForTimeout(1200);
  for (const n of names) for (const r of [1, 2, 3]) expect(peek(file(n))).toContain(`${n}${r}`);
});

test('who moves through the list or the tabs with the keyboard stays there, and a new page starts with its title', async () => {
  const page = await begin(plain('A', 'B', 'C'), ['A', 'B']);
  await row(page, 'B').focus();
  await page.keyboard.press('Space');
  await expect(title(page)).toHaveValue('B');
  await expect(row(page, 'B')).toBeFocused();
  await page.keyboard.press('Enter');
  await inFront(page, 'B');
  await page.locator('.tab.is-here [role=tab]').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(title(page)).toHaveValue('A');
  await expect(page.locator('.tab.is-here [role=tab]')).toBeFocused();
  await page.keyboard.press('Control+n');
  await expect(title(page)).toBeFocused();
  await page.waitForTimeout(400);
  await expect(title(page)).toBeFocused();
});

test('the middle button closes a tab and opens a row, also when there are so many that they scroll', async () => {
  const name = (i: number) => `Lecture ${String(i).padStart(2, '0')} on waves`, all = Array.from({ length: 20 }, (_, i) => name(i + 1));
  const page = await begin({ ...plain(...all), [file(name(1))]: 'See [five](../Lecture%2005%20on%20waves/page.md)\n' }, all.slice(0, 9));
  const tabs = page.locator('.tab'), tab = (i: number) => page.locator('.tab', { hasText: name(i) });
  const scrolls = (css: string) => page.evaluate((css) => {
    let e = document.querySelector(css)!.parentElement!;
    while (!/auto|scroll/.test(getComputedStyle(e).overflow)) e = e.parentElement!;
    return e.scrollWidth > e.clientWidth || e.scrollHeight > e.clientHeight;
  }, css);
  expect([await scrolls('.tab'), await scrolls('.row.is-page')], 'both have more than fits').toEqual([true, true]);
  await press(page, tab(2), 'middle');
  await expect(tabs).toHaveCount(8);
  await expect(tab(2)).toHaveCount(0);
  // The click after it does what it always does: it does not only stop the scrolling.
  await press(page, tab(4), 'left');
  await inFront(page, name(4));
  await press(page, row(page, name(12)), 'middle');
  await expect(tabs).toHaveCount(9);
  await inFront(page, name(12));
  await press(page, row(page, name(13)), 'left');
  await inFront(page, name(13));
  // A link on a page promises the same.
  await press(page, tab(1), 'left');
  await inFront(page, name(1));
  const before = await tabs.count();
  await press(page, words(page).locator('a'), 'middle');
  await inFront(page, name(5));
  expect(await tabs.count()).toBeGreaterThanOrEqual(before);
});

test('the bars over a picture, a table and selected words go away with their page', async () => {
  const page = await begin({
    [file('Lab')]: 'Top\n\n![Wave](files/wave.png)\n\n| a | b |\n| --- | --- |\n| c | d |\n', [at('Lab/files/wave.png')]: png(), [file('Other')]: 'Other words\n\nmore\n',
  }, ['Lab', 'Other']);
  const bar = page.locator('.float').filter({ visible: true });
  const pick = {
    Picture: () => words(page).locator('img').first().click(),
    Table: () => words(page).locator('td').first().click(),
    'Style of the selected words': () => words(page).locator('p').first().dblclick(),
  };
  for (const [label, choose] of Object.entries(pick)) {
    for (const leave of ['to the trash', 'closed', 'another page']) {
      await row(page, 'Lab').dblclick(); // beside the other one
      await expect(title(page)).toHaveValue('Lab');
      await choose();
      await expect(bar, label).toHaveAttribute('aria-label', label);
      if (leave === 'closed') await page.keyboard.press('Control+w');
      else if (leave === 'another page') await page.locator('.tab', { hasText: 'Other' }).click();
      else await act(page, 'move this page to the trash');
      await expect(title(page), leave).toHaveValue('Other');
      await expect(bar, `${label}, ${leave}`).toHaveCount(0);
      await page.waitForTimeout(300);
      await expect(bar, `${label}, ${leave}, a moment later`).toHaveCount(0);
      if (leave === 'to the trash') {
        await page.keyboard.press('Control+z');
        await expect(row(page, 'Lab')).toHaveCount(1);
      }
    }
  }
});

test('after Replace all the keyboard is in the page: Ctrl+Z takes it back, Escape closes the bar', async () => {
  const text = 'Top glass\n\nglass and glass\n\nlast\n', page = await begin({ [file('A')]: text }, ['A']);
  await words(page).locator('p').first().click();
  await page.keyboard.press('Control+h');
  await page.keyboard.type('glass');
  await page.getByPlaceholder('Replace with').click();
  await page.keyboard.type('water');
  await page.getByRole('button', { name: 'Replace all' }).click();
  await expect(words(page)).toContainText('water and water');
  await expect(words(page)).toBeFocused();
  await expect.poll(() => peek(file('A'))).toBe(text.replaceAll('glass', 'water'));
  await page.keyboard.press('Control+z');
  await expect.poll(() => peek(file('A'))).toBe(text);
  await page.keyboard.press('Escape');
  await expect(page.locator('.find-bar')).toHaveCount(0);
  await expect(words(page)).toBeFocused();
  // The same with the keyboard only.
  await page.keyboard.press('Control+h');
  await page.getByPlaceholder('Replace with').focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Replace all' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(words(page)).toBeFocused();
});

test('a button that goes away while it has the keyboard gives it back', async () => {
  const page = await begin(plain('A', 'B'), ['A', 'B']);
  await words(page).click();
  await act(page, 'move this page to the trash');
  await expect(row(page, 'A')).toHaveCount(0);
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await inFront(page, 'A');
  // In a panel it stays in the panel.
  await act(page, 'move this page to the trash');
  await act(page, 'trash');
  const back = page.getByRole('dialog').getByRole('button', { name: 'Put back' });
  await back.click();
  await expect(row(page, 'A')).toHaveCount(1);
  await expect(page.locator('dialog[open] :focus')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(words(page)).toBeFocused();
});
