// The sums behind the 3D studio. No drawing in here, and nothing from three.js, so all of it is tested without a screen.
// Everything is in centimetres and degrees. Up is Y; the ground is X and Z.

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
/** A turn in space: x, y, z, w. */
export type Quat = [number, number, number, number];
/** Where something stands and how it is turned. */
export interface Place { at: Vec3; q: Quat }
export interface Box { min: Vec3; max: Vec3 }
export interface Ray { from: Vec3; dir: Vec3 }

export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
/** Three places after the point (a hundredth of a millimetre), and never "-0", so a file looks the same each time. */
export const round = (v: number, places = 3) => { const r = Math.round(v * 10 ** places) / 10 ** places; return r === 0 ? 0 : r; };
export const round3 = (v: Vec3): Vec3 => [round(v[0]), round(v[1]), round(v[2])];
export const RAD = Math.PI / 180;

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const times = (a: Vec3, n: number): Vec3 => [a[0] * n, a[1] * n, a[2] * n];
export const mul = (a: Vec3, b: Vec3): Vec3 => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: Vec3): Vec3 => { const l = len(a); return l > 1e-12 ? times(a, 1 / l) : [0, 1, 0]; };
export const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const same = (a: readonly number[], b: readonly number[], by = 1e-9) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= by);

// ------------------------------------------------------------------- turning ---

export const NO_TURN: Quat = [0, 0, 0, 1];
export const around = (axis: Vec3, degrees: number): Quat => { const s = Math.sin((degrees * RAD) / 2), a = unit(axis); return [a[0] * s, a[1] * s, a[2] * s, Math.cos((degrees * RAD) / 2)]; };
/** First b, then a. */
export const turnBy = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const back = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];
export function spin(q: Quat, v: Vec3): Vec3 {
  const u: Vec3 = [q[0], q[1], q[2]], t = times(cross(u, v), 2);
  return add(add(v, times(t, q[3])), cross(u, t));
}
/** The turn that takes the up direction to `to`, by the shortest way. */
export function upTo(to: Vec3): Quat {
  const n = unit(to), d = n[1];
  if (d > 1 - 1e-9) return [...NO_TURN];
  if (d < -1 + 1e-9) return [1, 0, 0, 0];
  const c = cross([0, 1, 0], n), w = 1 + d, l = Math.hypot(...c, w);
  return [c[0] / l, c[1] / l, c[2] / l, w / l];
}
/** From the three numbers in the file: around the upright line, then tilted forward, then to the side. */
export function quatOf(turn: Vec3 = [0, 0, 0]): Quat {
  const [x, y, z] = turn.map((d) => (d * RAD) / 2), [cx, cy, cz] = [x, y, z].map(Math.cos), [sx, sy, sz] = [x, y, z].map(Math.sin);
  return [sx * cy * cz + cx * sy * sz, cx * sy * cz - sx * cy * sz, cx * cy * sz - sx * sy * cz, cx * cy * cz + sx * sy * sz];
}
export function turnOf(q: Quat): Vec3 {
  const l = Math.hypot(...q) || 1, [x, y, z, w] = q.map((v) => v / l);
  const m23 = clamp(2 * (y * z - w * x), -1, 1), a = Math.asin(-m23);
  const [b, c] = Math.abs(m23) < 0.9999999
    ? [Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y)), Math.atan2(2 * (x * y + w * z), 1 - 2 * (x * x + z * z))]
    : [Math.atan2(-2 * (x * z - w * y), 1 - 2 * (y * y + z * z)), 0];
  return [round(a / RAD), round(b / RAD), round(c / RAD)];
}

/** How a sheet lies whose front looks along `n`: across goes to the right, up goes up (or away, when it lies flat). */
export const sheetTurn = (n: Vec3): Vec3 => { const u = unit(n), flat = Math.abs(u[1]) > 0.9999; return [round(-Math.asin(clamp(u[1], -1, 1)) / RAD), flat ? 0 : round(Math.atan2(u[0], u[2]) / RAD), 0]; };
export const HERE: Place = { at: [0, 0, 0], q: NO_TURN };
/** A place that is written from inside another place. */
export const inside = (outer: Place, p: Place): Place => ({ at: add(outer.at, spin(outer.q, p.at)), q: turnBy(outer.q, p.q) });
export const undoPlace = (p: Place): Place => { const q = back(p.q); return { at: times(spin(q, p.at), -1), q }; };
export const put = (p: Place, v: Vec3): Vec3 => add(p.at, spin(p.q, v));
/** The turn `q` around the point `at`. */
export const aroundPoint = (at: Vec3, q: Quat): Place => ({ at: sub(at, spin(q, at)), q });

// --------------------------------------------------------------------- boxes ---

export const boxOf = (points: Vec3[]): Box | null => {
  if (!points.length) return null;
  const min: Vec3 = [...points[0]], max: Vec3 = [...points[0]];
  for (const p of points) for (let i = 0; i < 3; i++) { if (p[i] < min[i]) min[i] = p[i]; if (p[i] > max[i]) max[i] = p[i]; }
  return { min, max };
};
export const joinBoxes = (l: (Box | null)[]): Box | null => boxOf(l.flatMap((b) => (b ? [b.min, b.max] : [])));
export const middle = (b: Box): Vec3 => mix(b.min, b.max, 0.5);
export const sizeOf = (b: Box): Vec3 => sub(b.max, b.min);
export const corners = (b: Box): Vec3[] => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]]);

// ---------------------------------------------------------------- rays, sheets ---

/** Where a line of sight meets a flat sheet. Null when it runs along it or the sheet is behind. */
export function onSheet(r: Ray, at: Vec3, normal: Vec3): Vec3 | null {
  const d = dot(r.dir, normal);
  if (Math.abs(d) < 1e-6) return null;
  const t = dot(sub(at, r.from), normal) / d;
  return t > 0 ? add(r.from, times(r.dir, t)) : null;
}
/** How far along a line (from `at`, in the direction `axis`) the line of sight comes nearest. */
export function alongLine(r: Ray, at: Vec3, axis: Vec3): number | null {
  const w = sub(at, r.from), b = dot(axis, r.dir), d = 1 - b * b;
  if (d < 1e-4) return null; // looking straight along it
  return (b * dot(r.dir, w) - dot(axis, w)) / d;
}

// ----------------------------------------------------------------------- snap ---

export const snap = (v: number, step: number) => (step > 0 ? Math.round(v / step) * step : v);
export interface Span { min: number; max: number }
export interface Meet { /** How far to move so that they line up. */ by: number; /** The line they share. */ at: number }
/** The nearest way to line up one span with others on the same axis: edge with edge, middle with middle. */
export function lineUp(own: Span, others: Span[], within: number): Meet | null {
  let best: Meet | null = null;
  const look = (mine: number, at: number) => { const by = at - mine; if (Math.abs(by) <= within && (!best || Math.abs(by) < Math.abs(best.by) - 1e-9)) best = { by, at }; };
  for (const o of others) {
    for (const mine of [own.min, own.max]) { look(mine, o.min); look(mine, o.max); }
    look((own.min + own.max) / 2, (o.min + o.max) / 2);
  }
  return best;
}

// ----------------------------------------------------------- lines and outlines ---

/** Leave out the points that change nothing: every point left out is nearer than `within` to the line that stays. */
export function simplify<P extends readonly number[]>(points: P[], within: number, dims = points[0]?.length ?? 0): P[] {
  if (points.length < 3) return [...points];
  const keep = new Uint8Array(points.length), todo: [number, number][] = [[0, points.length - 1]];
  keep[0] = keep[points.length - 1] = 1;
  while (todo.length) {
    const [a, b] = todo.pop()!, p = points[a], q = points[b];
    let far = within, at = -1, l2 = 0;
    for (let d = 0; d < dims; d++) l2 += (q[d] - p[d]) ** 2;
    for (let i = a + 1; i < b; i++) {
      let t = 0, s = 0;
      if (l2) { for (let d = 0; d < dims; d++) t += (points[i][d] - p[d]) * (q[d] - p[d]); t = clamp(t / l2, 0, 1); }
      for (let d = 0; d < dims; d++) s += (points[i][d] - p[d] - (q[d] - p[d]) * t) ** 2;
      if (Math.sqrt(s) > far) { far = Math.sqrt(s); at = i; }
    }
    if (at > 0) { keep[at] = 1; todo.push([a, at], [at, b]); }
  }
  return points.filter((_, i) => keep[i]);
}

/** Twice nothing for a line, more than 0 when it goes round against the clock. */
export const areaOf = (o: Vec2[]) => o.reduce((s, p, i) => { const q = o[(i + 1) % o.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;

const side = (a: Vec2, b: Vec2, c: Vec2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
function crossing(a: Vec2, b: Vec2, c: Vec2, d: Vec2): Vec2 | null {
  const s1 = side(a, b, c), s2 = side(a, b, d), s3 = side(c, d, a), s4 = side(c, d, b);
  if (s1 * s2 >= 0 || s3 * s4 >= 0) return null;
  const t = s3 / (s3 - s4);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
/** Where a closed outline runs over itself, or null. */
export function selfCross(o: Vec2[]): [number, number, Vec2] | null {
  const n = o.length;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    const x = crossing(o[i], o[i + 1], o[j], o[(j + 1) % n]);
    if (x) return [i, j, x];
  }
  return null;
}
/** Take small loops away until the outline no longer runs over itself. The bigger part always stays. */
export function uncross(o: Vec2[]): Vec2[] {
  for (let k = 0; k < 400; k++) {
    const c = selfCross(o);
    if (!c) return o;
    const [i, j, x] = c, a = [x, ...o.slice(i + 1, j + 1)], b = [x, ...o.slice(j + 1), ...o.slice(0, i + 1)];
    o = Math.abs(areaOf(a)) > Math.abs(areaOf(b)) ? a : b;
  }
  return o;
}

/** A drawn line as a clean closed outline, against the clock. Null when there is nothing inside it. */
export function closeOutline(raw: Vec2[], within: number): Vec2[] | null {
  let p = raw.filter((q, i) => !i || Math.hypot(q[0] - raw[i - 1][0], q[1] - raw[i - 1][1]) > 1e-6);
  if (p.length > 2 && Math.hypot(p[0][0] - p.at(-1)![0], p[0][1] - p.at(-1)![1]) < Math.max(within, 1e-6)) p = p.slice(0, -1);
  if (p.length < 3) return null;
  // Simplified in two halves: the ends of an open line would otherwise count as corners.
  const far = p.reduce((b, q, i) => (Math.hypot(q[0] - p[0][0], q[1] - p[0][1]) > Math.hypot(p[b][0] - p[0][0], p[b][1] - p[0][1]) ? i : b), 0);
  p = [...simplify(p.slice(0, far + 1), within, 2).slice(0, -1), ...simplify([...p.slice(far), p[0]], within, 2).slice(0, -1)];
  p = uncross(p);
  if (p.length < 3 || Math.abs(areaOf(p)) < within * within * 4) return null;
  return areaOf(p) < 0 ? p.reverse() : p;
}

/** A soft curve through every point. `n` steps between two points at most, fewer where it is nearly straight. */
export function curve<P extends number[]>(p: P[], closed: boolean, n = 8): P[] {
  if (p.length < 3) return p.map((q) => [...q] as P);
  const at = (i: number) => (closed ? p[(i + p.length) % p.length] : p[clamp(i, 0, p.length - 1)]), out: P[] = [];
  const dist = (a: P, b: P) => Math.max(1e-6, Math.sqrt(a.reduce((s, v, d) => s + (v - b[d]) ** 2, 0)));
  for (let i = 0; i < (closed ? p.length : p.length - 1); i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    // Steps by the square root of the distance: no loops where points lie close together.
    const t1 = Math.sqrt(dist(a, b)), t2 = Math.sqrt(dist(b, c)), t3 = Math.sqrt(dist(c, d));
    const bend = Math.max(...[[a, b, c], [b, c, d]].map(([u, v, w]) => { const l = dist(u, v) * dist(v, w), s = v.reduce((x, y, k) => x + (y - u[k]) * (w[k] - y), 0); return l > 1e-9 && dist(u, v) > 1e-5 && dist(v, w) > 1e-5 ? Math.acos(clamp(s / l, -1, 1)) : 0; }));
    const steps = clamp(Math.ceil(bend / 0.13), 1, n);
    out.push([...b] as P);
    for (let k = 1; k < steps; k++) {
      const t = k / steps;
      out.push(b.map((_, j) => {
        const m1 = (c[j] - b[j]) + t2 * ((b[j] - a[j]) / t1 - (c[j] - a[j]) / (t1 + t2)), m2 = (c[j] - b[j]) + t2 * ((d[j] - c[j]) / t3 - (d[j] - b[j]) / (t2 + t3));
        const s = t * t, u = s * t;
        return (2 * u - 3 * s + 1) * b[j] + (u - 2 * s + t) * m1 + (3 * s - 2 * u) * c[j] + (u - s) * m2;
      }) as P);
    }
  }
  if (!closed) out.push([...p.at(-1)!] as P);
  return out;
}

export const ellipse = (rx: number, ry: number, n = 48): Vec2[] => Array.from({ length: n }, (_, i) => [rx * Math.cos((i / n) * 2 * Math.PI), ry * Math.sin((i / n) * 2 * Math.PI)]);

/** What someone most likely meant with a line drawn by hand: a circle, a box, or just that line. */
export function meant(o: Vec2[]): { is: 'circle' | 'rectangle'; min: Vec2; max: Vec2 } | null {
  if (o.length < 4) return null;
  const xs = o.map((p) => p[0]), ys = o.map((p) => p[1]), min: Vec2 = [Math.min(...xs), Math.min(...ys)], max: Vec2 = [Math.max(...xs), Math.max(...ys)];
  const w = max[0] - min[0], h = max[1] - min[1], area = Math.abs(areaOf(o)) / (w * h), c: Vec2 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2];
  if (Math.min(w, h) < Math.max(w, h) * 0.12) return null;
  // Points along the whole outline, not only its corners.
  const all = o.flatMap((p, i) => { const q = o[(i + 1) % o.length]; return [0, 0.25, 0.5, 0.75].map((t): Vec2 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); });
  const off = (f: (x: number, y: number) => number) => Math.max(...all.map((p) => f((2 * (p[0] - c[0])) / w, (2 * (p[1] - c[1])) / h)));
  if (Math.abs(area - Math.PI / 4) < 0.05 && off((x, y) => Math.abs(Math.hypot(x, y) - 1)) < 0.13) return { is: 'circle', min, max };
  if (area > 0.9 && off((x, y) => 1 - Math.max(Math.abs(x), Math.abs(y))) < 0.14) return { is: 'rectangle', min, max };
  return null;
}
