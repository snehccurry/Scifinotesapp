// What the real-window tests share: the app on throwaway folders, one window at a time, and small files made by code.
import { expect, test as base, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { launch, sweep, throwaway } from '../../tools/launch.mjs';
import type { Invoke } from '../../src/storage/tauri';

export type Running = Awaited<ReturnType<typeof launch>>;
let now: Running | undefined;
/** Playwright's test, and after each one the window is closed. (A hook in this file would count for the first spec only.) */
export const test = base.extend<{ closing: void }>({
  closing: [async ({}, use, info) => {
    await use();
    await now?.close();
    now = undefined;
    if (info.status === info.expectedStatus) await sweep(); // after a failure the folders stay, to look at
  }, { auto: true }],
});
/** Start the app. It is closed after the test. `first`: stay on the panel that greets new people. */
export const start = async (o: Parameters<typeof launch>[0] & { first?: boolean } = {}) => {
  now = await launch(o);
  if (!o.settings && !o.first) {
    // Settings in the folder already mean that it is not the first time.
    const hello = now.page.locator('.is-welcome');
    if (await hello.waitFor({ timeout: 1500 }).then(() => true, () => false)) await hello.locator('.solid').click();
  }
  return now;
};

export const SMALL = { bounds: { x: 900, y: 420, w: 960, h: 640 } };

/** Write files into a folder: text, bytes. */
export function put(home: string, files: Record<string, string | Buffer>) {
  for (const [r, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(home, r)), { recursive: true });
    fs.writeFileSync(path.join(home, r), body);
  }
  return home;
}
export const oldNotes = () => {
  const home = throwaway('notes');
  return put(home, {
    'Physics/Waves/Wave equation.txt': 'SHM:\r\n    F = -kx\r\n',
    'Physics/Waves/Doppler effect.txt': 'pitch\r\n',
    'Physics/Optics/Lenses.txt': '',
    '.settings.json': JSON.stringify({ theme: 'glass', opacity: 64, font_size: 12, topmost: false, tabs: [path.join(home, 'Physics/Waves/Doppler effect.txt')], active: path.join(home, 'Physics/Waves/Doppler effect.txt') }),
  });
};
export const read = (r: string) => fs.readFileSync(path.join(now!.home, r), 'utf8');
/** The same, but '' while it is not there: for polling. */
export const peek = (r: string) => (fs.existsSync(path.join(now!.home, r)) ? read(r) : '');
export const files = (dir: string): string[] => !fs.existsSync(dir) ? [] : fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(dir, path.join(e.parentPath, e.name)).replaceAll('\\', '/')).sort();
/** The texts in a page's history, newest first. */
export const past = (dir: string) => {
  const at = path.join(now!.home, dir);
  return fs.existsSync(at) ? fs.readdirSync(at).filter((f) => fs.statSync(path.join(at, f)).isFile()).sort().reverse().map((f) => fs.readFileSync(path.join(at, f), 'utf8')) : [];
};

/** A picture for looking at, when SCIFI_SHOTS names a folder: states that `npm run shots` cannot make. */
export const snap = async (page: Page, name: string) => {
  if (process.env.SCIFI_SHOTS) await page.screenshot({ path: path.join(process.env.SCIFI_SHOTS, `test-${name}.png`) });
};

export const words = (page: Page) => page.getByRole('textbox', { name: 'Page text' }).filter({ visible: true });
export const title = (page: Page) => page.getByRole('textbox', { name: 'Page title' }).filter({ visible: true });
export const row = (page: Page, name: string) => page.locator('.row.is-page', { hasText: name });
export const section = (page: Page, name: string) => page.locator('.row.is-section', { hasText: name });
export const state = (page: Page) => page.locator('.page:not([hidden]) .save-mark');
/** Run an action by its name, as from the keyboard. */
export async function act(page: Page, name: string) {
  await page.keyboard.press('Control+k');
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
}
export async function open(page: Page, name: string) {
  await row(page, name).click();
  await expect(title(page)).toHaveValue(name);
}
/** A new page with this title, ready for its first word. */
export async function make(page: Page, name: string) {
  await page.keyboard.press('Control+n');
  await expect(title(page)).toBeFocused();
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
}

/** The app's own commands, called from here through the real window. */
export const invokeIn = (page: Page): Invoke => (cmd, args, options) => page.evaluate(async ({ cmd, args, raw, options }) => {
  const body = raw === null ? args : Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
  try {
    return { ok: await (window as any).__TAURI_INTERNALS__.invoke(cmd, body ?? undefined, options ?? undefined) };
  } catch (e) {
    return { bad: e };
  }
}, { cmd, args: args instanceof Uint8Array ? null : (args ?? null), raw: args instanceof Uint8Array ? Buffer.from(args).toString('base64') : null, options: options ?? null })
  .then((r: any) => { if ('bad' in r) throw r.bad; return r.ok; });

/** A PNG with one line drawn through it. */
export function png(w = 240, h = 120): Buffer {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const on = Math.abs(y - h / 2 - Math.sin(x / 18) * h * 0.35) < 4;
    raw.set(on ? [16, 120, 140] : [226, 240, 244], y * (w * 3 + 1) + 1 + x * 3);
  }
  const chunk = (type: string, body: Buffer) => {
    const c = Buffer.alloc(body.length + 12);
    c.writeUInt32BE(body.length, 0);
    c.write(type, 4, 'latin1');
    body.copy(c, 8);
    c.writeUInt32BE(zlib.crc32(c.subarray(4, body.length + 8)), body.length + 8);
    return c;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
/** Half a second of a quiet tone. */
export function wav(): Buffer {
  const n = 4000, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8, 'latin1');
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36, 'latin1'); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i / 3) * 2000), 44 + i * 2);
  return b;
}
