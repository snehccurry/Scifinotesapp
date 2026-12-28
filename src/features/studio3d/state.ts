// One open drawing: what is in it, what is selected, which tool is in the hand, and every step back. The screen, the
// handles and the keyboard all go through here.
import { batch, computed, signal } from '@preact/signals';
import type { App } from '../../core/app';
import { Steps } from '../../core/undo';
import { HOME, SIDES, axes, facing, fit, onScreen, perPixel, sameView, type Side, type View } from './camera';
import { add, around, dot, lineUp, middle, quatOf, round, sheetTurn, sizeOf, snap, spin, times, unit, type Box, type Vec2, type Vec3 } from './maths';
import {
  drop, duplicate, EMPTY, find, group, insert, move, NAMES, paint, remove, resizeAll, room, roomOf, setFlag, setLook, setName, setSize, taken, turn, ungroup, walk, withLabels,
  type Color, type Found, type Look, type NewThing, type Scene, type ShapeKind, type Thing,
} from './model';
import type { Hands } from './hands';
import type { Stage } from './stage';

export type ToolId = 'select' | 'shape' | 'draw' | 'pull' | 'spin' | 'label' | 'erase';
export interface Tool { id: ToolId; shape?: ShapeKind }
/** Where lines are drawn: on a sheet that faces the person, on one that stays, or on the things themselves. */
export type DrawOn = 'facing' | 'front' | 'side' | 'ground' | 'things';
export interface Guide { from: Vec3; to: Vec3 }
/** Words being typed at a place in the drawing. */
export interface Typing { id: string | null; at: Vec3; tip?: Vec3; on?: string; text: string }

/** What people set once and expect to find again. */
export interface Habits { step: number; width: number; lines: boolean; side: boolean; pressure: boolean }
export const HABITS: Habits = { step: 0.5, width: 0.18, lines: true, side: true, pressure: true };

export const SIZES: Record<ShapeKind, Vec3> = { box: [3, 3, 3], ball: [3, 3, 3], cylinder: [3, 3, 3], cone: [3, 4, 3], pyramid: [3, 3, 3], wedge: [4, 2, 3], ring: [4, 1, 4], arrow: [1.5, 5, 1.5], spring: [2, 4, 2] };
/** New things get the next one of these, so that a drawing is colourful without choosing. */
const TURN: Color[] = ['cyan', 'amber', 'rose', 'violet', 'lime', 'sky'];
export const isRound = (k: ShapeKind) => !['box', 'pyramid', 'wedge'].includes(k);

/** Copied things, also from one drawing to the next. */
let held: { things: Thing[]; from: string } | null = null;

export class Studio {
  stage: Stage | null = null;
  readonly steps: Steps<Scene>;
  private readonly base;
  /** The drawing while something is being dragged; it becomes a step when the hand lets go. */
  readonly live = signal<Scene | null>(null);
  readonly scene = computed<Scene>(() => this.live.value ?? this.base.value);
  readonly picked = signal<string[]>([]);
  /** The group someone went into, to change one thing of it. */
  readonly opened = signal<string | null>(null);
  readonly tool = signal<Tool>({ id: 'select' });
  readonly mode = signal<'move' | 'turn' | 'size'>('move');
  readonly view;
  readonly under = signal<string | null>(null);
  readonly guides = signal<Guide[]>([]);
  /** A short number beside the pointer. */
  readonly read = signal<{ x: number; y: number; text: string } | null>(null);
  readonly typing = signal<Typing | null>(null);
  readonly box = signal<{ x: number; y: number; w: number; h: number } | null>(null);
  /** A colour that was chosen for new things; null takes the next one by itself. */
  readonly ink = signal<Color | null>(null);
  readonly habits;
  readonly drawOn = signal<DrawOn>('facing');
  readonly lineKind = signal<'free' | 'straight'>('free');
  readonly outline = signal<'free' | 'box' | 'circle'>('free');
  readonly sheetAt = signal<Vec3>([0, 0, 0]);
  readonly axisAt = signal<Vec3>([0, 0, 0]);
  readonly busy = signal(false);
  readonly step = signal(0);
  /** Said in the hint line for a moment, after something that needs a word. */
  readonly said = signal('');
  /** The things drawn in one go belong together. */
  strokes: string | null = null;
  /** The size of the picture on the screen. */
  readonly screen = signal({ w: 1, h: 1 });
  /** Where the next line would begin, when that is the end of another one. */
  readonly magnetAt = signal<Vec3 | null>(null);
  /** The handle that is being pulled. */
  readonly held = signal('');
  ball: { x: number; y: number; id: number; moved: boolean } | null = null;
  hands: Hands | null = null;

  constructor(readonly app: App, scene: Scene, readonly o: { readOnly?: boolean; page?: string; onChange?(s: Scene): void } = {}) {
    this.steps = new Steps(scene);
    this.base = signal(scene);
    this.view = signal<View>(scene.camera ?? HOME);
    this.habits = signal<Habits>({ ...HABITS, ...(app.settings.value.more.studio3d as Partial<Habits> | undefined) });
  }

  // ------------------------------------------------------------- the drawing ---

  get now(): Scene { return this.base.value; }
  /** Make a change one step. The same `key` within a moment joins the step before. */
  commit(next: Scene, picked: string[], what: string, key = '') { batch(() => this.keepStep(next, picked, what, key)); }
  private keepStep(next: Scene, picked: string[], what: string, key: string) {
    this.live.value = null;
    this.guides.value = [];
    this.read.value = null;
    if (this.o.readOnly) return;
    const s = { ...next, camera: this.now.camera, cover: next.cover } as Scene;
    const same = next === this.now;
    this.steps.add(same ? this.now : s, picked, what, key);
    this.picked.value = picked;
    if (same) return;
    this.base.value = s;
    this.step.value++;
    this.o.onChange?.(s);
  }
  private go(step: { scene: Scene; picked: string[] } | null) {
    this.live.value = null;
    this.typing.value = null;
    if (!step) return;
    batch(() => {
      this.base.value = step.scene;
      this.picked.value = step.picked.filter((id) => find(step.scene, id));
      if (this.opened.value && !find(step.scene, this.opened.value)) this.opened.value = null;
      if (this.strokes && !find(step.scene, this.strokes)) this.strokes = null;
      this.step.value++;
      this.said.value = '';
    });
    this.o.onChange?.(step.scene);
  }
  undo() { this.go(this.steps.undo()); }
  redo() { this.go(this.steps.redo()); }

  pick(ids: string[]) {
    const l = [...new Set(ids)].filter((id) => find(this.now, id));
    if (l.join() === this.picked.value.join()) return;
    this.picked.value = l;
    this.steps.pick(l);
    this.said.value = '';
  }
  /** Which thing a click on this one means: the whole group, or the part when someone went into the group. */
  meant(id: string): string {
    const f = find(this.now, id);
    if (!f) return id;
    const i = this.opened.value ? f.path.indexOf(this.opened.value) : -1;
    return [...f.path, id][i + 1];
  }
  use(id: ToolId, shape?: ShapeKind) {
    if (this.o.readOnly && id !== 'select') return;
    this.live.value = null;
    this.guides.value = [];
    this.stage?.setGhost(null);
    this.under.value = null;
    this.typing.value = null;
    this.magnetAt.value = null;
    this.said.value = '';
    if (id !== 'draw') this.strokes = null;
    // The spin tool goes to a free place to work. Without a new thing there, back to where someone was.
    const v = this.wentFrom;
    this.wentFrom = null;
    if (v && this.stage && sameView(this.stage.goal, v.to)) this.look3d(v.from);
    this.tool.value = { id, ...(shape ? { shape } : {}) };
    if (id !== 'select') { this.pick([]); this.opened.value = null; }
    if (id === 'spin') this.standForSpin();
    if (id === 'draw') this.sheetAt.value = this.sheetStart();
  }

  /** The colour for the next new thing. */
  nextColor(): Color {
    if (this.ink.value) return this.ink.value;
    let n = 0;
    for (const { thing } of walk(this.now.things)) if (thing.kind !== 'group' && thing.kind !== 'label' && thing.kind !== 'lamp' && thing.kind !== 'odd') n++;
    return TURN[n % TURN.length];
  }
  put(things: NewThing[], what: string, on: Scene = this.now): string[] {
    const r = insert(on, things);
    this.commit(r.scene, r.ids, what);
    return r.ids;
  }

  // -------------------------------------------------------- with what is selected ---

  get free(): string[] { return this.picked.value.filter((id) => !find(this.now, id)?.thing.locked); }
  private did(f: (s: Scene, ids: string[]) => Scene, what: string, key = '') { if (this.picked.value.length) this.commit(f(this.now, this.picked.value), this.picked.value, what, key); }
  delete() {
    const ids = this.free;
    if (!ids.length) { if (this.picked.value.length) this.said.value = 'It is locked. Unlock it first.'; return; }
    this.commit(remove(this.now, ids), [], ids.length > 1 ? 'Delete things' : 'Delete');
    this.under.value = null;
  }
  duplicate() {
    const b = roomOf(this.now, this.picked.value);
    if (!b) return;
    // Beside it, to the right as the person sees it.
    const r = axes(this.view.value).right, i = Math.abs(r[0]) > Math.abs(r[2]) ? 0 : 2, by: Vec3 = [0, 0, 0], step = Math.max(this.habits.value.step, 0.1);
    by[i] = Math.sign(r[i]) * (Math.ceil((sizeOf(b)[i] + 0.25) / step) * step);
    const d = duplicate(this.now, this.picked.value, by);
    this.commit(d.scene, d.ids, 'Copy');
    const st = this.stage, c = roomOf(d.scene, d.ids);
    if (st && c) { const [x, y] = this.place2(middle(c)); if (x < 70 || y < 70 || x > st.w - 70 || y > st.h - 70) { st.show(d.scene); this.seeAll(false); } }
  }
  copy(cut = false) { if (!this.picked.value.length) return; held = { things: taken(this.now, this.picked.value), from: this.o.page ?? '' }; if (cut) this.delete(); }
  paste() {
    if (!held) return;
    const from = held.from, l = held.things.filter((t) => t.kind !== 'model' || from === (this.o.page ?? ''));
    if (!l.length) return;
    const r = insert(this.now, l.map((t) => move({ ...EMPTY, things: [t] }, [t.id], [1, 0, 1]).things[0] as NewThing));
    this.commit(r.scene, r.ids.filter((id) => find(r.scene, id)?.thing.kind !== 'label' || r.ids.length === 1), 'Paste');
  }
  group() { const g = group(this.now, this.picked.value); if (g) { this.opened.value = null; this.commit(g.scene, [g.id], 'Group'); } else this.said.value = 'Select two or more things to group them.'; }
  ungroup() { const g = ungroup(this.now, this.picked.value); if (g.scene !== this.now) { this.opened.value = null; this.commit(g.scene, g.ids, 'Ungroup'); } }
  paint(c: Color | null, key = '') { this.did((s, ids) => paint(s, ids, c), 'Colour', key); }
  look(l: Look) { this.did((s, ids) => setLook(s, ids, l), 'Look'); }
  drop() { this.did(drop, 'Put down'); }
  flag(f: 'hidden' | 'locked', on: boolean, ids = this.picked.value) { this.commit(setFlag(this.now, ids, f, on), f === 'hidden' && on ? this.picked.value.filter((id) => !ids.includes(id)) : this.picked.value, f === 'hidden' ? (on ? 'Hide' : 'Show') : on ? 'Lock' : 'Unlock'); }
  rename(id: string, name: string) { this.commit(setName(this.now, id, name), this.picked.value, 'Name'); }
  size(id: string, axis: 0 | 1 | 2, v: number) { this.commit(setSize(this.now, id, axis, v), this.picked.value, 'Size', `size${axis}${id}`); }
  nudge(by: Vec3, key = 'nudge') { if (this.free.length) this.commit(move(this.now, this.free, by), this.picked.value, 'Move', key); }
  turnBy(axis: Vec3, degrees: number) { if (this.free.length) this.commit(turn(this.now, this.free, around(axis, degrees)), this.picked.value, 'Turn', 'turn'); }
  grow(f: number) { const b = roomOf(this.now, this.free); if (b) this.commit(resizeAll(this.now, this.free, f, [middle(b)[0], b.min[1], middle(b)[2]]), this.picked.value, 'Size', 'grow'); }
  /** Put the middle of what is selected somewhere: `v` along one direction, for the number fields. Height counts from the underside. */
  placeAt(axis: 0 | 1 | 2, v: number) {
    const b = roomOf(this.now, this.picked.value);
    if (!b) return;
    const by: Vec3 = [0, 0, 0];
    by[axis] = v - (axis === 1 ? b.min[1] : middle(b)[axis]);
    this.commit(move(this.now, this.picked.value, by), this.picked.value, 'Move', `place${axis}`);
  }
  change(id: string, what: string, f: (t: Thing) => Thing, key = '') {
    const go = (l: Thing[]): Thing[] => l.map((t) => (t.id === id ? f(t) : t.kind === 'group' ? { ...t, things: go(t.things) } : t));
    this.commit({ ...this.now, things: go(this.now.things) }, this.picked.value, what, key);
  }
  set(change: Partial<Scene>, what: string, key = '') { this.commit({ ...this.now, ...change }, this.picked.value, what, key); }
  keep(h: Partial<Habits>) {
    this.habits.value = { ...this.habits.value, ...h };
    void this.app.set({ more: { ...this.app.settings.value.more, studio3d: this.habits.value } });
  }
  one(): Found | null { const p = this.picked.value; return p.length === 1 ? find(this.scene.value, p[0]) : null; }

  // -------------------------------------------------------------------- view ---

  look3d(v: View, ms?: number) { this.stage?.glide(v, ms); }
  side(side: Side | 'home') {
    const s = this.stage;
    if (!s) return;
    const [yaw, pitch] = side === 'home' ? [HOME.yaw, HOME.pitch] : SIDES[side], v = { ...s.goal, yaw, pitch };
    if (side === 'home') delete v.flat;
    this.look3d(s.points().length ? fit(v, s.points(v, false, undefined), { w: s.w, h: s.h }, this.roomToSee) : { ...HOME, yaw, pitch, ...(v.flat ? { flat: true } : {}) });
  }
  get roomToSee() { return 0.62; }
  /** Everything, or what is selected, as large as it fits. */
  seeAll(only = this.picked.value.length > 0) { const s = this.stage; if (s) this.look3d(s.points().length ? s.all(s.goal, only ? this.picked.value : undefined, only ? 0.45 : this.roomToSee) : { ...HOME, yaw: s.goal.yaw, pitch: s.goal.pitch }); }
  toggleFlat() { const s = this.stage; if (!s) return; const { flat, ...v } = s.goal; s.setView(flat ? v : { ...v, flat: true }); }

  saveView() { const v = this.stage?.goal; if (!v) return; let n = this.now.views.length + 1; while (this.now.views.some((x) => x.name === `View ${n}`)) n++; this.set({ views: [...this.now.views, { name: `View ${n}`, view: v }] }, 'Keep a view'); this.said.value = `Kept as “View ${n}”. Find it under “Look from”.`; }
  /** Where a point of the drawing is on the screen now. */
  place2(p: Vec3): Vec2 { const q = onScreen(this.view.value, this.screen.value, p); return [q.x, q.y]; }

  // ---------------------------------------------------------- sheets to draw on ---

  drawAt(on: DrawOn) {
    if (on === 'ground') this.sheetAt.value = [this.sheetAt.value[0], 0, this.sheetAt.value[2]];
    else if (this.drawOn.value === 'ground') this.sheetAt.value = this.sheetStart();
    this.drawOn.value = on;
    // Seen from the edge a sheet is no use: look at it from its front.
    const st = this.stage, n = this.sheet.value.normal;
    if (!st || on === 'facing' || on === 'things' || Math.abs(dot(axes(st.goal).back, n)) > 0.35) return;
    this.look3d({ ...st.goal, ...(on === 'ground' ? { pitch: 40 } : { yaw: on === 'front' ? 20 : 70, pitch: Math.min(st.goal.pitch, 20) }) });
  }
  /** Bring the sheet nearer (1) or further (-1), or higher and lower when it lies flat. */
  slideSheet(by: 1 | -1) { if (this.tool.value.id !== 'draw' || this.drawOn.value === 'things') return; const s = this.sheet.value; this.sheetAt.value = add(this.sheetAt.value, times(s.normal, by * (this.habits.value.step || 0.5))).map((v) => round(v)) as Vec3; }

  /** The sheet that lines are drawn on now. */
  readonly sheet = computed<{ at: Vec3; normal: Vec3 }>(() => {
    const at = this.sheetAt.value;
    switch (this.drawOn.value) {
      case 'front': return { at, normal: [0, 0, 1] };
      case 'side': return { at, normal: [1, 0, 0] };
      case 'ground': return { at, normal: [0, 1, 0] };
      default: return { at, normal: facing(this.view.value) };
    }
  });
  private sheetStart(): Vec3 { const b = this.stage ? roomOf(this.now, this.now.things.map((t) => t.id)) : null; return b ? [round(middle(b)[0]), round(middle(b)[1]), round(middle(b)[2])] : [0, 1.5, 0]; }
  /** Find room for a new turned shape, and look at it from a little above. */
  private wentFrom: { from: View; to: View } | null = null;
  private standForSpin() {
    const s = this.stage;
    if (!s) return;
    const right = axes(s.goal).right, r = unit([right[0], 0, right[2]]), to = s.goal.to, rooms = this.now.things.map((t) => room(t)).filter((b): b is Box => !!b);
    let at: Vec3 = [snap(to[0], 1), 0, snap(to[2], 1)];
    if (!rooms.length) at = [0, 0, 0];
    for (let i = 0; i < 12 && rooms.some((b) => b.min[0] < at[0] + 2.5 && b.max[0] > at[0] - 2.5 && b.min[2] < at[2] + 2.5 && b.max[2] > at[2] - 2.5); i++) at = [snap(at[0] + r[0] * 3, 1), 0, snap(at[2] + r[2] * 3, 1)];
    this.axisAt.value = at;
    const there: View = { ...s.goal, to: add(at, [0, 3, 0]), pitch: 10, far: 20 };
    this.wentFrom = { from: s.goal, to: there };
    this.look3d(there);
  }
  /** The upright sheet through the axis that something is turned round. It faces the person. */
  readonly spinSheet = computed(() => { const v = this.view.value, n = facing({ ...v, pitch: 0 }); return { at: this.axisAt.value, normal: n, right: spin(quatOf(sheetTurn(n)), [1, 0, 0]) as Vec3 }; });

  // ---------------------------------------------------------------- snapping ---

  /** Move these so that their edges lie on the grid, or in line with another thing that is near. */
  snapped(ids: string[], by: Vec3, axis: (0 | 1 | 2)[], loose: boolean): Vec3 {
    const b = roomOf(this.now, ids), step = this.habits.value.step;
    this.guides.value = [];
    if (!b || loose) return by.map((v) => round(v)) as Vec3;
    const out: Vec3 = [...by], near = perPixel(this.view.value, { w: this.stage?.w ?? 800, h: this.stage?.h ?? 600 }, middle(b)) * 7, all = new Set(withLabels(this.now, ids)), others: Box[] = [];
    if (this.habits.value.lines) for (const t of this.now.things) if (!all.has(t.id) && !t.hidden && t.kind !== 'label' && t.kind !== 'odd') { const o = room(t); if (o) others.push(o); }
    const guides: Guide[] = [];
    for (const i of axis) {
      const own = { min: b.min[i] + by[i], max: b.max[i] + by[i] }, meet = lineUp(own, [...others.map((o) => ({ min: o.min[i], max: o.max[i] })), ...(i === 1 ? [{ min: 0, max: 0 }] : [])], near);
      if (meet) {
        out[i] = round(by[i] + meet.by);
        const o = others.find((q) => [q.min[i], q.max[i], (q.min[i] + q.max[i]) / 2].some((v) => Math.abs(v - meet.at) < 1e-6));
        if (o) guides.push(this.guide(i, meet.at, o, { min: add(b.min, by), max: add(b.max, by) }));
      } else if (step) out[i] = round(snap(own.min, step) - b.min[i]);
      else out[i] = round(by[i]);
    }
    this.guides.value = guides;
    return out;
  }
  private guide(i: 0 | 1 | 2, at: number, a: Box, b: Box): Guide {
    const j = i === 1 ? (Math.abs(axes(this.view.value).right[0]) > 0.7 ? 0 : 2) : i === 0 ? 2 : 0, k = 3 - i - j, from: Vec3 = [0, 0, 0], to: Vec3 = [0, 0, 0], y = Math.min(a.min[k], b.min[k]);
    from[i] = to[i] = at;
    from[k] = to[k] = y;
    from[j] = Math.min(a.min[j], b.min[j]) - 0.5;
    to[j] = Math.max(a.max[j], b.max[j]) + 0.5;
    return { from, to };
  }

  // -------------------------------------------------------------------- lines ---

  /** A closed line that lies flat, as an outline on its sheet. Null when it is not flat, or has no inside. */
  static flat(points: Vec3[]): { at: Vec3; normal: Vec3; outline: Vec2[] } | null {
    const at = times(points.reduce((a, b) => add(a, b), [0, 0, 0] as Vec3), 1 / points.length);
    let n: Vec3 = [0, 0, 0];
    points.forEach((p, i) => { const q = points[(i + 1) % points.length], [a, b] = [p, q].map((v) => [v[0] - at[0], v[1] - at[1], v[2] - at[2]]); n = add(n, [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]); });
    if (Math.hypot(...n) < 1e-6) return null;
    n = unit(n);
    if (n[1] < -0.1 || (Math.abs(n[1]) <= 0.1 && n[2] + n[0] < 0)) n = times(n, -1);
    // Nearly straight is meant to be straight.
    for (const a of [[0, 1, 0], [1, 0, 0], [0, 0, 1]] as Vec3[]) if (Math.abs(dot(a, n)) > 0.997) n = times(a, Math.sign(dot(a, n)));
    const q = quatOf(sheetTurn(n)), [x, y] = [spin(q, [1, 0, 0]), spin(q, [0, 1, 0])], d = points.map((p): Vec3 => [p[0] - at[0], p[1] - at[1], p[2] - at[2]]), wide = Math.max(...d.map((v) => Math.hypot(...v)));
    if (d.some((v) => Math.abs(dot(v, n)) > wide * 0.08)) return null;
    return { at, normal: n, outline: d.map((v): Vec2 => [dot(v, x), dot(v, y)]) };
  }
}

export const nameOf = (t: Thing) => t.name || (t.kind === 'odd' ? 'Unknown' : NAMES[t.kind]);
