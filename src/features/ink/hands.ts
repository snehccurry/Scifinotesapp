// What a mouse, a finger or a pen does on the sheet.
import { signal } from '@preact/signals';
import type { Board } from './board';
import { boxOfAll, erase, find, inside, isShape, meant, squared, stroke, type Kind, type Stroke } from './model';
import type { InkStudio } from './state';

interface Drag { move(e: PointerEvent): void; up(e: PointerEvent): void; stop(): void }
type Corner = 'nw' | 'ne' | 'sw' | 'se';
const now = () => performance.now();

export class Hands {
  private drag: Drag | null = null;
  private by = -1;
  private fingers = new Map<number, { x: number; y: number }>();
  /** When a pen was last here: a hand that rests on the glass beside it draws nothing. */
  private penAt = -Infinity;
  /** The loop of the selection tool, on the sheet. */
  readonly loop = signal<number[] | null>(null);
  /** Where the eraser is, on the screen. */
  readonly ring = signal<{ x: number; y: number } | null>(null);
  /** The space bar is down: the sheet moves. */
  space = false;
  constructor(private s: InkStudio, private el: HTMLElement, private board: Board) {}

  private point(e: { clientX: number; clientY: number }) { const r = this.el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  private sheet(e: { clientX: number; clientY: number }) { const p = this.point(e); return this.s.at(p.x, p.y); }

  down(e: PointerEvent) {
    const s = this.s, p = this.point(e);
    if (e.pointerType === 'pen') this.penAt = now();
    if (e.pointerType === 'touch') {
      if (now() - this.penAt < 1000) return;
      this.fingers.set(e.pointerId, p);
      if (this.fingers.size > 2) return;
      if (this.fingers.size === 2) { this.stop(); return this.start(e, this.two()); }
    } else if (this.drag) return;
    const pen = e.pointerType === 'pen', rubber = pen && (e.buttons & 32) !== 0;
    if (e.button === 1 || e.button === 2 || this.space || (e.pointerType === 'touch' && this.penAt > 0)) return this.start(e, this.pan(p));
    if (e.button !== 0 && !rubber) return;
    const tool = rubber ? 'erase' : s.tool.value;
    if (s.o.readOnly) return this.start(e, this.pan(p));
    if (tool === 'erase') return this.start(e, this.rub(e));
    if (tool === 'select') return this.start(e, this.select(e));
    this.start(e, this.line(e, tool === 'shape' ? s.habits.value.shape.kind : tool));
  }
  private start(e: PointerEvent, d: Drag) { this.drag = d; this.by = e.pointerId; try { this.el.setPointerCapture(e.pointerId); } catch { /* the pointer is gone again */ } }
  moved(e: PointerEvent) {
    if (e.pointerType === 'pen') this.penAt = now();
    if (this.fingers.has(e.pointerId)) this.fingers.set(e.pointerId, this.point(e));
    this.ring.value = this.s.tool.value === 'erase' && e.pointerType !== 'touch' ? this.point(e) : null;
    if (this.drag && (e.pointerId === this.by || this.fingers.size > 1)) this.drag.move(e);
  }
  up(e: PointerEvent) {
    this.fingers.delete(e.pointerId);
    if (e.pointerId !== this.by || !this.drag) return;
    const d = this.drag;
    this.drag = null;
    this.s.busy.value = false;
    d.up(e);
  }
  gone(e: PointerEvent) { this.fingers.delete(e.pointerId); if (e.pointerId === this.by) this.stop(); }
  leave() { if (!this.drag) this.ring.value = null; }
  /** Let go without keeping anything. True when there was something in the hand. */
  stop(): boolean {
    const d = this.drag;
    this.drag = null;
    this.s.busy.value = false;
    d?.stop();
    return !!d;
  }

  // ----------------------------------------------------------------- looking ---

  private pan(from: { x: number; y: number }): Drag {
    let at = from;
    return { move: (e) => { const p = this.point(e), v = this.s.view.value; this.s.setView({ ...v, x: v.x + p.x - at.x, y: v.y + p.y - at.y }); at = p; }, up() {}, stop() {} };
  }
  /** Two fingers move the sheet and bring it nearer. */
  private two(): Drag {
    const read = () => { const [a, b] = [...this.fingers.values()]; return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, far: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) } : null; };
    let was = read()!;
    return { move: () => { const n = read(); if (!n) return; this.s.zoomAt(n.far / was.far, n.x, n.y); const v = this.s.view.value; this.s.setView({ ...v, x: v.x + n.x - was.x, y: v.y + n.y - was.y }); was = n; }, up() {}, stop() {} };
  }
  wheel(e: WheelEvent) {
    e.preventDefault();
    const p = this.point(e), by = e.deltaMode === 1 ? 18 : 1, v = this.s.view.value;
    if (e.ctrlKey) this.s.zoomAt(Math.exp(-Math.max(-60, Math.min(60, e.deltaY * by)) * 0.004), p.x, p.y);
    else this.s.setView({ ...v, x: v.x - (e.shiftKey ? e.deltaY : e.deltaX) * by, y: v.y - (e.shiftKey ? 0 : e.deltaY) * by });
  }

  // ----------------------------------------------------------------- drawing ---

  private line(first: PointerEvent, tool: Kind): Drag {
    const s = this.s, { color, size } = s.habits.value[isShape(tool) ? 'shape' : (tool as 'pen' | 'marker')], [x0, y0] = this.sheet(first), pen = first.pointerType === 'pen';
    const at = [x0, y0], press = [pen ? first.pressure || 0.5 : 0.5];
    let last = { x: x0, y: y0, t: first.timeStamp }, tip: [number, number] = [x0, y0], straight = false;
    s.busy.value = true;
    s.said.value = '';
    const made = (end: boolean): Stroke => {
      if (isShape(tool)) return stroke(tool, color, size, [x0, y0, ...tip]);
      if (straight) return stroke(tool, color, size, [x0, y0, ...tip]);
      // The line hangs a little behind the hand, which makes it calm; the end is where the hand is.
      const a = Math.hypot(tip[0] - last.x, tip[1] - last.y) > 0.3 ? [...at, ...tip] : at, p = a === at ? press : [...press, press.at(-1)!];
      return end ? stroke(tool, color, size, a, p) : { tool, color, size, at: a, press: p };
    };
    const point = (e: PointerEvent) => {
      const [x, y] = this.sheet(e), zoom = s.view.value.zoom;
      if (isShape(tool) || e.shiftKey) { straight = true; tip = e.shiftKey ? squared(tool === 'pen' || tool === 'marker' ? 'line' : tool, x0, y0, x, y) : [x, y]; return; }
      straight = false;
      tip = [x, y];
      const k = pen ? 0.7 : 0.55, nx = last.x + (x - last.x) * k, ny = last.y + (y - last.y) * k, far = Math.hypot(nx - last.x, ny - last.y);
      if (far * zoom < 0.7) return;
      // A mouse has no pressure: a quick line gets a little thinner, as it does with a real pen.
      const speed = (far * zoom) / Math.max(1, e.timeStamp - last.t), want = pen ? e.pressure || 0.5 : Math.max(0.3, 0.6 - speed * 0.1), was = press.at(-1)!;
      at.push(nx, ny);
      press.push(was + (want - was) * (pen ? 0.6 : 0.2));
      last = { x: nx, y: ny, t: e.timeStamp };
    };
    this.board.draw(made(false));
    return {
      move: (e) => { const l = e.getCoalescedEvents?.() ?? []; for (const c of l.length ? l : [e]) point(c); this.board.draw(made(false)); },
      up: () => { this.board.draw(null); const m = made(true); if (meant(m)) s.draw(m); else s.said.value = 'Press, drag, and let go.'; },
      stop: () => this.board.draw(null),
    };
  }

  private rub(first: PointerEvent): Drag {
    const s = this.s, { size, whole } = s.habits.value.erase;
    let [x, y] = this.sheet(first);
    const go = (e: PointerEvent) => { const [nx, ny] = this.sheet(e), r = size / 2 / s.view.value.zoom; s.live.value = erase(s.ink.value, x, y, nx, ny, r, whole); [x, y] = [nx, ny]; };
    s.busy.value = true;
    s.said.value = '';
    go(first);
    return {
      move: (e) => { const l = e.getCoalescedEvents?.() ?? []; for (const c of l.length ? l : [e]) go(c); },
      up: () => { const d = s.live.value; if (d && d !== s.now) s.commit(d, 'Erase'); else s.live.value = null; },
      stop: () => { s.live.value = null; },
    };
  }

  // --------------------------------------------------------------- selecting ---

  private select(first: PointerEvent): Drag {
    const s = this.s, [x0, y0] = this.sheet(first), zoom = s.view.value.zoom, near = (first.pointerType === 'mouse' ? 6 : 14) / zoom, b = boxOfAll(s.picked.value), hit = find(s.now, x0, y0, near);
    const on = b && x0 > b.x - 6 / zoom && y0 > b.y - 6 / zoom && x0 < b.x + b.w + 6 / zoom && y0 < b.y + b.h + 6 / zoom;
    if (first.shiftKey && hit) { const has = s.picked.value.includes(hit); s.pick(has ? s.picked.value.filter((x) => x !== hit) : [...s.picked.value, hit]); return { move() {}, up() {}, stop() {} }; }
    if (on || hit) {
      if (!on) s.pick([hit!]);
      let far = false, by = { dx: 0, dy: 0 };
      return {
        move: (e) => { const [x, y] = this.sheet(e); by = { dx: x - x0, dy: y - y0 }; if (!far && Math.hypot(by.dx, by.dy) * zoom < 3) return; far = s.busy.value = true; if (e.shiftKey) { if (Math.abs(by.dx) > Math.abs(by.dy)) by.dy = 0; else by.dx = 0; } s.shift.value = { ...by, k: 1, x: 0, y: 0 }; },
        up: () => { if (far) s.moveBy(by.dx, by.dy); else if (on && hit) s.pick([hit]); else if (on) s.pick([]); },
        stop: () => { s.shift.value = null; },
      };
    }
    const loop = [x0, y0], before = first.shiftKey ? s.picked.value : [];
    if (!first.shiftKey) s.pick([]);
    s.said.value = '';
    return {
      move: (e) => { const [x, y] = this.sheet(e); if (Math.hypot(x - loop.at(-2)!, y - loop.at(-1)!) * zoom < 3) return; s.busy.value = true; loop.push(x, y); this.loop.value = [...loop]; },
      up: () => { this.loop.value = null; const got = inside(s.now, loop).filter((x) => !before.includes(x)); s.pick([...before, ...got]); if (!got.length && loop.length > 12) s.said.value = 'Nothing lies inside. Draw the loop round all of it.'; },
      stop: () => { this.loop.value = null; },
    };
  }
  /** Pull a corner of the selection. */
  corner(e: PointerEvent, c: Corner) {
    const s = this.s, b = boxOfAll(s.picked.value);
    if (!b || e.button || this.drag) return;
    const x = c.endsWith('w') ? b.x + b.w : b.x, y = c.startsWith('n') ? b.y + b.h : b.y, [x1, y1] = [c.endsWith('w') ? b.x : b.x + b.w, c.startsWith('n') ? b.y : b.y + b.h], l2 = (x1 - x) ** 2 + (y1 - y) ** 2, [sx, sy] = this.sheet(e);
    let k = 1;
    s.busy.value = true;
    this.start(e, {
      move: (m) => { const [px, py] = this.sheet(m); k = Math.max(0.05, Math.min(40, l2 ? ((x1 + px - sx - x) * (x1 - x) + (y1 + py - sy - y) * (y1 - y)) / l2 : 1)); s.shift.value = { dx: 0, dy: 0, k, x, y }; },
      up: () => { if (k !== 1) s.scaleBy(k, x, y); else s.shift.value = null; },
      stop: () => { s.shift.value = null; },
    });
  }
  cursor(): string {
    const t = this.s.tool.value;
    return this.s.o.readOnly ? 'grab' : t === 'erase' ? 'none' : t === 'select' ? 'default' : 'crosshair';
  }
}
