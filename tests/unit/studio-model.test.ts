// The 3D studio without a screen: shapes with known sizes, what can be done to a drawing, undo, and the file.
import { Euler, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { axes, between, eye, fit, HOME, lookAt, onScreen, orbit, rayAt, sameView, zoom, type View } from '../../src/features/studio3d/camera';
import { BadDrawing, contents, modelsNamed, readScene, renameModels, writeScene } from '../../src/features/studio3d/file';
import { alongLine, areaOf, around, closeOutline, curve, ellipse, lineUp, meant, onSheet, quatOf, selfCross, simplify, sizeOf, snap, spin, turnOf, uncross, upTo, type Vec2, type Vec3 } from '../../src/features/studio3d/maths';
import { drop, duplicate, EMPTY, find, group, insert, move, paint, remove, resize, resizeAll, roomOf, SHAPES, setFlag, setLook, setSize, taken, turn, ungroup, walk, type NewThing, type Scene, type Shape, type Thing } from '../../src/features/studio3d/model';
import { extrude, lathe, roundBox, solid, tube, volume, type Mesh } from '../../src/features/studio3d/solids';
import { Steps } from '../../src/features/studio3d/undo';

let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const near = (a: readonly number[], b: readonly number[], by = 1e-3) => a.forEach((v, i) => expect(Math.abs(v - b[i]), `${a} is not ${b}`).toBeLessThanOrEqual(by));
const box = (at: Vec3, size: Vec3 = [2, 2, 2], more: Partial<Shape> = {}): NewThing => ({ kind: 'box', at, size, ...more });
const drawing = (...t: NewThing[]) => insert(EMPTY, t);

/** Every edge of a closed surface belongs to two triangles that go round it in opposite directions. */
function closed(m: Mesh) {
  const name = (i: number) => [0, 1, 2].map((k) => Math.round(m.position[i * 3 + k] * 1e5) / 1e5 + 0).join(), edges = new Map<string, number>();
  for (let i = 0; i < m.index.length; i += 3) for (let k = 0; k < 3; k++) {
    const [a, b] = [name(m.index[i + k]), name(m.index[i + ((k + 1) % 3)])];
    if (a !== b) edges.set(`${a}|${b}`, (edges.get(`${a}|${b}`) ?? 0) + 1);
  }
  let open = 0;
  for (const [e, n] of edges) { const [a, b] = e.split('|'); if (edges.get(`${b}|${a}`) !== n) open++; }
  expect(open, 'edges that are open').toBe(0);
  for (let i = 0; i < m.normal.length; i += 3) expect(Math.hypot(m.normal[i], m.normal[i + 1], m.normal[i + 2])).toBeCloseTo(1, 5);
  expect(m.position.every(Number.isFinite)).toBe(true);
}

describe('turning', () => {
  it('means the same as in three.js', () => {
    for (let i = 0; i < 300; i++) {
      const t: Vec3 = i < 9 ? [[90, 0, 0], [-90, 30, 0], [0, 180, 0], [0, 0, 90], [90, 45, 20], [180, 0, 0], [0, 90, 90], [45, 0, 0], [0, 0, 180]][i] as Vec3 : [rnd() * 360 - 180, rnd() * 360 - 180, rnd() * 360 - 180];
      const q = quatOf(t), e = new Quaternion().setFromEuler(new Euler(...(t.map((d) => (d * Math.PI) / 180) as Vec3), 'YXZ'));
      near(q, [e.x, e.y, e.z, e.w], 1e-9);
      const v: Vec3 = [rnd(), rnd(), rnd()];
      near(spin(q, v), new Vector3(...v).applyQuaternion(e).toArray(), 1e-9);
      near(spin(quatOf(turnOf(q)), v), spin(q, v), 1e-3); // read back from the numbers in the file
    }
  });
  it('stands things on any side', () => {
    for (const n of [[0, 1, 0], [0, -1, 0], [1, 0, 0], [0, 0, -1], [1, 2, 3]] as Vec3[]) near(spin(upTo(n), [0, 1, 0]), new Vector3(...n).normalize().toArray(), 1e-9);
  });
});

describe('the surfaces of shapes', () => {
  const S: Vec3 = [4, 2, 3], one = (kind: Shape['kind'], more: Partial<Shape> = {}) => solid({ kind, id: 'a', name: 'A', at: [0, 0, 0], size: S, ...more } as Thing)!;
  it('are closed, face outwards and fill their size', () => {
    for (const kind of SHAPES) for (const edge of [0, undefined, 0.4]) {
      const m = one(kind, { edge });
      closed(m);
      expect(volume(m), kind).toBeGreaterThan(0);
      for (let k = 0; k < 3; k++) {
        const v = m.position.filter((_, i) => i % 3 === k), wide = Math.max(...v) - Math.min(...v);
        expect(wide, `${kind} ${k}`).toBeGreaterThan(S[k] * 0.86);
        expect(wide, `${kind} ${k}`).toBeLessThan(S[k] * 1.001);
      }
    }
  });
  it('hold as much as the books say', () => {
    const is = (m: Mesh, v: number, by = 0.006) => expect(Math.abs(volume(m) / v - 1)).toBeLessThan(by);
    is(one('box', { edge: 0 }), 24, 1e-9);
    is(one('pyramid'), 8, 1e-9);
    is(one('wedge', { edge: 0 }), 12, 1e-9);
    is(one('ball'), (4 / 3) * Math.PI * 2 * 1 * 1.5);
    is(one('cylinder', { edge: 0 }), Math.PI * 2 * 1.5 * 2);
    is(one('cone', { edge: 0 }), (Math.PI * 2 * 1.5 * 2) / 3);
    is(solid({ kind: 'ring', id: 'a', name: '', at: [0, 0, 0], size: [6, 2, 6] })!, 2 * Math.PI ** 2 * 2 * 1, 0.012);
    is(tube([[0, 0, 0], [0, 10, 0]], [1, 1], 48), Math.PI * 10 + (4 / 3) * Math.PI, 0.03);
    is(roundBox([2, 2, 2], 0.9), (4 / 3) * Math.PI * 0.9 ** 3 + 0.2 ** 3 + 6 * 0.2 ** 2 * 0.9 + 3 * Math.PI * 0.9 ** 2 * 0.2, 0.06);
  });
  it('pulls up a sketch, also one with corners inwards, downwards, or not at all', () => {
    const L: Vec2[] = [[0, 0], [4, 0], [4, 1], [1, 1], [1, 3], [0, 3]];
    for (const [pull, v] of [[2, 12], [-2, 12], [0, 6 * 0.05]]) {
      const m = solid({ kind: 'sketch', id: 'a', name: '', at: [0, 0, 0], outline: L, pull }, true)!;
      closed(m);
      expect(volume(m)).toBeCloseTo(v, 6);
      closed(solid({ kind: 'sketch', id: 'a', name: '', at: [0, 0, 0], outline: [...L].reverse(), pull })!);
    }
    closed(extrude(ellipse(3, 1), 0, 2, 0.2));
    closed(extrude([[0, 0], [5, 0], [5, 0.02], [0, 0.02]], 0, 2, 0.5)); // too thin for round edges
    expect(volume(extrude(ellipse(2, 2, 96), 0, 3))).toBeCloseTo(Math.PI * 12, 1);
  });
  it('turns a line round into a closed shape, whichever way it was drawn', () => {
    const cup: Vec2[] = [[1, 0], [2, 0], [2, 3], [1, 3]];
    for (const p of [cup, [...cup].reverse()]) { const m = lathe(p); closed(m); expect(volume(m)).toBeCloseTo(Math.PI * 12, 0); }
    const hoop = lathe([[2, 0], [3, 0], [3, 1], [2, 1]], { closed: true, steps: 200 });
    closed(hoop);
    expect(volume(hoop)).toBeCloseTo(Math.PI * 5, 1);
    const part = lathe(cup, { degrees: 90, steps: 200 });
    closed(part);
    expect(volume(part)).toBeCloseTo(Math.PI * 3, 1);
    closed(lathe([[2, 0], [3, 0], [3, 1], [2, 1]], { closed: true, degrees: 200 }));
    closed(solid({ kind: 'spun', id: 'a', name: '', at: [0, 0, 0], profile: [[0, 0], [1.5, 0.4], [0.6, 2], [1.2, 3]], round: 360, soft: true })!);
  });
  it('makes a line of any kind a closed tube', () => {
    const line = (points: number[][], more = {}) => solid({ kind: 'line', id: 'a', name: '', at: [0, 0, 0], points, width: 0.2, ...more } as Thing)!;
    closed(line([[0, 0, 0], [0, 0, 0]]));
    closed(line([[0, 0, 0], [1, 0, 0, 0.5], [1, 1, 0, 1], [1, 1, 1, 0.2]]));
    closed(line([[0, 0, 0], [0, 3, 0], [0, 0, 0.001]], { straight: true }));
    closed(line(Array.from({ length: 300 }, (_, i) => [Math.sin(i / 9), i / 40, Math.cos(i / 9)])));
  });
});

describe('lines drawn by hand', () => {
  const shaky = (p: Vec2[], by = 0.05): Vec2[] => p.map(([x, y]) => [x + (rnd() - 0.5) * by, y + (rnd() - 0.5) * by]);
  it('keeps only the points that matter', () => {
    const p = Array.from({ length: 200 }, (_, i): Vec3 => [i / 10, i < 100 ? 0 : (i - 100) / 10, 0]);
    const s = simplify(p, 0.05);
    expect(s.length).toBeLessThan(5);
    expect([s[0], s.at(-1)]).toEqual([p[0], p.at(-1)]);
  });
  it('closes an outline, drops loops, and turns it the right way', () => {
    const eight = [...ellipse(3, 2, 40), ...ellipse(0.4, 0.4, 20).map(([x, y]): Vec2 => [x + 3.35, -y])];
    const o = closeOutline(eight, 0.02)!;
    expect(selfCross(o)).toBeNull();
    expect(areaOf(o)).toBeGreaterThan(15);
    expect(closeOutline([[0, 0], [1, 0], [2, 0]], 0.02)).toBeNull();
    expect(closeOutline([[0, 0], [1, 1]], 0.02)).toBeNull();
    for (let i = 0; i < 40; i++) expect(selfCross(uncross(Array.from({ length: 24 }, (): Vec2 => [rnd() * 9, rnd() * 9])))).toBeNull();
  });
  it('goes through every point with a soft curve', () => {
    const p: Vec2[] = [[0, 0], [2, 3], [5, 3], [6, 0]], c = curve(p, false);
    for (const q of p) expect(c.some((r) => Math.hypot(r[0] - q[0], r[1] - q[1]) < 1e-9)).toBe(true);
    expect(curve(p, true).length).toBeGreaterThan(c.length);
  });
  it('knows a circle and a box when it sees one', () => {
    const along = (c: Vec2[]) => c.flatMap((a, i): Vec2[] => { const b = c[(i + 1) % c.length]; return Array.from({ length: 12 }, (_, k): Vec2 => [a[0] + ((b[0] - a[0]) * k) / 12, a[1] + ((b[1] - a[1]) * k) / 12]); });
    expect(meant(closeOutline(shaky(ellipse(2, 2, 60)), 0.05)!)?.is).toBe('circle');
    expect(meant(closeOutline(shaky(along([[0, 0], [4, 0], [4, 2], [0, 2]])), 0.05)!)?.is).toBe('rectangle');
    expect(meant(along([[0, 0], [4, 0], [2, 3]]))).toBeNull();
    expect(meant(along([[0, 0], [4, 0], [4, 1], [1, 1], [1, 3], [0, 3]]))).toBeNull();
  });
});

describe('where to look from', () => {
  const s = { w: 800, h: 600 }, views: View[] = [HOME, { to: [1, 2, 3], yaw: -130, pitch: 60, far: 12 }, { to: [0, 0, 0], yaw: 0, pitch: 90, far: 20 }, { to: [4, 0, 1], yaw: 77, pitch: -30, far: 9, flat: true }];
  it('sees a point where the line of sight through it goes', () => {
    for (const v of views) for (let i = 0; i < 40; i++) {
      const [x, y, far] = [rnd() * 800, rnd() * 600, v.flat ? 5000 : 5 + rnd() * 20], r = rayAt(v, s, x, y), p: Vec3 = [0, 1, 2].map((k) => r.from[k] + r.dir[k] * far) as Vec3, q = onScreen(v, s, p);
      near([q.x, q.y], [x, y], 1e-4);
    }
  });
  it('keeps what is under the pointer there while it comes nearer', () => {
    for (const v of views) {
      const r = rayAt(v, s, 620, 140), p: Vec3 = [0, 1, 2].map((k) => r.from[k] + r.dir[k] * (v.flat ? 5000 : 11)) as Vec3, n = onScreen(zoom(v, 0.6, p), s, p);
      near([n.x, n.y], [620, 140], 1e-4);
    }
  });
  it('goes round another point without a jump', () => {
    for (const v of views) {
      const p: Vec3 = [1, 0.5, -1], n = lookAt(v, p);
      if (!v.flat) near(eye(n), eye(v), 1e-9);
      for (const q of [[0, 0, 0], [2, 1, 1]] as Vec3[]) { const [a, b] = [onScreen(v, s, q), onScreen(n, s, q)]; near([a.x, a.y], [b.x, b.y], 1e-6); }
    }
    expect(orbit(HOME, 0, 9999).pitch).toBe(90);
  });
  it('stands where everything is seen, and not further away', () => {
    const pts: Vec3[] = [[0, 0, 0], [10, 0, 0], [0, 6, 0], [3, 2, 8], [-4, 1, 2]];
    for (const v of views) for (const scr of [s, { w: 300, h: 700 }]) {
      const n = fit(v, pts, scr, 0.8), on = pts.map((p) => onScreen(n, scr, p));
      const x = on.map((p) => Math.abs(p.x / scr.w - 0.5) * 2), y = on.map((p) => Math.abs(p.y / scr.h - 0.5) * 2);
      expect(Math.max(...x, ...y)).toBeLessThan(0.815);
      expect(Math.max(...x, ...y)).toBeGreaterThan(0.72);
      near(axes(n).back, axes(v).back, 1e-9);
    }
  });
  it('takes the short way round to another view', () => {
    const a = { ...HOME, yaw: 170 }, b = { ...HOME, yaw: -170 };
    expect(between(a, b, 0.5).yaw).toBeCloseTo(180, 5);
    expect(sameView(between(a, b, 1), b)).toBe(true);
    expect(sameView(between(a, b, 0), a)).toBe(true);
  });
  it('finds places on sheets and along lines', () => {
    const r = rayAt(HOME, s, 400, 300);
    near(onSheet(r, HOME.to, [0, 0, 1])!, HOME.to, 1e-9);
    expect(onSheet({ from: [0, 1, 0], dir: [1, 0, 0] }, [0, 0, 0], [0, 1, 0])).toBeNull();
    expect(onSheet({ from: [0, 1, 0], dir: [0, 1, 0] }, [0, 0, 0], [0, 1, 0])).toBeNull();
    expect(alongLine({ from: [3, 5, 9], dir: [0, 0, -1] }, [0, 5, 0], [1, 0, 0])).toBeCloseTo(3);
    expect(alongLine({ from: [3, 5, 9], dir: [1, 0, 0] }, [0, 5, 0], [1, 0, 0])).toBeNull();
  });
});

describe('snapping', () => {
  it('goes to the nearest step, or nowhere when it is off', () => {
    expect([snap(1.26, 0.5), snap(1.24, 0.5), snap(-0.3, 0.5), snap(1.234, 0)]).toEqual([1.5, 1, -0.5, 1.234]);
  });
  it('lines up edges with edges and middles with middles, the nearest first', () => {
    const others = [{ min: 0, max: 4 }, { min: 10, max: 11 }];
    near([lineUp({ min: 4.1, max: 6.1 }, others, 0.3)!.by, lineUp({ min: 4.1, max: 6.1 }, others, 0.3)!.at], [-0.1, 4]);
    near([lineUp({ min: 1.1, max: 3.1 }, others, 0.3)!.by, lineUp({ min: 1.1, max: 3.1 }, others, 0.3)!.at], [-0.1, 2]);
    near([lineUp({ min: 7, max: 9.8 }, others, 0.3)!.by], [0.2]);
    expect(lineUp({ min: 5, max: 6 }, others, 0.3)).toBeNull();
  });
});

describe('what can be done to a drawing', () => {
  it('gives every thing a number and a name of its own', () => {
    const { scene, ids } = drawing(box([0, 1, 0]), box([5, 1, 0]), { kind: 'ball', at: [0, 5, 0], size: [2, 2, 2] });
    expect(ids).toEqual(['t1', 't2', 't3']);
    expect(scene.things.map((t) => t.name)).toEqual(['Box', 'Box 2', 'Ball']);
    expect(contents(scene)).toBe('Box, Box 2 and Ball');
    expect(EMPTY.things).toEqual([]);
  });
  it('moves and turns, alone and together', () => {
    const { scene, ids } = drawing(box([1, 1, 0]), box([-1, 1, 0]));
    expect(find(move(scene, [ids[0]], [0.5, 0, 2]), ids[0])!.thing.at).toEqual([1.5, 1, 2]);
    expect(move(scene, ids, [0, 0, 0])).toBe(scene);
    const t = turn(scene, ids, around([0, 1, 0], 90));
    expect(find(t, ids[0])!.thing).toMatchObject({ at: [0, 1, -1], turn: [0, 90, 0] });
    expect(turn(t, ids, around([0, 1, 0], -90))).toEqual(scene);
    expect(move(setFlag(scene, ids, 'locked', true), ids, [1, 1, 1]).things.map((x) => x.at)).toEqual([[1, 1, 0], [-1, 1, 0]]);
  });
  it('knows how much room a thing takes, however it is turned', () => {
    const { scene, ids } = drawing(box([0, 0, 0], [2, 4, 2], { turn: [0, 0, 90] }), { kind: 'ball', at: [10, 0, 0], size: [2, 4, 2], turn: [0, 30, 45] }, { kind: 'cylinder', at: [20, 0, 0], size: [2, 6, 2], turn: [90, 0, 0] });
    near(sizeOf(roomOf(scene, [ids[0]])!), [4, 2, 2]);
    const tilted = Math.sqrt(2 * (1 + 4)); // an egg at 45 degrees
    near([sizeOf(roomOf(scene, [ids[1]])!)[1]], [tilted]);
    near(sizeOf(roomOf(scene, [ids[2]])!), [2, 2, 6], 0.02);
  });
  it('grows from the side that is held', () => {
    const { scene, ids: [id] } = drawing(box([0, 1, 0]));
    expect(find(resize(scene, id, [1, 2, 1], [0, -1, 0]), id)!.thing).toMatchObject({ at: [0, 2, 0], size: [2, 4, 2] });
    expect(find(setSize(scene, id, 1, 5), id)!.thing).toMatchObject({ at: [0, 2.5, 0], size: [2, 5, 2] });
    expect(find(setSize(scene, id, 0, 5), id)!.thing).toMatchObject({ at: [0, 1, 0], size: [5, 2, 2] });
    const flat = drawing({ kind: 'sketch', at: [1, 0, 1], turn: [-90, 0, 0], outline: [[0, 0], [2, 0], [2, 2], [0, 2]], pull: 1 }), k = flat.ids[0];
    near(roomOf(setSize(flat.scene, k, 2, 3), [k])!.max, [3, 3, 1]);
    near(roomOf(setSize(flat.scene, k, 2, 3), [k])!.min, [1, 0, -1]);
    const both = drawing(box([-2, 1, 0]), box([2, 1, 0]));
    near(sizeOf(roomOf(resizeAll(both.scene, both.ids, 2, [0, 0, 0]), both.ids)!), [12, 4, 4]);
  });
  it('groups, moves the group, changes one inside it, and takes it apart without moving anything', () => {
    const { scene, ids } = drawing(box([1, 1, 0]), { kind: 'cone', at: [1, 3, 0], size: [1, 2, 1], turn: [0, 0, 20] }, box([9, 1, 9]));
    const g = group(scene, ids.slice(0, 2))!, r = roomOf(scene, ids.slice(0, 2))!;
    expect(g.scene.things.map((t) => t.kind)).toEqual(['group', 'box']);
    near([...roomOf(g.scene, [g.id])!.min, ...roomOf(g.scene, [g.id])!.max], [...r.min, ...r.max]);
    const t = turn(g.scene, [g.id], around([0, 1, 0], 90)), was = roomOf(t, [ids[0]])!;
    // One thing inside a turned group still moves the way it is told.
    near(roomOf(move(t, [ids[0]], [0, 0, 3]), [ids[0]])!.min, [was.min[0], was.min[1], was.min[2] + 3]);
    const u = ungroup(t, [g.id]);
    expect(u.ids).toEqual(ids.slice(0, 2));
    near(roomOf(u.scene, [ids[0]])!.min, was.min, 0.01);
    expect(ungroup(g.scene, [g.id]).scene.things.map((x) => x.at)).toEqual([[1, 1, 0], [1, 3, 0], [9, 1, 9]]);
    expect(group(scene, [ids[0]])).toBeNull();
    expect(group(g.scene, [ids[0], ids[2]])!.scene.things).toHaveLength(1); // the whole group comes along
    near(sizeOf(roomOf(resize(g.scene, g.id, [2, 2, 2]), [g.id])!), sizeOf(r).map((v) => v * 2), 0.02);
  });
  it('copies with new numbers, and labels go with what they belong to', () => {
    const a = drawing(box([0, 1, 0])), b = insert(a.scene, [{ kind: 'label', at: [0, 4, 0], text: 'Top', size: 0.6, tip: [0, 2, 0], on: a.ids[0] }]);
    const m = move(b.scene, a.ids, [1, 0, 0]);
    expect(m.things[1]).toMatchObject({ at: [1, 4, 0], tip: [1, 2, 0] });
    const alone = move(b.scene, b.ids, [1, 0, 0]);
    expect(alone.things[0].at).toEqual([0, 1, 0]);
    const d = duplicate(b.scene, a.ids, [3, 0, 0]);
    expect(d.ids).toEqual(['t3']);
    expect(d.scene.things[3]).toMatchObject({ kind: 'label', on: 't3', at: [3, 4, 0], tip: [3, 2, 0] });
    expect(new Set([...walk(d.scene.things)].map((f) => f.thing.id)).size).toBe(4);
    expect('on' in remove(b.scene, a.ids).things[0]).toBe(false); // the words stay
    expect(taken(b.scene, a.ids)).toHaveLength(2);
  });
  it('removes things, and groups that are left empty', () => {
    const { scene, ids } = drawing(box([0, 1, 0]), box([4, 1, 0])), g = group(scene, ids)!;
    expect(remove(g.scene, [ids[0]]).things).toHaveLength(1);
    expect(remove(g.scene, ids).things).toEqual([]);
    expect(remove(setFlag(scene, [ids[0]], 'locked', true), ids).things).toHaveLength(1);
    expect(remove(scene, ['nothing'])).toBe(scene);
  });
  it('drops things on the ground or on what is under them', () => {
    const { scene, ids } = drawing(box([0, 1, 0]), box([0.5, 9, 0.5]), box([8, -4, 0]));
    expect(drop(scene, [ids[1]]).things[1].at).toEqual([0.5, 3, 0.5]);
    expect(drop(scene, [ids[2]]).things[2].at).toEqual([8, 1, 0]);
    expect(drop(scene, [ids[0]])).toBe(scene);
  });
  it('colours a group all the way down', () => {
    const { scene, ids } = drawing(box([0, 1, 0]), box([4, 1, 0])), g = group(scene, ids)!;
    const p = setLook(paint(g.scene, [g.id], 'rose'), [g.id], 'metal');
    expect([...walk(p.things)].map((f) => [f.thing.color, f.thing.look])).toEqual([[undefined, undefined], ['rose', 'metal'], ['rose', 'metal']]);
    expect('look' in find(setLook(p, [ids[0]], 'matte'), ids[0])!.thing).toBe(false);
  });
});

/** A drawing with everything in it, put together by chance. */
function wild(n: number): Scene {
  let s: Scene = EMPTY;
  const v = (k = 10): Vec3 => [rnd() * k - k / 2, rnd() * k - k / 2, rnd() * k - k / 2].map((x) => Math.round(x * 1000) / 1000) as Vec3, size = (): Vec3 => v().map((x) => Math.abs(x) + 0.1).map((x) => Math.round(x * 1000) / 1000) as Vec3;
  for (let i = 0; i < n; i++) {
    const k = Math.floor(rnd() * 9), look = rnd() < 0.3 ? { look: 'metal' as const } : {}, color = ['cyan', 'rose', '#12ab9f'][Math.floor(rnd() * 3)];
    const t: NewThing[] = k < 3 ? [{ kind: SHAPES[Math.floor(rnd() * SHAPES.length)], at: v(), size: size(), color, ...look }]
      : k === 3 ? [{ kind: 'line', at: v(), width: 0.2, color, points: Array.from({ length: 12 }, () => (rnd() < 0.5 ? v() : [...v(), 0.5])) as never }]
        : k === 4 ? [{ kind: 'sketch', at: v(), outline: [[0, 0], [3, 0.5], [2, 2.25]], pull: 1.5, color, soft: true }]
          : k === 5 ? [{ kind: 'spun', at: v(), profile: [[1, 0], [2, 1], [0.5, 3]], round: 270, color }]
            : k === 6 ? [{ kind: 'label', at: v(), text: 'θ = 10° — “swing” </script>', size: 0.5, tip: v(), color }]
              : k === 7 ? [{ kind: 'lamp', at: v(), power: 1.5, color }] : [{ kind: 'model', at: v(), size: size(), file: 'gear (2).glb' }];
    s = insert(s, t).scene;
    const ids = [...walk(s.things)].map((f) => f.thing.id), some = ids.filter(() => rnd() < 0.3), r = rnd();
    if (r < 0.2) s = group(s, some)?.scene ?? s;
    else if (r < 0.35) s = turn(s, some, around(v(), rnd() * 360));
    else if (r < 0.45) s = resizeAll(s, some, 0.5 + rnd(), v());
    else if (r < 0.5) s = ungroup(s, some).scene;
    else if (r < 0.55) s = duplicate(s, some, v()).scene;
    else if (r < 0.6) s = setFlag(s, some, rnd() < 0.5 ? 'hidden' : 'locked', true);
    else if (r < 0.65) s = remove(s, some.slice(0, 2));
    else if (r < 0.7) s = drop(s, some);
  }
  return { ...s, camera: { to: [1, 2, 3], yaw: 20.5, pitch: 10, far: 30 }, views: [{ name: 'From the front', view: { to: [0, 0, 0], yaw: 0, pitch: 0, far: 9, flat: true } }] };
}

describe('undo', () => {
  it('takes back everything, step by step, and does it again', () => {
    let s = EMPTY, t = 0;
    const steps = new Steps(s, () => (t += 5000)), all = [writeScene(s)];
    for (let i = 0; i < 60; i++) {
      const next = i % 7 === 3 ? { ...s, light: { ...s.light, angle: i } } : i % 11 === 5 ? { ...s, views: [...s.views, { name: `${i}`, view: HOME }] } : i % 5 === 4 ? turn(s, s.things.slice(0, 3).map((x) => x.id), quatOf([0, i, 0])) : insert(s, [box([i, 1, 0])]).scene;
      if (next === s) continue;
      s = next;
      steps.add(s, [], `step ${i}`);
      all.push(writeScene(s));
    }
    for (let i = all.length - 2; i >= 0; i--) expect(writeScene(steps.undo()!.scene)).toBe(all[i]);
    expect(steps.undo()).toBeNull();
    for (let i = 1; i < all.length; i++) expect(writeScene(steps.redo()!.scene)).toBe(all[i]);
    expect(steps.redo()).toBeNull();
  });
  it('joins the letters of one number, brings back what was selected, and forgets what was undone', () => {
    let t = 0;
    const a = drawing(box([0, 1, 0])), steps = new Steps(EMPTY, () => (t += 100));
    steps.add(a.scene, a.ids, 'Box');
    for (const w of [1, 12, 12.5]) steps.add(setSize(a.scene, a.ids[0], 0, w), a.ids, 'Size', 'size:0');
    expect(steps.back).toBe('Size');
    expect(steps.undo()).toMatchObject({ scene: a.scene, picked: a.ids });
    expect(steps.forward).toBe('Size');
    steps.add(move(a.scene, a.ids, [1, 0, 0]), a.ids, 'Move');
    expect(steps.forward).toBeNull();
    expect(steps.undo()!.scene).toBe(a.scene);
    expect(steps.undo()!.scene).toBe(EMPTY);
  });
});

describe('the file', () => {
  it('opens and saves without changing a letter, whatever is in it', () => {
    for (let i = 0; i < 60; i++) {
      const s = wild(14), text = writeScene(s), r = readScene(text);
      expect(r.odd).toBe(0);
      expect(r.scene).toEqual(JSON.parse(JSON.stringify(s)));
      expect(writeScene(r.scene)).toBe(text);
    }
  });
  it('can be read by people: one thing is one line', () => {
    const { scene, ids } = drawing(box([0, 1, 0], [2, 2, 2], { color: 'cyan' }), box([4, 1, 0]));
    expect(writeScene(scene)).toBe(`{
  "v": 1,
  "unit": "cm",
  "light": {"mood":"studio","angle":40,"height":52,"power":1,"shadows":true},
  "back": "clear",
  "things": [
    {"kind":"box","id":"t1","name":"Box","at":[0,1,0],"size":[2,2,2],"color":"cyan"},
    {"kind":"box","id":"t2","name":"Box 2","at":[4,1,0],"size":[2,2,2]}
  ]
}
`);
    expect(writeScene(group(scene, ids)!.scene)).toContain('"name":"Group","at":[2,1,0],"things":[\n      {"kind":"box","id":"t1"');
  });
  it('keeps what it does not know, and what is damaged', () => {
    const text = '{"v":1,"things":[{"kind":"box","id":"a","at":[0,1,0],"size":[2,2,2],"weight":5},{"kind":"cloud","puffs":[1,2]},{"kind":"ball","at":[0,null,0],"size":[1,1,1]},7],"music":"none"}';
    const { scene, odd } = readScene(text), again = JSON.parse(writeScene(scene));
    expect(odd).toBe(3);
    expect(again.music).toBe('none');
    expect(again.things).toEqual([{ kind: 'box', id: 'a', name: 'Box', at: [0, 1, 0], size: [2, 2, 2], weight: 5 }, { kind: 'cloud', puffs: [1, 2] }, { kind: 'ball', at: [0, null, 0], size: [1, 1, 1] }, 7]);
    const later = readScene('{"v":3,"things":[]}');
    expect(later.newer).toBe(true);
    expect(JSON.parse(writeScene(later.scene)).v).toBe(3);
  });
  it('says no to what is not a drawing, and to more than a window can hold', () => {
    for (const bad of ['', '{', '[]', '{"things":[]}', '{"v":1}']) expect(() => readScene(bad)).toThrow(BadDrawing);
    expect(() => readScene(JSON.stringify({ v: 1, things: Array(6000).fill({ kind: 'box', at: [0, 0, 0], size: [1, 1, 1] }) }))).toThrow(/too many/);
    const line = { kind: 'line', at: [0, 0, 0], width: 1, points: Array(20_000).fill([0, 0, 0]) };
    expect(() => readScene(JSON.stringify({ v: 1, things: Array(30).fill(line) }))).toThrow(/too many points/);
    let deep: unknown = { kind: 'box', at: [0, 0, 0], size: [1, 1, 1] };
    for (let i = 0; i < 40; i++) deep = { kind: 'group', at: [0, 0, 0], things: [deep] };
    expect(readScene(JSON.stringify({ v: 1, things: [deep] })).odd).toBe(1);
  });
  it('never names a file outside the page, and two things never have the same number', () => {
    const at = [0, 0, 0], size = [1, 1, 1];
    for (const file of ['../x.glb', 'a/b.glb', 'C:\\x.glb', '.hidden.glb', '', 5]) expect(readScene(JSON.stringify({ v: 1, things: [{ kind: 'model', at, size, file }] })).odd).toBe(1);
    const { scene } = readScene(JSON.stringify({ v: 1, things: [{ kind: 'box', id: 'a', at, size }, { kind: 'box', id: 'a', at, size }, { kind: 'box', id: '__proto__', at, size, __proto__: { x: 1 } }] }));
    expect(new Set(scene.things.map((t) => t.id)).size).toBe(3);
    expect(({} as { x?: number }).x).toBeUndefined();
  });
  it('names its model files, and follows them to other names', () => {
    const { scene } = drawing({ kind: 'model', at: [0, 0, 0], size: [1, 1, 1], file: 'gear.glb' }, { kind: 'model', at: [5, 0, 0], size: [1, 1, 1], file: 'cup.stl' });
    const text = writeScene(group(scene, ['t1', 't2'])!.scene);
    expect(modelsNamed(text)).toEqual(['gear.glb', 'cup.stl']);
    expect(modelsNamed(renameModels(text, new Map([['gear.glb', 'gear (2).glb']])))).toEqual(['gear (2).glb', 'cup.stl']);
    expect(modelsNamed('nonsense')).toEqual([]);
  });
});
