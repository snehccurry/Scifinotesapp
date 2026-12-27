import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { launch, throwaway } from '../../tools/launch.mjs';
import { contract } from '../../src/storage/contract';
import { TauriStorage, type Invoke } from '../../src/storage/tauri';

type Running = Awaited<ReturnType<typeof launch>>;
let run: Running | undefined;
test.afterEach(async () => { await run?.close(); run = undefined; });

const SMALL = { bounds: { x: 900, y: 420, w: 960, h: 640 } };

function oldNotes() {
  const home = throwaway('notes');
  const put = (r: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(home, r)), { recursive: true });
    fs.writeFileSync(path.join(home, r), text);
  };
  put('Physics/Waves/Wave equation.txt', 'SHM:\r\n    F = -kx\r\n');
  put('Physics/Waves/Doppler effect.txt', 'pitch\r\n');
  put('Physics/Optics/Lenses.txt', '');
  put('.settings.json', JSON.stringify({ theme: 'glass', opacity: 64, font_size: 12, topmost: false, tabs: [path.join(home, 'Physics/Waves/Doppler effect.txt')], active: path.join(home, 'Physics/Waves/Doppler effect.txt') }));
  return home;
}
const read = (r: string) => fs.readFileSync(path.join(run!.home, r), 'utf8');
/** The same, but '' while it is not there: for polling. */
const peek = (r: string) => (fs.existsSync(path.join(run!.home, r)) ? read(r) : '');
const files = (dir: string): string[] => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(dir, path.join(e.parentPath, e.name)).replaceAll('\\', '/')).sort();

/** The app's own commands, called from here through the real window. */
const invokeIn = (page: Page): Invoke => (cmd, args, options) => page.evaluate(async ({ cmd, args, raw, options }) => {
  const body = raw === null ? args : Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
  try {
    return { ok: await (window as any).__TAURI_INTERNALS__.invoke(cmd, body ?? undefined, options ?? undefined) };
  } catch (e) {
    return { bad: e };
  }
}, { cmd, args: args instanceof Uint8Array ? null : (args ?? null), raw: args instanceof Uint8Array ? Buffer.from(args).toString('base64') : null, options: options ?? null })
  .then((r: any) => { if ('bad' in r) throw r.bad; return r.ok; });

test('opens the first app’s notebooks, changes nothing until you type, then saves as before', async () => {
  const home = oldNotes(), before = files(home);
  run = await launch({ home });
  const { page } = run;
  await expect(page.getByRole('tab', { name: 'Doppler effect' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('html')).toHaveAttribute('data-look', 'glass');
  await expect(page.getByRole('slider', { name: 'Window opacity' })).toHaveAttribute('aria-valuenow', '64');
  expect(files(home)).toEqual(before);

  await page.locator('.row.is-page', { hasText: 'Wave equation' }).dblclick();
  await expect(page.getByRole('tab')).toHaveCount(2);
  const text = page.getByRole('textbox', { name: 'Page text' }).filter({ visible: true });
  await text.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('Energy:');
  await page.keyboard.press('Enter');
  await page.keyboard.type('kinetic');
  await expect(page.locator('.page:not([hidden]) .save-mark')).toHaveAttribute('data-state', 'saved');
  await expect.poll(() => read('Physics/Waves/Wave equation.txt')).toBe('SHM:\r\n    F = -kx\r\nEnergy:\r\n    kinetic');
  const past = path.join(home, 'Physics/Waves/.history/Wave equation.txt');
  expect(fs.readdirSync(past).map((f) => fs.readFileSync(path.join(past, f), 'utf8'))).toEqual(['SHM:\r\n    F = -kx\r\n']);
});

test('the real folder keeps the same promises as the test double', async () => {
  run = await launch({ settings: SMALL });
  const storage = new TauriStorage(invokeIn(run.page));
  for (const c of contract) await test.step(c.name, () => c.run(storage));
});

test('makes, names, moves to trash and brings back a page', async () => {
  run = await launch({ settings: SMALL });
  const { page } = run;
  await expect(page.getByRole('tab', { name: 'Welcome' })).toBeVisible();
  await page.keyboard.press('Control+n');
  await expect(page.getByRole('textbox', { name: 'Page title' }).filter({ visible: true })).toBeFocused();
  await page.keyboard.type('Plan: part 1?');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Buy string');
  const dir = 'My notebook/Quick notes/Plan part 1';
  await expect.poll(() => peek(`${dir}/page.md`)).toBe('Buy string\n');
  await expect(page.locator('.row.is-page', { hasText: 'Plan: part 1?' })).toBeVisible();
  await page.locator('.row.is-page', { hasText: 'Plan: part 1?' }).focus();
  await page.keyboard.press('Delete');
  await expect.poll(() => fs.existsSync(path.join(run!.home, dir))).toBe(false);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => peek(`${dir}/page.md`)).toBe('Buy string\n');
});

test('keys typed right after a shortcut go where they should', async () => {
  run = await launch({ home: oldNotes() });
  const { page } = run, ref = 'Physics/Waves/Doppler effect.txt';
  await page.getByRole('textbox', { name: 'Page text' }).click();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('wave e');
  await expect(page.getByRole('combobox')).toHaveValue('wave e');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Page title' }).filter({ visible: true })).toHaveValue('Wave equation');
  // Going back and forth, no page ever shows without its words, not even for one frame.
  const bare = await page.evaluate(async () => {
    const rows = [...document.querySelectorAll<HTMLElement>('.row.is-page')];
    let bare = 0, on = true;
    const look = () => { if (document.querySelector('.page:not([hidden]) .page-body')?.childElementCount === 0) bare++; if (on) requestAnimationFrame(look); };
    look();
    for (let i = 0; i < 4; i++) {
      rows[i % 2].dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 120));
    }
    on = false;
    return bare;
  });
  expect(bare).toBe(0);
  expect(read(ref)).toBe('pitch\r\n');
});

test('words typed right before closing are saved, and the window comes back as it was', async () => {
  const home = oldNotes();
  run = await launch({ home });
  let { page } = run;
  await page.keyboard.press('Control+Shift+=');
  await page.getByRole('textbox', { name: 'Page text' }).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('last words');
  await run.close();
  expect(read('Physics/Waves/Doppler effect.txt')).toBe('pitch\r\nlast words');
  const place = () => JSON.parse(fs.readFileSync(path.join(run!.config, 'settings.json'), 'utf8')).bounds;
  const before = place();
  run = await launch({ home, config: run.config });
  ({ page } = run);
  await expect(page.getByRole('slider', { name: 'Window opacity' })).toHaveAttribute('aria-valuenow', '69');
  await expect(page.getByRole('tab', { name: 'Doppler effect' })).toBeVisible();
  await run.close();
  expect(place()).toEqual(before); // it must not creep a few pixels each time
});

test('a page in its own window follows a rename and closes with the app', async () => {
  const home = oldNotes();
  run = await launch({ home });
  const { page } = run;
  await page.keyboard.press('Control+Shift+O');
  const ref = 'Physics/Waves/Doppler effect.txt';
  const own = await run.window(ref);
  await expect(page.getByRole('tab')).toHaveCount(0);
  await own.getByRole('textbox', { name: 'Page title' }).fill('Doppler shift');
  await own.keyboard.press('Enter');
  await own.keyboard.type('new: ');
  await expect(page.locator('.row.is-page', { hasText: 'Doppler shift' })).toBeVisible();
  await expect.poll(() => peek('Physics/Waves/Doppler shift.txt')).toBe('new: pitch\r\n');
  await page.keyboard.press('Control+Shift+G');
  await expect(own.locator('html')).toHaveAttribute('data-look', 'dark');
  await run.close();
  const s = JSON.parse(fs.readFileSync(path.join(run.config, 'settings.json'), 'utf8'));
  expect(s.windows.map((w: { page: string }) => w.page)).toEqual(['Physics/Waves/Doppler shift.txt']);
});

test('nothing on a page can run, load from outside or reach other files', async () => {
  const home = throwaway('notes');
  const at = path.join(home, 'N/S/P');
  fs.mkdirSync(path.join(at, 'files'), { recursive: true });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  fs.writeFileSync(path.join(at, 'files/dot one.png'), png);
  fs.writeFileSync(path.join(at, 'page.md'), '<script>window.hacked = 1</script>\n\n<img src=x onerror="window.hacked = 2">\n\n[x](javascript:window.hacked=3)\n\n![dot](files/dot%20one.png)\n');
  run = await launch({ home, settings: SMALL });
  const { page } = run;
  await page.locator('.row.is-page', { hasText: 'P' }).click();
  await expect(page.locator('.block img')).toHaveJSProperty('naturalWidth', 1);
  const out = await page.evaluate(async () => {
    const said: string[] = [];
    addEventListener('securitypolicyviolation', (e) => said.push(e.effectiveDirective));
    const s = document.createElement('script');
    s.textContent = 'window.hacked = 4';
    document.body.append(s);
    const b = document.createElement('button');
    b.setAttribute('onclick', 'window.hacked = 5');
    document.body.append(b);
    b.click();
    const go = (u: string) => fetch(u).then((r) => String(r.status), () => 'refused');
    const base = 'http://media.localhost/N/S/P/files/';
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = `${base}dot%20one.png`;
    await img.decode();
    const c = document.createElement('canvas');
    c.getContext('2d')!.drawImage(img, 0, 0);
    let copied = true;
    try { c.toDataURL(); } catch { copied = false; }
    const part = await fetch(`${base}dot%20one.png`, { headers: { Range: 'bytes=0-3' } });
    await new Promise((r) => setTimeout(r, 100));
    return { hacked: (window as any).hacked, said: [...new Set(said)], web: await go('https://example.org/'), page: await go('http://media.localhost/N/S/P/files/..%2Fpage.md'), none: await go(`${base}none.png`), part: [part.status, (await part.arrayBuffer()).byteLength], copied };
  });
  // Refused files give no reason: the answer has no permission for a page to read even its status.
  expect(out).toMatchObject({ hacked: undefined, web: 'refused', page: 'refused', none: 'refused', part: [206, 4], copied: true });
  expect(out.said).toContain('script-src-elem');
  expect(out.said).toContain('script-src-attr');
  await page.getByRole('textbox', { name: 'Page text' }).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('ok');
  await expect.poll(() => read('N/S/P/page.md')).toContain('ok');
  // HTML is kept word for word but never used; a link that would run something is only words.
  expect(read('N/S/P/page.md')).toBe('<script>window.hacked = 1</script>\n\n<img src=x onerror="window.hacked = 2">\n\n\\[x\\](javascript:window.hacked=3)\n\n![dot](files/dot%20one.png)\n\nok\n');
});
