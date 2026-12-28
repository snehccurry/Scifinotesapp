// For everybody: with the keyboard alone, with a contrast theme, with less movement, and with a lot of notes.
import { expect, type Locator, type Page } from '@playwright/test';
import { audit } from '../../tools/audit.mjs';
import { throwaway } from '../../tools/launch.mjs';
import { act, files, open, peek, png, put, read, row, SMALL, snap, start, test, title, words } from './help';

const lab = () => put(throwaway('notes'), {
  'Physics/Waves/Lab/page.md': '# Lab\n\nThree swings. #lab\n\n- [ ] Measure\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n![Set-up](files/set-up.png)\n',
  'Physics/Waves/Lab/files/set-up.png': png(),
  'Physics/Waves/Plan.txt': 'Buy string',
  'Maths/Sets/Union.txt': 'A or B',
});
/** What has the focus, in words, and whether a person can see that it has. */
const focus = (page: Page) => page.evaluate(() => {
  const e = document.activeElement as HTMLElement, s = getComputedStyle(e), r = e.getBoundingClientRect(), next = e.nextElementSibling && getComputedStyle(e.nextElementSibling);
  const box = e.closest('label, .setting, .choice, .meter, .page') as HTMLElement | null;
  const ring = (c?: CSSStyleDeclaration | null) => !!c && c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0;
  return {
    what: `${e.tagName.toLowerCase()} ${e.getAttribute('aria-label') ?? e.textContent!.trim().slice(0, 30)}`,
    lost: e === document.body || !e.isConnected,
    onScreen: r.width > 0 && r.height > 0,
    ring: ring(s) || ring(next) || ring(box && getComputedStyle(box)) || e.isContentEditable || e.matches('input:not([type=range], [type=checkbox], [type=radio]), h2, [role=dialog]') || !!e.querySelector(':focus-visible'),
  };
});

test('from the keyboard alone: write, find, delete, bring back, change the look, back up', async () => {
  const home = lab(), kept = throwaway('backup');
  const { page } = await start({ home, settings: SMALL, env: { SCIFINOTES_SAVE_TO: kept } }), key = (k: string) => page.keyboard.press(k);
  await expect(row(page, 'Lab')).toBeVisible();
  await key('Control+n');
  await expect(title(page)).toBeFocused();
  await page.keyboard.type('Beats');
  await key('Enter');
  await page.keyboard.type('Two waves, nearly the same.');
  await expect.poll(() => peek('Physics/Waves/Beats/page.md') || peek('Maths/Sets/Beats/page.md')).toContain('nearly the same');
  // F6 goes round the window and comes back to the words.
  const seen: string[] = [];
  for (let i = 0; i < 5; i++) { await key('F6'); const f = await focus(page); expect(f).toMatchObject({ lost: false, onScreen: true, ring: true }); seen.push(await page.evaluate(() => document.activeElement!.closest('.titlebar, .notebooks, .pages, .tabs, .page')!.className.split(' ')[0])); }
  expect(seen).toEqual(['titlebar', 'notebooks', 'pages', 'tabs', 'page']);
  await page.keyboard.type(' Yes.');
  await expect(words(page)).toContainText('nearly the same. Yes.');
  // Into the list of notebooks, another section, its page, and back.
  for (let i = 0; i < 3; i++) await key('Shift+F6');
  const rows = page.locator('.row.is-section');
  /** From the top of the list down to a row. The focus follows a moment after the key. */
  const goTo = async (l: Locator) => {
    await key('Home');
    for (let i = 0; i < 9 && !(await l.evaluate((e) => new Promise<boolean>((done) => requestAnimationFrame(() => done(e === document.activeElement))))); i++) await key('ArrowDown');
    await expect(l).toBeFocused();
  };
  await goTo(rows.filter({ hasText: 'Waves' }));
  await key('Enter');
  await expect(rows.filter({ hasText: 'Waves' })).toHaveClass(/is-here/);
  await key('F6');
  await goTo(row(page, 'Lab'));
  await key('Enter');
  await expect(title(page)).toHaveValue('Lab');
  await expect(words(page)).toBeFocused();
  // Away with it and back.
  await act(page, 'move this page to the trash');
  await key('Control+Shift+Delete');
  await expect(page.locator('dialog')).toContainText('Three swings.');
  await key('Enter');
  await expect(page.locator('dialog')).toContainText('is back in Waves');
  await key('Escape');
  await expect(row(page, 'Lab')).toBeVisible();
  // A backup.
  await key('Control+Shift+B');
  for (let i = 0; i < 6 && !(await focus(page)).what.includes('Back up now'); i++) await key('Tab');
  await key('Enter');
  await expect(page.locator('dialog')).toContainText('is complete');
  await key('Escape');
  expect(files(kept)).toHaveLength(1);
  // The look, without leaving the keys.
  await key('Control+Shift+g');
  await expect(page.locator('html')).toHaveAttribute('data-look', 'glass');
});

test('Tab goes through every panel, always shows where it is, and Escape gives the page back', async () => {
  const { page } = await start({ home: lab(), settings: SMALL });
  await open(page, 'Lab');
  await words(page).click();
  const panels: [string, string][] = [['Control+,', 'Settings'], ['F1', 'Keyboard shortcuts'], ['Control+k', ''], ['Control+Shift+f', ''], ['Control+Shift+h', 'History of'], ['Control+Shift+Delete', 'Trash'], ['Control+Shift+b', 'Backup']];
  for (const [keys, name] of panels) {
    await page.keyboard.press(keys);
    const box = page.locator('dialog[open]');
    await expect(box).toBeVisible();
    if (name) await expect(box).toContainText(name);
    const met = new Set<string>();
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      const f = await focus(page);
      if (f.lost) continue; // the end of a dialog: the browser goes round once through the window's own frame
      expect(f, `${keys}: ${f.what}`).toMatchObject({ onScreen: true, ring: true });
      expect(await page.evaluate(() => !!document.activeElement!.closest('dialog')), `${keys}: ${f.what} is behind the panel`).toBe(true);
      if (met.has(f.what)) break;
      met.add(f.what);
    }
    expect(met.size).toBeGreaterThan(0);
    await page.keyboard.press('Escape');
    await expect(box).toHaveCount(0);
    await expect(words(page), `after ${keys}`).toBeFocused();
  }
});

test('names, contrast and sizes hold in the real window, in Dark, in Glass and with a contrast theme', async () => {
  const { page } = await start({ home: lab(), settings: { ...SMALL, opacity: 88 } });
  await open(page, 'Lab');
  const look = async (where: string) => {
    await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => Number.isFinite(a.effect!.getComputedTiming().endTime)).map((a) => a.finished.catch(() => {})))); // not half faded in
    expect(await page.evaluate(audit, [255, 255, 255]), where).toEqual([]);
  };
  await look('dark');
  await page.keyboard.press('Control+,');
  await look('settings');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Shift+g');
  await look('glass');
  await page.keyboard.press('Control+Shift+Delete');
  await look('trash');
  await page.keyboard.press('Escape');
  await page.emulateMedia({ forcedColors: 'active', contrast: 'more', reducedMotion: 'reduce' });
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--a').trim())).toBe('1');
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--calm').trim())).toMatch(/^0m?s$/);
  await look('contrast theme');
  await snap(page, 'contrast');
  await page.keyboard.press('Control+,');
  await snap(page, 'contrast-settings');
  // Nothing moves.
  expect(await page.evaluate(() => document.getAnimations().filter((a) => Number(a.effect!.getComputedTiming().endTime) > 1).length)).toBe(0);
  await page.emulateMedia({ forcedColors: null, contrast: null, reducedMotion: null });
});

test('a very long page and very many notebooks stay quick', async () => {
  const para = 'The string moves up and down while the wave runs along it, and **no part** of the string goes along with the wave. ';
  const long = Array.from({ length: 1500 }, (_, i) => (i % 20 ? para + `(${i})` : `## Part ${i / 20 + 1}`)).join('\n\n') + '\n';
  const plain = Array.from({ length: 12_000 }, (_, i) => `line ${i + 1}: x = ${i * 7}`).join('\n');
  const many: Record<string, string> = { 'A/Long/Rich/page.md': long, 'A/Long/Flat.txt': plain };
  for (let n = 0; n < 60; n++) for (let s = 0; s < 12; s++) many[`Book ${n}/Section ${s}/Page.txt`] = 'x';
  const { page } = await start({ home: put(throwaway('many'), many), settings: { ...SMALL, section: 'A/Long' } });
  await expect(row(page, 'Rich')).toBeVisible();
  const took: Record<string, number> = {}, time = async (name: string, f: () => Promise<unknown>) => { const t = Date.now(); await f(); took[name] = Date.now() - t; };
  await time('open a long page', async () => { await row(page, 'Rich').press('Enter'); await expect(title(page)).toHaveValue('Rich'); await expect(words(page)).toBeFocused(); });
  /** The longest that one typed letter holds the window up. */
  const typing = async () => {
    await page.evaluate(() => { const w = window as any; w.slow = []; w.watch?.disconnect(); w.watch = new PerformanceObserver((l) => l.getEntries().forEach((e) => e.name === 'keydown' && w.slow.push(e.duration))); w.watch.observe({ type: 'event', durationThreshold: 16 }); });
    await page.keyboard.type('forty letters typed in the middle of it', { delay: 25 });
    await page.waitForTimeout(400);
    return page.evaluate(() => Math.max(0, ...(window as any).slow));
  };
  await words(page).press('Control+End');
  took['a letter in it'] = await typing();
  await time('save it', () => expect.poll(() => read('A/Long/Rich/page.md').includes('forty letters'), { timeout: 15_000 }).toBe(true));
  await time('open a long plain page', async () => { await row(page, 'Flat').press('Enter'); await expect(title(page)).toHaveValue('Flat'); await expect(words(page)).toBeFocused(); });
  took['a letter in that'] = await typing();
  await time('another section among 720', async () => { await page.locator('.row.is-section').nth(400).press('Enter'); await expect(page.locator('.pages h2')).toHaveText(/Section/); });
  await time('close and open a notebook', async () => { const b = page.locator('.row.is-notebook').nth(1); await b.press('Enter'); await expect(b).toHaveAttribute('aria-expanded', 'false'); await b.press('Enter'); await expect(b).toHaveAttribute('aria-expanded', 'true'); });
  console.log(`${Math.round(long.length / 1024)} KB page, 60 notebooks:`, JSON.stringify(took));
  expect(took['open a long page']).toBeLessThan(4000);
  expect(took['a letter in it']).toBeLessThan(200);
  expect(took['a letter in that']).toBeLessThan(120);
  expect(took['another section among 720']).toBeLessThan(700);
});
