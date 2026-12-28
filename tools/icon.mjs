// Draws src-tauri/icons/icon.ico: the notebook in a hexagon of the first app. The small sizes are drawn for their size,
// with fewer and thicker lines, so they stay sharp in the taskbar and in File Explorer.
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CYAN = '#3ff0ff', PALE = '#bff8ff', DARK = '#070c12';
const hexagon = (c, r) => Array.from({ length: 6 }, (_, i) => { const a = (i * 60 + 30) * Math.PI / 180; return `${(c + r * Math.cos(a)).toFixed(2)},${(c + r * Math.sin(a)).toFixed(2)}`; }).join(' ');

/** 16 to 32 points: whole points only, two lines of writing, no glow. */
const small = {
  16: `<polygon points="${hexagon(8, 7.4)}" fill="#0c2630" stroke="${CYAN}" stroke-width="1.3"/><rect x="5" y="4" width="2" height="8" fill="${CYAN}"/><path d="M7.5 4.5H11.5V11.5H7.5" fill="none" stroke="${PALE}"/><path d="M8 7.5h2.5" stroke="${PALE}"/>`,
  24: `<polygon points="${hexagon(12, 11.2)}" fill="#0c2630" stroke="${CYAN}" stroke-width="1.6"/><rect x="7" y="6" width="3" height="12" fill="${CYAN}"/><path d="M10 6.5H16.5V17.5H10" fill="none" stroke="${PALE}"/><path d="M12 9.5h3M12 12.5h3" stroke="${PALE}"/>`,
  32: `<polygon points="${hexagon(16, 15)}" fill="#0c2630" stroke="${CYAN}" stroke-width="2"/><rect x="10" y="8" width="3" height="16" fill="${CYAN}"/><path d="M13 9H22V23H13" fill="none" stroke="${PALE}" stroke-width="2"/><path d="M15 13h5M15 17h4" stroke="${PALE}" stroke-width="2"/>`,
};
const large = `<defs><filter id="g" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="38"/></filter></defs>
<rect x="24" y="24" width="976" height="976" rx="210" fill="${DARK}"/>
<polygon points="${hexagon(512, 380)}" fill="none" stroke="${CYAN}" stroke-width="46" filter="url(#g)"/>
<polygon points="${hexagon(512, 380)}" fill="none" stroke="${CYAN}" stroke-width="30" stroke-linejoin="round"/>
<rect x="370" y="310" width="284" height="404" rx="22" fill="none" stroke="${PALE}" stroke-width="22"/><path d="M360 326a28 28 0 0 1 28-26h26v424h-26a28 28 0 0 1-28-26z" fill="${CYAN}"/>
${[170, 140, 165, 110].map((w, i) => `<rect x="450" y="${388 + i * 78}" width="${w}" height="24" rx="12" fill="${PALE}" opacity="${0.92 - i * 0.12}"/>`).join('')}`;

const browser = await chromium.launch(), page = await browser.newPage(), pngs = [];
for (const size of [16, 24, 32, 48, 64, 128, 256]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>*{margin:0}svg{display:block}</style><svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${small[size] ? `${size} ${size}` : '1024 1024'}">${small[size] ?? large}</svg>`);
  pngs.push([size, await page.screenshot({ omitBackground: true })]);
}
await browser.close();
// An .ico is a list of pictures: six bytes, sixteen for each picture, then the pictures.
const head = Buffer.alloc(6 + 16 * pngs.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(pngs.length, 4);
let at = head.length;
pngs.forEach(([size, png], i) => {
  const o = 6 + 16 * i;
  head.writeUInt8(size % 256, o);
  head.writeUInt8(size % 256, o + 1);
  head.writeUInt16LE(1, o + 4);
  head.writeUInt16LE(32, o + 6);
  head.writeUInt32LE(png.length, o + 8);
  head.writeUInt32LE(at, o + 12);
  at += png.length;
});
fs.writeFileSync(path.join(repo, 'src-tauri/icons/icon.ico'), Buffer.concat([head, ...pngs.map((p) => p[1])]));
console.log(pngs.map(([s, p]) => `${s}: ${p.length} bytes`).join(', '));
