// One open ink drawing: what is on the sheet, what is selected, which tool is in the hand, and every step back. The
// screen, the pointer and the keyboard all go through here.
import { batch, computed, signal } from '@preact/signals';
import type { App } from '../../core/app';
import type { Color } from '../../core/colors';
import { Steps } from '../../core/undo';
import { add, boxOfAll, change, EMPTY, grown, isStroke, move, round, scale, shownPart, strokesOf, stroke, swap, type Ink, type Lines, type Mark, type Paper, type ShapeKind, type Stroke } from './model';

export type ToolId = 'select' | 'pen' | 'marker' | 'shape' | 'erase';
export type Drawer = 'pen' | 'marker' | 'shape';
/** What people set once and expect to find again. */
export interface Habits { pen: { color: Color; size: number }; marker: { color: Color; size: number }; shape: { color: Color; size: number; kind: ShapeKind }; erase: { size: number; whole: boolean }; paper: Paper; lines: Lines }
export const HABITS: Habits = { pen: { color: 'white', size: 3 }, marker: { color: 'amber', size: 22 }, shape: { color: 'cyan', size: 3, kind: 'line' }, erase: { size: 24, whole: false }, paper: 'clear', lines: 'plain' };
/** On a picture white would often not be seen, so the pen starts red there, and what people choose there is kept apart. */
const ON_PICTURE: Habits = { ...HABITS, pen: { color: 'rose', size: 4 }, shape: { color: 'rose', size: 4, kind: 'arrow' } };
export const SIZES: Record<Drawer | 'erase', [number, number]> = { pen: [1, 24], marker: [8, 60], shape: [1, 24], erase: [6, 90] };
/** The sheet on the screen: where its corner is, and how big one unit is. */
export interface View { x: number; y: number; zoom: number }
export const ZOOM: [number, number] = [0.1, 8];
/** What the hand is doing with the selection, before it lets go. */
export interface Shift { dx: number; dy: number; k: number; x: number; y: number }

/** Copied ink, also from one drawing to the next. */
let held: { strokes: Stroke[]; times: number } | null = null;

export class InkStudio {
  readonly steps: Steps<Ink, Stroke>;
  private readonly base;
  /** The drawing while the eraser is moving; it becomes a step when the hand lets go. */
  readonly live = signal<Ink | null>(null);
  readonly ink = computed<Ink>(() => this.live.value ?? this.base.value);
  readonly picked = signal<Stroke[]>([]);
  readonly tool = signal<ToolId>('pen');
  readonly habits;
  /** Where the habits are kept in the settings. */
  private readonly habitsAt: 'ink' | 'inkOnPictures';
  readonly view = signal<View>({ x: 0, y: 0, zoom: 1 });
  readonly screen = signal({ w: 1, h: 1 });
  readonly shift = signal<Shift | null>(null);
  readonly busy = signal(false);
  readonly said = signal('');

  constructor(readonly app: App, start: Ink, readonly o: { readOnly?: boolean; onChange?(d: Ink): void } = {}) {
    this.steps = new Steps<Ink, Stroke>(start);
    this.base = signal(start);
    this.habitsAt = start.paper === 'none' ? 'inkOnPictures' : 'ink';
    const kept = (app.settings.value.more[this.habitsAt] ?? {}) as Partial<Habits>, first = start.paper === 'none' ? ON_PICTURE : HABITS;
    this.habits = signal<Habits>({ ...first, ...kept, pen: { ...first.pen, ...kept.pen }, marker: { ...first.marker, ...kept.marker }, shape: { ...first.shape, ...kept.shape }, erase: { ...first.erase, ...kept.erase } });
    if (o.readOnly) this.tool.value = 'select';
  }

  // ------------------------------------------------------------- the drawing ---

  get now(): Ink { return this.base.value; }
  /** Make a change one step. The same `key` within a moment joins the step before. */
  commit(next: Ink, what: string, picked: Stroke[] = [], key = '') {
    batch(() => {
      this.live.value = null;
      this.shift.value = null;
      if (this.o.readOnly) return;
      this.steps.add(next, picked, what, key);
      this.picked.value = picked;
      if (next === this.base.value) return;
      this.base.value = next;
      this.said.value = '';
      this.o.onChange?.(next);
    });
  }
  private go(step: { scene: Ink; picked: Stroke[] } | null) {
    if (!step) return;
    batch(() => {
      this.live.value = null;
      this.shift.value = null;
      this.base.value = step.scene;
      const there = new Set<Mark>(step.scene.strokes);
      this.picked.value = step.picked.filter((s) => there.has(s));
    });
    this.o.onChange?.(step.scene);
  }
  undo() { if (!this.busy.value) this.go(this.steps.undo()); }
  redo() { if (!this.busy.value) this.go(this.steps.redo()); }
  pick(l: Stroke[]) { this.steps.pick(l); this.picked.value = l; }

  draw(s: Stroke) { this.commit(add(this.now, [s]), { pen: 'Line', marker: 'Highlighter', line: 'Line', arrow: 'Arrow', box: 'Rectangle', oval: 'Circle' }[s.tool]); }
  /** A shape without a pointer: in the middle of what is on the screen. */
  place(kind: ShapeKind) {
    const v = this.view.peek(), { w, h } = this.screen.peek(), x = Math.max(80, Math.min(this.now.w - 80, (w / 2 - v.x) / v.zoom)), y = Math.max(60, Math.min(this.now.h - 60, (h / 2 - v.y) / v.zoom)), t = this.habits.value.shape;
    const s = stroke(kind, t.color, t.size, [x - 70, y - 45, x + 70, y + 45]);
    this.commit(add(this.now, [s]), 'Shape', [s]);
    this.tool.value = 'select';
  }

  // ------------------------------------------------------- what is selected ---

  private each(what: string, f: (s: Stroke) => Stroke, key = '') {
    if (!this.picked.value.length || this.o.readOnly) return;
    const { ink, picked } = change(this.now, this.picked.value, f);
    this.commit(grown(ink, picked), what, picked, key);
  }
  moveBy(dx: number, dy: number, key = '') { this.each('Move', (s) => move(s, dx, dy), key); }
  scaleBy(k: number, x: number, y: number, key = '') { this.each('Size', (s) => scale(s, x, y, k), key); }
  /** Bigger or smaller around its own middle. */
  resize(k: number) { const b = boxOfAll(this.picked.value); if (b) this.scaleBy(k, b.x + b.w / 2, b.y + b.h / 2, 'size'); }
  paint(color: Color, key = '') { this.each('Colour', (s) => ({ ...s, color }), key); }
  thicker(by: 1 | -1) { this.each('Thickness', (s) => { const size = by > 0 ? Math.max(s.size + 0.5, s.size * 1.25) : Math.min(s.size - 0.5, s.size / 1.25); return { ...s, size: round(Math.max(0.5, Math.min(120, size)), 1) }; }, 'thick'); }
  delete() { const l = this.picked.value; if (l.length) this.commit(swap(this.now, new Map(l.map((s) => [s, null]))), 'Delete'); }
  all() { this.tool.value = 'select'; this.pick(strokesOf(this.now)); }
  /** Go from one stroke to the next with the keyboard. */
  next(by: 1 | -1) {
    const l = strokesOf(this.now), at = l.indexOf(this.picked.value.at(-1)!);
    if (!l.length) return;
    this.tool.value = 'select';
    this.pick([l[at < 0 ? (by > 0 ? 0 : l.length - 1) : (at + by + l.length) % l.length]]);
  }
  private give(l: Stroke[], off: number, what: string) {
    const made = l.map((s) => move(s, off, off));
    this.tool.value = 'select';
    this.commit(add(this.now, made), what, made);
  }
  duplicate() { if (this.picked.value.length) this.give(this.picked.value, 24, 'Copy'); }
  copy(cut = false) { if (!this.picked.value.length) return; held = { strokes: this.picked.value, times: cut ? 0 : 1 }; if (cut) this.delete(); }
  paste() {
    if (!held || this.o.readOnly) return;
    // From another drawing it may lie outside this sheet: then it comes to the middle of the screen.
    const b = boxOfAll(held.strokes)!, v = this.view.peek(), { w, h } = this.screen.peek(), x = (w / 2 - v.x) / v.zoom, y = (h / 2 - v.y) / v.zoom, seen = b.x < (w - v.x) / v.zoom && b.y < (h - v.y) / v.zoom && b.x + b.w > -v.x / v.zoom && b.y + b.h > -v.y / v.zoom;
    this.give(seen ? held.strokes : held.strokes.map((s) => move(s, x - b.x - b.w / 2, y - b.y - b.h / 2)), seen ? 24 * held.times : 0, 'Paste');
    held.times++;
  }
  get canPaste() { return !!held && !this.o.readOnly; }
  layer(front: boolean) {
    const l = this.picked.value, on = new Set<Mark>(l), rest = this.now.strokes.filter((s) => !on.has(s));
    if (l.length) this.commit({ ...this.now, strokes: front ? [...rest, ...l] : [...l, ...rest] }, front ? 'To the front' : 'To the back', l);
  }

  // ------------------------------------------------------------ tool and paper ---

  use(t: ToolId, kind?: ShapeKind) {
    if (this.o.readOnly || this.busy.value) return;
    batch(() => { this.tool.value = t; this.said.value = ''; if (kind) this.set('shape', { kind }); if (t !== 'select') this.pick([]); });
  }
  /** Change what a tool draws with. It is kept for the next drawing. */
  set<K extends Drawer | 'erase'>(k: K, v: Partial<Habits[K]>) { this.keep({ [k]: { ...this.habits.value[k], ...v } } as Partial<Habits>); }
  keep(v: Partial<Habits>) {
    this.habits.value = { ...this.habits.value, ...v };
    this.app.set({ more: { ...this.app.settings.value.more, [this.habitsAt]: this.habits.value } });
  }
  sheet(v: { paper?: Paper; lines?: Lines }) { if (this.now.paper === 'none') return; this.keep(v); this.commit({ ...this.now, ...v }, 'Paper'); }
  clear() { if (this.now.strokes.some(isStroke)) this.commit({ ...this.now, strokes: this.now.strokes.filter((s) => !isStroke(s)) }, 'Wipe the sheet'); }

  // ------------------------------------------------------------------ looking ---

  private room() { const { w, h } = this.screen.peek(), m = w < 620 ? 6 : 18; return { w, h, m }; }
  setView(v: View) {
    const { w, h } = this.room(), { w: W, h: H } = this.now, zoom = Math.max(ZOOM[0], Math.min(ZOOM[1], v.zoom)), keep = 90;
    this.view.value = { zoom, x: Math.max(keep - W * zoom, Math.min(w - keep, v.x)), y: Math.max(Math.min(keep, h / 2) - H * zoom, Math.min(h - Math.min(keep, h / 2), v.y)) };
  }
  zoomAt(k: number, x = this.screen.peek().w / 2, y = this.screen.peek().h / 2) {
    const v = this.view.peek(), zoom = Math.max(ZOOM[0], Math.min(ZOOM[1], v.zoom * k)), f = zoom / v.zoom;
    this.setView({ zoom, x: x - (x - v.x) * f, y: y - (y - v.y) * f });
  }
  /** The whole width of the sheet; a picture and "all of it" as a whole. */
  fit(all = this.now.paper === 'none') {
    const { w, h, m } = this.room(), d = this.now, b = all && d.paper !== 'none' ? shownPart({ ...d, paper: 'clear', lines: 'plain' }) : { x: 0, y: 0, w: d.w, h: d.h };
    const zoom = Math.min((w - 2 * m) / b.w, all ? (h - 2 * m) / b.h : 1, d.paper === 'none' ? 4 : all ? 2 : 1);
    this.setView({ zoom, x: (w - b.w * zoom) / 2 - b.x * zoom, y: all ? (h - b.h * zoom) / 2 - b.y * zoom : m });
  }
  /** From the screen to the sheet. */
  at(x: number, y: number): [number, number] { const v = this.view.peek(); return [(x - v.x) / v.zoom, (y - v.y) / v.zoom]; }
}
/** A new sheet, as wide as there is room for, so that ink is drawn in its real size. */
export const sheetFor = (w: number, h: number, paper: Paper, lines: Lines): Ink => ({ ...EMPTY, w: Math.round(Math.max(360, Math.min(1600, w - (w < 620 ? 12 : 36))) / 20) * 20, h: Math.round(Math.max(360, h - 60) / 20) * 20, paper, lines });
