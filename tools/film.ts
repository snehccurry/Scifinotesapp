// Small films and sounds made by code, for the tests and the pictures. A headless browser encodes them (WebCodecs) and
// the lines below pack them as WebM, so nothing is downloaded and everything about them is known: each second has its
// own colour, which tells a test where a film really is.
import { chromium } from '@playwright/test';

/** The colour of each second, over and over. */
export const COLOURS = [[196, 52, 60], [40, 150, 84], [52, 92, 200], [214, 160, 40]] as const;
export interface FilmOptions { seconds?: number; width?: number; height?: number; fps?: number; sound?: boolean; /** Megabytes of nothing between the seconds: a big file without the work of making one. */ pad?: number; /** Drawn instead of a plain colour: a swinging weight. */ swing?: boolean }
interface Chunk { t: number; key: boolean; data: Buffer; sound: boolean }

const num = (n: number, size = 0) => {
  const out: number[] = [];
  for (let v = n; v > 0 || out.length < Math.max(1, size); v = Math.floor(v / 256)) out.unshift(v % 256);
  return Buffer.from(out);
};
const size = (n: number) => { // always eight bytes: easy to work out places with
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt(n) | (1n << 56n));
  return b;
};
const el = (id: number, ...body: (Buffer | string | number)[]): Buffer => {
  const parts = body.map((b) => (typeof b === 'number' ? num(b) : typeof b === 'string' ? Buffer.from(b) : b));
  return Buffer.concat([num(id), size(parts.reduce((n, p) => n + p.length, 0)), ...parts]);
};
const float = (v: number) => { const b = Buffer.alloc(8); b.writeDoubleBE(v); return b; };

function pack(chunks: Chunk[], o: { seconds: number; width: number; height: number; pad: number; sound: boolean; film: boolean }): Buffer {
  const head = el(0x1a45dfa3, el(0x4286, 1), el(0x42f7, 1), el(0x42f2, 4), el(0x42f3, 8), el(0x4282, 'webm'), el(0x4287, 4), el(0x4285, 2));
  const info = el(0x1549a966, el(0x2ad7b1, 1_000_000), el(0x4489, float(o.seconds * 1000)), el(0x4d80, 'scifi'), el(0x5741, 'scifi'));
  const opus = Buffer.concat([Buffer.from('OpusHead'), Buffer.from([1, 1, 0, 0, 0x80, 0xbb, 0, 0, 0, 0, 0])]);
  const tracks = el(0x1654ae6b,
    ...(o.film ? [el(0xae, el(0xd7, 1), el(0x73c5, 1), el(0x83, 1), el(0x86, 'V_VP8'), el(0xe0, el(0xb0, o.width), el(0xba, o.height)))] : []),
    ...(o.sound ? [el(0xae, el(0xd7, 2), el(0x73c5, 2), el(0x83, 2), el(0x86, 'A_OPUS'), el(0x63a2, opus), el(0xe1, el(0xb5, float(48000)), el(0x9f, 1)))] : []));
  // One cluster a second, each starting with a whole picture.
  const clusters: { t: number; body: Buffer }[] = [];
  for (let s = 0; s < o.seconds; s++) {
    const mine = chunks.filter((c) => Math.floor(c.t / 1000) === s).sort((a, b) => a.t - b.t);
    if (!mine.length) continue;
    clusters.push({ t: s * 1000, body: el(0x1f43b675, el(0xe7, num(s * 1000)), ...mine.map((c) => {
      const at = Buffer.alloc(4);
      at[0] = c.sound ? 0x82 : 0x81;
      at.writeInt16BE(c.t - s * 1000, 1);
      at[3] = c.key || c.sound ? 0x80 : 0;
      return el(0xa3, at, c.data);
    })) });
  }
  const gap = o.pad ? el(0xec, Buffer.alloc(Math.floor((o.pad * 1_000_000) / clusters.length))) : Buffer.alloc(0);
  const cues = (first: number) => {
    let at = first;
    return el(0x1c53bb6b, ...clusters.map((c) => {
      const point = el(0xbb, el(0xb3, num(c.t)), el(0xb7, el(0xf7, o.film ? 1 : 2), el(0xf1, num(at, 8))));
      at += c.body.length + gap.length;
      return point;
    }));
  };
  const before = info.length + tracks.length, segment = [info, tracks, cues(before + cues(0).length), ...clusters.flatMap((c) => [c.body, gap])];
  return Buffer.concat([head, num(0x18538067), size(segment.reduce((n, p) => n + p.length, 0)), ...segment]);
}

const made = new Map<string, Promise<Buffer>>();
export function film(o: FilmOptions = {}): Promise<Buffer> { return make(o, true); }
/** Only the sound: a tone that goes up and down. */
export function tune(seconds = 4): Promise<Buffer> { return make({ seconds, sound: true }, false); }

function make(o: FilmOptions, pictures: boolean): Promise<Buffer> {
  const all = { seconds: 4, width: 320, height: 180, fps: 10, sound: pictures ? (o.sound ?? false) : true, pad: 0, swing: false, ...o, pictures }, key = JSON.stringify(all);
  if (!made.has(key)) made.set(key, encode(all));
  return made.get(key)!;
}

async function encode(o: Required<FilmOptions> & { pictures: boolean }): Promise<Buffer> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.route('http://localhost/', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html>' })); // encoders need a trusted address
    await page.goto('http://localhost/');
    const chunks = await page.evaluate(async ({ o, colours }) => {
      const out: { t: number; key: boolean; sound: boolean; data: string }[] = [];
      const keep = (sound: boolean) => (c: any) => {
        const b = new Uint8Array(c.byteLength);
        c.copyTo(b);
        let s = '';
        for (const x of b) s += String.fromCharCode(x);
        out.push({ t: Math.round(c.timestamp / 1000), key: c.type === 'key', sound, data: btoa(s) });
      };
      const W = window as any, bad = (e: unknown) => { throw e; };
      if (o.pictures) {
        const enc = new W.VideoEncoder({ output: keep(false), error: bad });
        enc.configure({ codec: 'vp8', width: o.width, height: o.height, bitrate: 900_000, framerate: o.fps });
        const c = new OffscreenCanvas(o.width, o.height), g = c.getContext('2d')!;
        for (let i = 0; i < o.seconds * o.fps; i++) {
          const s = i / o.fps, [r, gr, b] = colours[Math.floor(s) % colours.length], h = o.height;
          if (o.swing) {
            const a = 0.6 * Math.cos(s * 2.4), x = o.width / 2 + Math.sin(a) * h * 0.62, y = h * 0.12 + Math.cos(a) * h * 0.62;
            g.fillStyle = '#0d1a24'; g.fillRect(0, 0, o.width, h);
            g.strokeStyle = '#2b5568'; g.lineWidth = h / 180;
            for (let k = 1; k < 12; k++) { g.beginPath(); g.moveTo(0, (h * k) / 12); g.lineTo(o.width, (h * k) / 12); g.stroke(); }
            g.strokeStyle = '#d9f4f8'; g.lineWidth = h / 90;
            g.beginPath(); g.moveTo(o.width / 2, h * 0.12); g.lineTo(x, y); g.stroke();
            g.fillStyle = '#ffc061'; g.beginPath(); g.arc(x, y, h * 0.075, 0, 7); g.fill();
          } else { g.fillStyle = `rgb(${r} ${gr} ${b})`; g.fillRect(0, 0, o.width, h); g.fillStyle = '#fff'; g.fillRect((o.width - 8) * (s / o.seconds), h - 12, 8, 12); }
          const f = new W.VideoFrame(c, { timestamp: Math.round((i * 1e6) / o.fps) });
          enc.encode(f, { keyFrame: i % o.fps === 0 });
          f.close();
          if (enc.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 5));
        }
        await enc.flush();
      }
      if (o.sound) {
        const enc = new W.AudioEncoder({ output: keep(true), error: bad }), rate = 48000;
        enc.configure({ codec: 'opus', sampleRate: rate, numberOfChannels: 1, bitrate: 48_000 });
        for (let i = 0; i < o.seconds * 10; i++) {
          const n = rate / 10, d = new Float32Array(n);
          for (let k = 0; k < n; k++) { const t = i / 10 + k / rate; d[k] = Math.sin(t * 2 * Math.PI * 220) * 0.25 * (0.15 + Math.abs(Math.sin(t * 1.9)) * Math.abs(Math.cos(t * 0.7))); }
          const a = new W.AudioData({ format: 'f32', sampleRate: rate, numberOfFrames: n, numberOfChannels: 1, timestamp: i * 100_000, data: d });
          enc.encode(a);
          a.close();
        }
        await enc.flush();
      }
      return out;
    }, { o, colours: COLOURS.map((c) => [...c]) });
    return pack(chunks.map((c) => ({ ...c, data: Buffer.from(c.data, 'base64') })), { ...o, film: o.pictures });
  } finally {
    await browser.close();
  }
}

/** The set-up of the lab and a graph of its readings, drawn here: for the sample notes in the pictures of the app. */
export async function drawings(): Promise<{ setUp: Buffer; graph: Buffer }> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    const svg = async (w: number, h: number, body: string) => {
      await page.setViewportSize({ width: w, height: h });
      await page.setContent(`<style>body{margin:0}</style><svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" font-family="Segoe UI" font-size="26" fill="none" stroke-linecap="round">${body}</svg>`);
      return page.screenshot();
    };
    const setUp = await svg(1200, 760, `
      <defs><linearGradient id="w" x2="0" y2="1"><stop stop-color="#e9dcc6"/><stop offset="1" stop-color="#cdb892"/></linearGradient><radialGradient id="b" cx=".35" cy=".3"><stop stop-color="#ffe2a8"/><stop offset="1" stop-color="#b8742a"/></radialGradient></defs>
      <rect width="1200" height="760" fill="url(#w)"/><rect y="640" width="1200" height="120" fill="#8a6a43"/><rect y="640" width="1200" height="8" fill="#6d5233"/>
      <path d="M250 640V90H640" stroke="#4a5560" stroke-width="18"/><rect x="170" y="616" width="170" height="26" rx="4" fill="#39434d"/><rect x="600" y="76" width="44" height="30" rx="4" fill="#39434d"/>
      <path d="M622 106L800 520" stroke="#30404a" stroke-width="4"/><path d="M622 106V560" stroke="#30404a" stroke-width="2" stroke-dasharray="10 12"/><path d="M622 300a194 194 0 0 0 77-16" stroke="#a8321f" stroke-width="4"/>
      <circle cx="812" cy="548" r="42" fill="url(#b)"/><path d="M470 560a470 470 0 0 0 300 0" stroke="#30404a" stroke-width="2" stroke-dasharray="4 10"/>
      <g fill="#24323b" stroke="none"><text x="650" y="352">10°</text><text x="742" y="300">string, 1.00 m</text><text x="872" y="560">brass weight, 50 g</text><text x="60" y="70">clamp and stand</text></g>`);
    const at = [[0.25, 1.02], [0.5, 2.02], [0.75, 3.05], [1, 4.04]], X = (v: number) => 120 + v * 640, Y = (v: number) => 480 - v * 90;
    const graph = await svg(840, 560, `
      <rect width="840" height="560" fill="#fbfdfd"/>${Array.from({ length: 21 }, (_, i) => `<path d="M${120 + i * 32} 60V480M120 ${60 + i * 21}H760" stroke="#d8e6ea"/>`).join('')}
      <path d="M120 60V480H760" stroke="#24323b" stroke-width="3"/><path d="M${X(0)} ${Y(0)}L${X(1)} ${Y(4.05)}" stroke="#c2410c" stroke-width="4"/>
      ${at.map(([l, t]) => `<circle cx="${X(l)}" cy="${Y(t)}" r="8" fill="#0b6e80"/>`).join('')}
      <g fill="#24323b" stroke="none"><text x="560" y="528">Length (m)</text><text x="24" y="44">T² (s²)</text><text x="${X(1) - 8}" y="508" font-size="20">1</text><text x="92" y="${Y(4) + 7}" font-size="20">4</text></g>`);
    return { setUp, graph };
  } finally {
    await browser.close();
  }
}
/** The files of the sample page about the lab, by name, as text so that they can be handed to a browser. */
export async function sampleFiles(): Promise<Record<string, string>> {
  const [f, t, d] = [await film({ seconds: 14, width: 960, height: 540, fps: 15, swing: true, sound: true }), await tune(12), await drawings()];
  return Object.fromEntries(Object.entries({ 'pendulum.webm': f, 'After the lab.weba': t, 'set-up.png': d.setUp, 'graph.png': d.graph }).map(([n, b]) => [n, b.toString('base64')]));
}
