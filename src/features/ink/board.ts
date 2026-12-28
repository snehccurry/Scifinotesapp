// The sheet on the screen: one canvas with everything that is drawn, and one above it for what the hand is doing now, so
// a new line costs the same on an empty sheet and on a full one.
import { inkHex, inOrder, lookOf, MARKER } from './draw';
import { boxOf, strokesOf, touches, type Ink, type Stroke } from './model';
import type { Shift, View } from './state';

const roads = new WeakMap<Stroke, Path2D>();
const road = (s: Stroke) => { let p = roads.get(s); if (!p) roads.set(s, (p = new Path2D(lookOf(s).d))); return p; };

function paint(c: CanvasRenderingContext2D, s: Stroke, white: boolean) {
  const { width } = lookOf(s), hex = inkHex(s, white);
  c.globalAlpha = s.tool === 'marker' ? MARKER : 1;
  if (width === null) { c.fillStyle = hex; c.fill(road(s)); return; }
  c.strokeStyle = hex;
  c.lineWidth = width;
  c.stroke(road(s));
}

export interface Scene { ink: Ink; view: View; picked: readonly Stroke[]; shift: Shift | null }
export class Board {
  readonly all = document.createElement('canvas');
  readonly now = document.createElement('canvas');
  private frame = 0;
  private stale = { all: true, now: true };
  private scene: Scene | null = null;
  private line: Stroke | null = null;
  w = 1;
  h = 1;
  constructor(host: HTMLElement, private onSize: (w: number, h: number) => void) {
    for (const c of [this.all, this.now]) { c.className = 'ink-canvas'; host.prepend(c); }
    host.prepend(this.all);
    this.watch = new ResizeObserver(() => this.size(host));
    this.watch.observe(host);
    this.size(host);
  }
  private watch: ResizeObserver;
  private size(host: HTMLElement) {
    const [w, h] = [Math.max(1, host.clientWidth), Math.max(1, host.clientHeight)], dot = devicePixelRatio || 1;
    if (w === this.w && h === this.h && this.all.width === Math.round(w * dot)) return;
    [this.w, this.h] = [w, h];
    for (const c of [this.all, this.now]) [c.width, c.height] = [Math.round(w * dot), Math.round(h * dot)];
    this.onSize(w, h);
    this.ask(true, true);
  }
  show(scene: Scene) {
    const o = this.scene;
    this.scene = scene;
    this.ask(!o || o.ink !== scene.ink || o.view !== scene.view || (o.shift === null) !== (scene.shift === null) || (scene.shift !== null && o.picked !== scene.picked), true);
  }
  /** The line that is being drawn. */
  draw(line: Stroke | null) { this.line = line; this.ask(false, true); }
  private ask(all: boolean, now: boolean) {
    this.stale = { all: this.stale.all || all, now: this.stale.now || now };
    this.frame ||= requestAnimationFrame(() => { this.frame = 0; this.go(); });
  }
  private begin(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
    const c = canvas.getContext('2d'), s = this.scene, dot = canvas.width / this.w;
    if (!c || !s) return null;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.setTransform(dot * s.view.zoom, 0, 0, dot * s.view.zoom, dot * s.view.x, dot * s.view.y);
    c.lineCap = c.lineJoin = 'round';
    c.beginPath();
    c.rect(0, 0, s.ink.w, s.ink.h);
    c.save();
    c.clip();
    return c;
  }
  private go() {
    const s = this.scene;
    if (!s) return;
    const white = s.ink.paper === 'white', { x, y, zoom } = s.view;
    if (this.stale.all) {
      const c = this.begin(this.all), seen = { x: -x / zoom, y: -y / zoom, w: this.w / zoom, h: this.h / zoom }, away = s.shift ? new Set(s.picked) : null;
      if (c) { for (const l of inOrder(strokesOf(s.ink))) if (!away?.has(l) && touches(boxOf(l), seen)) paint(c, l, white); c.restore(); }
    }
    if (this.stale.now) {
      const c = this.begin(this.now);
      if (c) {
        if (this.line) paint(c, this.line, white);
        if (s.shift) { const { dx, dy, k, x: ox, y: oy } = s.shift; c.translate(ox + dx, oy + dy); c.scale(k, k); c.translate(-ox, -oy); for (const l of inOrder(s.picked)) paint(c, l, white); }
        c.restore();
      }
    }
    this.stale = { all: false, now: false };
  }
  close() { cancelAnimationFrame(this.frame); this.watch.disconnect(); this.all.remove(); this.now.remove(); }
}
