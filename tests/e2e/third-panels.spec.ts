// The way back from every panel, and what the find bar does with the cursor, tried in the real window.
import { expect, type Page } from '@playwright/test';
import { throwaway } from '../../tools/launch.mjs';
import { png, put, row, section, SMALL, start, test, title, words } from './help';

const DIR = 'Physics/Waves', HERE = { ...SMALL, section: DIR, motion: 'less' };
const at = (name: string) => `${DIR}/${name}`;
const file = (name: string) => `${DIR}/${name}/page.md`;
const begin = async (pages: Record<string, string | Buffer>, ...tabs: string[]) => {
  const { page } = await start({ home: put(throwaway('notes'), pages), settings: { ...HERE, tabs: tabs.map(at), active: at(tabs[0]) } });
  await expect(title(page)).toHaveValue(tabs[0].replace('.txt', ''));
  return page;
};
const LAST = 'last line\n';
/** The cursor behind the last line. */
const toLast = async (page: Page) => { await words(page).getByText('last line').click(); await page.keyboard.press('End'); };
const count = (page: Page) => page.locator('.page:not([hidden]) .find-bar output');

test('after every panel the next letters go in at the cursor, whatever the page begins with', async () => {
  test.slow(); // eight pages, seven panels on each
  const firsts: Record<string, string> = {
    Words: 'first\n\n', 'To do': '- [ ] first\n\n', Code: '```\nfirst\n```\n\n', Html: '<div>x</div>\n\n', Table: '| a | b |\n| --- | --- |\n| c | d |\n\n', Rule: '---\n\n', Picture: '![Board](files/board.png)\n\n',
  };
  const page = await begin({ ...Object.fromEntries(Object.entries(firsts).map(([n, t]) => [file(n), t + LAST])), [at('Picture/files/board.png')]: png(), [file('Empty')]: '' }, ...Object.keys(firsts), 'Empty');
  const panels = ['Control+k', 'Control+Shift+f', 'Control+l', 'F1', 'Control+,', 'Control+Shift+h', 'Control+Shift+Delete'], dialog = page.locator('dialog[open]');
  for (const name of [...Object.keys(firsts), 'Empty']) {
    await row(page, name).click();
    await expect(title(page)).toHaveValue(name);
    if (name === 'Empty') await words(page).click();
    else await toLast(page);
    let says = name === 'Empty' ? '' : 'last line';
    for (const [i, keys] of panels.entries()) {
      await page.keyboard.press(keys);
      await expect(dialog, `${name}, ${keys}`).toHaveCount(1);
      await page.keyboard.press('Escape');
      await page.keyboard.type(` p${i}`);
      says += ` p${i}`;
      await expect(words(page), `${name}, ${keys}`).toContainText(says.trim());
    }
    // A link that was put in: the next words follow it.
    await page.keyboard.press('Control+l');
    await page.keyboard.type('example.org');
    await expect(dialog.locator('.hit').first()).toContainText('https://example.org');
    await page.keyboard.press('Enter');
    await page.keyboard.type(' after');
    await expect(words(page), `${name}, a link`).toContainText(/example\.org\/? after/);
  }
});

test('a click beside a panel gives the keyboard back too, also over the list, and opens nothing there', async () => {
  const page = await begin({ [file('A')]: `- [ ] first\n\n${LAST}`, 'Physics/Light/B/page.md': 'other\n' }, 'A');
  const spot = (await section(page, 'Light').boundingBox())!; // the panels lie over the list of pages, but not over this one
  let says = 'last line';
  await toLast(page);
  for (const keys of ['Control+k', 'Control+Shift+f', 'Control+l', 'Control+,']) {
    await page.keyboard.press(keys);
    await expect(page.locator('dialog[open]')).toHaveCount(1);
    await page.mouse.click(spot.x + 6, spot.y + spot.height / 2);
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await page.keyboard.type('Z');
    says += 'Z';
    await expect(words(page), keys).toContainText(says);
  }
  await expect(title(page)).toHaveValue('A');
  await expect(section(page, 'Waves')).toHaveClass(/is-here/);
});

test('the find bar shows its matches on another page and leaves the cursor there; what was found is never typed over', async () => {
  const page = await begin({ [file('Alpha')]: 'a glass here\n', [file('Bravo')]: 'my important glass of water\n\nand a glass more\n', [`${DIR}/Plain.txt`]: 'my glass\nand a glass more\n' }, 'Alpha', 'Bravo', 'Plain.txt');
  await words(page).click();
  await page.keyboard.press('Control+f');
  await page.keyboard.type('glass');
  await expect(count(page)).toHaveText('1 of 1');
  for (const [name, first] of [['Bravo', 'my important glass'], ['Plain', 'my glass']]) {
    await page.keyboard.press('Control+Tab');
    await expect(title(page)).toHaveValue(name);
    await expect(count(page)).toHaveText('– of 2');
    await page.keyboard.type('New ');
    await expect(words(page)).toContainText(`New ${first}`);
    // Going to a match puts the cursor behind it.
    await page.keyboard.press('F3');
    await expect(count(page)).toHaveText('1 of 2');
    await page.keyboard.type('es');
    await expect(words(page)).toContainText(`New ${first}es`);
  }
  // A place that was chosen in the search over all pages.
  await page.keyboard.press('Escape');
  for (const name of ['Bravo', 'Plain']) {
    await page.keyboard.press('Control+Shift+f');
    await page.keyboard.type('glass');
    await page.locator('.found-page', { hasText: name }).locator('.hit').nth(1).click();
    await expect(title(page)).toHaveValue(name);
    await expect(count(page)).toHaveText('2 of 2');
    await expect(words(page)).toBeFocused();
    await page.keyboard.type('es');
    await expect(words(page)).toContainText('and a glasses more');
    await page.keyboard.press('Control+h');
    await page.getByPlaceholder('Replace with').fill('mug');
    await page.getByRole('button', { name: 'Replace', exact: true }).last().click();
    await expect(words(page)).toContainText('and a muges more');
    await expect(words(page)).toContainText('glasses');
    await page.keyboard.press('Escape');
  }
});

test('a word typed into the find field while a page is still on its way stays in the field', async () => {
  const page = await begin({ [file('One')]: 'One starts here\n', [file('Four')]: 'Four starts here\n', [file('Five')]: 'Five starts here\n' }, 'One');
  await words(page).click();
  for (const [name, pause] of [['Four', 60], ['Five', 160], ['One', 200]] as const) {
    await row(page, name).click();
    await page.waitForTimeout(pause);
    await page.keyboard.press('Control+f');
    await page.keyboard.type('starts', { delay: 40 });
    await expect(title(page)).toHaveValue(name);
    await page.waitForTimeout(300);
    await expect(page.locator('.page:not([hidden])').getByLabel('Find in this page').locator('input')).toHaveValue('starts');
    await expect(words(page)).toHaveText(`${name} starts here`);
    await page.keyboard.press('Escape');
  }
});

test('the bar over words in a table offers only what works there', async () => {
  const page = await begin({ [file('A')]: '| a | b |\n| --- | --- |\n| cell | d |\n\nlast line\n' }, 'A');
  const bar = page.getByRole('toolbar', { name: 'Style of the selected words' });
  await words(page).getByText('cell').dblclick();
  await expect(bar.getByRole('button', { name: 'Bold' })).toBeVisible();
  await expect(bar.getByTitle('Style of the line')).toHaveCount(0);
  await words(page).getByText('last line').dblclick();
  await expect(bar.getByTitle('Style of the line')).toBeVisible();
});
