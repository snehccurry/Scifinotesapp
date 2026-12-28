// An ink drawing as plain data, and everything that can be done to it. Nothing here changes a drawing in place: each
// function gives a new one that shares what stayed the same, so undo is only a list of drawings. One unit is one dot
// on the screen at normal size.
import type { Color } from '../../core/colors';

export const SHAPES = ['line', 'arrow', 'box', 'oval'] as const;
export type ShapeKind = (typeof SHAPES)[number];
export type Kind = 'pen' | 'marker' | ShapeKind;
export interface Stroke {
  readonly tool: Kind;
  readonly color: Color;
  readonly size: number;
  /** x, y, x, y … A shape has two points: where it begins and where it ends. */
  readonly at: readonly number[];
  /** How hard the pen was pressed at each point, 0 to 1. Without it the line is as thick everywhere. */
  readonly press?: readonly number[];
  /** What the file said about it that this version does not know. */
  readonly more?: Readonly<Record<string, unknown>>;
}
/** Something from a newer version. It is kept, and not shown. */
export interface Odd { readonly tool: 'odd'; readonly raw: unknown }
export type Mark = Stroke | Odd;
/** `clear` lets the page show through, `none` lies over a picture. */
export type Paper = 'clear' | 'dark' | 'white' | 'none';
export type Lines = 'plain' | 'lines' | 'squares' | 'dots';
export interface Ink { readonly w: number; readonly h: number; readonly paper: Paper; readonly lines: Lines; readonly strokes: readonly Mark[]; readonly more: Readonly<Record<string, unknown>> }
export const EMPTY: Ink = { w: 1200, h: 700, paper: 'clear', lines: 'plain', strokes: [], more: {} };
export const TALLEST = 20_000;

export interface Box { x: number; y: number; w: number; h: number }
export const isShape = (k: string): k is ShapeKind => (SHAPES as readonly string[]).includes(k);
export const isStroke = (m: Mark): m is Stroke => m.tool !== 'odd';
export const strokesOf = (d: Ink) => d.strokes.filter(isStroke);
export const round = (v: number, places = 2) => { const r = Math.round(v * 10 ** places) / 10 ** places; return r === 0 ? 0 : r; };

/** Half the thickness of a pen line where it was pressed this hard. A mouse counts as half pressed. */
export const reach = (size: number, press = 0.5) => (size * (0.4 + 1.2 * press)) / 2;

// ------------------------------------------------------------------ shapes ---

/** What the pen would have drawn: one or more lines through points. */
const paths = new WeakMap<Stroke, readonly (readonly number[])[]>();
export function pathsOf(s: Stroke): readonly (readonly number[])[] {
  const known = paths.get(s);
  if (known) return known;
  const [a, b, c, d] = s.at, out = (() => {
    switch (s.tool) {
      case 'box': return [[a, b, c, b, c, d, a, d, a, b]];
      case 'oval': { const l: number[] = [], [x, y, rx, ry] = [(a + c) / 2, (b + d) / 2, Math.abs(c - a) / 2, Math.abs(d - b) / 2], n = Math.max(24, Math.min(180, Math.round((rx + ry) / 3))); for (let i = 0; i <= n; i++) { const t = (i / n) * Math.PI * 2; l.push(x + rx * Math.cos(t), y + ry * Math.sin(t)); } return [l]; }
      case 'arrow': {
        const long = Math.hypot(c - a, d - b), head = Math.min(long * 0.6, 9 + s.size * 3), t = Math.atan2(d - b, c - a), tip = (by: number) => [c - head * Math.cos(t + by), d - head * Math.sin(t + by)];
        return [[a, b, c, d], [...tip(0.5), c, d, ...tip(-0.5)]];
      }
      default: return [s.at];
    }
  })();
  paths.set(s, out);
  return out;
}

const boxes = new WeakMap<Stroke, Box>();
/** The room a stroke takes, with its thickness. */
export function boxOf(s: Stroke): Box {
  const known = boxes.get(s);
  if (known) return known;
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of pathsOf(s)) for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); }
  const r = s.tool === 'pen' ? reach(s.size, s.press ? Math.max(...s.press.slice(0, 2000)) : 0.5) : s.size / 2, b = { x: x0 - r, y: y0 - r, w: x1 - x0 + 2 * r, h: y1 - y0 + 2 * r };
  boxes.set(s, b);
  return b;
}
export function boxOfAll(l: readonly Stroke[]): Box | null {
  if (!l.length) return null;
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const s of l) { const b = boxOf(s); x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
export const touches = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

// ----------------------------------------------------------------- drawing ---

/** Leave out the points a line does not need: it stays within `off` of where it was, and as thick. */
export function simplify(at: readonly number[], press: readonly number[] | undefined, off = 0.18): { at: number[]; press?: number[] } {
  const n = at.length / 2, keep = new Uint8Array(n), todo: [number, number][] = [[0, n - 1]];
  keep[0] = keep[n - 1] = 1;
  while (todo.length) {
    const [a, b] = todo.pop()!;
    if (b - a < 2) continue;
    const [ax, ay] = [at[a * 2], at[a * 2 + 1]], [dx, dy] = [at[b * 2] - ax, at[b * 2 + 1] - ay], l2 = dx * dx + dy * dy;
    let far = -1, worst = off;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = [at[i * 2] - ax, at[i * 2 + 1] - ay], t = l2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0;
      let d = Math.hypot(px - t * dx, py - t * dy);
      if (press) d = Math.max(d, Math.abs(press[i] - (press[a] + (press[b] - press[a]) * t)) * 6);
      if (d > worst) { worst = d; far = i; }
    }
    if (far > 0) { keep[far] = 1; todo.push([a, far], [far, b]); }
  }
  const out: number[] = [], p: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) { out.push(round(at[i * 2]), round(at[i * 2 + 1])); if (press) p.push(round(press[i])); }
  return press ? { at: out, press: p } : { at: out };
}
/** A line as it is kept. A single dot is a line too. */
export function stroke(tool: Kind, color: Color, size: number, at: readonly number[], press?: readonly number[]): Stroke {
  if (isShape(tool)) return { tool, color, size: round(size, 1), at: at.map((v) => round(v)) };
  const s = simplify(at, tool === 'pen' ? press : undefined, Math.min(0.18, size / 10)), plain = !s.press || s.press.every((p) => p === 0.5);
  return { tool, color, size: round(size, 1), at: s.at, ...(plain ? {} : { press: s.press }) };
}
/** Straight across, straight up, or at half a right angle; a box and an oval as wide as high. */
export function squared(tool: Kind, x0: number, y0: number, x: number, y: number): [number, number] {
  const [dx, dy] = [x - x0, y - y0];
  if (tool === 'box' || tool === 'oval') { const l = Math.max(Math.abs(dx), Math.abs(dy)); return [x0 + (Math.sign(dx) || 1) * l, y0 + (Math.sign(dy) || 1) * l]; }
  const t = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * (Math.PI / 12), l = dx * Math.cos(t) + dy * Math.sin(t);
  return [x0 + l * Math.cos(t), y0 + l * Math.sin(t)];
}
/** Is the shape big enough to have been meant? */
export const meant = (s: Stroke) => !isShape(s.tool) || Math.hypot(s.at[2] - s.at[0], s.at[3] - s.at[1]) >= 4;

const ROOM = 60;
/** Put new marks on the sheet. One that leaves the sheet everywhere is not kept, and the sheet grows at the bottom. */
export function add(d: Ink, l: readonly Stroke[]): Ink {
  const sheet: Box = { x: 0, y: 0, w: d.w, h: d.paper === 'none' ? d.h : TALLEST }, on = l.filter((s) => touches(boxOf(s), sheet));
  return on.length ? grown({ ...d, strokes: [...d.strokes, ...on] }, on) : d;
}
/** Make room below what was just drawn. */
export function grown(d: Ink, l: readonly Stroke[]): Ink {
  const b = d.paper === 'none' ? null : boxOfAll(l);
  if (!b || b.y + b.h < d.h - ROOM) return d;
  return { ...d, h: Math.min(TALLEST, Math.ceil((b.y + b.h + 240) / 20) * 20) };
}
/** The same drawing with some strokes replaced, taken away (null) or cut in pieces. They keep their place. */
export function swap(d: Ink, by: ReadonlyMap<Stroke, Stroke | readonly Stroke[] | null>): Ink {
  if (!by.size) return d;
  return { ...d, strokes: d.strokes.flatMap((m): Mark[] => { const n = isStroke(m) && by.has(m) ? by.get(m)! : m; return n === null ? [] : Array.isArray(n) ? [...n] : [n as Mark]; }) };
}

// --------------------------------------------------------- moving and size ---

export function move(s: Stroke, dx: number, dy: number): Stroke { return { ...s, at: s.at.map((v, i) => round(v + (i % 2 ? dy : dx))) }; }
/** Bigger or smaller, seen from one point that stays. */
export function scale(s: Stroke, x: number, y: number, k: number): Stroke {
  return { ...s, size: round(Math.max(0.3, Math.min(200, s.size * k)), 2), at: s.at.map((v, i) => round(i % 2 ? y + (v - y) * k : x + (v - x) * k)) };
}
const each = (d: Ink, l: readonly Stroke[], f: (s: Stroke) => Stroke): { ink: Ink; picked: Stroke[] } => {
  const by = new Map(l.map((s) => [s, f(s)] as const));
  return { ink: swap(d, by), picked: l.map((s) => by.get(s)!) };
};
export const change = each;

// ----------------------------------------------------------------- finding ---

/** How far apart two pieces of line are. */
export function gap(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): number {
  const side = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => (qx - px) * (ry - py) - (qy - py) * (rx - px);
  const s1 = side(ax, ay, bx, by, cx, cy), s2 = side(ax, ay, bx, by, dx, dy), s3 = side(cx, cy, dx, dy, ax, ay), s4 = side(cx, cy, dx, dy, bx, by);
  if (s1 * s2 < 0 && s3 * s4 < 0) return 0;
  return Math.min(toLine(cx, cy, ax, ay, bx, by), toLine(dx, dy, ax, ay, bx, by), toLine(ax, ay, cx, cy, dx, dy), toLine(bx, by, cx, cy, dx, dy));
}
export function toLine(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const [dx, dy] = [bx - ax, by - ay], l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
/** Does something this big that goes from a to b touch the stroke? */
export function hits(s: Stroke, ax: number, ay: number, bx: number, by: number, r: number): boolean {
  const near = r + s.size / 2, b = boxOf(s);
  if (!touches(b, { x: Math.min(ax, bx) - r, y: Math.min(ay, by) - r, w: Math.abs(bx - ax) + 2 * r, h: Math.abs(by - ay) + 2 * r })) return false;
  return pathsOf(s).some((p) => {
    if (p.length === 2) return toLine(p[0], p[1], ax, ay, bx, by) <= near;
    for (let i = 0; i + 3 < p.length; i += 2) if (gap(ax, ay, bx, by, p[i], p[i + 1], p[i + 2], p[i + 3]) <= near) return true;
    return false;
  });
}
/** The stroke at a point: the last one drawn is on top. Highlighter lies under everything else. */
export function find(d: Ink, x: number, y: number, r: number): Stroke | null {
  const l = strokesOf(d).reverse();
  return l.find((s) => s.tool !== 'marker' && hits(s, x, y, x, y, r)) ?? l.find((s) => s.tool === 'marker' && hits(s, x, y, x, y, r)) ?? null;
}
const holds = (loop: readonly number[], x: number, y: number) => {
  let is = false;
  for (let i = 0, j = loop.length - 2; i < loop.length; j = i, i += 2) if (loop[i + 1] > y !== loop[j + 1] > y && x < ((loop[j] - loop[i]) * (y - loop[i + 1])) / (loop[j + 1] - loop[i + 1]) + loop[i]) is = !is;
  return is;
};
/** Everything that lies mostly inside a loop drawn by hand. */
export function inside(d: Ink, loop: readonly number[]): Stroke[] {
  if (loop.length < 6) return [];
  return strokesOf(d).filter((s) => {
    let all = 0, some = 0;
    for (const p of pathsOf(s)) for (let i = 0; i < p.length; i += 2) {
      const next = i + 3 < p.length ? Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]) : 0, steps = Math.max(1, Math.min(40, Math.ceil(next / 12)));
      for (let k = 0; k < (next ? steps : 1); k++) { all++; if (holds(loop, p[i] + (next ? ((p[i + 2] - p[i]) * k) / steps : 0), p[i + 1] + (next ? ((p[i + 3] - p[i + 1]) * k) / steps : 0))) some++; }
    }
    return some / all > 0.6;
  });
}

// ----------------------------------------------------------------- erasing ---

/** What is left of a stroke after a round eraser went from a to b. The same stroke when it was not touched. */
export function rub(s: Stroke, ax: number, ay: number, bx: number, by: number, r: number): Stroke | Stroke[] {
  if (!hits(s, ax, ay, bx, by, r)) return s;
  const pen = s.tool === 'pen' || s.tool === 'marker', out: Stroke[] = [];
  for (const p of pathsOf(s)) {
    let at: number[] = [], press: number[] = [], last: [number, number, number] | null = null;
    const end = () => {
      if (last) { at.push(last[0], last[1]); press.push(last[2]); last = null; } // right up to where the eraser is
      const { more: _more, press: _press, ...same } = s, long = at.length > 2 && at.reduce((n, _v, i) => (i % 2 || i < 2 ? n : n + Math.hypot(at[i] - at[i - 2], at[i + 1] - at[i - 1])), 0);
      if (long && long > 0.8) out.push({ ...same, tool: s.tool === 'marker' ? 'marker' : 'pen', ...(({ at: a, press: q }) => ({ at: a, ...(s.press && q ? { press: q } : {}) }))(simplify(at, s.press ? press : undefined, 0.05)) });
      [at, press] = [[], []];
    };
    const n = p.length / 2;
    for (let i = 0; i < n; i++) {
      const [x, y] = [p[i * 2], p[i * 2 + 1]], q = pen && s.press ? s.press[i] : 0.5, [x2, y2] = i + 1 < n ? [p[i * 2 + 2], p[i * 2 + 3]] : [x, y], q2 = pen && s.press && i + 1 < n ? s.press[i + 1] : q;
      const steps = i + 1 < n ? Math.max(1, Math.min(4000, Math.ceil(Math.hypot(x2 - x, y2 - y) / Math.max(0.5, r / 6)))) : 1;
      for (let k = 0; k < steps; k++) {
        const t = k / steps, [px, py] = [x + (x2 - x) * t, y + (y2 - y) * t];
        if (toLine(px, py, ax, ay, bx, by) <= r) end();
        else if (k === 0 || !at.length) { at.push(px, py); press.push(q + (q2 - q) * t); last = null; } else last = [px, py, q + (q2 - q) * t];
      }
    }
    end();
  }
  return out;
}
/** Rub over the whole sheet, by whole strokes or only where the eraser goes. */
export function erase(d: Ink, ax: number, ay: number, bx: number, by: number, r: number, whole: boolean): Ink {
  const by_ = new Map<Stroke, Stroke[] | null>();
  for (const s of strokesOf(d)) {
    if (whole) { if (hits(s, ax, ay, bx, by, r)) by_.set(s, null); continue; }
    const left = rub(s, ax, ay, bx, by, r);
    if (Array.isArray(left)) by_.set(s, left);
  }
  return swap(d, by_);
}

// ------------------------------------------------------------------- paper ---

/** The part of the sheet that is shown on the page: clear paper as big as the drawing, other paper as wide as it is. */
export function shownPart(d: Ink): Box {
  const all = { x: 0, y: 0, w: d.w, h: d.h };
  if (d.paper === 'none') return all;
  const b = boxOfAll(strokesOf(d));
  if (!b) return { ...all, h: Math.min(d.h, 200) };
  const bottom = Math.max(1, Math.min(d.h, Math.ceil(b.y + b.h + 14)));
  if (d.paper !== 'clear' || d.lines !== 'plain') return { ...all, h: Math.min(d.h, Math.max(120, Math.ceil(bottom / CELL) * CELL)) };
  const x = Math.max(0, Math.floor(b.x - 14)), y = Math.max(0, Math.floor(b.y - 14));
  return { x, y, w: Math.max(1, Math.min(d.w, Math.ceil(b.x + b.w + 14)) - x), h: Math.max(1, bottom - y) };
}
/** The distance between the lines of ruled paper. */
export const CELL = 40;

/** For the title of the picture and for screen readers. */
export function contents(d: Ink): string {
  const n = strokesOf(d).length;
  return n === 1 ? '1 line' : `${n} lines`;
}
