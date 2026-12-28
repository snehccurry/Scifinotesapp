// Links and signs, tried in the real window: nothing becomes a link by itself unless someone types an address, a link
// and a style end where they end, and Ctrl+click only opens.
import { expect, type Page } from '@playwright/test';
import { throwaway } from '../../tools/launch.mjs';
import { peek, put, SMALL, start, test, title, words } from './help';

const DIR = 'Physics/Waves', HERE = { ...SMALL, section: DIR, motion: 'less' };
const file = (name: string) => `${DIR}/${name}/page.md`;
/** Pages, the first of them open. */
const begin = async (pages: Record<string, string>) => {
  const names = Object.keys(pages), one = `${DIR}/${names[0]}`;
  const { page } = await start({ home: put(throwaway('notes'), Object.fromEntries(names.map((n) => [file(n), pages[n]]))), settings: { ...HERE, tabs: [one], active: one } });
  await expect(title(page)).toHaveValue(names[0]);
  await words(page).click();
  return page;
};
const saved = (name: string) => expect.poll(() => peek(file(name)), { message: name });
/** An empty line at the end, where the next words go. */
const below = async (page: Page) => { await page.keyboard.press('Control+End'); await page.keyboard.press('Enter'); };

test('a name like main.py stays a name: when a page is opened, when one is typed, and after Undo', async () => {
  const md = '# main.py\n\nSee https://a.example/x\n\nWhat it does.\n', page = await begin({ Code: md }), k = page.keyboard;
  await k.press('Control+End');
  await k.type('x');
  await saved('Code').toBe(md.replace('does.', 'does.x'));
  await k.press('Backspace');
  await saved('Code').toBe(md);
  await below(page);
  await k.type('self.name = main.py and README.md now');
  await saved('Code').toBe(`${md}\nself.name = main.py and README.md now\n`);
  await below(page);
  await k.type('https://a.example/pa ');
  await k.press('Backspace');
  await k.type('th, www.example.org now');
  await saved('Code').toBe(`${md}\nself.name = main.py and README.md now\n\n[https://a.example/path](https://a.example/path), [www.example.org](https://www.example.org) now\n`);
});

test('letters right behind a link are not part of it, also after the page was opened again', async () => {
  const page = await begin({ Home: 'see [Goal](../Goal/page.md)\n', Goal: 'words\n' }), k = page.keyboard;
  await k.press('Control+End');
  await k.type('s, and more');
  await saved('Home').toMatch(/^see \[Goal\]\(\.\.\/Goal\/page\.md[^)]*\)s, and more\n$/);
  await below(page);
  await k.type('go [[Goal');
  await expect(page.locator('.suggest')).toContainText('Goal');
  await k.press('Enter');
  await k.type(', then more');
  await saved('Home').toMatch(/\n\ngo \[Goal\]\(\.\.\/Goal\/page\.md#p=[\w-]+\), then more\n$/);
  // Inside it they still are.
  await below(page);
  await k.type('[site](https://a.example/x)');
  await k.press('ArrowLeft');
  await k.type('X');
  await k.press('End');
  await k.type(' end');
  await saved('Home').toMatch(/\n\n\[sitXe\]\(https:\/\/a\.example\/x\) end\n$/);
});

test('Ctrl+click opens a link and nothing else: the next key replaces nothing', async () => {
  const page = await begin({ A: 'First line\n\nGo to [B](../B/page.md) now, these words matter\n\nLast line\n', B: 'words of B\n' }), k = page.keyboard;
  await words(page).locator('p').last().click();
  await k.press('End');
  for (const [back, sofar] of [['Control+w', 'Z'], ['Control+Shift+Tab', 'ZZ']]) {
    await words(page).locator('a').click({ modifiers: ['Control'] });
    await expect(title(page)).toHaveValue('B');
    await k.press(back);
    await expect(title(page)).toHaveValue('A');
    await expect(words(page)).toBeFocused();
    await k.type('Z');
    await saved('A').toMatch(new RegExp(`^First line\\n\\nGo to \\[B\\]\\([^)]+\\) now, these words matter\\n\\nLast line${sofar}\\n$`));
  }
});

test('after a style that signs made, words are ordinary, and Ctrl+Z gives the signs back', async () => {
  const page = await begin({ Signs: 'one\n' }), k = page.keyboard;
  for (const line of ['see **`x_1`** and more', 'see **use `x_1`** and more', 'see ~~no~~ and more', 'see *a **b*** and more']) {
    await below(page);
    await k.type(line);
    await saved('Signs').toMatch(new RegExp(`\\n\\n${line.replace(/[*]/g, '\\*')}\\n$`));
  }
  await below(page);
  await k.type('so **`x`**');
  await k.press('Control+z');
  await k.type(' it is');
  await saved('Signs').toMatch(/\n\nso \\\*\\\*`x`\\\*\\\* it is\n$/);
});
