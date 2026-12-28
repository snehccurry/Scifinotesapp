// The words on a page, tried in the real window: pages of other programs, real keys, and what the menu does.
import { expect, type Page } from '@playwright/test';
import { throwaway } from '../../tools/launch.mjs';
import { make, open, peek, put, read, SMALL, snap, start, test, words } from './help';

const DIR = 'Physics/Waves', HERE = { ...SMALL, section: DIR };
const shelf = (more: Record<string, string> = {}) => put(throwaway('notes'), { [`${DIR}/Doppler.txt`]: 'pitch\n', ...more });
const file = (name: string) => `${DIR}/${name}/page.md`;
const n = '\u00a0'.repeat(4);
/** Paste words as another program gives them, without touching the clipboard of this PC. */
async function paste(page: Page, text: string, plain = false) {
  if (plain) await page.keyboard.down('Shift');
  await page.evaluate((t) => {
    const d = new DataTransfer();
    d.setData('text/plain', t);
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
  }, text);
  if (plain) await page.keyboard.up('Shift');
}

test('a page from another program: one letter typed and taken away, and everything is still there', async () => {
  const md = [
    'See [`print()`](https://docs.example/print) and [the `map` type](https://docs.example/map) now.',
    '$v = \\frac{ds}{dt}$ and $a_1 * b_2$. Known[^1], for $5 and $10.',
    'one\ntwo  \nthree',
    '> [!note] Remember\n> this',
    '$$\n\\begin{aligned}\na &= b_1 * c_2 \\\\\n  + d\n\\end{aligned}\n$$',
    '1. a\n2. b',
    '1) c\n2) d',
    '[^1]: The first, with *words*.',
    'last',
  ].join('\n\n') + '\n';
  const wide = '| Name | Phone |\n|---|---|\n| Bob | 123 | call after 5 |\n| `a|b` | a or b |\n\nlast\n';
  const { page } = await start({ home: shelf({ [file('Foreign')]: md, [file('Wide')]: wide }), settings: HERE });
  await open(page, 'Foreign');
  await words(page).locator('p', { hasText: 'last' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type('x');
  await expect.poll(() => read(file('Foreign'))).toBe(md.replace(/last\n$/, 'lastx\n'));
  await page.keyboard.press('Backspace');
  await expect.poll(() => read(file('Foreign'))).toBe(md);
  // Code that is a link looks like both, and there are two lists.
  await expect(words(page).locator('a', { hasText: 'print()' }).locator('code').or(words(page).locator('code', { hasText: 'print()' }).locator('a'))).toHaveCount(1);
  await expect(words(page).locator('ol')).toHaveCount(2);
  await snap(page, 'foreign');
  await open(page, 'Wide');
  await expect(words(page).locator('tr').first().locator('th')).toHaveCount(3);
  await expect(words(page).locator('td')).toContainText(['Bob', '123', 'call after 5', 'a|b', 'a or b', '']);
  await words(page).locator('p', { hasText: 'last' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type('x');
  await expect.poll(() => read(file('Wide'))).toContain('lastx');
  for (const w of ['call after 5', '`a\\|b`', 'a or b']) expect(read(file('Wide'))).toContain(w);
  await snap(page, 'wide-table');
});

test('two lists stay two lists after a restart', async () => {
  const home = shelf({ [file('Lists')]: '1. a\n2. b\n\nmid\n\n1. c\n2. d\n' }), first = await start({ home, settings: HERE });
  const lists = (page: Page) => words(page).locator('ol').evaluateAll((l) => l.map((o) => `${(o as HTMLOListElement).start} ${o.children.length}`));
  await open(first.page, 'Lists');
  await words(first.page).locator('p', { hasText: 'mid' }).click();
  await first.page.keyboard.press('End');
  for (let i = 0; i < 4; i++) await first.page.keyboard.press('Backspace');
  await expect.poll(() => read(file('Lists'))).not.toContain('mid');
  const seen = await lists(first.page);
  expect(seen).toEqual(['1 2', '1 2']);
  await first.close();
  const again = await start({ home, settings: HERE });
  await open(again.page, 'Lists');
  expect(await lists(again.page)).toEqual(seen);
});

test('pasted code keeps its indents and names, and the plain way reads no signs', async () => {
  const code = '# area of a circle\nclass Circle:\n    def __init__(self, r):\n        self.r = r', { page } = await start({ home: shelf(), settings: HERE });
  const as = `\\# area of a circle\\\nclass Circle:\\\n${n}def \\_\\_init\\_\\_(self, r):\\\n${n}${n}self.r = r\n`;
  await make(page, 'Code');
  await paste(page, code);
  await expect.poll(() => peek(file('Code'))).toBe(as);
  await snap(page, 'pasted-code');
  await make(page, 'Plain');
  await paste(page, `${code}\n**not bold**`, true);
  await expect.poll(() => peek(file('Plain'))).toBe(as.replace(/\n$/, '\\\n\\*\\*not bold\\*\\*\n'));
  await make(page, 'Typed');
  await page.keyboard.type('def __init__(self): **bold**');
  await expect(words(page).locator('strong')).toHaveText('bold');
  await expect(words(page)).toContainText('def __init__(self): bold');
});

test('the keys for lists, headings and indents', async () => {
  const { page } = await start({ home: shelf(), settings: HERE });
  await make(page, 'Soft');
  await page.keyboard.type('for x in y:');
  await page.keyboard.press('Enter');
  await page.keyboard.type('if x:');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('go()');
  await expect.poll(() => peek(file('Soft'))).toBe(`for x in y:\n\n${n}if x:\\\n${n}${n}go()\n`);
  for (const [name, keys, sign] of [['Todo', 'Control+Shift+9', '- [ ] '], ['Dots', 'Control+Shift+8', '- '], ['Numbers', 'Control+Shift+7', '1. '], ['Head', 'Control+Alt+1', '# ']]) {
    await make(page, name);
    await page.keyboard.type('Homework:');
    await page.keyboard.press('Enter');
    await page.keyboard.press(keys);
    await page.keyboard.type('read');
    await expect.poll(() => peek(file(name)), keys).toBe(`Homework:\n\n${sign}read\n`);
  }
  await make(page, 'All');
  await page.keyboard.type('one');
  await page.keyboard.press('Enter');
  await page.keyboard.type('two');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Tab');
  await expect.poll(() => peek(file('All'))).toBe(`${n}one\n\n${n}two\n`);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Shift+Tab');
  await expect.poll(() => peek(file('All'))).toBe('one\n\ntwo\n');
});

test('Tab over a selection leaves the table and the heading alone', async () => {
  const md = 'intro\n\n## Head\n\n| c1  | c2  |\n| --- | --- |\n|     | d   |\n\nend\n', { page } = await start({ home: shelf({ [file('Mixed')]: md }), settings: HERE });
  await open(page, 'Mixed');
  await words(page).locator('p', { hasText: 'end' }).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Control+Shift+Home');
  await page.keyboard.press('Tab');
  await expect.poll(() => read(file('Mixed'))).toBe(md.replace('intro', `${n}intro`).replace('end', `${n}end`));
  await page.keyboard.press('Shift+Tab');
  await expect.poll(() => read(file('Mixed'))).toBe(md);
});

test('a click on a piece that is kept as written, and a letter: it goes below', async () => {
  const html = '<details>\n<summary>More</summary>\n</details>', { page } = await start({ home: shelf({ [file('Html')]: `one\n\n${html}\n\ntwo\n` }), settings: HERE });
  await open(page, 'Html');
  await words(page).locator('pre.raw').click();
  await page.keyboard.type('Text');
  await expect.poll(() => read(file('Html'))).toBe(`one\n\n${html}\n\nText\n\ntwo\n`);
  await words(page).locator('pre.raw').click();
  await paste(page, 'pasted');
  await expect.poll(() => read(file('Html'))).toBe(`one\n\n${html}\n\npasted\n\nText\n\ntwo\n`);
  // An address goes below as well.
  await words(page).locator('pre.raw').click();
  await page.keyboard.press('Control+l');
  await page.keyboard.type('example.org');
  await expect(page.locator('.hit').first()).toContainText('https://example.org');
  await page.keyboard.press('Enter');
  await expect.poll(() => read(file('Html'))).toContain(`${html}\n\n[https://example.org](https://example.org)\n\npasted`);
});

test('a quote from the menu in a list, and nothing in it that a line already is', async () => {
  const { page } = await start({ home: shelf(), settings: HERE }), list = page.locator('.suggest');
  await make(page, 'Menu');
  await page.keyboard.type('- one');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/');
  await expect(list.getByRole('option', { name: 'Quote' })).toHaveCount(1);
  await expect(list.getByRole('option', { name: 'Bullet list' })).toHaveCount(0);
  await snap(page, 'insert-in-list');
  await page.keyboard.type('quote');
  await page.keyboard.press('Enter');
  await page.keyboard.type('ZZ');
  await expect.poll(() => peek(file('Menu'))).toBe('- one\n\n> ZZ\n');
  await make(page, 'Code');
  await page.keyboard.type('/code');
  await page.keyboard.press('Enter');
  await page.keyboard.type('x = 1');
  // Code holds letters only: there is no link to make.
  await page.keyboard.press('Control+l');
  await page.waitForTimeout(300);
  await expect(page.getByPlaceholder('Page title or web address')).toHaveCount(0);
  await expect(words(page)).toBeFocused();
  await expect.poll(() => peek(file('Code'))).toBe('```\nx = 1\n```\n');
});
