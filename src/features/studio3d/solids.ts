// The surfaces of things: corners, which way they face, and triangles. Every solid is closed, with the triangles turned
// outwards, so it can be printed and weighed. Plain numbers only; three.js is used for one sum, cutting a flat shape
// into triangles.
import { ShapeUtils, Vector2 } from 'three';
import { add, areaOf, clamp, cross, curve, dot, len, selfCross, spin, sub, times, unit, type Quat, type Vec2, type Vec3 } from './maths';
import { roundsOf, softEdge, wireOf } from './numbers';
import { depthOf, isShape, type Line, type Shape, type Sketch, type Spun, type Thing } from './model';

export interface Mesh { position: number[]; normal: number[]; index: number[] }
const mesh = (): Mesh => ({ position: [], normal: [], index: [] });
const point = (m: Mesh, p: Vec3, n: Vec3) => { m.position.push(...p); m.normal.push(...n); return m.position.length / 3 - 1; };
const at = (m: Mesh, i: number): Vec3 => [m.position[i * 3], m.position[i * 3 + 1], m.position[i * 3 + 2]];
/** A triangle, unless it is only a line. */
function tri(m: Mesh, a: number, b: number, c: number) {
  if (a === b || b === c || a === c) return;
  const p = at(m, a), q = at(m, b), r = at(m, c), is = (x: Vec3, y: Vec3) => x[0] === y[0] && x[1] === y[1] && x[2] === y[2];
  if (!is(p, q) && !is(q, r) && !is(p, r)) m.index.push(a, b, c);
}
const quad = (m: Mesh, a: number, b: number, c: number, d: number) => { tri(m, a, b, c); tri(m, a, c, d); };
/** Lets go of the "minus nothing" that sums leave behind: two corners in one place must have the same numbers. */
const clean = (v: number) => (Math.abs(v) < 1e-12 ? 0 : v);

const flatTriangles = (o: Vec2[]): number[][] => ShapeUtils.triangulateShape(o.map((p) => new Vector2(p[0], p[1])), []);

/** Without corners that lie on a straight side: the cut into triangles leaves them out, and the sides must agree with it. */
function plainCorners(o: Vec2[], closed: boolean): Vec2[] {
  for (let was = -1; was !== o.length; ) {
    was = o.length;
    o = o.filter((b, i, all) => {
      const a = all[i - 1] ?? (closed ? all.at(-1)! : null), c = all[i + 1] ?? (closed ? all[0] : null);
      if (!a || !c) return true;
      return Math.abs((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) > 1e-10;
    });
  }
  return o;
}

/** Longer or shorter along each direction, with the surface facing the right way. */
export function stretch(m: Mesh, f: Vec3): Mesh {
  for (let i = 0; i < m.position.length; i += 3) {
    const n = unit([m.normal[i] / f[0], m.normal[i + 1] / f[1], m.normal[i + 2] / f[2]]);
    for (let k = 0; k < 3; k++) { m.position[i + k] *= f[k]; m.normal[i + k] = n[k]; }
  }
  return m;
}

/** Cut the corners of a line round with radius `r`. */
function soften(p: Vec2[], r: number, closed = false): Vec2[] {
  if (!(r > 0)) return p;
  return p.flatMap((b, i): Vec2[] => {
    const a = p[i - 1] ?? (closed ? p.at(-1)! : null), c = p[i + 1] ?? (closed ? p[0] : null);
    if (!a || !c) return [b];
    const u: Vec2 = [a[0] - b[0], a[1] - b[1]], v: Vec2 = [c[0] - b[0], c[1] - b[1]], lu = Math.hypot(...u), lv = Math.hypot(...v);
    if (lu < 1e-9 || lv < 1e-9) return [b];
    const half = Math.acos(clamp((u[0] * v[0] + u[1] * v[1]) / (lu * lv), -1, 1)) / 2;
    if (half > 1.48) return [b];
    const d = Math.min(r / Math.tan(half), lu * 0.45, lv * 0.45);
    const from: Vec2 = [b[0] + (u[0] / lu) * d, b[1] + (u[1] / lu) * d], to: Vec2 = [b[0] + (v[0] / lv) * d, b[1] + (v[1] / lv) * d], n = 5, w = Math.sin(half);
    // A true piece of a circle, as a weighted curve through the corner.
    return Array.from({ length: n + 1 }, (_, k) => { const t = k / n, x = (1 - t) ** 2, y = 2 * w * t * (1 - t), z = t * t, s = x + y + z; return [(from[0] * x + b[0] * y + to[0] * z) / s, (from[1] * x + b[1] * y + to[1] * z) / s]; });
  });
}

/** Which way each corner of a line faces, to the right of its direction. A real corner has two answers: before, after. */
function facings(p: Vec2[], closed: boolean, sharp = 0.62): [Vec2, Vec2][] {
  const n = p.length, seg = (i: number): Vec2 | null => {
    if (!closed && (i < 0 || i >= n - 1)) return null;
    const a = p[(i + n) % n], b = p[(i + 1 + n) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return l > 1e-12 ? [(b[1] - a[1]) / l, -(b[0] - a[0]) / l] : null;
  };
  return p.map((_, i) => {
    const a = seg(i - 1) ?? seg(i) ?? [1, 0], b = seg(i) ?? a;
    if (Math.acos(clamp(a[0] * b[0] + a[1] * b[1], -1, 1)) > sharp) return [a, b];
    const m: Vec2 = [a[0] + b[0], a[1] + b[1]], l = Math.hypot(...m) || 1, s: Vec2 = [m[0] / l, m[1] / l];
    return [s, s];
  });
}

const ROUND = 64;
/** Turn a line round the upright axis. The line goes up on the outside; `closed` when it is an outline of its own. */
export function lathe(p: Vec2[], o: { closed?: boolean; degrees?: number; steps?: number } = {}): Mesh {
  const m = mesh(), closed = !!o.closed, whole = (o.degrees ?? 360) >= 360, sweep = whole ? 360 : o.degrees!, steps = Math.max(3, Math.ceil(((o.steps ?? ROUND) * sweep) / 360));
  let line = p.filter((q, i) => !i || q[0] !== p[i - 1][0] || q[1] !== p[i - 1][1]);
  if (closed && line.length > 1 && line[0][0] === line.at(-1)![0] && line[0][1] === line.at(-1)![1]) line = line.slice(0, -1);
  if (!closed) line = [...(line[0][0] > 0 ? [[0, line[0][1]] as Vec2] : []), ...line, ...(line.at(-1)![0] > 0 ? [[0, line.at(-1)![1]] as Vec2] : [])];
  line = plainCorners(line, closed);
  if (line.length < 3) return m;
  if (areaOf(line) < 0) line.reverse();
  const face = facings(line, closed), dirs = Array.from({ length: steps + 1 }, (_, i): Vec2 => { const a = ((whole ? i % steps : i) / steps) * sweep * (Math.PI / 180); return [clean(Math.cos(a)), clean(Math.sin(a))]; });
  for (let j = 0; j < (closed ? line.length : line.length - 1); j++) {
    const k = (j + 1) % line.length, [a, b] = [line[j], line[k]];
    if (a[0] === 0 && b[0] === 0) continue; // along the axis: inside
    const ring = (q: Vec2, n: Vec2) => dirs.map(([c, s]) => point(m, [q[0] * c, q[1], q[0] * s], [n[0] * c, n[1], n[0] * s]));
    const low = ring(a, face[j][1]), high = ring(b, face[k][0]);
    for (let i = 0; i < steps; i++) quad(m, low[i], high[i], high[i + 1], low[i + 1]);
  }
  if (!whole) for (const [d, sign] of [[dirs[0], -1], [dirs[steps], 1]] as const) {
    const n: Vec3 = [-d[1] * sign, 0, d[0] * sign], first = line.map((q) => point(m, [q[0] * d[0], q[1], q[0] * d[1]], n))[0];
    for (const [a, b, c] of flatTriangles(line)) if (sign > 0) tri(m, first + a, first + b, first + c); else tri(m, first + a, first + c, first + b);
  }
  return m;
}

/** An outline (against the clock) pulled from one height to another, with its edges a little round. */
export function extrude(raw: Vec2[], z0: number, z1: number, edge = 0): Mesh {
  const o = plainCorners(raw, true), m = mesh(), n = o.length, face = facings(o, true);
  if (n < 3) return m;
  let r = Math.min(edge, (z1 - z0) * 0.45);
  // The caps are a little smaller. If the outline is too narrow for that somewhere, the edges stay sharp.
  const inset = (by: number): Vec2[] => o.map((p, i) => { const [a, b] = face[i], s: Vec2 = [a[0] + b[0], a[1] + b[1]], l = Math.max(0.35, (s[0] ** 2 + s[1] ** 2) / 2); return [p[0] - (s[0] / l) * by, p[1] - (s[1] / l) * by]; });
  let cap = r > 0 ? inset(r) : o;
  const fits = () => cap.every((p, i) => { const q = cap[(i + 1) % n], a = o[i], b = o[(i + 1) % n]; return (q[0] - p[0]) * (b[0] - a[0]) + (q[1] - p[1]) * (b[1] - a[1]) > 0; }) && (n > 400 || !selfCross(cap));
  for (let k = 0; r > 0 && !fits(); k++) { r = k > 4 ? 0 : r / 2; cap = r > 0 ? inset(r) : o; }
  const down: Vec3 = [0, 0, -1], up: Vec3 = [0, 0, 1], triangles = flatTriangles(cap);
  const low = cap.map((p) => point(m, [p[0], p[1], z0], down))[0], high = cap.map((p) => point(m, [p[0], p[1], z1], up))[0];
  for (const [a, b, c] of triangles) { tri(m, low + a, low + c, low + b); tri(m, high + a, high + b, high + c); }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, [f, g] = [face[i][1], face[j][0]], A: Vec3 = [f[0], f[1], 0], B: Vec3 = [g[0], g[1], 0];
    const a = point(m, [...o[i], z0 + r], A), b = point(m, [...o[j], z0 + r], B), c = point(m, [...o[j], z1 - r], B), d = point(m, [...o[i], z1 - r], A);
    quad(m, a, b, c, d);
    if (!r) continue;
    quad(m, point(m, [...cap[i], z0], down), point(m, [...cap[j], z0], down), b, a);
    quad(m, d, c, point(m, [...cap[j], z1], up), point(m, [...cap[i], z1], up));
  }
  return m;
}

/** A box with round edges and corners. */
export function roundBox(size: Vec3, edge: number): Mesh {
  const m = mesh(), h = times(size, 0.5), r = clamp(edge, 0, Math.min(...h) * 0.98), n = r > 0 ? 3 : 0;
  const steps = (k: number): number[] => { const s = Array.from({ length: n }, (_, i) => r * Math.tan((Math.PI / 4) * ((n - i) / n))), e = h[k] - r; return n ? [...s.map((v) => -e - v), -e, e, ...[...s].reverse().map((v) => e + v)] : [-h[k], h[k]]; };
  for (let k = 0; k < 3; k++) for (const sign of [-1, 1]) {
    const [u, v] = [(k + 1) % 3, (k + 2) % 3], U = steps(u), V = steps(v), rows: number[][] = [];
    for (const a of U) rows.push(V.map((b) => {
      const p: Vec3 = [0, 0, 0];
      p[k] = sign * h[k]; p[u] = a; p[v] = b;
      if (!r) { const f: Vec3 = [0, 0, 0]; f[k] = sign; return point(m, p, f); }
      const inner = p.map((x, i) => clamp(x, r - h[i], h[i] - r)) as Vec3, d = unit(sub(p, inner));
      return point(m, add(inner, times(d, r)).map((x) => clean(Math.round(x * 1e9) / 1e9)) as Vec3, d);
    }));
    for (let i = 0; i < U.length - 1; i++) for (let j = 0; j < V.length - 1; j++) {
      const [a, b, c, d] = [rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]];
      if (sign > 0) quad(m, a, b, c, d); else quad(m, a, d, c, b);
    }
  }
  return m;
}

/** A round line through these points, as thick as `radius` says for each, with round ends. */
export function tube(p: Vec3[], radius: number[], sides = 10): Mesh {
  const apart = (_q: unknown, i: number) => !i || len(sub(p[i], p[i - 1])) > 1e-7, m = mesh(), pts = p.filter(apart), rad = radius.filter(apart);
  const ends = 3, ring = (c: Vec3, x: Vec3, y: Vec3, r: number, ahead: Vec3, lean: number) => Array.from({ length: sides }, (_, i) => {
    const a = (i / sides) * 2 * Math.PI, d = add(times(x, Math.cos(a)), times(y, Math.sin(a)));
    return point(m, add(c, times(d, r)), unit(add(times(d, Math.cos(lean)), times(ahead, Math.sin(lean)))));
  });
  if (!pts.length) return m;
  if (pts.length === 1) { pts.push(add(pts[0], [0, 1e-4, 0])); rad.push(rad[0]); } // a dot
  const dirs = pts.map((_, i) => unit(sub(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)])));
  let x = unit(cross(Math.abs(dirs[0][1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], dirs[0])), y = cross(dirs[0], x);
  const rings: number[][] = [], join = (a: number[], b: number[]) => a.forEach((_, i) => { const j = (i + 1) % sides; quad(m, a[i], a[j], b[j], b[i]); });
  for (let k = 1; k <= ends; k++) { const a = (k / (ends + 1)) * (Math.PI / 2); rings.push(ring(sub(pts[0], times(dirs[0], Math.cos(a) * rad[0])), x, y, Math.sin(a) * rad[0], dirs[0], a - Math.PI / 2)); }
  pts.forEach((q, i) => {
    if (i) { // carried along without twisting
      const c = cross(dirs[i - 1], dirs[i]), s = len(c);
      if (s > 1e-9) { const a = Math.atan2(s, dot(dirs[i - 1], dirs[i])), h = Math.sin(a / 2) / s, t: Quat = [c[0] * h, c[1] * h, c[2] * h, Math.cos(a / 2)]; x = spin(t, x); }
      x = unit(sub(x, times(dirs[i], dot(x, dirs[i]))));
      y = cross(dirs[i], x);
    }
    rings.push(ring(q, x, y, rad[i], dirs[i], 0));
  });
  const e = pts.length - 1;
  for (let k = ends; k >= 1; k--) { const a = (k / (ends + 1)) * (Math.PI / 2); rings.push(ring(add(pts[e], times(dirs[e], Math.cos(a) * rad[e])), x, y, Math.sin(a) * rad[e], dirs[e], Math.PI / 2 - a)); }
  for (let i = 0; i < rings.length - 1; i++) join(rings[i], rings[i + 1]);
  const first = point(m, sub(pts[0], times(dirs[0], rad[0])), times(dirs[0], -1)), last = point(m, add(pts[e], times(dirs[e], rad[e])), dirs[e]);
  for (let i = 0; i < sides; i++) { const j = (i + 1) % sides; tri(m, first, rings[0][j], rings[0][i]); tri(m, last, rings.at(-1)![i], rings.at(-1)![j]); }
  return m;
}


function shapeMesh(s: Shape, sharp: boolean): Mesh {
  const [w, h, d] = s.size, r = sharp ? 0 : (s.edge ?? softEdge(s.size)), deep: Vec3 = [1, 1, d / w], y = h / 2, x = w / 2;
  // Round corners make it a little smaller: it is brought back to its size.
  const turned = (p: Vec2[], soft: number) => {
    const q = soften(p, soft), wide = Math.max(...q.map((c) => c[0])), ys = q.map((c) => c[1]), low = Math.min(...ys), tall = Math.max(...ys) - low;
    return stretch(lathe(q.map(([a, b]): Vec2 => [(a * x) / wide, ((b - low) * h) / tall - y])), deep);
  };
  switch (s.kind) {
    case 'box': return roundBox(s.size, r);
    case 'ball': return stretch(lathe(Array.from({ length: 33 }, (_, i): Vec2 => { const a = (i / 32 - 0.5) * Math.PI; return [i % 32 ? clean(Math.cos(a)) : 0, Math.sin(a)]; })), times(s.size, 0.5));
    case 'cylinder': return turned([[0, -y], [x, -y], [x, y], [0, y]], Math.min(r, y * 0.95));
    case 'cone': return turned([[0, -y], [x, -y], [0, y]], r);
    case 'arrow': { const head = Math.min(h * 0.5, w * 1.35), rod = w * 0.18; return turned([[0, -y], [rod, -y], [rod, y - head], [x, y - head], [0, y]], Math.min(r, rod * 0.5)); }
    case 'ring': { const t = Math.min(y, x * 0.95), c = x - t; return stretch(lathe(Array.from({ length: 28 }, (_, i): Vec2 => { const a = (i / 28) * 2 * Math.PI; return [c + t * Math.cos(a), t * Math.sin(a)]; }), { closed: true }), [1, y / t, d / w]); }
    case 'wedge': return extrude([[-x, -y], [x, -y], [x, y]], -d / 2, d / 2, r);
    case 'pyramid': {
      const m = mesh(), z = d / 2, top: Vec3 = [0, y, 0], c: Vec3[] = [[-x, -y, z], [x, -y, z], [x, -y, -z], [-x, -y, -z]];
      c.forEach((a, i) => { const b = c[(i + 1) % 4], n = unit(cross(sub(b, a), sub(top, a))); tri(m, point(m, a, n), point(m, b, n), point(m, top, n)); });
      const f = c.map((p) => point(m, p, [0, -1, 0]));
      quad(m, f[0], f[3], f[2], f[1]);
      return m;
    }
    case 'spring': {
      const t = Math.min(wireOf(s) / 2, y * 0.9), turns = roundsOf(s), n = Math.ceil(turns * 28), rise = h - 2 * t;
      const p = Array.from({ length: n + 1 }, (_, i): Vec3 => { const a = (i / n) * turns * 2 * Math.PI; return [(x - t) * Math.cos(a), -rise / 2 + (rise * i) / n, (d / 2 - t) * Math.sin(a)]; });
      return tube(p, p.map(() => t), 10);
    }
  }
}

const linePoints = (t: Line) => (t.straight ? t.points.map((p) => [...p]) : curve(t.points.map((p): number[] => [p[0], p[1], p[2], p[3] ?? 1]), false, 7));
/** The surface of a thing, in its own measures. Null for what is drawn in another way: labels, lamps, models, groups. */
export function solid(t: Thing, sharp = false): Mesh | null {
  if (isShape(t)) return shapeMesh(t, sharp);
  if (t.kind === 'line') { const p = linePoints(t); return tube(p.map((q) => [q[0], q[1], q[2]]), p.map((q) => ((q[3] ?? 1) * t.width) / 2), t.points.length > 600 ? 6 : 10); }
  if (t.kind === 'sketch') return sketchMesh(t, sharp);
  if (t.kind === 'spun') return spunMesh(t);
  return null;
}
function sketchMesh(t: Sketch, sharp: boolean): Mesh {
  const o = t.soft ? curve(t.outline, true, 6) : t.outline, [a, b] = depthOf(t), xs = o.map((p) => p[0]), ys = o.map((p) => p[1]);
  return extrude(areaOf(o) < 0 ? [...o].reverse() : o, a, b, sharp ? 0 : softEdge([Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), b - a]));
}
function spunMesh(t: Spun): Mesh {
  const p = (t.soft ? curve(t.profile, !!t.closed, 6) : t.profile).map(([r, y]): Vec2 => [Math.max(0, r), y]);
  return lathe(p, { closed: t.closed, degrees: t.round });
}

/** How much is in a closed surface, in cubic centimetres. */
export function volume(m: Mesh): number {
  let v = 0;
  for (let i = 0; i < m.index.length; i += 3) v += dot(at(m, m.index[i]), cross(at(m, m.index[i + 1]), at(m, m.index[i + 2])));
  return v / 6;
}
