// Makes the files of the first pages, all by code: a picture, ink on it, an ink drawing, a short clip and a 3D drawing.
//   node tools/welcome.mjs            writes them into src-tauri/welcome, next to the words
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { film } from './film.ts';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), out = path.join(repo, 'src-tauri/welcome');
const save = (name, bytes) => { fs.writeFileSync(path.join(out, name), bytes); console.log(name, Math.round(bytes.length / 1024), 'KB'); };

const vite = await createServer({ root: repo, server: { port: 5179, strictPort: true, host: '127.0.0.1' }, logLevel: 'error' });
await vite.listen();
const { stroke, add, EMPTY } = await vite.ssrLoadModule('/src/features/ink/model.ts');
const { writeInk } = await vite.ssrLoadModule('/src/features/ink/file.ts');
const { svgOf } = await vite.ssrLoadModule('/src/features/ink/draw.ts');
const { EXAMPLES } = await vite.ssrLoadModule('/src/features/studio3d/examples.ts');
const { writeScene } = await vite.ssrLoadModule('/src/features/studio3d/file.ts');

// ------------------------------------------------------------------ ink ---

/** A hand is never quite steady. The same numbers every time, so the files do not change by themselves. */
let seed = 7;
const wobble = (k) => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * k; };
/** A soft line through a few points, as a hand would draw it. */
function line(points, o = {}) {
  const { color = 'white', size = 4, tool = 'pen', shake = 2 } = o, at = [], press = [];
  points = points.map(([x, y]) => [x + wobble(shake), y + wobble(shake)]);
  const P = (i) => points[Math.max(0, Math.min(points.length - 1, i))];
  for (let i = 0; i < points.length - 1; i++) {
    for (let k = 0; k < 14; k++) {
      const t = k / 14, [a, b, c, d] = [P(i - 1), P(i), P(i + 1), P(i + 2)];
      const f = (n) => 0.5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t ** 3);
      at.push(f(0), f(1));
      press.push(0.5 + 0.22 * Math.sin((i + t) * 1.7));
    }
  }
  at.push(...points.at(-1)); press.push(0.35);
  return stroke(tool, color, size, at, press);
}
const straight = (a, b, o) => line([a, [(a[0] + b[0]) / 2 + wobble(3), (a[1] + b[1]) / 2 + wobble(3)], b], o);
/** Handwriting: each letter is a few lines in a box of 10 by 14. */
const LETTERS = {
  T: [[[0, 0.5], [5, 0], [10, 0.4]], [[5, 0], [4.8, 7], [4.6, 14]]],
  '=': [[[0, 6], [8, 5.6]], [[0, 10], [8, 9.6]]],
  2: [[[0, 3], [3, 0], [7, 2.5], [4, 8], [0, 13.5], [4, 13], [8.5, 13.6]]],
  p: [[[0, 5.5], [4, 4.6], [10, 5]], [[3, 5], [2.6, 10], [1.6, 13.8]], [[7, 5], [6.8, 10], [7.6, 13.4], [9.4, 13]]],
  r: [[[0, 8], [1.6, 7.4], [3.6, 14], [7, -3], [34, -3.4]]],
  L: [[[1, 0], [0.8, 7], [0.6, 13], [4, 13.4], [7, 13]]],
  '/': [[[6, -1], [3, 7], [0, 15]]],
  g: [[[7, 5.5], [3, 4.6], [0.6, 8], [3, 11], [6.6, 8.6], [7, 5.4], [7, 12], [5.6, 17.6], [1, 16.6]]],
  a: [[[7, 5.6], [3, 4.6], [0.4, 8.6], [2.4, 13], [6, 10.6], [7, 5.6], [7, 11], [9, 13.4]]],
  o: [[[4, 5], [0.6, 7], [1, 12], [4.6, 13.4], [7.4, 9.6], [4.4, 5]]],
  m: [[[0, 5], [0.6, 13.5]], [[0.4, 7.6], [3, 5], [5, 7], [5, 13.4]], [[5, 7.6], [8, 5], [10, 7.4], [10.4, 13.6]]],
  n: [[[0, 5], [0.6, 13.5]], [[0.4, 7.6], [4, 5], [7, 7.4], [7.2, 13.6]]],
};
function write(text, x, y, k, o) {
  const all = [];
  for (const c of text) {
    if (c === ' ') { x += 7 * k; continue; }
    for (const l of LETTERS[c]) all.push(line(l.map(([a, b]) => [x + a * k, y + b * k]), { shake: 0.5 * k, ...o }));
    x += (c === 'm' ? 14 : c === 'r' ? 8.5 : c === '/' ? 8 : 11.5) * k;
  }
  return all;
}
const ink = (name, drawing, title) => { save(`${name}.ink.json`, Buffer.from(writeInk(drawing))); save(`${name}.ink.svg`, Buffer.from(svgOf(drawing, title))); };

const swing = { ...EMPTY, w: 860, h: 420 };
ink('Swing', add(swing, [
  stroke('marker', 'amber', 30, [470, 100, 620, 97, 806, 101]),
  ...write('T = 2p', 476, 76, 3.1, { size: 4.5 }), ...write('r', 664, 78, 3.2, { size: 4.5 }), ...write('L/g', 696, 80, 2.7, { size: 4.5 }),
  straight([120, 60], [360, 57], { size: 6, color: 'grey' }),
  straight([240, 60], [340, 290], { size: 4 }), straight([240, 60], [240, 330], { size: 2.5, color: 'grey' }),
  line([[372, 312], [346, 285], [318, 306], [330, 338], [362, 338], [373, 314]], { color: 'amber', size: 5 }),
  line([[98, 292], [160, 336], [240, 352], [300, 344]], { color: 'cyan', size: 3.5 }),
  line([[122, 288], [97, 291], [106, 317]], { color: 'cyan', size: 3.5 }),
  line([[240, 130], [256, 131], [269, 126]], { color: 'rose', size: 3 }),
  ...write('a', 250, 142, 2, { color: 'rose', size: 3 }), ...write('L', 306, 150, 2.4, { size: 3.5 }),
]), 'How it swings');

// The picture is 1200 by 560, and so is the sheet over it.
ink('Ink on sea', add({ ...EMPTY, w: 1200, h: 560, paper: 'none' }, [
  line([[1003, 118], [958, 74], [900, 98], [888, 158], [932, 204], [992, 184], [1008, 122], [975, 84]], { color: 'rose', size: 5 }),
  line([[772, 262], [812, 218], [868, 190]], { color: 'rose', size: 5 }), line([[842, 182], [870, 189], [858, 216]], { color: 'rose', size: 5 }),
  ...write('moon', 630, 258, 3.2, { color: 'rose', size: 5 }),
]), 'Ink on the picture');

// ------------------------------------------------- the picture, the clip, 3D ---

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1200, height: 560 } });
const star = () => `<circle cx="${(600 + wobble(1200)).toFixed(0)}" cy="${(150 + wobble(300)).toFixed(0)}" r="${(1.1 + wobble(1.2)).toFixed(1)}" fill="#dff6ff" opacity="${(0.55 + wobble(0.7)).toFixed(2)}"/>`;
const swell = (y, h, w, c) => `<path fill="${c}" d="M0 ${y}${Array.from({ length: 61 }, (_, i) => `L${i * 20} ${(y + Math.sin(i / w + y) * h + Math.sin(i / (w * 0.37) + y * 2) * h * 0.35).toFixed(1)}`).join('')}V560H0z"/>`;
const glint = Array.from({ length: 46 }, (_, i) => { const y = 338 + i * 4.8, w = 10 + i * 2.4 + wobble(26); return `<path d="M${(946 - w / 2 + wobble(20)).toFixed(0)} ${y.toFixed(0)}h${Math.max(4, w).toFixed(0)}" stroke="#ffe9bd" stroke-width="2" opacity="${(0.75 - i * 0.012).toFixed(2)}"/>`; }).join('');
await page.setContent(`<style>body{margin:0}</style><svg xmlns="http://www.w3.org/2000/svg" width="1200" height="560">
  <defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="#0a1626"/><stop offset=".6" stop-color="#17405a"/><stop offset="1" stop-color="#2d7486"/></linearGradient>
  <radialGradient id="g"><stop stop-color="#ffe9bd" stop-opacity=".55"/><stop offset="1" stop-color="#ffe9bd" stop-opacity="0"/></radialGradient></defs>
  <rect width="1200" height="560" fill="url(#s)"/>${Array.from({ length: 150 }, star).join('')}
  <circle cx="946" cy="140" r="190" fill="url(#g)"/><circle cx="946" cy="140" r="42" fill="#fff3d6"/><circle cx="934" cy="130" r="8" fill="#ecd9ae"/><circle cx="958" cy="152" r="5" fill="#ecd9ae"/>
  <path d="M0 330L90 290 170 312 270 262 350 300 430 285 520 330z" fill="#0c2435"/>
  ${swell(332, 2, 4, '#123b50')}${glint}${swell(400, 6, 5, '#0f3346cc')}${swell(462, 9, 6, '#0c2938cc')}${swell(520, 10, 7, '#08202ecc')}
  <path d="M300 372h84l-14 22h-58z" fill="#071722"/><path d="M340 368V296l38 66z" fill="#d7eef2"/><path d="M335 366V306l-26 58z" fill="#9fc3cc"/></svg>`);
save('sea.png', await page.screenshot());
save('pendulum.webm', await film({ seconds: 8, width: 640, height: 360, fps: 20, swing: true }));

const spring = EXAMPLES.find((e) => /spring/i.test(e.name));
save('Spring and weight.scene.json', Buffer.from(writeScene(spring.make())));
await page.setViewportSize({ width: 1160, height: 740 });
await page.goto('http://127.0.0.1:5179/?look=dark');
await page.waitForSelector('.shell');
await page.keyboard.press('Control+k');
await page.keyboard.type('Wave equation');
await page.keyboard.press('Enter');
await page.waitForFunction(() => document.querySelector('.page:not([hidden]) .page-title')?.value === 'Wave equation');
await page.getByRole('textbox', { name: 'Page text' }).filter({ visible: true }).press('Control+End');
await page.keyboard.press('Control+Shift+D');
await page.locator('.start3d').getByRole('button', { name: spring.name }).click();
await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'Done' }).click();
const shown = page.locator('.page:not([hidden]) .is-scene img');
await shown.waitFor();
await page.waitForTimeout(1000);
save('Spring and weight.scene.png', Buffer.from(await shown.evaluate(async (i) => { const b = new Uint8Array(await (await fetch(i.src)).arrayBuffer()); let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); }), 'base64'));
await browser.close();
await vite.close();
