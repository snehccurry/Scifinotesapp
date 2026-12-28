// The drawing as a file: `<Name>.scene.json`, made to be read by people too. One thing is one line. Everything read is
// checked, because the file may come from anywhere; what is not understood is kept and written back.
import { NEAREST, FARTHEST, tidyView, type View } from './camera';
import { clamp, type Vec2, type Vec3 } from './maths';
import { BIGGEST, COLORS, LIGHT, LOOKS, MOODS, NAMES, SHAPES, SMALLEST, walk, type Back, type Common, type Light, type Look, type Scene, type Thing } from './model';

export const VERSION = 1;
/** More than this is not a drawing somebody made, and could stop the window. */
export const LIMITS = { letters: 60_000_000, things: 5000, points: 400_000, deep: 8, words: 500, views: 50 };

export class BadDrawing extends Error {}
type Raw = Record<string, unknown>;
const isRaw = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, min = -BIGGEST, max = BIGGEST): number => { if (typeof v !== 'number' || !Number.isFinite(v)) throw new BadDrawing('a number is missing'); return clamp(v, min, max); };
const some = (v: unknown, or: number, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, min, max) : or);
const list = (v: unknown, min: number, max: number): unknown[] => { if (!Array.isArray(v) || v.length < min || v.length > max) throw new BadDrawing('a list is missing or too long'); return v; };
const vec3 = (v: unknown, min?: number): Vec3 => list(v, 3, 3).map((n) => num(n, min)) as Vec3;
const vec2 = (v: unknown): Vec2 => list(v, 2, 2).map((n) => num(n)) as Vec2;
const words = (v: unknown, most: number): string => { if (typeof v !== 'string') throw new BadDrawing('words are missing'); return [...v].slice(0, most).join(''); };
export const isColor = (v: unknown): v is string => typeof v === 'string' && ((COLORS as readonly string[]).includes(v) || /^#[0-9a-f]{6}$/i.test(v));
/** A file of the same page, never a path. */
export const isFileName = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 200 && !/[/\\:\u0000-\u001f]/.test(v) && !v.startsWith('.');

export function readView(v: unknown): View | null {
  if (!isRaw(v)) return null;
  try { return { to: vec3(v.to), yaw: num(v.yaw), pitch: num(v.pitch, -90, 90), far: num(v.far, NEAREST, FARTHEST), ...(v.flat === true ? { flat: true } : {}) }; } catch { return null; }
}

/** Reads the text of a drawing. `odd` counts what was kept but cannot be shown. */
export function readScene(text: string): { scene: Scene; odd: number; newer: boolean } {
  if (text.length > LIMITS.letters) throw new BadDrawing('This drawing is too big to open.');
  let raw: unknown;
  try { raw = JSON.parse(text.replace(/^\ufeff/, '')); } catch { throw new BadDrawing('The file of this drawing is damaged.'); }
  if (!isRaw(raw) || typeof raw.v !== 'number' || !Array.isArray(raw.things)) throw new BadDrawing('This file is not a 3D drawing.');
  let count = 0, points = 0, odd = 0, ids = 0;
  const seen = new Set<string>();
  const id = (v: unknown) => { let n = typeof v === 'string' && /^[\w-]{1,40}$/.test(v) ? v : ''; while (!n || seen.has(n)) n = `t${++ids}`; seen.add(n); return n; };
  const spend = (n: number) => { points += n; if (points > LIMITS.points) throw new BadDrawing('This drawing has too many points to open.'); };

  const one = (r: unknown, deep: number): Thing => {
    if (++count > LIMITS.things) throw new BadDrawing(`This drawing has more than ${LIMITS.things} things, which is too many to open.`);
    const mine = id(isRaw(r) ? r.id : null);
    try {
      if (!isRaw(r) || typeof r.kind !== 'string' || !Object.hasOwn(NAMES, r.kind)) throw new BadDrawing('unknown');
      const kind = r.kind as keyof typeof NAMES;
      const turn = r.turn === undefined ? undefined : vec3(r.turn);
      const base = { ...r, id: mine, name: typeof r.name === 'string' && r.name.trim() ? words(r.name, 80) : NAMES[kind], at: vec3(r.at) } as Raw & Common;
      if (turn && turn.some((n) => n !== 0)) base.turn = turn; else delete base.turn;
      if (isColor(r.color)) base.color = r.color; else delete base.color;
      if ((LOOKS as readonly unknown[]).includes(r.look) && r.look !== 'matte') base.look = r.look as Look; else delete base.look;
      for (const f of ['hidden', 'locked'] as const) if (r[f] === true) base[f] = true; else delete base[f];
      const thing = shape(kind, r, deep);
      return { ...base, ...thing } as unknown as Thing;
    } catch (e) {
      if (!(e instanceof BadDrawing) || /too many|too big/.test(e.message)) throw e;
      odd++;
      return { kind: 'odd', id: mine, name: isRaw(r) && typeof r.name === 'string' ? r.name.slice(0, 80) : 'Unknown', at: [0, 0, 0], raw: r };
    }
  };
  const shape = (kind: keyof typeof NAMES, r: Raw, deep: number): Raw => {
    if ((SHAPES as readonly string[]).includes(kind)) return { size: vec3(r.size, SMALLEST), ...opt(r, 'edge', 0, BIGGEST), ...opt(r, 'rounds', 0.5, 60), ...opt(r, 'wire', SMALLEST, BIGGEST) };
    switch (kind) {
      case 'line': { const p = list(r.points, 2, 20_000).map((q) => { const l = list(q, 3, 4); return [...vec3(l.slice(0, 3)), ...(l.length > 3 ? [num(l[3], 0.02, 4)] : [])]; }); spend(p.length); return { points: p, width: num(r.width, SMALLEST), ...flag(r, 'straight') }; }
      case 'sketch': { const o = list(r.outline, 3, 5000).map(vec2); spend(o.length); return { outline: o, pull: num(r.pull), ...flag(r, 'soft') }; }
      case 'spun': { const p = list(r.profile, 2, 5000).map(vec2).map(([a, b]): Vec2 => [Math.max(0, a), b]); spend(p.length * 4); return { profile: p, round: some(r.round, 360, 1, 360), ...flag(r, 'soft'), ...flag(r, 'closed') }; }
      case 'label': { const on = typeof r.on === 'string' ? { on: r.on } : {}; return { text: words(r.text, LIMITS.words), size: num(r.size, SMALLEST), ...(r.tip === undefined ? {} : { tip: vec3(r.tip) }), ...on }; }
      case 'lamp': return { power: some(r.power, 1, 0, 10) };
      case 'model': if (!isFileName(r.file)) throw new BadDrawing('no file'); return { file: r.file, size: vec3(r.size, 0) };
      case 'group': if (deep >= LIMITS.deep) throw new BadDrawing('groups too deep'); return { things: list(r.things, 1, LIMITS.things).map((t) => one(t, deep + 1)) };
      default: throw new BadDrawing('unknown');
    }
  };

  const things = raw.things.map((t) => one(t, 0)), { v, unit: _u, light, back, lines, camera, cover, views, things: _t, ...more } = raw;
  const l = isRaw(light) ? light : {};
  const scene: Scene = {
    light: { mood: (MOODS as readonly unknown[]).includes(l.mood) ? (l.mood as Light['mood']) : LIGHT.mood, angle: some(l.angle, LIGHT.angle, -360, 360), height: some(l.height, LIGHT.height, 5, 90), power: some(l.power, LIGHT.power, 0, 3), shadows: l.shadows !== false },
    back: (['clear', 'dark', 'light'] as unknown[]).includes(back) ? (back as Back) : 'clear',
    lines: lines === true, camera: readView(camera), cover: readView(cover),
    views: (Array.isArray(views) ? views : []).slice(0, LIMITS.views).flatMap((x) => { const view = readView(x); return view ? [{ name: typeof x.name === 'string' && x.name.trim() ? words(x.name, 60) : 'View', view }] : []; }),
    things, more: Number(v) > VERSION ? { ...more, v } : more,
  };
  return { scene, odd, newer: Number(v) > VERSION };
}
const opt = (r: Raw, k: string, min: number, max: number): Raw => (r[k] === undefined ? {} : { [k]: num(r[k], min, max) });
const flag = (r: Raw, k: string): Raw => ({ [k]: r[k] === true ? true : undefined });

/** What comes first on a line; anything else follows in the order it had. */
const FIRST = ['kind', 'id', 'name', 'at', 'turn', 'size', 'color', 'look'], LAST = ['points', 'outline', 'profile', 'things'];
const plain = (t: Thing): Raw => {
  const r = t as unknown as Raw, keys = Object.keys(r).filter((k) => r[k] !== undefined);
  return Object.fromEntries([...FIRST.filter((k) => keys.includes(k)), ...keys.filter((k) => !FIRST.includes(k) && !LAST.includes(k)), ...LAST.filter((k) => keys.includes(k))].map((k) => [k, r[k]]));
};
function lineOf(t: Thing, gap: string): string {
  if (t.kind === 'odd') return gap + JSON.stringify(t.raw);
  if (t.kind !== 'group') return gap + JSON.stringify(plain(t));
  const { things: _, ...rest } = plain(t);
  return `${gap}${JSON.stringify(rest).slice(0, -1)},"things":[\n${t.things.map((c) => lineOf(c, `${gap}  `)).join(',\n')}\n${gap}]}`;
}
const viewOf = (v: View) => { const { to, yaw, pitch, far, flat } = tidyView(v); return { to, yaw, pitch, far, ...(flat ? { flat } : {}) }; };

/** The same drawing always gives the same text, letter by letter. */
export function writeScene(s: Scene): string {
  const { v = VERSION, ...more } = s.more, rows: [string, unknown][] = [['v', v], ['unit', 'cm'], ['light', s.light], ['back', s.back]];
  if (s.lines) rows.push(['lines', true]);
  if (s.camera) rows.push(['camera', viewOf(s.camera)]);
  if (s.cover) rows.push(['cover', viewOf(s.cover)]);
  rows.push(...Object.entries(more));
  const block = (name: string, l: string[]) => `  ${JSON.stringify(name)}: [${l.length ? `\n${l.join(',\n')}\n  ` : ''}]`;
  return `{\n${[...rows.map(([k, x]) => `  ${JSON.stringify(k)}: ${JSON.stringify(x)}`), ...(s.views.length ? [block('views', s.views.map((x) => `    ${JSON.stringify({ name: x.name, ...viewOf(x.view) })}`))] : []), block('things', s.things.map((t) => lineOf(t, '    ')))].join(',\n')}\n}\n`;
}

/** For the note under a drawing and for screen readers: "Box, Ball and 3 more". */
export function contents(s: Scene): string {
  const n = s.things.filter((t) => t.kind !== 'odd' && !t.hidden).map((t) => (t.kind === 'label' ? `“${t.text}”` : t.name));
  return n.length < 4 ? n.join(', ').replace(/, ([^,]*)$/, ' and $1') : `${n.slice(0, 3).join(', ')} and ${n.length - 3} more`;
}
/** The names of the files a drawing needs, without opening it. For copying it to another page. */
export function modelsNamed(text: string): string[] {
  try { return [...new Set([...walk(readScene(text).scene.things)].flatMap(({ thing }) => (thing.kind === 'model' ? [thing.file] : [])))]; } catch { return []; }
}
/** The same drawing after its model files got other names. */
export function renameModels(text: string, now: Map<string, string>): string {
  const { scene } = readScene(text), go = (t: Thing): Thing => (t.kind === 'group' ? { ...t, things: t.things.map(go) } : t.kind === 'model' && now.has(t.file) ? { ...t, file: now.get(t.file)! } : t);
  return writeScene({ ...scene, things: scene.things.map(go) });
}
