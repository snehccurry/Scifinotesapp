// A 3D drawing as plain data, and everything that can be done to it. Nothing here changes a drawing in place: each
// function gives a new one that shares what stayed the same, so undo is only a list of drawings.
import type { View } from './camera';
import { add, aroundPoint, boxOf, clamp, corners, curve, HERE, inside, joinBoxes, middle, mul, put, quatOf, round, round3, sizeOf, spin, sub, times, turnOf, undoPlace, upTo, type Box, type Place, type Quat, type Vec2, type Vec3 } from './maths';

/** One of the app's colours (`--c-…`), or any other as `#rrggbb`. */
export type Color = string;
export const COLORS = ['cyan', 'sky', 'violet', 'rose', 'amber', 'lime', 'white', 'grey', 'ink'] as const;
export const LOOKS = ['matte', 'shiny', 'metal', 'glass', 'glow'] as const;
export type Look = (typeof LOOKS)[number];
/** Solid shapes. Each fills its `size`: width, height, depth. */
export const SHAPES = ['box', 'ball', 'cylinder', 'cone', 'pyramid', 'wedge', 'ring', 'arrow', 'spring'] as const;
export type ShapeKind = (typeof SHAPES)[number];

export interface Common {
  id: string;
  name: string;
  /** Its middle; for a sketch, a turned shape and a line, where its own measures start. */
  at: Vec3;
  /** Degrees: tilted forward, around the upright line, to the side. Left out when it stands straight. */
  turn?: Vec3;
  color?: Color;
  look?: Look;
  hidden?: true;
  locked?: true;
}
export interface Shape extends Common { kind: ShapeKind; size: Vec3; /** How round the edges are. Left out: a little. */ edge?: number; /** Only a spring: how many times it goes round, and how thick its wire is. */ rounds?: number; wire?: number }
/** A line in space. A point may have a fourth number: how much of the width it has there, from the pressure of a pen. */
export interface Line extends Common { kind: 'line'; points: ([number, number, number] | [number, number, number, number])[]; width: number; straight?: true }
/** An outline on a sheet, pulled up by `pull`. 0 is a thin sheet. */
export interface Sketch extends Common { kind: 'sketch'; outline: Vec2[]; pull: number; soft?: true }
/** A line turned round an upright axis: how far out, and how high. */
export interface Spun extends Common { kind: 'spun'; profile: Vec2[]; round: number; soft?: true; /** The line is a closed outline, not half of a cut. */ closed?: true }
/** Words that always face the camera. `tip` is what they point at, `on` the thing they belong to. */
export interface Label extends Common { kind: 'label'; text: string; size: number; tip?: Vec3; on?: string }
export interface Lamp extends Common { kind: 'lamp'; power: number }
/** A model from a file of this page. Without a colour of its own it has the ones from the file. */
export interface Model extends Common { kind: 'model'; file: string; size: Vec3 }
export interface Group extends Common { kind: 'group'; things: Thing[] }
/** Something a newer version made, or that is damaged. It is not drawn, and written back as it was. */
export interface Odd { kind: 'odd'; id: string; name: string; at: Vec3; raw: unknown; turn?: undefined; hidden?: undefined; locked?: undefined; color?: undefined; look?: undefined }
export type Thing = Shape | Line | Sketch | Spun | Label | Lamp | Model | Group | Odd;

export const MOODS = ['studio', 'day', 'evening', 'space'] as const;
export interface Light { mood: (typeof MOODS)[number]; /** Where it comes from: round the drawing, and how high. */ angle: number; height: number; power: number; shadows: boolean }
export type Back = 'clear' | 'dark' | 'light';
export interface SavedView { name: string; view: View }
export interface Scene {
  light: Light;
  /** What is behind the drawing: nothing, so the page shows through, or a colour. */
  back: Back;
  /** Draw the edges of solid shapes as thin lines. */
  lines: boolean;
  /** Where someone looked from when it was closed. */
  camera: View | null;
  /** The picture in the page always looks from here. */
  cover: View | null;
  views: SavedView[];
  things: Thing[];
  /** What this version does not know. Written back as it was. */
  more: Record<string, unknown>;
}

export const LIGHT: Light = { mood: 'studio', angle: 40, height: 52, power: 1, shadows: true };
export const EMPTY: Scene = { light: LIGHT, back: 'clear', lines: false, camera: null, cover: null, views: [], things: [], more: {} };
export const SMALLEST = 0.01, BIGGEST = 10000;
/** How thick a sheet that is not pulled up is: just enough to see it from both sides and to print it. */
export const SHEET = 0.05;
export const NAMES: Record<Exclude<Thing['kind'], 'odd'>, string> = { box: 'Box', ball: 'Ball', cylinder: 'Cylinder', cone: 'Cone', pyramid: 'Pyramid', wedge: 'Ramp', ring: 'Ring', arrow: 'Arrow', spring: 'Spring', line: 'Line', sketch: 'Sketch', spun: 'Turned shape', label: 'Label', lamp: 'Lamp', model: 'Model', group: 'Group' };
export const isShape = (t: Thing): t is Shape => (SHAPES as readonly string[]).includes(t.kind);

// ------------------------------------------------------------------- finding ---

export const placeOf = (t: Pick<Thing, 'at' | 'turn'>): Place => ({ at: t.at, q: quatOf(t.turn) });
export function* walk(things: Thing[], outer: Place = HERE, path: string[] = []): Generator<{ thing: Thing; outer: Place; path: string[] }> {
  for (const thing of things) {
    yield { thing, outer, path };
    if (thing.kind === 'group') yield* walk(thing.things, inside(outer, placeOf(thing)), [...path, thing.id]);
  }
}
export interface Found { thing: Thing; outer: Place; path: string[] }
export function find(s: Scene, id: string): Found | null {
  for (const f of walk(s.things)) if (f.thing.id === id) return f;
  return null;
}
/** Without the ones that are inside another one of the list. */
export const topmost = (s: Scene, ids: string[]): Found[] => ids.flatMap((id) => { const f = find(s, id); return f && !f.path.some((p) => ids.includes(p)) ? [f] : []; });
/** The names of the model files a drawing uses. */
export const filesIn = (s: Scene): string[] => [...new Set([...walk(s.things)].flatMap(({ thing }) => (thing.kind === 'model' ? [thing.file] : [])))];

// ------------------------------------------------------------------ how big ---

const rim = (rx: number, rz: number, y: number): Vec3[] => Array.from({ length: 32 }, (_, i) => [rx * Math.cos((i * Math.PI) / 16), y, rz * Math.sin((i * Math.PI) / 16)]);
const shells = new WeakMap<Thing, Vec3[]>();
/** The outermost points of a thing, from where its own measures start. Enough to know how much room it takes. */
export function shell(t: Thing): Vec3[] {
  let p = shells.get(t);
  if (!p) shells.set(t, (p = points(t)));
  return p;
}
function points(t: Thing): Vec3[] {
  switch (t.kind) {
    case 'box': case 'model': return corners(own(t));
    case 'ball': { const [x, y, z] = times(t.size, 0.5); return [[x, 0, 0], [-x, 0, 0], [0, y, 0], [0, -y, 0], [0, 0, z], [0, 0, -z]]; }
    case 'cylinder': case 'ring': case 'spring': { const [x, y, z] = times(t.size, 0.5); return [...rim(x, z, y), ...rim(x, z, -y)]; }
    case 'cone': case 'arrow': { const [x, y, z] = times(t.size, 0.5); return [[0, y, 0], ...rim(x, z, -y)]; }
    case 'pyramid': { const [x, y, z] = times(t.size, 0.5); return [[0, y, 0], [x, -y, z], [-x, -y, z], [x, -y, -z], [-x, -y, -z]]; }
    case 'wedge': { const [x, y, z] = times(t.size, 0.5); return [[-x, -y, z], [x, -y, z], [x, y, z], [-x, -y, -z], [x, -y, -z], [x, y, -z]]; }
    case 'line': { const w = t.width / 2, b = boxOf(t.points.map((p) => [p[0], p[1], p[2]])); return b ? corners({ min: sub(b.min, [w, w, w]), max: add(b.max, [w, w, w]) }) : []; }
    case 'sketch': { const [a, b] = depthOf(t); return (t.soft ? curve(t.outline, true, 4) : t.outline).flatMap(([x, y]): Vec3[] => [[x, y, a], [x, y, b]]); }
    case 'spun': return (t.soft ? curve(t.profile, !!t.closed, 4) : t.profile).flatMap(([r, y]) => (r > 0 ? rim(r, r, y) : [[0, y, 0] as Vec3]));
    case 'label': return [[0, 0, 0]];
    case 'lamp': return corners({ min: [-LAMP, -LAMP, -LAMP], max: [LAMP, LAMP, LAMP] });
    case 'group': return t.things.flatMap((c) => shell(c).map((p) => put(placeOf(c), p)));
    default: return [];
  }
}
/** The size of the little ball that shows where a lamp is. */
export const LAMP = 0.35;
/** From where to where a sketch goes, away from its sheet. */
export const depthOf = (t: Sketch): [number, number] => (Math.abs(t.pull) < SHEET ? [0, SHEET] : t.pull < 0 ? [t.pull, 0] : [0, t.pull]);
/** The box a thing fills, straight along its own directions. */
export function own(t: Thing): Box {
  if (isShape(t) || t.kind === 'model') return { min: times(t.size, -0.5), max: times(t.size, 0.5) };
  return boxOf(shell(t)) ?? { min: [0, 0, 0], max: [0, 0, 0] };
}
/** The box a thing fills in the drawing, straight along the ground. */
export function room(t: Thing, outer: Place = HERE): Box | null {
  const p = inside(outer, placeOf(t));
  if (t.kind === 'group') return joinBoxes(t.things.map((c) => room(c, p)));
  if (t.kind === 'ball') { // exact, however it is turned
    const r = times(t.size, 0.5), [a, b, c] = ([[r[0], 0, 0], [0, r[1], 0], [0, 0, r[2]]] as Vec3[]).map((v) => spin(p.q, v)), e: Vec3 = [0, 1, 2].map((i) => Math.hypot(a[i], b[i], c[i])) as Vec3;
    return { min: sub(p.at, e), max: add(p.at, e) };
  }
  return boxOf(shell(t).map((v) => put(p, v)));
}
export const roomOf = (s: Scene, ids: string[]): Box | null => joinBoxes(topmost(s, ids).map((f) => room(f.thing, f.outer)));
/** Everything that can be seen, as points: for standing at the right distance. */
export const seenPoints = (s: Scene, only?: string[]): Vec3[] => (only ? topmost(s, only) : s.things.map((thing) => ({ thing, outer: HERE }))).filter((f) => !f.thing.hidden).flatMap((f) => outermost(f.thing, f.outer));
function outermost(t: Thing, outer: Place): Vec3[] {
  const p = inside(outer, placeOf(t));
  if (t.kind === 'group') return t.things.filter((c) => !c.hidden).flatMap((c) => outermost(c, p));
  if (t.kind === 'label') return [put(outer, t.at), ...(t.tip ? [put(outer, t.tip)] : [])];
  const b = t.kind === 'ball' ? room(t, outer) : null;
  return b ? corners(b).map((c) => add(middle(b), times(sub(c, middle(b)), 0.62))).concat(shell(t).map((v) => put(p, v))) : shell(t).map((v) => put(p, v));
}

// ------------------------------------------------------------------ changing ---

/** Change some things, wherever they are. Gives the very same drawing when nothing is different. */
export function edit(s: Scene, ids: string[] | null, f: (t: Thing) => Thing): Scene {
  const go = (list: Thing[]): Thing[] => {
    let other = false;
    const out = list.map((t) => {
      let n = ids === null || ids.includes(t.id) ? f(t) : t;
      if (n.kind === 'group') { const c = go(n.things); if (c !== n.things) n = { ...n, things: c }; }
      if (n !== t) other = true;
      return n;
    });
    return other ? out : list;
  };
  const things = go(s.things);
  return things === s.things ? s : { ...s, things };
}

const tidyTurn = (t: Vec3 | undefined): Vec3 | undefined => (t && t.some((v) => v !== 0) ? t : undefined);
export function withTurn<T extends Thing>(t: T, turn: Vec3 | undefined): T {
  const { turn: _, ...rest } = t, now = tidyTurn(turn);
  return (now ? { ...rest, turn: now } : rest) as T;
}
/** The same thing after the space around it was moved and turned. */
export function carried<T extends Thing>(t: T, m: Place): T {
  if (t.kind === 'label') return { ...t, at: round3(put(m, t.at)), ...(t.tip ? { tip: round3(put(m, t.tip)) } : {}) };
  const p = inside(m, placeOf(t));
  return withTurn({ ...t, at: round3(p.at) }, m.q[3] === 1 ? t.turn : turnOf(p.q));
}

/** Labels go along with what they belong to. */
export function withLabels(s: Scene, ids: string[]): string[] {
  const mine = new Set(ids);
  for (const { thing, path } of walk(s.things)) if (path.some((p) => ids.includes(p))) mine.add(thing.id);
  return [...ids, ...[...walk(s.things)].filter(({ thing, path }) => thing.kind === 'label' && thing.on && mine.has(thing.on) && !mine.has(thing.id) && !path.some((p) => mine.has(p))).map((f) => f.thing.id)];
}
/** Move and turn things, as one. `m` is in the measures of the drawing, also for things inside a group. */
export function carry(s: Scene, ids: string[], m: Place): Scene {
  const all = topmost(s, withLabels(s, ids)).filter((f) => !f.thing.locked), by = new Map(all.map((f) => [f.thing.id, f.outer]));
  return edit(s, [...by.keys()], (t) => { const o = by.get(t.id)!; return carried(t, o === HERE ? m : inside(undoPlace(o), inside(m, o))); });
}
export const move = (s: Scene, ids: string[], by: Vec3): Scene => (by.some((v) => v !== 0) ? carry(s, ids, { at: by, q: [0, 0, 0, 1] }) : s);
export function turn(s: Scene, ids: string[], q: Quat, about?: Vec3): Scene {
  const b = roomOf(s, ids);
  return b ? carry(s, ids, aroundPoint(about ?? middle(b), q)) : s;
}

const cap = (v: number) => clamp(v, SMALLEST, BIGGEST);
const mean = (f: Vec3) => Math.cbrt(f[0] * f[1] * f[2]);
/** Bigger or smaller along its own directions, from where its own measures start. */
export function grown<T extends Thing>(t: T, f: Vec3): T;
export function grown(t: Thing, f: Vec3): Thing {
  const all = Math.abs(f[0] - f[1]) < 1e-9 && Math.abs(f[1] - f[2]) < 1e-9;
  if (isShape(t) || t.kind === 'model') {
    const size = t.size.map((v, i) => round(cap(v * f[i]))) as Vec3;
    return { ...t, size, ...('edge' in t && t.edge ? { edge: round(t.edge * mean(f)) } : {}), ...('wire' in t && t.wire ? { wire: round(Math.max(SMALLEST, t.wire * (all ? f[0] : Math.min(1, ...f)))) } : {}) };
  }
  switch (t.kind) {
    case 'line': return { ...t, points: t.points.map((p) => [round(p[0] * f[0]), round(p[1] * f[1]), round(p[2] * f[2]), ...p.slice(3)] as Line['points'][number]), width: all ? round(cap(t.width * f[0])) : t.width };
    case 'sketch': return { ...t, outline: t.outline.map(([x, y]) => [round(x * f[0]), round(y * f[1])]), pull: round(clamp(t.pull * f[2], -BIGGEST, BIGGEST)) };
    case 'spun': return { ...t, profile: t.profile.map(([r, y]) => [round(r * f[0]), round(y * f[1])]) };
    case 'label': return { ...t, size: round(cap(t.size * Math.max(...f))) };
    case 'group': return { ...t, things: t.things.map((c) => { const g = grown(c, [f[0], f[0], f[0]]); return { ...g, at: round3(times(c.at, f[0])), ...(g.kind === 'label' && g.tip ? { tip: round3(times(g.tip, f[0])) } : {}) }; }) };
    default: return t;
  }
}
/** What a thing can be stretched along by itself: a ball turned on a wheel has only one width, a group only one size. */
export const stretches = (t: Thing): 'free' | 'round' | 'all' | 'no' => (t.kind === 'group' || t.kind === 'label' ? 'all' : t.kind === 'spun' ? 'round' : t.kind === 'lamp' || t.kind === 'odd' ? 'no' : 'free');
/**
 * Bigger or smaller by these factors, while one point of it stays where it is. `hold` says which: from -1 to 1 along
 * each of its own directions, so [0, -1, 0] is the middle of its underside.
 */
export function resize(s: Scene, id: string, f: Vec3, hold: Vec3 = [0, 0, 0]): Scene {
  const found = find(s, id);
  if (!found || found.thing.locked) return s;
  const how = stretches(found.thing);
  if (how === 'no') return s;
  if (how === 'all') f = [f[0], f[0], f[0]];
  if (how === 'round') f = [f[0], f[1], f[0]];
  return edit(s, [id], (t) => {
    const b = own(t), n = grown(t, f), c = own(n);
    const at = (x: Box): Vec3 => add(middle(x), mul(times(sizeOf(x), 0.5), hold));
    return { ...n, at: round3(add(t.at, spin(quatOf(t.turn), sub(at(b), at(c))))) };
  });
}
/** Several things at once, all by the same factor, while one point stays where it is. */
export function resizeAll(s: Scene, ids: string[], f: number, hold: Vec3): Scene {
  const list = topmost(s, withLabels(s, ids)).filter((x) => !x.thing.locked);
  return list.reduce((n, { thing, outer }) => {
    const h = put(undoPlace(outer), hold), far = (p: Vec3): Vec3 => round3(add(h, times(sub(p, h), f)));
    return edit(n, [thing.id], (t) => { const g = stretches(t) === 'no' ? t : grown(t, [f, f, f]); return { ...g, at: far(t.at), ...(g.kind === 'label' && g.tip ? { tip: far(g.tip) } : {}) }; });
  }, s);
}
/** Set one side to a length in centimetres. It grows from its underside when it is the height, else from the middle. */
export function setSize(s: Scene, id: string, axis: 0 | 1 | 2, to: number): Scene {
  const t = find(s, id)?.thing;
  if (!t) return s;
  const now = sizeOf(own(t))[axis], f: Vec3 = [1, 1, 1];
  if (!(now > 0) || !(to > 0)) return s;
  f[axis] = cap(to) / now;
  const how = stretches(t);
  if (how === 'all' || (how === 'round' && axis !== 1)) f[0] = f[2] = f[axis];
  if (how === 'all') f[1] = f[axis];
  return resize(s, id, f, t.kind === 'sketch' ? [0, 0, -1] : axis === 1 ? [0, -1, 0] : [0, 0, 0]);
}

const free = (s: Scene) => { let n = 0; for (const { thing } of walk(s.things)) { const k = /^t(\d+)$/.exec(thing.id); if (k) n = Math.max(n, Number(k[1])); } return n; };
/** New numbers for copies, and labels that still belong to the right copy. */
function numbered(s: Scene, things: Thing[]): Thing[] {
  let n = free(s);
  const now = new Map<string, string>(), number = (t: Thing): Thing => { const id = `t${++n}`; now.set(t.id, id); return { ...t, id, ...(t.kind === 'group' ? { things: t.things.map(number) } : {}) } as Thing; };
  const join = (t: Thing): Thing => {
    if (t.kind === 'group') return { ...t, things: t.things.map(join) };
    if (t.kind !== 'label' || !t.on) return t;
    const { on, ...rest } = t;
    return now.has(on) ? { ...rest, on: now.get(on)! } : [...walk(s.things)].some((f) => f.thing.id === on) ? t : rest;
  };
  return things.map(number).map(join);
}
/** "Box", then "Box 2", "Box 3". */
export function nameFor(s: Scene, base: string): string {
  const taken = new Set([...walk(s.things)].map((f) => f.thing.name));
  for (let i = 1; ; i++) { const n = i === 1 ? base : `${base} ${i}`; if (!taken.has(n)) return n; }
}
type Without<T> = T extends Thing ? Omit<T, 'id' | 'name'> & { id?: string; name?: string } : never;
export type NewThing = Without<Exclude<Thing, Odd>>;
/** Put things in. Gives the new drawing and the ids they got. */
export function insert(s: Scene, things: NewThing[]): { scene: Scene; ids: string[] } {
  let scene = s;
  const fresh = numbered(s, things.map((t, i) => ({ name: '', ...t, id: t.id ?? `new${i}`, at: round3(t.at) }) as Thing));
  for (const t of fresh) scene = { ...scene, things: [...scene.things, t.name && !named(scene, t.name) ? t : { ...t, name: nameFor(scene, t.name ? t.name.replace(/ \d+$/, '') : NAMES[(t as Exclude<Thing, Odd>).kind]) }] };
  return { scene, ids: fresh.map((t) => t.id) };
}
const named = (s: Scene, name: string) => s.things.some((t) => t.name === name);

export function remove(s: Scene, ids: string[]): Scene {
  const gone = new Set(ids.filter((id) => find(s, id) && !find(s, id)!.thing.locked));
  if (!gone.size) return s;
  for (const { thing, path } of walk(s.things)) if (path.some((p) => gone.has(p))) gone.add(thing.id);
  const go = (list: Thing[]): Thing[] => list.filter((t) => !gone.has(t.id)).flatMap((t): Thing[] => {
    if (t.kind === 'group') { const things = go(t.things); return things.length ? [things.length === t.things.length && things.every((x, i) => x === t.things[i]) ? t : { ...t, things }] : []; }
    if (t.kind === 'label' && t.on && gone.has(t.on)) { const { on: _, ...rest } = t; return [rest]; }
    return [t];
  });
  return { ...s, things: go(s.things) };
}

/** The things themselves with their places in the drawing, for a copy that is put in somewhere else. */
export const taken = (s: Scene, ids: string[]): Thing[] => topmost(s, withLabels(s, ids)).map((f) => carried(f.thing, f.outer));
/** Copies, moved by `by`. */
export function duplicate(s: Scene, ids: string[], by: Vec3): { scene: Scene; ids: string[] } {
  const copies = taken(s, ids).map((t) => { const { locked: _, ...rest } = carried(t, { at: by, q: [0, 0, 0, 1] }); return rest as NewThing; });
  const r = insert(s, copies);
  return { scene: r.scene, ids: r.ids.slice(0, topmost(s, ids).length) };
}

/** Make several things one. Their places in the drawing stay the same. */
export function group(s: Scene, ids: string[]): { scene: Scene; id: string } | null {
  // Something that is inside a group comes with the whole group: a thing is in one place only.
  const tops = [...new Set(ids.flatMap((id) => { const f = find(s, id); return f ? [f.path[0] ?? id] : []; }))], mine = s.things.filter((t) => tops.includes(t.id));
  if (mine.length < 2) return null;
  const b = roomOf(s, tops), at = b ? round3(middle(b)) : mine[0].at, id = `t${free(s) + 1}`;
  const things = mine.map((t) => carried(t, { at: times(at, -1), q: [0, 0, 0, 1] })), last = s.things.indexOf(mine.at(-1)!);
  const g: Group = { kind: 'group', id, name: nameFor(s, NAMES.group), at, things };
  return { scene: { ...s, things: s.things.flatMap((t, i) => (i === last ? [g] : tops.includes(t.id) ? [] : [t])) }, id };
}
export function ungroup(s: Scene, ids: string[]): { scene: Scene; ids: string[] } {
  const out: string[] = [];
  const go = (list: Thing[]): Thing[] => list.flatMap((t): Thing[] => {
    if (t.kind !== 'group') return [t];
    if (!ids.includes(t.id) || t.locked) { const things = go(t.things); return [things.every((x, i) => x === t.things[i]) && things.length === t.things.length ? t : { ...t, things }]; }
    const c = t.things.map((x) => carried(x, placeOf(t)));
    out.push(...c.map((x) => x.id));
    return c;
  });
  const things = go(s.things);
  return out.length ? { scene: { ...s, things }, ids: out } : { scene: s, ids };
}

/** Down until it lies on the ground, or on what is under it. */
export function drop(s: Scene, ids: string[]): Scene {
  return topmost(s, ids).reduce((n, { thing }) => {
    const f = find(n, thing.id)!, b = room(f.thing, f.outer);
    if (!b) return n;
    const over = 0.02, under = n.things.filter((t) => t.id !== thing.id && !f.path.includes(t.id) && !ids.includes(t.id) && t.kind !== 'label' && !t.hidden).map((t) => room(t)).filter((o): o is Box => !!o && o.max[0] > b.min[0] + over && o.min[0] < b.max[0] - over && o.max[2] > b.min[2] + over && o.min[2] < b.max[2] - over);
    const floor = Math.max(0, ...under.map((o) => o.max[1]).filter((y) => y <= b.min[1] + over));
    const by = round(floor - b.min[1]);
    return by ? move(n, [thing.id], [0, by, 0]) : n;
  }, s);
}

const deep = (s: Scene, ids: string[], f: (t: Exclude<Thing, Group | Odd>) => Thing): Scene => { const all = new Set(ids); for (const { thing, path } of walk(s.things)) if (path.some((p) => all.has(p))) all.add(thing.id); return edit(s, [...all], (t) => (t.kind === 'group' || t.kind === 'odd' ? t : f(t))); };
/** A group has no colour of its own: everything in it gets the new one. Null gives a model back the ones from its file. */
export const paint = (s: Scene, ids: string[], color: Color | null): Scene => deep(s, ids, (t) => { if (color !== null) return t.color === color ? t : { ...t, color }; if (t.kind !== 'model') return t; const { color: _, ...rest } = t; return rest; });
export const setLook = (s: Scene, ids: string[], look: Look): Scene => deep(s, ids, (t) => { if (t.kind === 'label' || t.kind === 'lamp' || (t.look ?? 'matte') === look) return t; const { look: _, ...rest } = t; return (look === 'matte' ? rest : { ...rest, look }) as Thing; });
export const setFlag = (s: Scene, ids: string[], flag: 'hidden' | 'locked', on: boolean): Scene => edit(s, ids, (t) => { if (!!t[flag] === on || t.kind === 'odd') return t; const { [flag]: _, ...rest } = t; return (on ? { ...rest, [flag]: true } : rest) as Thing; });
export const setName = (s: Scene, id: string, name: string): Scene => { const n = name.replace(/\s+/g, ' ').trim().slice(0, 80); return n ? edit(s, [id], (t) => (t.name === n ? t : { ...t, name: n })) : s; };

/** How a thing stands on a side of another one: its own up points away from that side. */
export const standing = (normal: Vec3): Vec3 | undefined => tidyTurn(turnOf(upTo(normal)));
