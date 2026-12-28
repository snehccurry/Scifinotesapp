// @vitest-environment happy-dom
// What the mouse, a finger and the keyboard do in the 3D studio, with a stage that only knows where things are.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/core/app';
import { WebHost } from '../../src/core/host';
import { MemoryStorage } from '../../src/storage/memory';
import { fit, HOME, onScreen, rayAt, type View } from '../../src/features/studio3d/camera';
import { Hands } from '../../src/features/studio3d/hands';
import { middle, sizeOf, type Vec3 } from '../../src/features/studio3d/maths';
import { EMPTY, find, insert, room, roomOf, seenPoints, type Label, type Line, type NewThing, type Scene, type Shape, type Sketch } from '../../src/features/studio3d/model';
import type { Hit, Stage } from '../../src/features/studio3d/stage';
import { Studio } from '../../src/features/studio3d/state';

const W = 800, H = 600;
/** Finds things by the boxes around them. */
class Still {
  w = W; h = H; ghost: unknown = null; canvas = document.createElement('canvas');
  constructor(private s: () => Studio, public view: View = HOME) {}
  get goal() { return this.view; }
  get scene() { return this.s().now; }
  setView(v: View) { this.view = v; this.s().view.value = v; }
  glide(v: View) { this.setView(v); }
  stop() {} letGo() {} draw() {} setSheet() {} mark() {} show() {}
  setGhost(t: unknown) { this.ghost = t; }
  points(_v?: View, _s?: boolean, only?: string[]) { return seenPoints(this.scene, only); }
  all(v: View, only?: string[], r = 0.7) { return fit(v, this.points(v, false, only), { w: W, h: H }, r); }
  plate(): [number, number] { return [1, 0.4]; }
  pick(x: number, y: number, _spread?: number, not?: (id: string) => boolean): Hit | null {
    const r = rayAt(this.view, { w: W, h: H }, x, y);
    let best: (Hit & { t: number }) | null = null;
    for (const t of this.scene.things) {
      const b = t.hidden || not?.(t.id) ? null : room(t);
      if (!b) continue;
      let near = -Infinity, far = Infinity, axis = 0;
      for (let i = 0; i < 3; i++) {
        const [a, c] = [(b.min[i] - r.from[i]) / r.dir[i], (b.max[i] - r.from[i]) / r.dir[i]].sort((p, q) => p - q);
        if (a > near) { near = a; axis = i; }
        far = Math.min(far, c);
      }
      if (near > far || near < 0 || (best && best.t < near)) continue;
      const n: Vec3 = [0, 0, 0]; n[axis] = -Math.sign(r.dir[axis]);
      const inner = t.kind === 'group' ? t.things[0].id : t.id;
      best = { t: near, id: inner, top: t.id, normal: n, at: [0, 1, 2].map((i) => r.from[i] + r.dir[i] * near) as Vec3 };
    }
    return best;
  }
}

let app: App, s: Studio, hands: Hands, stage: Still, host: HTMLElement;
const start = async (scene: Scene = EMPTY) => {
  app = new App(new MemoryStorage(), new WebHost());
  s = new Studio(app, scene);
  stage = new Still(() => s);
  s.stage = stage as unknown as Stage;
  s.screen.value = { w: W, h: H };
  host = document.createElement('div');
  host.getBoundingClientRect = () => new DOMRect(0, 0, W, H);
  hands = new Hands(s, host);
  s.hands = hands;
};
beforeEach(() => start());

const ev = (x: number, y: number, o: Record<string, unknown> = {}) => ({ clientX: x, clientY: y, button: 0, pointerId: 1, pointerType: 'mouse', pressure: 0.5, altKey: false, shiftKey: false, ctrlKey: false, metaKey: false, currentTarget: null, ...o }) as unknown as PointerEvent;
const px = (p: Vec3) => { const q = onScreen(stage.view, { w: W, h: H }, p); return [q.x, q.y] as [number, number]; };
const drag = (points: [number, number][], o: Record<string, unknown> = {}) => { hands.down(ev(...points[0], o)); for (const p of points.slice(1)) hands.moved(ev(...p, o)); hands.up(ev(...points.at(-1)!, o)); };
const click = (p: Vec3, o: Record<string, unknown> = {}) => { hands.down(ev(...px(p), o)); hands.up(ev(...px(p), o)); };
const box = (at: Vec3, more: Partial<Shape> = {}): NewThing => ({ kind: 'box', at, size: [2, 2, 2], ...more });
const only = <T>() => { expect(s.now.things).toHaveLength(1); return s.now.things[0] as T; };

describe('placing a shape', () => {
  it('one click stands it on the ground, on the grid, and selects it', () => {
    s.use('shape', 'box');
    click([1.1, 0, 0.9]);
    const b = only<Shape>();
    expect(b.size).toEqual([3, 3, 3]);
    expect(room(b)!.min[1]).toBeCloseTo(0, 6);
    expect(room(b)!.min.map((v) => (v * 2) % 1)).toEqual([0, 0, 0].map(() => expect.closeTo(0, 6)));
    expect([s.picked.value, s.tool.value.id]).toEqual([[b.id], 'select']);
  });
  it('a click on top of a thing puts it there', async () => {
    await start(insert(EMPTY, [box([0, 1, 0])]).scene);
    s.use('shape', 'cylinder');
    click([0, 2, 0]);
    expect(room(s.now.things[1])!.min[1]).toBeCloseTo(2, 6);
  });
  it('dragging says how big its base is', () => {
    s.use('shape', 'box');
    drag([px([0, 0, 0]), px([2, 0, 1]), px([4, 0, 3])]);
    expect(only<Shape>().size.map((v) => Math.round(v * 2) / 2)).toEqual([4, 3, 3]);
  });
  it('from the keyboard it finds a free place', () => {
    hands.addHere('box');
    hands.addHere('box');
    const [a, b] = s.now.things.map((t) => room(t)!);
    expect(a.max[0] <= b.min[0] || b.max[0] <= a.min[0] || a.max[2] <= b.min[2] || b.max[2] <= a.min[2]).toBe(true);
  });
  it('Escape in the middle leaves nothing', () => {
    s.use('shape', 'box');
    hands.down(ev(...px([0, 0, 0]))); hands.moved(ev(...px([3, 0, 3])));
    expect(s.scene.value.things).toHaveLength(1);
    expect(hands.stopDrag()).toBe(true);
    expect([s.scene.value.things.length, s.steps.back]).toEqual([0, null]);
    hands.up(ev(...px([3, 0, 3])));
    expect(s.now.things).toHaveLength(0);
  });
});

describe('a sketch that is pulled up', () => {
  const round = (r: number, wobble = 0): [number, number][] => Array.from({ length: 40 }, (_, i) => px([Math.cos((i / 39) * 6.2) * (r + wobble * Math.sin(i * 2.1)), 0, Math.sin((i / 39) * 6.2) * (r + wobble * Math.sin(i * 2.1))]));
  it('nearly a circle becomes one, and Undo brings the hand-drawn line back', () => {
    s.use('pull');
    drag(round(2, 0.04));
    const t = only<Sketch>();
    expect(t.kind).toBe('sketch');
    expect(t.outline.length).toBe(72);
    expect(s.steps.back).toBe('Make it a circle');
    const size = sizeOf(room(t)!);
    expect(size[0]).toBeGreaterThan(3.8); expect(size[0]).toBeLessThan(4.3); expect(size[1]).toBeCloseTo(1.5, 6);
    s.undo();
    expect(only<Sketch>().outline.length).not.toBe(72);
    s.undo();
    expect(s.now.things).toHaveLength(0);
  });
  it('a rectangle lies on the grid', () => {
    s.use('pull'); s.outline.value = 'box';
    drag([px([0, 0, 0]), px([2, 0, 1.5]), px([4.1, 0, 2.9])]);
    const b = room(only<Sketch>())!;
    expect([...b.min, ...b.max].map((v) => Math.round(v * 100) / 100 + 0)).toEqual([0, 0, 0, 4, 1.5, 3]);
  });
  it('the yellow arrow makes it higher, in steps, also down through the ground', () => {
    s.use('pull'); s.outline.value = 'box';
    drag([px([0, 0, 0]), px([2, 0, 2]), px([4, 0, 2])]);
    const id = only<Sketch>().id, from = px([2, 1.5, 1]), to = px([2, 4.1, 1]);
    hands.begin(hands.pulling(id, hands.point(ev(...from))), ev(...from)); hands.moved(ev(...to)); hands.up(ev(...to));
    expect(only<Sketch>().pull).toBe(4);
    hands.begin(hands.pulling(id, hands.point(ev(...to))), ev(...to)); hands.moved(ev(...px([2, -2, 1]))); hands.up(ev(...px([2, -2, 1])));
    expect(only<Sketch>().pull).toBe(-2);
  });
  it('a rectangle without any depth is not kept, and leaves nothing on the screen', () => {
    s.use('pull'); s.outline.value = 'box';
    drag([px([0, 0, 0]), px([2, 0, 0]), px([4, 0, 0.1])]);
    expect([s.now.things.length, s.read.value, s.live.value, s.steps.back]).toEqual([0, null, null, null]);
    expect(s.said.value).toMatch(/opposite/);
  });
  it('a line that goes nowhere is not kept, and says why', () => {
    s.use('pull');
    drag([[400, 300], [402, 301]]);
    expect(s.now.things).toHaveLength(0);
    expect(s.said.value).toMatch(/Draw round a shape/);
  });
});

it('a line beside the yellow one is turned round and stands on the ground', () => {
  s.use('spin');
  const { at, right } = s.spinSheet.value, p = (r: number, y: number) => px([at[0] + right[0] * r, at[1] + y, at[2] + right[2] * r]);
  drag([p(1, 0), p(1.5, 0.5), p(1.6, 1.2), p(1.2, 2), p(0.8, 2.8), p(1.1, 3.6), p(1.3, 4)]);
  const b = room(only())!;
  expect(b.min[1]).toBeCloseTo(0, 2);
  expect(sizeOf(b)[1]).toBeGreaterThan(3.7);
  expect(sizeOf(b)[0]).toBeCloseTo(sizeOf(b)[2], 1);
});

it('the spin tool goes to a free place, and back again', async () => {
  await start(insert(EMPTY, [box([0, 1, 0])]).scene);
  const was = stage.view;
  s.use('spin');
  expect(stage.view).not.toEqual(was);
  expect(Math.hypot(s.spinSheet.value.at[0], s.spinSheet.value.at[2])).toBeGreaterThan(2);
  s.use('select');
  expect(stage.view).toEqual(was);
  s.use('spin');
  const { at, right } = s.spinSheet.value, p = (r: number, y: number) => px([at[0] + right[0] * r, at[1] + y, at[2] + right[2] * r]);
  drag([p(1, 2), p(1.5, 2.5), p(1.2, 4), p(1.3, 5)]);
  expect(room(s.now.things[1])!.min[1]).toBeCloseTo(0, 6); // drawn in the air, it still stands on the ground
  for (const t of s.now.things) { const q = onScreen(stage.view, { w: W, h: H }, middle(room(t)!)); expect(q.x > 0 && q.x < W && q.y > 0 && q.y < H && q.depth > 0).toBe(true); }
});

describe('lines', () => {
  it('of one go belong together, and each is a step', () => {
    s.use('draw');
    drag([[200, 150], [260, 180], [320, 150]]);
    drag([[200, 250], [260, 280], [320, 250]]);
    const g = only<{ kind: 'group'; things: Line[] }>();
    expect([g.kind, g.things.length]).toEqual(['group', 2]);
    s.undo();
    expect(only<{ things: Line[] }>().things).toHaveLength(1);
    s.undo();
    expect(s.now.things).toHaveLength(0);
    s.redo(); s.redo();
    expect(only<{ things: Line[] }>().things).toHaveLength(2);
  });
  it('a new one starts exactly on the end of another', () => {
    s.use('draw'); s.lineKind.value = 'straight'; s.drawAt('ground');
    drag([px([0, 0, 0]), px([3, 0, 0])]);
    const near = px([3, 0.09, 0]);
    drag([[near[0] + 5, near[1] + 4], px([3, 0, 3])]);
    const g = only<{ at: Vec3; things: Line[] }>(), end = (l: Line, i: number) => { const f = find(s.now, l.id)!, p = l.points.at(i)!; return [0, 1, 2].map((k) => g.at[k] + f.thing.at[k] + p[k]); };
    expect(end(g.things[1], 0)).toEqual(end(g.things[0], -1).map((v) => expect.closeTo(v, 2)));
  });
  it('on the sheet in front, a line that would go under the ground lies on it', () => {
    s.use('draw');
    drag([[400, 200], [410, 320], [420, 420], [430, 520], [440, 590]]);
    expect(roomOf(s.now, [s.now.things[0].id])!.min[1]).toBeGreaterThan(-0.05);
  });
  it('a pen that presses harder draws a thicker line', () => {
    s.use('draw');
    const pen = { pointerType: 'pen' };
    hands.down(ev(200, 200, { ...pen, pressure: 0.1 }));
    for (let i = 1; i <= 20; i++) hands.moved(ev(200 + i * 10, 200 + (i % 3), { ...pen, pressure: 0.1 + i * 0.04 }));
    hands.up(ev(400, 200, pen));
    const l = only<{ things: Line[] }>().things[0], w = l.points.map((p) => p[3] ?? 1);
    expect(w.at(-2)!).toBeGreaterThan(w[0] * 2);
  });
  it('a flat one that goes round can be filled and pulled up', () => {
    s.use('draw'); s.drawAt('ground');
    drag(Array.from({ length: 30 }, (_, i) => px([Math.cos(i / 4.75) * 2, 0, Math.sin(i / 4.75) * 2])));
    expect(hands.solidFrom(only<{ things: Line[] }>().things[0].id)).toBe(true);
    expect(s.now.things.some((t) => t.kind === 'sketch') || (s.now.things[0].kind === 'group' && s.now.things[0].things.some((t) => t.kind === 'sketch'))).toBe(true);
  });
});

describe('moving', () => {
  beforeEach(() => start(insert(EMPTY, [box([0, 1, 0]), box([6, 1, 0])]).scene));
  it('drags along the ground in steps', () => {
    const top: Vec3 = [0, 2, 0], [x, y] = px(top);
    drag([[x, y], px([1, 2, 1]), px([-1.4, 2, 3.1])]);
    expect(s.now.things[0].at).toEqual([-1.5, 1, 3]);
    expect(s.steps.back).toBe('Move');
  });
  it('lines up with another thing, and shows it', () => {
    s.habits.value = { ...s.habits.value, step: 0 };
    s.pick([s.now.things[1].id]);
    const p = hands.point(ev(...px([6, 1, 0])));
    hands.begin(hands.sliding(0, [6, 1, 0], p), ev(...px([6, 1, 0]))); hands.moved(ev(...px([2.06, 1, 0])));
    expect(s.guides.value).toHaveLength(1);
    hands.up(ev(...px([2.06, 1, 0])));
    expect(s.now.things[1].at[0]).toBe(2); // side by side: its left side is where the right side of the first one is
  });
  it('Alt moves freely', () => {
    drag([px([0, 2, 0]), px([1, 2, 0]), px([1.23, 2, 0.31])], { altKey: true });
    expect(s.now.things[0].at.map((v) => Math.round(v * 100) / 100)).toEqual([1.23, 1, 0.31]);
  });
  it('Ctrl pulls out a copy', () => {
    drag([px([0, 2, 0]), px([1, 2, 1]), px([0, 2, 4])], { ctrlKey: true });
    expect(s.now.things).toHaveLength(3);
    expect(s.now.things[0].at).toEqual([0, 1, 0]);
    expect(s.now.things[2].at).toEqual([0, 1, 4]);
  });
  it('a press that hardly moves only selects', () => {
    drag([px([0, 2, 0]), [px([0, 2, 0])[0] + 2, px([0, 2, 0])[1] + 1]]);
    expect([s.now.things[0].at, s.picked.value, s.steps.back]).toEqual([[0, 1, 0], [s.now.things[0].id], null]);
  });
  it('something locked stays, and the view turns instead', () => {
    s.flag('locked', true, [s.now.things[0].id]);
    const was = stage.view;
    drag([px([0, 2, 0]), px([2, 2, 2]), px([3, 2, 3])]);
    expect(s.now.things[0].at).toEqual([0, 1, 0]);
    expect(stage.view).not.toEqual(was);
  });
  it('arrow keys go the way they look', () => {
    s.pick([s.now.things[0].id]);
    const [x0, y0] = px(s.now.things[0].at);
    hands.step('right', false);
    expect(px(s.now.things[0].at)[0]).toBeGreaterThan(x0);
    hands.step('left', false); hands.step('up', false);
    expect(px(s.now.things[0].at)[1]).toBeLessThan(y0);
    hands.step('higher', true);
    expect(s.now.things[0].at[1]).toBeCloseTo(1.1, 6);
  });
  it('turns by 15 degrees, and grows from its underside', () => {
    s.pick([s.now.things[0].id]);
    s.turnBy([0, 1, 0], 15);
    expect(s.now.things[0].turn).toEqual([0, 15, 0]);
    s.grow(2);
    const b = room(s.now.things[0])!;
    expect([b.min[1], b.max[1]].map((v) => Math.round(v * 1000) / 1000)).toEqual([0, 4]);
  });
  it('Shift and a box select what is inside it', () => {
    drag([[5, 5], [300, 300], [795, 595]], { shiftKey: true });
    expect(s.picked.value).toHaveLength(2);
  });
});

describe('looking around', () => {
  it('beside things, with two fingers, and never changes the drawing', async () => {
    await start(insert(EMPTY, [box([0, 1, 0])]).scene);
    const v = stage.view;
    drag([[20, 580], [80, 560], [140, 540]]);
    expect(stage.view.yaw).not.toBe(v.yaw);
    const far = stage.view.far, finger = (id: number) => ({ pointerType: 'touch', pointerId: id });
    hands.down(ev(300, 300, finger(1))); hands.down(ev(400, 300, finger(2)));
    hands.moved(ev(200, 300, finger(1))); hands.moved(ev(500, 300, finger(2)));
    hands.up(ev(200, 300, finger(1))); hands.up(ev(500, 300, finger(2)));
    expect(stage.view.far).toBeLessThan(far * 0.5);
    expect([s.steps.back, s.now.things.length]).toEqual([null, 1]);
  });
  it('a finger that draws gives up when a second one comes', () => {
    s.use('draw');
    const finger = (id: number) => ({ pointerType: 'touch', pointerId: id });
    hands.down(ev(300, 300, finger(1))); hands.moved(ev(350, 320, finger(1))); hands.moved(ev(380, 300, finger(1)));
    expect(s.scene.value.things).toHaveLength(1);
    hands.down(ev(400, 300, finger(2)));
    expect(s.scene.value.things).toHaveLength(0);
    hands.up(ev(380, 300, finger(1))); hands.up(ev(400, 300, finger(2)));
    expect([s.now.things.length, s.busy.value]).toEqual([0, false]);
  });
  it('the wheel comes nearer to what is under the pointer', async () => {
    await start(insert(EMPTY, [box([4, 1, 0])]).scene);
    const at: Vec3 = [4, 2, 0], [x, y] = px(at);
    hands.wheel({ ...ev(x, y), deltaY: -100, deltaMode: 0, preventDefault: vi.fn() } as unknown as WheelEvent);
    expect(stage.view.far).toBeLessThan(HOME.far);
    expect(px(at).map(Math.round)).toEqual([expect.closeTo(x, -1), expect.closeTo(y, -1)]);
  });
});

it('coming nearer beside things never flies past them', async () => {
  await start(insert(EMPTY, [box([0, 1, 0]), box([6, 1, 0])]).scene);
  const [x, y] = px([3, 3, 0]);
  for (let i = 0; i < 12; i++) hands.wheel({ ...ev(x, y), deltaY: -100, deltaMode: 0, preventDefault: vi.fn() } as unknown as WheelEvent);
  for (const p of [[0, 1, 0], [6, 1, 0]] as Vec3[]) expect(onScreen(stage.view, { w: W, h: H }, p).depth).toBeGreaterThan(0);
});

describe('labels and erasing', () => {
  beforeEach(() => start(insert(EMPTY, [box([0, 1, 0]), box([6, 1, 0])]).scene));
  it('words point at the thing, and go along with it', () => {
    s.use('label');
    click([0, 2, 0]);
    expect(s.typing.value!.on).toBe(s.now.things[0].id);
    hands.say('  A   box ');
    const l = s.now.things[2] as Label;
    expect([l.text, l.on, l.tip!.map((v) => Math.round(v * 10) / 10)]).toEqual(['A box', s.now.things[0].id, [0, 2, 0]]);
    expect(l.at[1]).toBeGreaterThan(2);
    s.pick([s.now.things[0].id]); s.nudge([0, 0, 3]);
    expect((s.now.things[2] as Label).tip![2]).toBeCloseTo(3, 2);
    hands.retype(l.id); hands.say('');
    expect(s.now.things).toHaveLength(2);
  });
  it('no words is no label', () => { s.use('label'); click([0, 2, 0]); hands.say('   '); expect(s.now.things).toHaveLength(2); });
  it('one pull over two things is one step', () => {
    s.use('erase');
    drag([px([0, 1, 0]), px([3, 1, 0]), px([6, 1, 0])]);
    expect(s.now.things).toHaveLength(0);
    s.undo();
    expect(s.now.things).toHaveLength(2);
  });
});

it('every kind of change can be taken back, one by one, to the very same drawing', async () => {
  await start(insert(EMPTY, [box([0, 1, 0]), box([6, 1, 0]), { kind: 'label', at: [0, 4, 0], text: 'Hi', size: 0.4 }]).scene);
  const [a, b, l] = s.now.things.map((t) => t.id), seen: Scene[] = [s.now];
  const doing: (() => void)[] = [
    () => { s.pick([a, b]); s.group(); }, () => s.paint('rose'), () => s.look('metal'), () => s.duplicate(), () => s.ungroup(), () => s.nudge([1, 0, 0]), () => s.turnBy([0, 1, 0], 90), () => s.grow(1.1),
    () => s.placeAt(1, 5), () => s.drop(), () => s.rename(l, 'Words'), () => s.flag('hidden', true, [l]), () => s.flag('locked', true, [b]), () => s.size(a, 0, 7), () => s.set({ light: { ...s.now.light, mood: 'evening' } }, 'Light'),
    () => s.set({ back: 'dark' }, 'Background'), () => s.saveView(), () => hands.addHere('spring'), () => s.copy(true), () => s.paste(), () => { s.pick([l]); s.delete(); },
  ];
  for (const f of doing) { f(); if (s.now !== seen.at(-1)) seen.push(s.now); }
  expect(seen.length).toBe(doing.length + 1);
  for (const x of [...seen].reverse().slice(1)) { s.undo(); expect(s.now).toBe(x); }
  expect(s.steps.back).toBe(null);
  for (const x of seen.slice(1)) { s.redo(); expect(s.now).toBe(x); }
  expect(middle(roomOf(s.now, [a]) ?? { min: [0, 0, 0], max: [0, 0, 0] })).toHaveLength(3);
});
