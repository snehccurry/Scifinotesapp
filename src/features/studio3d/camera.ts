// Where someone looks from. The camera always looks at a point `to`, from the distance `far`; `yaw` goes round it and
// `pitch` goes up and down. Up on the screen is always up in the drawing, so nobody gets lost.
import { add, clamp, cross, dot, mix, RAD, round, round3, same, sub, times, unit, type Ray, type Vec3 } from './maths';

export interface View { to: Vec3; yaw: number; pitch: number; far: number; /** Without perspective: things far away look as big as near ones. */ flat?: true }
export interface Screen { w: number; h: number }

/** How much of the height is seen, in degrees. Narrow, so that shapes near the edge are not pulled out of shape. */
export const LENS = 32;
const TAN = Math.tan((LENS / 2) * RAD);
export const HOME: View = { to: [0, 1.5, 0], yaw: 32, pitch: 24, far: 26 };
export const SIDES = { front: [0, 0], right: [90, 0], back: [180, 0], left: [-90, 0], top: [0, 90], below: [0, -90] } as const;
export type Side = keyof typeof SIDES;

export function axes(v: View): { right: Vec3; up: Vec3; back: Vec3 } {
  const [sy, cy, sp, cp] = [Math.sin(v.yaw * RAD), Math.cos(v.yaw * RAD), Math.sin(v.pitch * RAD), Math.cos(v.pitch * RAD)];
  return { right: [cy, 0, -sy], up: [-sy * sp, cp, -cy * sp], back: [sy * cp, sp, cy * cp] };
}
export const eye = (v: View): Vec3 => add(v.to, times(axes(v).back, v.far));

/** The line of sight through a point of the screen, in pixels from its top left corner. */
export function rayAt(v: View, s: Screen, x: number, y: number): Ray {
  const a = axes(v), nx = ((2 * x) / s.w - 1) * (s.w / s.h) * TAN, ny = (1 - (2 * y) / s.h) * TAN;
  if (v.flat) return { from: add(add(add(v.to, times(a.back, 5000)), times(a.right, nx * v.far)), times(a.up, ny * v.far)), dir: times(a.back, -1) };
  return { from: eye(v), dir: unit(add(add(times(a.right, nx), times(a.up, ny)), times(a.back, -1))) };
}
/** Where a point of the drawing is on the screen. `depth` is how far in front of the camera; 0 or less is behind it. */
export function onScreen(v: View, s: Screen, p: Vec3): { x: number; y: number; depth: number } {
  const a = axes(v), d = sub(p, v.to), depth = v.flat ? v.far : v.far - dot(d, a.back), k = s.h / 2 / (TAN * Math.max(depth, 1e-3));
  return { x: s.w / 2 + dot(d, a.right) * k, y: s.h / 2 - dot(d, a.up) * k, depth };
}
/** How many centimetres one pixel is at this point. */
export const perPixel = (v: View, s: Screen, p: Vec3) => (2 * TAN * Math.max(onScreen(v, s, p).depth, 1e-3)) / s.h;

export const orbit = (v: View, dx: number, dy: number): View => ({ ...v, yaw: v.yaw - dx * 0.38, pitch: clamp(v.pitch + dy * 0.38, -90, 90) });
export function pan(v: View, s: Screen, dx: number, dy: number): View {
  const a = axes(v), k = (2 * TAN * v.far) / s.h;
  return { ...v, to: add(v.to, add(times(a.right, -dx * k), times(a.up, dy * k))) };
}
export const NEAREST = 0.4, FARTHEST = 6000;
/** Nearer or further. What is under the pointer stays under the pointer. */
export function zoom(v: View, by: number, p: Vec3 = v.to): View {
  const far = clamp(v.far * by, NEAREST, FARTHEST), k = far / v.far;
  return { ...v, far, to: add(p, times(sub(v.to, p), k)) };
}
/** Go round something at this distance from now on. Nothing moves on the screen. */
export function lookAt(v: View, p: Vec3): View {
  const a = axes(v), depth = dot(sub(p, v.to), a.back);
  const to = add(v.to, times(a.back, depth)), far = v.flat ? v.far : v.far - depth;
  return far > NEAREST ? { ...v, to, far } : v;
}
/** Stand so far away that all of this is seen, in the same direction as now. */
export function fit(v: View, points: Vec3[], s: Screen, room = 0.82): View {
  if (!points.length) return { ...HOME, yaw: v.yaw, pitch: v.pitch, ...(v.flat ? { flat: true } : {}) };
  const a = axes(v), tx = TAN * (s.w / s.h) * room, ty = TAN * room;
  let to = v.to, far = v.far;
  for (let i = 0; i < 6; i++) {
    // Seen from `to`: sideways, up, towards the camera.
    const q = points.map((p): Vec3 => { const d = sub(p, to); return [dot(d, a.right), dot(d, a.up), dot(d, a.back)]; });
    if (v.flat) {
      const [x0, x1, y0, y1] = [Math.min(...q.map((p) => p[0])), Math.max(...q.map((p) => p[0])), Math.min(...q.map((p) => p[1])), Math.max(...q.map((p) => p[1]))];
      to = add(to, add(times(a.right, (x0 + x1) / 2), times(a.up, (y0 + y1) / 2)));
      far = Math.max((x1 - x0) / 2 / tx, (y1 - y0) / 2 / ty);
      continue;
    }
    // The four edges of the picture each touch the outermost point.
    const right = Math.max(...q.map((p) => p[0] / tx + p[2])), left = Math.max(...q.map((p) => -p[0] / tx + p[2])), up = Math.max(...q.map((p) => p[1] / ty + p[2])), down = Math.max(...q.map((p) => -p[1] / ty + p[2]));
    to = add(to, add(times(a.right, ((right - left) / 2) * tx), times(a.up, ((up - down) / 2) * ty)));
    far = Math.max((right + left) / 2, (up + down) / 2);
  }
  // The point it turns round is in the middle of things, also in depth.
  const mid = points.reduce((n, p) => n + dot(sub(p, to), a.back), 0) / points.length;
  return lookAt({ ...v, to, far: clamp(far, 3, FARTHEST) }, add(to, times(a.back, clamp(mid, -far, far * 0.6))));
}
/** On the way from one view to another, `t` from 0 to 1. The short way round. */
export function between(a: View, b: View, t: number): View {
  const e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2, turn = ((b.yaw - a.yaw + 540) % 360 + 360) % 360 - 180;
  return { to: mix(a.to, b.to, e), yaw: a.yaw + turn * e, pitch: a.pitch + (b.pitch - a.pitch) * e, far: Math.exp(Math.log(a.far) + (Math.log(b.far) - Math.log(a.far)) * e), ...(b.flat ? { flat: true } : {}) };
}
export const tidyView = (v: View): View => ({ to: round3(v.to), yaw: round((((v.yaw + 180) % 360) + 360) % 360 - 180, 2), pitch: round(v.pitch, 2), far: round(v.far), ...(v.flat ? { flat: true } : {}) });
export const sameView = (a: View, b: View) => { const [p, q] = [tidyView(a), tidyView(b)]; return same(p.to, q.to, 0.01) && same([p.yaw, p.pitch, p.far], [q.yaw, q.pitch, q.far], 0.02) && !p.flat === !q.flat; };
/** The upright sheet that faces the camera, through the point it looks at. */
export const facing = (v: View): Vec3 => { const b = axes(v).back; return Math.abs(b[1]) > 0.85 ? [0, Math.sign(b[1]), 0] : unit([b[0], 0, b[2]]); };
export const rightOf = (normal: Vec3): Vec3 => (Math.abs(normal[1]) > 0.999 ? [1, 0, 0] : unit(cross([0, 1, 0], normal)));
