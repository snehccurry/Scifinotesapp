// The sums behind crop, width, trim and the view, without a screen, so they can be tested.

// ------------------------------------------------------------------ time ---

/** 0:42, 12:05, 1:02:03. */
export function clock(s: number): string {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const t = Math.floor(s + 1e-6), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(t % 60)}` : `${m}:${two(t % 60)}`;
}
/** The same for a screen reader: "1 minute 5 seconds". */
export function spoken(s: number): string {
  const t = Math.max(0, Math.floor(s || 0)), part = (n: number, w: string) => (n ? `${n} ${w}${n === 1 ? '' : 's'} ` : '');
  return (part(Math.floor(t / 3600), 'hour') + part(Math.floor(t / 60) % 60, 'minute') + part(t % 60, 'second')).trim() || '0 seconds';
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
/** What is played: from `start` to `end`, inside the length of the file. Facts that make no sense are ignored. */
export function trimOf(data: Record<string, unknown>, length: number): { from: number; to: number; cut: boolean } {
  const all = Number.isFinite(length) && length > 0 ? length : Infinity;
  let from = num(data.start) ?? 0, to = Math.min(num(data.end) ?? all, all);
  if (from >= all || to - from < 0.1) [from, to] = [0, all];
  return { from, to, cut: from > 0 || to < all };
}
/** A new start or end. The two never cross, and the ends of the file are not written down. */
export function trimTo(data: Record<string, unknown>, length: number, which: 'start' | 'end', at: number): { start?: number; end?: number } {
  const { from, to } = trimOf(data, length), gap = Math.min(0.5, length), tenth = (n: number) => Math.round(n * 10) / 10;
  const start = which === 'start' ? tenth(clamp(at, 0, to - gap)) : from, end = which === 'end' ? tenth(clamp(at, from + gap, length)) : to;
  return { start: start > 0 ? start : undefined, end: end < length - 0.05 ? end : undefined };
}

export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
export const speedOf = (data: Record<string, unknown>) => { const v = num(data.speed); return v && v >= 0.25 && v <= 4 ? v : 1; };

// -------------------------------------------------------------- pictures ---

export const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), Math.max(a, b));

export const MIN_WIDTH = 10;
/** Percent of the page's width, or null for the picture's own size. */
export const widthOf = (data: Record<string, unknown>) => { const v = num(data.width); return v ? clamp(v, MIN_WIDTH, 100) : null; };
export const alignOf = (data: Record<string, unknown>) => (data.align === 'center' || data.align === 'right' ? data.align : 'left');
const SNAPS = [25, 100 / 3, 50, 200 / 3, 75, 100];
/** Whole percents, and a little pull towards halves, thirds and quarters. */
export function snapWidth(v: number): number {
  const s = SNAPS.find((x) => Math.abs(x - v) < 1.2);
  return Math.round(clamp(s ?? v, MIN_WIDTH, 100));
}
/** The next step for the smaller and bigger buttons. */
export const stepWidth = (now: number, by: 1 | -1) => clamp(by > 0 ? Math.floor(now / 10 + 1) * 10 : Math.ceil(now / 10 - 1) * 10, MIN_WIDTH, 100);

/** Left, top, width and height of the part that is shown, in percent of the whole picture. */
export type Crop = [left: number, top: number, width: number, height: number];
export const WHOLE: Crop = [0, 0, 100, 100];
const MIN_CROP = 4;
export function cropOf(data: Record<string, unknown>): Crop | null {
  const c = data.crop;
  if (!Array.isArray(c) || c.length !== 4 || !c.every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
  const [x, y, w, h] = c as Crop;
  const ok = x >= 0 && y >= 0 && w >= 1 && h >= 1 && x + w <= 100.1 && y + h <= 100.1;
  return ok && !(w > 99.9 && h > 99.9) ? [x, y, w, h] : null;
}
/** As it is written down: tenths of a percent, and nothing at all for the whole picture. */
export const tidyCrop = (c: Crop): Crop | undefined => { const t = c.map((v) => Math.round(v * 10) / 10) as Crop; return cropOf({ crop: t }) ?? undefined; };

export type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw' | 'move';
/** The crop after a handle was dragged by so many percent of the picture. */
export function dragCrop([x, y, w, h]: Crop, handle: Handle, dx: number, dy: number): Crop {
  if (handle === 'move') return [clamp(x + dx, 0, 100 - w), clamp(y + dy, 0, 100 - h), w, h];
  let [l, t, r, b] = [x, y, x + w, y + h];
  if (handle.includes('w')) l = clamp(l + dx, 0, r - MIN_CROP);
  if (handle.includes('e')) r = clamp(r + dx, l + MIN_CROP, 100);
  if (handle.includes('n')) t = clamp(t + dy, 0, b - MIN_CROP);
  if (handle.includes('s')) b = clamp(b + dy, t + MIN_CROP, 100);
  return [l, t, r - l, b - t];
}

/** The picture in the full view: how much bigger than fitting the window, and how far it was pushed, in pixels. */
export interface View { zoom: number; x: number; y: number }
export const FIT: View = { zoom: 1, x: 0, y: 0 };
/** Zoom around a point (measured from the middle of the window) and keep the picture where it can be seen. */
export function zoomAt(v: View, by: number, px: number, py: number, size: { w: number; h: number }, box: { w: number; h: number }): View {
  const zoom = clamp(v.zoom * by, 1, 12), k = zoom / v.zoom;
  return keepIn({ zoom, x: px - (px - v.x) * k, y: py - (py - v.y) * k }, size, box);
}
export function keepIn(v: View, size: { w: number; h: number }, box: { w: number; h: number }): View {
  const room = (s: number, b: number) => Math.max(0, (s * v.zoom - b) / 2);
  const x = room(size.w, box.w), y = room(size.h, box.h);
  return { zoom: v.zoom, x: clamp(v.x, -x, x) || 0, y: clamp(v.y, -y, y) || 0 };
}

/** 640 KB, 12.4 MB. */
export function bytes(n: number): string {
  if (n < 1e3) return `${n} B`;
  const [v, u] = n < 1e6 ? [n / 1e3, 'KB'] : n < 1e9 ? [n / 1e6, 'MB'] : [n / 1e9, 'GB'];
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${u}`;
}
