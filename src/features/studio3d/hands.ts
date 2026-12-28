// What the mouse, a finger and a pen do in the drawing. Every tool answers a press with a `Drag`; the drawing only
// changes for good when the hand lets go, as one step.
import { axes, lookAt, onScreen, orbit, pan, perPixel, rayAt, zoom, type View } from './camera';
import { add, alongLine, around, boxOf, clamp, closeOutline, dot, ellipse, len, meant, middle, onSheet, put, quatOf, round, round3, sheetTurn, simplify, sizeOf, snap, spin, sub, times, unit, type Vec2, type Vec3 } from './maths';
import { duplicate, edit, find, insert, move, placeOf, remove, resize, resizeAll, room, roomOf, standing, turn, walk, type Line, type NewThing, type Scene, type ShapeKind, type Thing } from './model';
import type { Hit } from './stage';
import { isRound, SIZES, Studio } from './state';

export interface Point { x: number; y: number; alt: boolean; shift: boolean; ctrl: boolean; kind: string; force: number }
export interface Drag { move(p: Point): void; end(p: Point): void; cancel(): void }
interface Spot { at: Vec3; normal: Vec3; on: Hit | null }
const FAR = 5;

/** Take the wobble out of a line drawn by hand: each point goes to the middle of its neighbours. */
export function calm(p: Vec2[], closed: boolean, times_ = 2): Vec2[] {
  for (let k = 0; k < times_; k++) p = p.map((b, i) => { const a = p[i - 1] ?? (closed ? p.at(-1)! : b), c = p[i + 1] ?? (closed ? p[0] : b); return !closed && (i === 0 || i === p.length - 1) ? b : [(a[0] + b[0] * 2 + c[0]) / 4, (a[1] + b[1] * 2 + c[1]) / 4]; });
  return p;
}
/** The sharpest bend of a line, in degrees. */
export function bend(p: Vec2[], closed: boolean): number {
  let most = 0;
  p.forEach((b, i) => {
    const a = p[i - 1] ?? (closed ? p.at(-1) : undefined), c = p[i + 1] ?? (closed ? p[0] : undefined);
    if (!a || !c) return;
    const u = Math.atan2(b[1] - a[1], b[0] - a[0]), v = Math.atan2(c[1] - b[1], c[0] - b[0]);
    most = Math.max(most, Math.abs((((v - u) * 180) / Math.PI + 540) % 360 - 180));
  });
  return most;
}

export class Hands {
  private drag: Drag | null = null;
  private main = -1;
  private fingers = new Map<number, Point>();
  private pinch: { mid: Vec2; far: number; n: number } | null = null;
  private last: { x: number; y: number; at: number; vx: number; vy: number } | null = null;
  private idle: Point | null = null;
  private wait = 0;

  constructor(private s: Studio, private host: HTMLElement) {}

  // ------------------------------------------------------------------ events ---

  point(e: PointerEvent | MouseEvent): Point {
    const r = this.host.getBoundingClientRect(), p = e as PointerEvent;
    return { x: e.clientX - r.left, y: e.clientY - r.top, alt: e.altKey, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, kind: p.pointerType ?? 'mouse', force: p.pointerType === 'pen' && this.s.habits.value.pressure ? clamp(0.25 + p.pressure * 1.4, 0.25, 1.6) : 1 };
  }
  /** `look`: whatever is under the pointer, only look around. */
  down(e: PointerEvent, look = false) {
    const p = this.point(e), st = this.s.stage;
    if (!st) return;
    st.stop();
    if (e.pointerType === 'touch') {
      this.fingers.set(e.pointerId, p);
      if (this.fingers.size > 1) { this.stopDrag(); this.pinch = this.spread(); return; }
    }
    if (this.drag) return;
    const nav = e.button === 1 || (e.button === 2 && e.shiftKey) ? this.panning(p) : e.button === 2 ? this.turning(p) : e.button === 0 ? (look ? this.turning(p) : this.press(p)) : null;
    this.begin(nav, e);
  }
  /** Also used by the handles, which know themselves what a drag on them does. */
  begin(d: Drag | null, e: PointerEvent) {
    if (!d || this.drag) return;
    this.drag = d;
    this.main = e.pointerId;
    this.s.held.value = (e.currentTarget as Element | null)?.getAttribute?.('data-handle') ?? '';
    this.s.busy.value = true;
    this.s.stage?.setGhost(null);
    try { this.host.setPointerCapture(e.pointerId); } catch { /* it was let go already */ }
  }
  moved(e: PointerEvent) {
    const p = this.point(e);
    if (this.fingers.has(e.pointerId)) this.fingers.set(e.pointerId, p);
    if (this.pinch) return this.twoFingers();
    if (this.drag && e.pointerId === this.main) {
      // Pens send more points than there are pictures: all of them count.
      for (const c of e.getCoalescedEvents?.() ?? []) if (c.pointerId === this.main && this.s.tool.value.id !== 'select') this.drag.move(this.point(c));
      this.drag.move(p);
      return;
    }
    if (e.pointerType !== 'touch') { this.idle = p; if (!this.wait) this.wait = requestAnimationFrame(() => { this.wait = 0; if (this.idle && !this.drag) this.hover(this.idle); }); }
  }
  up(e: PointerEvent) {
    this.fingers.delete(e.pointerId);
    if (this.pinch) { this.pinch = this.fingers.size > 1 ? this.spread() : null; return; }
    if (!this.drag || e.pointerId !== this.main) return;
    const d = this.drag;
    this.drag = null;
    this.s.busy.value = false;
    d.end(this.point(e));
    // What was too small to keep leaves nothing on the screen.
    if (!this.drag) this.tidy();
  }
  gone(e: PointerEvent) { this.fingers.delete(e.pointerId); if (this.fingers.size < 2) this.pinch = null; if (e.pointerId === this.main) this.stopDrag(); }
  /** Give up what is being dragged. True when there was something. */
  stopDrag(): boolean {
    if (!this.drag) return false;
    this.drag.cancel();
    this.drag = null;
    this.tidy();
    this.s.busy.value = false;
    return true;
  }
  private tidy() {
    const s = this.s;
    s.live.value = null;
    if (s.guides.value.length) s.guides.value = [];
    s.read.value = null;
    s.box.value = null;
  }
  leave() { this.idle = null; this.s.magnetAt.value = null; this.s.under.value = null; this.s.stage?.setGhost(null); }
  close() { cancelAnimationFrame(this.wait); this.stopDrag(); }

  wheel(e: WheelEvent) {
    e.preventDefault();
    const st = this.s.stage, p = this.point(e);
    if (!st) return;
    if (e.shiftKey && !e.ctrlKey) return st.setView(pan(st.goal, { w: st.w, h: st.h }, -(e.deltaX || e.deltaY) * 0.6, 0));
    const by = Math.exp(clamp(e.deltaY * (e.deltaMode ? 24 : 1) * (e.ctrlKey ? 0.009 : 0.0014), -0.6, 0.6)), at = this.depthAt(p);
    const v = zoom(st.goal, by, at);
    if (Math.abs(e.deltaY) >= 60 && !e.ctrlKey) st.glide(v, 140); else st.setView(v);
  }
  private spread() { const l = [...this.fingers.values()], mid: Vec2 = [l.reduce((n, p) => n + p.x, 0) / l.length, l.reduce((n, p) => n + p.y, 0) / l.length]; return { mid, far: Math.max(20, Math.hypot(l[0].x - l[1].x, l[0].y - l[1].y)), n: l.length }; }
  /** Two fingers turn and come nearer, three move the picture. */
  private twoFingers() {
    const st = this.s.stage!, was = this.pinch!, now = this.spread(), dx = now.mid[0] - was.mid[0], dy = now.mid[1] - was.mid[1];
    let v = now.n > 2 ? pan(st.view, { w: st.w, h: st.h }, dx, dy) : orbit(st.view, dx, dy);
    if (now.n === was.n) v = zoom(v, was.far / now.far, this.depthAt({ x: now.mid[0], y: now.mid[1] } as Point, v));
    this.pinch = now;
    st.setView(v);
  }

  // ------------------------------------------------------------------- where ---

  private get screen() { const st = this.s.stage!; return { w: st.w, h: st.h }; }
  private ray(p: Point, v: View = this.s.stage!.view) { return rayAt(v, this.screen, p.x, p.y); }
  /** A point under the pointer at a sensible distance: on a thing, on the ground, or as far as the middle of the things.
   *  Never further than that, or coming nearer beside a thing would fly past it. */
  private depthAt(p: Point, v: View = this.s.stage!.goal): Vec3 {
    const st = this.s.stage!, hit = v === st.view ? st.pick(p.x, p.y, 0) : null, a = axes(v);
    if (hit) return hit.at;
    const r = this.ray(p, v), g = v.pitch > 4 ? onSheet(r, [0, 0, 0], [0, 1, 0]) : null, m = onSheet(r, this.near(v), a.back) ?? v.to;
    return g && dot(sub(g, m), a.back) > 0 ? g : m;
  }
  private straight(n: Vec3): Vec3 { for (const a of [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec3[]) if (Math.abs(dot(a, n)) > 0.99) return times(a, Math.sign(dot(a, n))); return unit(n); }
  /** Where something new would stand: on the side of a thing, or on the ground. */
  private spot(p: Point): Spot {
    const st = this.s.stage!, hit = st.pick(p.x, p.y, 0, (id) => find(this.s.now, id)?.thing.kind === 'label');
    if (hit) return { at: hit.at, normal: this.straight(hit.normal), on: hit };
    const v = st.view, r = this.ray(p), g = Math.abs(v.pitch) > 5 ? onSheet(r, [0, 0, 0], [0, 1, 0]) : null;
    if (g && len(sub(g, v.to)) < v.far * 4) return { at: g, normal: [0, 1, 0], on: null };
    const u = onSheet(r, v.to, axes({ ...v, pitch: 0 }).back) ?? v.to;
    return { at: [u[0], Math.max(0, u[1]), u[2]], normal: [0, 1, 0], on: null };
  }
  /** On the grid of the ground or of an upright side, unless Alt is held. */
  private gridded(at: Vec3, normal: Vec3, half: [number, number, number], loose: boolean): Vec3 {
    const step = this.s.habits.value.step;
    if (loose || !step) return round3(at);
    return at.map((v, i) => (Math.abs(normal[i]) > 0.001 ? round(v) : round(snap(v - half[i], step) + half[i]))) as Vec3;
  }

  // ----------------------------------------------------------------- hovering ---

  private hover(p: Point) {
    const s = this.s, st = s.stage;
    if (!st || s.typing.value || s.o.readOnly) return;
    const t = s.tool.value;
    if (t.id === 'shape' && t.shape) { st.setGhost({ id: 'ghost', name: '', ...this.standShape(t.shape, this.spot(p), p) } as Thing); return; }
    if (t.id === 'draw') s.magnetAt.value = this.magnet(p);
    const hit = st.pick(p.x, p.y, t.id === 'draw' || t.id === 'spin' ? 0 : 5);
    s.under.value = !hit || t.id === 'draw' || t.id === 'spin' || t.id === 'pull' ? null : t.id === 'erase' ? this.erased(hit) : t.id === 'label' ? hit.top : s.meant(hit.id);
  }
  cursor(): string {
    const s = this.s, t = s.tool.value.id;
    if (s.busy.value) return t === 'select' ? 'grabbing' : 'crosshair';
    return t === 'select' ? (s.under.value ? 'move' : 'grab') : t === 'erase' ? 'cell' : t === 'label' ? 'text' : 'crosshair';
  }

  // ----------------------------------------------------------- looking around ---

  private turning(p: Point): Drag {
    const st = this.s.stage!, b = this.s.picked.value.length ? roomOf(this.s.now, this.s.picked.value) : null;
    // Go round what is selected, or what is under the hand. Nothing jumps.
    const hit = b ? null : st.pick(p.x, p.y, 0);
    st.setView(lookAt(st.view, b ? middle(b) : hit ? hit.at : this.near()));
    this.last = { x: p.x, y: p.y, at: performance.now(), vx: 0, vy: 0 };
    return {
      move: (q) => {
        const l = this.last!, now = performance.now(), dt = Math.max(now - l.at, 1), dx = q.x - l.x, dy = q.y - l.y;
        if (!dx && !dy) return;
        st.setView(orbit(st.view, dx, dy));
        this.last = { x: q.x, y: q.y, at: now, vx: l.vx * 0.5 + (dx / dt) * 0.5, vy: l.vy * 0.5 + (dy / dt) * 0.5 };
      },
      end: () => { const l = this.last!; if (performance.now() - l.at < 60) st.letGo(l.vx, l.vy); },
      cancel() {},
    };
  }
  private near(v: View = this.s.stage!.view): Vec3 { const b = roomOf(this.s.now, this.s.now.things.map((t) => t.id)); return b && len(sizeOf(b)) < v.far * 1.5 ? middle(b) : v.to; }
  private panning(p: Point): Drag {
    const st = this.s.stage!, hit = this.depthAt(p, st.view);
    st.setView(lookAt(st.view, hit));
    let l = p;
    return { move: (q) => { st.setView(pan(st.view, this.screen, q.x - l.x, q.y - l.y)); l = q; }, end() {}, cancel() {} };
  }

  // ------------------------------------------------------------------- tools ---

  private press(p: Point): Drag | null {
    const s = this.s;
    if (s.typing.value) return null; // the words are kept when their field loses the focus
    s.said.value = '';
    switch (s.tool.value.id) {
      case 'shape': return this.shaping(p, s.tool.value.shape ?? 'box');
      case 'draw': return this.drawing(p);
      case 'pull': return this.outlining(p);
      case 'spin': return this.spinning(p);
      case 'label': return this.labelling(p);
      case 'erase': return this.erasing(p);
      default: return this.selecting(p);
    }
  }

  private selecting(p: Point): Drag {
    const s = this.s, st = s.stage!, hit = st.pick(p.x, p.y, p.kind === 'touch' ? 14 : 5), id = hit ? s.meant(hit.id) : null, thing = id ? find(s.now, id)!.thing : null, was = s.picked.value;
    let going: Drag | null = null, clicked = true;
    const start = (q: Point): Drag => {
      if (!id || thing!.locked || s.o.readOnly) return p.shift && !id ? this.boxing(p) : this.turning(p);
      if (!was.includes(id)) s.pick(p.shift || p.ctrl ? [...was, id] : [id]);
      return this.moving(hit!.at, q.ctrl);
    };
    return {
      move: (q) => {
        if (!going && Math.hypot(q.x - p.x, q.y - p.y) < (p.kind === 'touch' ? 8 : 4)) return;
        clicked = false;
        (going ??= start(q)).move(q);
      },
      end: (q) => {
        if (going) return going.end(q);
        if (!clicked) return;
        if (!id) { if (!p.shift && !p.ctrl) { s.pick([]); s.opened.value = null; } return; }
        s.pick(p.shift || p.ctrl ? (was.includes(id) ? was.filter((x) => x !== id) : [...was, id]) : [id]);
      },
      cancel: () => going?.cancel(),
    };
  }
  /** A second click goes into a group, or changes the words of a label. */
  twice(p: Point) {
    const s = this.s, hit = s.tool.value.id === 'select' ? s.stage?.pick(p.x, p.y, 5) : null;
    if (!hit || s.o.readOnly) return;
    const id = s.meant(hit.id), t = find(s.now, id)?.thing;
    if (t?.kind === 'group') { s.opened.value = id; s.pick([s.meant(hit.id)]); } else if (t?.kind === 'label') this.retype(id);
  }
  retype(id: string) { const f = find(this.s.now, id); if (f?.thing.kind === 'label') { this.s.pick([id]); this.s.typing.value = { id, at: put(f.outer, f.thing.at), text: f.thing.text }; } }

  private boxing(p: Point): Drag {
    const s = this.s;
    return {
      move: (q) => { s.box.value = { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(q.x - p.x), h: Math.abs(q.y - p.y) }; },
      end: () => {
        const b = s.box.value;
        s.box.value = null;
        if (!b) return;
        s.pick([...s.picked.value, ...s.now.things.filter((t) => {
          const r = t.hidden || t.locked ? null : room(t);
          if (!r) return false;
          const c = onScreen(s.stage!.view, this.screen, middle(r));
          return c.depth > 0 && c.x > b.x && c.x < b.x + b.w && c.y > b.y && c.y < b.y + b.h;
        }).map((t) => t.id)]);
      },
      cancel: () => { s.box.value = null; },
    };
  }

  /** Move what is selected along the ground, or along the upright sheet when seen from the side. */
  moving(from: Vec3, copy = false): Drag {
    const s = this.s, v = s.stage!.view;
    let base = s.now, ids = s.free;
    if (copy) { const d = duplicate(base, ids, [0, 0, 0]); base = d.scene; ids = d.ids; }
    const low = Math.abs(v.pitch) < 9, a = axes(v), i = Math.abs(a.right[0]) > Math.abs(a.right[2]) ? 0 : 2, normal: Vec3 = low ? (i === 0 ? [0, 0, 1] : [1, 0, 0]) : [0, 1, 0], free: (0 | 1 | 2)[] = low ? [i, 1] : [0, 2];
    return {
      move: (q) => {
        const at = onSheet(this.ray(q), from, normal);
        if (!at || len(sub(at, v.to)) > v.far * 6) return;
        let by = sub(at, from);
        if (q.shift) { const [x, y] = free; if (Math.abs(by[x]) > Math.abs(by[y])) by[y] = 0; else by[x] = 0; }
        by = s.snapped(copy ? s.free : ids, by, free, q.alt);
        s.live.value = move(base, ids, by);
        s.read.value = { x: q.x, y: q.y, text: cm(len(by)) };
      },
      end: () => { if (s.live.value) s.commit(s.live.value, ids, copy ? 'Copy' : 'Move'); },
      cancel() {},
    };
  }
  /** Move along one direction: the arrows. */
  sliding(axis: 0 | 1 | 2, from: Vec3, p: Point): Drag {
    const s = this.s, dir: Vec3 = [0, 0, 0], ids = s.free;
    dir[axis] = 1;
    const t0 = alongLine(this.ray(p), from, dir) ?? 0;
    return {
      move: (q) => {
        const t = alongLine(this.ray(q), from, dir);
        if (t === null) return;
        const by = s.snapped(ids, times(dir, t - t0), [axis], q.alt);
        s.live.value = move(s.now, ids, by);
        s.read.value = { x: q.x, y: q.y, text: cm(Math.abs(by[axis])) };
      },
      end: () => { if (s.live.value) s.commit(s.live.value, s.picked.value, 'Move'); },
      cancel() {},
    };
  }
  /** Turn around one direction. It holds on every 15 degrees; with Alt it does not. */
  rotating(axis: Vec3, about: Vec3, p: Point): Drag {
    const s = this.s, v = s.stage!.view, q0 = quatOf(sheetTurn(axis)), x = spin(q0, [1, 0, 0]), y = spin(q0, [0, 1, 0]), across = Math.abs(dot(axes(v).back, axis)) > 0.16, mid = onScreen(v, this.screen, about);
    const angle = (q: Point) => { const at = across ? onSheet(this.ray(q), about, axis) : null; if (!at) return null; const d = sub(at, about); return (Math.atan2(dot(d, y), dot(d, x)) * 180) / Math.PI; };
    // Seen from the side a ring is only a line: then the way along that line counts.
    const tip = onScreen(v, this.screen, add(about, times(unit([axis[1] ? 1 : 0, 0, axis[1] ? 0 : 1]), 1))), along: Vec2 = [tip.x - mid.x, tip.y - mid.y], l = Math.hypot(...along) || 1;
    const a0 = angle(p);
    let last = 0, sum = 0;
    return {
      move: (q) => {
        const a = angle(q);
        if (a !== null && a0 !== null) { const d = ((a - a0 - last + 540) % 360 + 360) % 360 - 180; sum += d; last = a - a0; } else sum = (((q.x - p.x) * along[0] + (q.y - p.y) * along[1]) / l) * 0.6;
        const deg = q.alt ? round(sum, 1) : snap(sum, 15);
        s.live.value = turn(s.now, s.free, around(axis, deg), about);
        s.read.value = { x: q.x, y: q.y, text: `${Math.round(((deg % 360) + 360) % 360 > 180 ? (((deg % 360) + 360) % 360) - 360 : ((deg % 360) + 360) % 360)}°` };
      },
      end: () => { if (s.live.value) s.commit(s.live.value, s.picked.value, 'Turn'); },
      cancel() {},
    };
  }
  /** Pull one side of a thing. The other side stays where it is. */
  stretching(id: string, axis: 0 | 1 | 2, sign: 1 | -1, p: Point): Drag {
    const s = this.s, f = find(s.now, id)!, box = this.own(id), at = put(f.outer, f.thing.at), q = placeOf(f.thing).q, dir = spin(f.outer.q, spin(q, [axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0])), t0 = alongLine(this.ray(p), at, dir) ?? 0, was = box[axis], hold: Vec3 = [0, 0, 0];
    hold[axis] = -sign;
    return {
      move: (m) => {
        const t = alongLine(this.ray(m), at, dir);
        if (t === null || !(was > 0)) return;
        const step = s.habits.value.step, want = was + (t - t0) * sign, to = Math.max(m.alt || !step ? round(want) : snap(want, step), step && !m.alt ? step : 0.05), by: Vec3 = [1, 1, 1];
        by[axis] = to / was;
        s.live.value = resize(s.now, id, m.shift ? [by[axis], by[axis], by[axis]] : by, hold);
        s.read.value = { x: m.x, y: m.y, text: cm(to) };
      },
      end: () => { if (s.live.value) s.commit(s.live.value, s.picked.value, 'Size'); },
      cancel() {},
    };
  }
  private own(id: string): Vec3 { const f = find(this.s.now, id)!, b = room({ ...f.thing, at: [0, 0, 0], turn: undefined } as Thing); return b ? sizeOf(b) : [1, 1, 1]; }
  /** Everything selected, larger or smaller, while the middle of its underside stays. */
  scaling(p: Point): Drag {
    const s = this.s, b = roomOf(s.now, s.free)!, hold: Vec3 = [middle(b)[0], b.min[1], middle(b)[2]], c = onScreen(s.stage!.view, this.screen, hold), far = Math.max(Math.hypot(p.x - c.x, p.y - c.y), 12), big = Math.max(...sizeOf(b));
    return {
      move: (q) => {
        let f = clamp(Math.hypot(q.x - c.x, q.y - c.y) / far, 0.02, 50);
        const step = s.habits.value.step;
        if (!q.alt && step) f = Math.max(step, snap(big * f, step)) / big;
        s.live.value = resizeAll(s.now, s.free, f, hold);
        s.read.value = { x: q.x, y: q.y, text: `${Math.round(f * 100)}%` };
      },
      end: () => { if (s.live.value) s.commit(s.live.value, s.picked.value, 'Size'); },
      cancel() {},
    };
  }
  /** Pull a flat sketch into a solid shape, up or down. */
  pulling(id: string, p: Point): Drag {
    const s = this.s, f = find(s.now, id)!;
    if (f.thing.kind !== 'sketch') return this.scaling(p);
    const was = f.thing.pull, at = put(f.outer, f.thing.at), n = spin(f.outer.q, spin(placeOf(f.thing).q, [0, 0, 1])), t0 = alongLine(this.ray(p), at, n) ?? 0;
    return {
      move: (q) => {
        const t = alongLine(this.ray(q), at, n);
        if (t === null) return;
        const v = round(was + t - t0), pull = q.alt || !s.habits.value.step ? v : round(snap(v, s.habits.value.step));
        s.live.value = edit(s.now, [id], (x) => (x.kind === 'sketch' ? { ...x, pull } : x));
        s.read.value = { x: q.x, y: q.y, text: pull ? cm(pull) : 'Flat' };
      },
      end: () => { if (s.live.value) s.commit(s.live.value, s.picked.value, 'Pull'); },
      cancel() {},
    };
  }

  // ------------------------------------------------------------------ shapes ---

  private standShape(kind: ShapeKind, spot: Spot, p: Point, size: Vec3 = SIZES[kind], centre?: Vec3): NewThing {
    const n = spot.normal, turn_ = standing(n), q = quatOf(turn_), h = [spin(q, [size[0] / 2, 0, 0]), spin(q, [0, 0, size[2] / 2])], half = [0, 1, 2].map((i) => Math.abs(h[0][i]) + Math.abs(h[1][i])) as Vec3;
    const at = centre ?? this.gridded(spot.at, n, half, p.alt);
    return { kind, at: round3(add(at, times(n, size[1] / 2))), size, ...(turn_ ? { turn: turn_ } : {}), color: this.s.nextColor() };
  }
  /** Click for a ready one, or drag to say how big its base is. */
  private shaping(p: Point, kind: ShapeKind): Drag {
    const s = this.s, spot = this.spot(p), base = SIZES[kind], n = spot.normal, q = quatOf(standing(n)), x = spin(q, [1, 0, 0]), z = spin(q, [0, 0, 1]), step = s.habits.value.step;
    const from = this.gridded(spot.at, n, [0, 0, 0], p.alt);
    let last: NewThing = this.standShape(kind, spot, p), dragged = false;
    const show = () => { s.live.value = insert(s.now, [last]).scene; };
    show();
    return {
      move: (m) => {
        if (!dragged && Math.hypot(m.x - p.x, m.y - p.y) < FAR) return;
        const at = onSheet(this.ray(m), from, n);
        if (!at || len(sub(at, from)) > s.stage!.view.far * 5) return;
        dragged = true;
        const g = (v: number) => (m.alt || !step ? round(v) : round(snap(v, step))), least = step || 0.2, d = sub(at, from);
        let a = g(dot(d, x)), b = g(dot(d, z));
        if (isRound(kind)) {
          const r = Math.max(least, g(Math.hypot(dot(d, x), dot(d, z)))), w = kind === 'arrow' || kind === 'spring' ? r : r * 2;
          last = this.standShape(kind, spot, m, [w, round((base[1] / base[0]) * w), w], from);
          s.read.value = { x: m.x, y: m.y, text: `${cm(w)} wide` };
        } else {
          if (m.shift) { const w = Math.max(Math.abs(a), Math.abs(b)); a = Math.sign(a || 1) * w; b = Math.sign(b || 1) * w; }
          const w = Math.max(least, Math.abs(a)), e = Math.max(least, Math.abs(b)), mid = add(from, add(times(x, (Math.sign(a || 1) * w) / 2), times(z, (Math.sign(b || 1) * e) / 2)));
          last = this.standShape(kind, spot, m, [w, Math.max(least, g(Math.min(w, e) * (base[1] / Math.min(base[0], base[2])))), e], mid);
          s.read.value = { x: m.x, y: m.y, text: `${cm(w)} × ${cm(e)}` };
        }
        show();
      },
      end: (m) => { s.put([last], `Add ${({ box: 'box', ball: 'ball', cylinder: 'cylinder', cone: 'cone', pyramid: 'pyramid', wedge: 'ramp', ring: 'ring', arrow: 'arrow', spring: 'spring' } as const)[kind]}`); if (!m.shift) this.done(); else s.pick([]); },
      cancel() {},
    };
  }
  private done() { const ids = this.s.picked.value; this.s.use('select'); this.s.pick(ids); this.s.mode.value = 'move'; }

  // ------------------------------------------------------------------- lines ---

  /** The ends of lines that are there: a new line starts exactly on them. */
  private ends(): Vec3[] {
    const l: Vec3[] = [];
    for (const { thing: t, outer } of walk(this.s.now.things)) if (t.kind === 'line' && !t.hidden) for (const p of [t.points[0], t.points.at(-1)!]) l.push(put(outer, put(placeOf(t), [p[0], p[1], p[2]])));
    return l;
  }
  private magnet(p: Point, more: Vec3[] = []): Vec3 | null {
    if (p.alt) return null;
    let best: Vec3 | null = null, near = p.kind === 'touch' ? 16 : 10;
    for (const e of [...this.ends(), ...more]) { const o = onScreen(this.s.stage!.view, this.screen, e), d = Math.hypot(o.x - p.x, o.y - p.y); if (o.depth > 0 && d < near) { near = d; best = e; } }
    return best;
  }
  private drawing(p: Point): Drag {
    const s = this.s, st = s.stage!, on = s.drawOn.value, straight = s.lineKind.value === 'straight', width = s.habits.value.width, half = width / 2, color = s.nextColor();
    const start = this.magnet(p), hit = start ? null : st.pick(p.x, p.y, 0, (id) => find(s.now, id)?.thing.kind === 'label');
    // A line begins where the hand is: on the end of another line, on the thing it touches, or on the sheet.
    let sheet = s.sheet.value;
    if (on === 'facing' || on === 'things') sheet = { normal: sheet.normal, at: start ?? (hit ? add(hit.at, times(hit.normal, half)) : sheet.at) };
    if (on === 'facing') s.sheetAt.value = round3(sheet.at);
    const step = s.habits.value.step, q = quatOf(sheetTurn(sheet.normal)), X = spin(q, [1, 0, 0]), Y = spin(q, [0, 1, 0]);
    const where = (m: Point): Vec3 | null => {
      if (on === 'things') { const h = st.pick(m.x, m.y, 0, (id) => find(s.now, id)?.thing.kind === 'label'); if (h) return add(h.at, times(h.normal, half * 0.6)); }
      const at = onSheet(this.ray(m), sheet.at, sheet.normal);
      if (!at || len(sub(at, st.view.to)) > st.view.far * 8) return null;
      if (on === 'ground') at[1] = sheet.at[1] + half;
      // Where the sheet goes under the ground, the line lies on the ground. Both meet there, so it only bends.
      if (on === 'facing' && at[1] < half && sheet.at[1] >= 0 && st.view.pitch > 2) { const g = onSheet(this.ray(m), [0, half, 0], [0, 1, 0]); if (g) return g; }
      if (straight && step && !m.alt && !m.shift) { const d = sub(at, sheet.at), base = sheet.at, g = [snap(dot(d, X) + dot(base, X), step) - dot(base, X), snap(dot(d, Y) + dot(base, Y), step) - dot(base, Y)]; return add(base, add(times(X, g[0]), times(Y, g[1]))); }
      return at;
    };
    const first = start ?? where(p);
    if (!first) return this.turning(p);
    let pts: { at: Vec3; force: number }[] = [{ at: first, force: p.force }], last = p;
    const pen = p.kind === 'pen' && s.habits.value.pressure, small = perPixel(st.view, this.screen, first);
    const thing = (final: boolean): NewThing => {
      let l = pts.map((c) => [...c.at, c.force]);
      if (straight) l = [l[0], l.at(-1)!]; else {
        // Points on the sheet are calmed like a hand would have wanted them, then only those that matter are kept.
        if (final && l.length > 4) for (let k = 0; k < 2; k++) l = l.map((b, i) => (i === 0 || i === l.length - 1 ? b : b.map((v, j) => (l[i - 1][j] + v * 2 + l[i + 1][j]) / 4)));
        l = simplify(pen ? l.map((c) => [c[0], c[1], c[2], c[3] * width]) : l, small * (final ? 0.9 : 0.5), pen ? 4 : 3);
        if (pen) l = l.map((c) => [c[0], c[1], c[2], c[3] / width]);
        if (!pen && l.length > 2) l = this.taper(l, width);
      }
      const mid = final ? round3(middle(boxOf(l.map((c): Vec3 => [c[0], c[1], c[2]]))!)) : first;
      const points = l.map((c) => { const o = [round(c[0] - mid[0]), round(c[1] - mid[1]), round(c[2] - mid[2])], w = round(c[3], 2); return (w === 1 || straight ? o : [...o, w]) as Line['points'][number]; });
      return { kind: 'line', at: mid, points, width, color, ...(straight ? { straight: true } : {}) };
    };
    const show = () => { s.live.value = insert(s.now, [thing(false)]).scene; if (straight) s.read.value = { x: last.x, y: last.y, text: cm(len(sub(pts.at(-1)!.at, pts[0].at))) }; };
    return {
      move: (m) => {
        const end = straight ? this.magnet(m) : null, at = end ?? where(m);
        if (!at) return;
        last = m;
        if (straight) pts = [pts[0], { at, force: 1 }]; else if (len(sub(at, pts.at(-1)!.at)) > small * 0.8) pts.push({ at, force: m.force });
        if (pts.length > 1) show();
      },
      end: (m) => {
        const drawn = pts.reduce((n, c, i) => n + (i ? len(sub(c.at, pts[i - 1].at)) : 0), 0);
        // Back where it began, or on the end of another line: they meet exactly.
        if (!straight && pts.length > 2) { const e = this.magnet(m, drawn > small * 60 ? [pts[0].at] : []); if (e && len(sub(e, pts.at(-1)!.at)) < small * 14) pts.push({ at: e, force: m.force }); }
        if (straight && drawn < small * 6) { s.live.value = null; s.said.value = 'Press and drag to draw a straight line.'; return; }
        this.keepLine(thing(true), drawn < small * 3);
      },
      cancel() {},
    };
  }
  /** Lines from a mouse start and end thinner, as from a brush. */
  private taper(l: number[][], width: number): number[][] {
    const far: number[] = [0];
    for (let i = 1; i < l.length; i++) far.push(far[i - 1] + Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1], l[i][2] - l[i - 1][2]));
    const all = far.at(-1)!, ends = Math.min(all * 0.18, width * 5);
    if (all < width * 3 || Math.hypot(l[0][0] - l.at(-1)![0], l[0][1] - l.at(-1)![1], l[0][2] - l.at(-1)![2]) < width) return l;
    const thin = (d: number) => 0.4 + 0.6 * Math.sin((Math.min(1, d / ends) * Math.PI) / 2);
    // A few points near the ends carry the change of width.
    const out: number[][] = [];
    l.forEach((p, i) => {
      out.push([p[0], p[1], p[2], thin(Math.min(far[i], all - far[i]))]);
      const n = l[i + 1];
      if (n) for (const d of [ends * 0.35, ends, all - ends, all - ends * 0.35]) if (d > far[i] + ends * 0.1 && d < far[i + 1] - ends * 0.1) { const t = (d - far[i]) / (far[i + 1] - far[i]); out.push([p[0] + (n[0] - p[0]) * t, p[1] + (n[1] - p[1]) * t, p[2] + (n[2] - p[2]) * t, thin(Math.min(d, all - d))]); }
    });
    return out;
  }
  private keepLine(t: NewThing, dot_: boolean) {
    const s = this.s, g = s.strokes ? find(s.now, s.strokes) : null;
    if (g?.thing.kind === 'group' && !g.path.length && !g.thing.locked && !g.thing.turn) {
      // One more line of the same sketch.
      const r = insert(s.now, [t]), n = find(r.scene, r.ids[0])!.thing, id = s.strokes!, at = g.thing.at;
      const scene: Scene = { ...r.scene, things: r.scene.things.filter((x) => x.id !== n.id).map((x) => (x.id === id && x.kind === 'group' ? { ...x, things: [...x.things, { ...n, at: round3(sub(n.at, at)) }] } : x)) };
      s.commit(scene, [], dot_ ? 'Dot' : 'Line');
      return;
    }
    const at = t.at, r = insert(s.now, [{ kind: 'group', at, name: 'Lines', things: [{ ...t, id: 'l', name: 'Line', at: [0, 0, 0] } as Thing] } as NewThing]);
    s.strokes = r.ids[0];
    s.commit(r.scene, [], dot_ ? 'Dot' : 'Line');
    s.strokes = r.ids[0];
  }

  // -------------------------------------------------------- outlines and turning ---

  /** Draw an outline on the ground or on a side. It closes by itself and comes up as a solid. */
  private outlining(p: Point): Drag {
    const s = this.s, spot = this.spot(p), kind = s.outline.value, turned = sheetTurn(spot.normal), q = quatOf(turned), X = spin(q, [1, 0, 0]), Y = spin(q, [0, 1, 0]), from = kind === 'free' ? spot.at : this.gridded(spot.at, spot.normal, [0, 0, 0], p.alt), color = s.nextColor(), small = perPixel(s.stage!.view, this.screen, from), step = s.habits.value.step;
    const flat = (m: Point): Vec2 | null => { const at = onSheet(this.ray(m), from, spot.normal); if (!at || len(sub(at, from)) > s.stage!.view.far * 5) return null; const d = sub(at, from); return [dot(d, X), dot(d, Y)]; };
    let raw: Vec2[] = [[0, 0]], done: Vec2[] | null = null;
    const g = (v: number, loose: boolean) => (loose || !step ? round(v) : round(snap(v, step)));
    const make = (o: Vec2[], pull: number, soft: boolean): NewThing => {
      const b = [Math.min(...o.map((c) => c[0])), Math.max(...o.map((c) => c[0])), Math.min(...o.map((c) => c[1])), Math.max(...o.map((c) => c[1]))], mx = (b[0] + b[1]) / 2, my = (b[2] + b[3]) / 2;
      return { kind: 'sketch', at: round3(add(from, add(times(X, mx), times(Y, my)))), ...(turned.some(Boolean) ? { turn: turned } : {}), outline: o.map(([a, c]): Vec2 => [round(a - mx), round(c - my)]), pull, color, ...(soft ? { soft: true as const } : {}) };
    };
    return {
      move: (m) => {
        const at = flat(m);
        if (!at) return;
        if (kind === 'free') { if (Math.hypot(at[0] - raw.at(-1)![0], at[1] - raw.at(-1)![1]) > small) raw.push(at); done = raw.length > 6 ? closeOutline(raw, small * 0.8) : null; } else if (kind === 'circle') {
          const r = g(Math.hypot(...at), m.alt);
          done = r > 0 ? ellipse(r, r, 72) : null;
          s.read.value = { x: m.x, y: m.y, text: `${cm(r * 2)} wide` };
        } else {
          let [a, b] = [g(at[0], m.alt), g(at[1], m.alt)];
          if (m.shift) { const w = Math.max(Math.abs(a), Math.abs(b)); a = Math.sign(a || 1) * w; b = Math.sign(b || 1) * w; }
          done = a && b ? [[Math.min(a, 0), Math.min(b, 0)], [Math.max(a, 0), Math.min(b, 0)], [Math.max(a, 0), Math.max(b, 0)], [Math.min(a, 0), Math.max(b, 0)]] : null;
          s.read.value = { x: m.x, y: m.y, text: `${cm(Math.abs(a))} × ${cm(Math.abs(b))}` };
        }
        const line: NewThing = { kind: 'line', at: round3(from), points: raw.map(([a, b]) => { const v = add(times(X, a), add(times(Y, b), times(spot.normal, 0.04))); return [round(v[0]), round(v[1]), round(v[2])]; }), width: small * 2.4, color, straight: true, look: 'glow' };
        s.live.value = insert(s.now, [...(done ? [make(done, 0, false)] : []), ...(kind === 'free' && raw.length > 1 ? [line] : [])]).scene;
      },
      end: () => {
        const size = done ? Math.max(...done.map((c) => Math.hypot(...c))) : 0;
        if (!done || size < small * 6) { s.live.value = null; s.said.value = kind === 'free' ? 'Draw round a shape, such as a leaf or a star. It closes by itself.' : kind === 'box' ? 'Drag from one corner to the opposite one.' : 'Press in the middle and drag outwards.'; return; }
        const pull = Math.max(step || 0.5, 1.5);
        if (kind !== 'free') { s.put([make(done, pull, false)], 'Pull a sketch up'); this.done(); s.said.value = 'Pull the yellow arrow to make it higher or flat.'; return; }
        // By hand: calm the line first. A shape without corners becomes a soft one.
        const steady = closeOutline(calm(raw, true, 2), small * 0.6) ?? done, rough = closeOutline(calm(raw, true, 2), size * 0.03) ?? steady, soft = rough.length > 5 && bend(rough, true) < 62, own = make(soft ? rough : steady, pull, soft);
        const is = meant(steady);
        s.put([own], 'Pull a sketch up');
        if (is) {
          const w = is.max[0] - is.min[0], h = is.max[1] - is.min[1], c: Vec2 = [(is.min[0] + is.max[0]) / 2, (is.min[1] + is.max[1]) / 2], o: Vec2[] = is.is === 'circle' ? ellipse(w / 2, h / 2, 72).map(([a, b]): Vec2 => [a + c[0], b + c[1]]) : [[is.min[0], is.min[1]], [is.max[0], is.min[1]], [is.max[0], is.max[1]], [is.min[0], is.max[1]]];
          const id = s.picked.value[0], neat = make(o, pull, false) as Extract<Thing, { kind: 'sketch' }>;
          s.change(id, is.is === 'circle' ? 'Make it a circle' : 'Make it a rectangle', (t) => { const { soft: _, ...rest } = t as Extract<Thing, { kind: 'sketch' }>; return { ...rest, outline: neat.outline, at: neat.at }; });
        }
        this.done();
        s.said.value = is ? `Made into ${is.is === 'circle' ? 'a circle' : 'a rectangle'}. Undo keeps your own line.` : 'Pull the yellow arrow to make it higher or flat.';
      },
      cancel() {},
    };
  }
  /** Draw one side of a vase; it is turned round the yellow line while the hand still moves. */
  private spinning(p: Point): Drag {
    const s = this.s, { at: foot, normal, right } = s.spinSheet.value, small = perPixel(s.stage!.view, this.screen, foot), color = s.nextColor();
    const flat = (m: Point): Vec2 | null => { const at = onSheet(this.ray(m), foot, normal); if (!at) return null; const d = sub(at, foot), r = Math.abs(dot(d, right)); return [r < small * 9 ? 0 : r, Math.max(0, d[1])]; };
    const first = flat(p), raw: Vec2[] = first ? [first] : [];
    const make = (l: Vec2[], soft: boolean): NewThing => ({ kind: 'spun', at: round3(foot), profile: l.map(([r, y]): Vec2 => [round(r), round(y)]), round: 360, color, ...(soft ? { soft: true as const } : {}) });
    const tall = () => { const y = raw.map((c) => c[1]), r = raw.map((c) => c[0]); return [Math.max(...r) - Math.min(...r) + Math.max(...r), Math.max(...y) - Math.min(...y)]; };
    return {
      move: (m) => {
        const at = flat(m);
        if (!at || Math.hypot(...at) > s.stage!.view.far * 3) return;
        if (!raw.length || Math.hypot(at[0] - raw.at(-1)![0], at[1] - raw.at(-1)![1]) > small) raw.push(at);
        if (raw.length > 3) { s.live.value = insert(s.now, [make(simplify(calm(raw, false), small * 1.2), false)]).scene; const [w, h] = tall(); s.read.value = { x: m.x, y: m.y, text: `${cm(w * 1)} × ${cm(h)}` }; }
      },
      end: () => {
        const l = simplify(calm(raw, false, 3), small * 2), [w, h] = raw.length ? tall() : [0, 0];
        if (l.length < 2 || w < small * 6 || h < small * 6) { s.live.value = null; s.said.value = 'Draw a longer line, from the bottom to the top, beside the yellow line.'; return; }
        const t = make(l, l.length > 2 && bend(l, false) < 75), r = insert(s.now, [t]), low = room(find(r.scene, r.ids[0])!.thing)?.min[1] ?? 0;
        const alone = !s.now.things.length;
        s.put([{ ...t, at: round3([t.at[0], t.at[1] - low, t.at[2]]) }], 'Turn a line round'); // it stands on the ground
        this.done();
        if (!alone) s.seeAll(false); // the tool went to a free place: show it among the other things
      },
      cancel() {},
    };
  }

  // --------------------------------------------------------- labels, rubbing out ---

  private labelling(p: Point): Drag {
    const s = this.s, st = s.stage!, hit = st.pick(p.x, p.y, 4);
    return {
      move() {},
      end: () => {
        if (hit && find(s.now, hit.id)?.thing.kind === 'label') { s.use('select'); this.retype(hit.id); return; }
        const tip = hit?.at ?? this.depthAt(p, st.view), a = axes(st.view), px = perPixel(st.view, this.screen, tip);
        let at = hit ? add(tip, add(times(a.right, px * 46), times(a.up, px * 58))) : tip;
        // Better above the whole thing than over it, as long as that can still be seen.
        const b = hit && room(find(s.now, hit.top)!.thing), over: Vec3 | null = b ? [at[0], Math.max(at[1], b.max[1] + px * 34), at[2]] : null;
        if (over && onScreen(st.view, this.screen, over).y > 40) at = over;
        s.typing.value = { id: null, at: round3(at), text: '', ...(hit ? { tip: round3(tip), on: hit.top } : {}) };
      },
      cancel() {},
    };
  }
  /** Keep the words that were typed. Nothing typed is nothing done. */
  say(text: string) {
    const s = this.s, t = s.typing.value, words = text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 500);
    if (!t) return;
    s.typing.value = null;
    if (t.id) { if (!words) { s.commit(remove(s.now, [t.id]), [], 'Remove label'); return; } if (words !== t.text) s.change(t.id, 'Words', (x) => (x.kind === 'label' ? { ...x, text: words } : x)); return; }
    s.use('select');
    if (!words) return;
    // As large on the screen as other words, wherever the camera is.
    const size = clamp(round(perPixel(s.stage!.view, this.screen, t.at) * 17, 2), 0.02, 200);
    s.put([{ kind: 'label', at: t.at, text: words, size, ...(t.tip ? { tip: t.tip } : {}), ...(t.on ? { on: t.on } : {}) }], 'Add label');
  }

  /** One line of a sketch, or a whole thing. */
  private erased(h: Hit): string { const f = find(this.s.now, h.id); return f?.thing.kind === 'line' ? h.id : h.top; }
  private erasing(p: Point): Drag {
    const s = this.s, gone = new Set<string>();
    const rub = (m: Point) => {
      const h = s.stage!.pick(m.x, m.y, m.kind === 'touch' ? 14 : 7);
      if (!h) return;
      const id = this.erased(h), t = find(s.now, id)?.thing;
      if (!t || gone.has(id)) return;
      if (t.locked) { s.said.value = `“${t.name}” is locked.`; return; }
      gone.add(id);
      s.live.value = remove(s.now, [...gone]);
    };
    rub(p);
    return { move: rub, end: () => { s.under.value = null; if (gone.size) s.commit(remove(s.now, [...gone]), [], gone.size > 1 ? 'Erase things' : 'Erase'); }, cancel() {} };
  }

  /** The place on the ground or on a thing under the pointer, for a model that is dropped there. */
  ground(x: number, y: number): Vec3 { const p = this.spot({ x, y, alt: false, shift: false, ctrl: false, kind: 'mouse', force: 1 }); return this.gridded(p.at, [0, 1, 0], [0, 0, 0], false); }

  // ---------------------------------------------------------------- keyboard ---

  /** Without a pointer: a new shape in the middle of what is seen, on the ground or on top of what is there. */
  addHere(kind: ShapeKind) {
    const s = this.s, to = s.stage!.goal.to, size = SIZES[kind], step = s.habits.value.step || 0.5, r = axes(s.stage!.goal).right;
    let at: Vec3 = [snap(to[0], step), size[1] / 2, snap(to[2], step)];
    const taken_ = (c: Vec3) => s.now.things.some((t) => { const b = room(t); return !!b && b.min[0] < c[0] + size[0] / 2 && b.max[0] > c[0] - size[0] / 2 && b.min[2] < c[2] + size[2] / 2 && b.max[2] > c[2] - size[2] / 2; });
    for (let i = 1; i < 40 && taken_(at); i++) at = round3([at[0] + snap(r[0] * size[0] * 1.2, step), at[1], at[2] + snap(r[2] * size[0] * 1.2, step)]);
    s.put([{ kind, at, size, color: s.nextColor() }], 'Add a shape');
    this.done();
  }
  /** Arrow keys mean what they look like: the right arrow goes to the right as you see it. */
  step(key: 'left' | 'right' | 'up' | 'down' | 'higher' | 'lower', small: boolean) {
    const s = this.s, a = axes(s.view.value), n = small ? 0.1 : s.habits.value.step || 0.1;
    if (key === 'higher' || key === 'lower') return s.nudge([0, key === 'higher' ? n : -n, 0]);
    const i = Math.abs(a.right[0]) >= Math.abs(a.right[2]) ? 0 : 2, j = i === 0 ? 2 : 0, by: Vec3 = [0, 0, 0];
    if (key === 'left' || key === 'right') by[i] = Math.sign(a.right[i]) * (key === 'right' ? n : -n);
    else if (Math.abs(s.view.value.pitch) < 9) by[1] = key === 'up' ? n : -n;
    else by[j] = -Math.sign((j === 2 ? Math.cos : Math.sin)((s.view.value.yaw * Math.PI) / 180) || 1) * (key === 'up' ? n : -n);
    s.nudge(by);
  }
  /** Fill a line that lies flat and pull it up. */
  solidFrom(id: string): boolean {
    const s = this.s, f = find(s.now, id);
    if (f?.thing.kind !== 'line') return false;
    const t = f.thing, p = placeOf(t), flat = Studio.flat(t.points.map((c) => put(f.outer, put(p, [c[0], c[1], c[2]])))), o = flat && closeOutline(flat.outline, t.width * 0.2);
    if (!flat || !o) { s.said.value = 'This line can’t be filled: it does not go round, or it does not lie flat.'; return false; }
    const turned = sheetTurn(flat.normal), next = remove(s.now, [id]);
    s.put([{ kind: 'sketch', at: round3(flat.at), ...(turned.some(Boolean) ? { turn: turned } : {}), outline: o.map(([a, b]): Vec2 => [round(a), round(b)]), pull: Math.max(s.habits.value.step || 0.5, 1), color: t.color, ...(t.look ? { look: t.look } : {}) }], 'Fill a line', next);
    return true;
  }
}
const cm = (v: number) => `${round(v, 2)} cm`;
