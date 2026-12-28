// The drawing as a file: `<Name>.ink.json`, made to be read by people too. One stroke is one line. Everything read is
// checked, because the file may come from anywhere; what is not understood is kept and written back.
import { isColor } from '../../core/colors';
import { EMPTY, isShape, isStroke, round, TALLEST, type Ink, type Kind, type Lines, type Mark, type Odd, type Paper, type Stroke } from './model';

export const VERSION = 1;
/** More than this is not a drawing somebody made, and could stop the window. */
export const LIMITS = { letters: 60_000_000, strokes: 50_000, points: 2_000_000, inOne: 100_000 };
const PAPERS: Paper[] = ['clear', 'dark', 'white', 'none'], LINES: Lines[] = ['plain', 'lines', 'squares', 'dots'];
const KNOWN = ['tool', 'color', 'size', 'at', 'press'];

export class BadInk extends Error {}
type Raw = Record<string, unknown>;
const isRaw = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const within = (v: unknown, or: number, min: number, max: number) => (isNum(v) ? Math.max(min, Math.min(max, v)) : or);
const nums = (v: unknown, min: number, max: number): number[] | null => (Array.isArray(v) && v.every(isNum) ? v.map((n: number) => Math.max(min, Math.min(max, n))) : null);

/** Reads the text of a drawing. `odd` counts what was kept but cannot be shown. */
export function readInk(text: string): { drawing: Ink; odd: number; newer: boolean } {
  if (text.length > LIMITS.letters) throw new BadInk('This drawing is too big to open.');
  let raw: unknown;
  try { raw = JSON.parse(text.replace(/^\ufeff/, '')); } catch { throw new BadInk('The file of this drawing is damaged.'); }
  if (!isRaw(raw) || !isNum(raw.v) || !Array.isArray(raw.strokes)) throw new BadInk('This file is not an ink drawing.');
  if (raw.strokes.length > LIMITS.strokes) throw new BadInk('This drawing has too many lines to open.');
  let points = 0, odd = 0;
  const one = (r: unknown): Mark => {
    const no = (): Odd => { odd++; return { tool: 'odd', raw: r }; };
    if (!isRaw(r) || typeof r.tool !== 'string') return no();
    const tool = r.tool as Kind, at = nums(r.at, -1e5, 1e5);
    if (!(tool === 'pen' || tool === 'marker' || isShape(tool)) || !at || at.length % 2 || at.length < 2 || (isShape(tool) && at.length !== 4) || at.length / 2 > LIMITS.inOne || !isColor(r.color) || !isNum(r.size)) return no();
    points += at.length / 2;
    if (points > LIMITS.points) throw new BadInk('This drawing has too many points to open.');
    const press = tool === 'pen' && r.press !== undefined ? nums(r.press, 0, 1) : null;
    if (r.press !== undefined && tool === 'pen' && press?.length !== at.length / 2) return no();
    const more = Object.fromEntries(Object.entries(r).filter(([k]) => !KNOWN.includes(k)));
    return { tool, color: r.color, size: Math.max(0.1, Math.min(400, r.size)), at, ...(press ? { press } : {}), ...(Object.keys(more).length ? { more } : {}) };
  };
  const strokes = raw.strokes.map(one), { v, w, h, paper, lines, strokes: _s, ...more } = raw;
  return {
    drawing: {
      w: within(w, EMPTY.w, 20, TALLEST), h: within(h, EMPTY.h, 20, TALLEST),
      paper: PAPERS.includes(paper as Paper) ? (paper as Paper) : 'clear', lines: LINES.includes(lines as Lines) ? (lines as Lines) : 'plain',
      strokes, more: v > VERSION ? { ...more, v } : more,
    },
    odd, newer: v > VERSION,
  };
}

const lineOf = (m: Mark) => {
  if (!isStroke(m)) return JSON.stringify(m.raw);
  const { tool, color, size, at, press, more } = m as Stroke;
  return JSON.stringify({ tool, color, size: round(size), ...more, at: at.map((n) => round(n)), ...(press ? { press: press.map((n) => round(n)) } : {}) });
};
/** The same drawing always gives the same text, letter by letter. */
export function writeInk(d: Ink): string {
  const { v = VERSION, ...more } = d.more, rows: [string, unknown][] = [['v', v], ['w', round(d.w)], ['h', round(d.h)], ['paper', d.paper], ['lines', d.lines], ...Object.entries(more)];
  return `{\n${rows.map(([k, x]) => `  ${JSON.stringify(k)}: ${JSON.stringify(x)},`).join('\n')}\n  "strokes": [${d.strokes.length ? `\n${d.strokes.map((m) => `    ${lineOf(m)}`).join(',\n')}\n  ` : ''}]\n}\n`;
}
