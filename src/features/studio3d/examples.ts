// Drawings to start from, made of the same things that anyone can put together by hand.
import { ellipse, round, type Vec2, type Vec3 } from './maths';
import { EMPTY, group, insert, type NewThing, type Scene, type Thing } from './model';

export interface Example { id: string; name: string; make(): Scene }
const together = (s: Scene, things: NewThing[], name: string): Scene => { const r = insert(s, things), g = group(r.scene, r.ids)!; return { ...g.scene, things: g.scene.things.map((t) => (t.id === g.id ? ({ ...t, name } as Thing) : t)) }; };

function rocket(): Scene {
  const fin: Vec2[] = [[0.7, 2.1], [2.3, 0.7], [2.3, 1.7], [0.9, 4.2]];
  let s = together(EMPTY, [
    { kind: 'spun', name: 'Body', at: [0, 1.6, 0], profile: [[0.75, 0], [1.2, 1.6], [1.22, 3.4], [0.86, 5.1]], round: 360, soft: true, color: 'white', look: 'shiny' },
    { kind: 'spun', name: 'Nose', at: [0, 6.7, 0], profile: [[0.86, 0], [0.55, 0.95], [0, 1.75]], round: 360, soft: true, color: 'rose', look: 'shiny' },
    ...[0, 120, 240].map((a): NewThing => ({ kind: 'sketch', name: 'Fin', at: [round(-0.1 * Math.sin((a * Math.PI) / 180)), 0, round(-0.1 * Math.cos((a * Math.PI) / 180))], turn: [0, a, 0], outline: fin, pull: 0.2, color: 'rose', look: 'shiny' })),
    { kind: 'ring', name: 'Window frame', at: [0, 5, 1.17], turn: [88, 0, 0], size: [1.25, 0.26, 1.25], color: 'grey', look: 'metal' },
    { kind: 'ball', name: 'Window', at: [0, 5, 1.14], size: [0.9, 0.9, 0.3], color: 'cyan', look: 'shiny' },
    { kind: 'cone', name: 'Engine', at: [0, 1.35, 0], size: [1.5, 1.6, 1.5], color: 'grey', look: 'metal' },
  ], 'Rocket');
  s = insert(s, [
    { kind: 'spun', name: 'Flame', at: [0, 0, 0], profile: [[0, -0.05], [0.34, 0.25], [0.42, 0.62], [0.2, 0.9]], round: 360, soft: true, color: 'amber', look: 'glow' },
    { kind: 'label', at: [3.1, 8.6, 0], tip: [0.45, 7.7, 0.35], text: 'Nose cone', size: 0.46 },
    { kind: 'label', at: [-4.2, 3.9, 0], tip: [-1.55, 2.2, -0.95], text: 'Fins keep it straight', size: 0.46 },
  ]).scene;
  return { ...s, camera: { to: [0, 4.2, 0], yaw: 24, pitch: 14, far: 24 } };
}

function spring(): Scene {
  const s = insert(EMPTY, [
    { kind: 'box', name: 'Foot', at: [0, 0.25, 0], size: [6, 0.5, 4], color: 'grey' },
    { kind: 'cylinder', name: 'Post', at: [-2.4, 4.5, 0], size: [0.4, 8, 0.4], color: 'grey', look: 'metal' },
    { kind: 'box', name: 'Arm', at: [-0.7, 8.4, 0], size: [3.9, 0.4, 0.6], color: 'grey' },
    { kind: 'spring', name: 'Spring', at: [0.8, 6.35, 0], size: [1.3, 3.7, 1.3], rounds: 8, wire: 0.14, color: 'cyan', look: 'metal' },
    { kind: 'cylinder', name: 'Weight', at: [0.8, 3.7, 0], size: [1.8, 1.6, 1.8], color: 'amber', look: 'shiny' },
    { kind: 'arrow', name: 'Pull of the spring', at: [2.5, 5.2, 0], size: [0.55, 2, 0.55], color: 'lime', look: 'glow' },
    { kind: 'arrow', name: 'Weight arrow', at: [2.5, 2.4, 0], size: [0.55, 2, 0.55], turn: [180, 0, 0], color: 'rose', look: 'glow' },
    { kind: 'label', at: [4.2, 5.6, 0], text: 'F = k · x', size: 0.55, color: 'lime' },
    { kind: 'label', at: [4.2, 2, 0], text: 'F = m · g', size: 0.55, color: 'rose' },
  ]).scene;
  return { ...s, camera: { to: [0.4, 4.3, 0], yaw: 20, pitch: 12, far: 24 } };
}

function planets(): Scene {
  const path = (r: number): NewThing => ({ kind: 'line', name: 'Path', at: [0, 3, 0], points: [...ellipse(r, r, 40), [r, 0] as Vec2].map(([a, b]): Vec3 => [round(a), 0, round(b)]), width: 0.045, color: 'sky', look: 'glow' });
  const on = (r: number, deg: number): Vec3 => [round(r * Math.cos((deg * Math.PI) / 180)), 3, round(r * Math.sin((deg * Math.PI) / 180))];
  const s = insert(EMPTY, [
    { kind: 'ball', name: 'Sun', at: [0, 3, 0], size: [2.6, 2.6, 2.6], color: 'amber', look: 'glow' },
    { kind: 'lamp', name: 'Sunlight', at: [0, 3, 0], power: 2.6, color: 'amber' },
    path(3), path(5), path(7.4),
    { kind: 'ball', name: 'Red planet', at: on(3, 60), size: [0.7, 0.7, 0.7], color: 'rose' },
    { kind: 'ball', name: 'Blue planet', at: on(5, 150), size: [1.2, 1.2, 1.2], color: 'cyan', look: 'shiny' },
    { kind: 'ball', name: 'Moon', at: [round(on(5, 150)[0] - 0.9), 3.6, round(on(5, 150)[2] + 0.3)], size: [0.35, 0.35, 0.35], color: 'white' },
    { kind: 'ball', name: 'Ringed planet', at: on(7.4, 20), size: [1.7, 1.7, 1.7], color: 'violet' },
    { kind: 'ring', name: 'Ring', at: on(7.4, 20), size: [3.3, 0.12, 3.3], turn: [18, 0, 12], color: 'white' },
  ]).scene;
  return { ...s, light: { ...s.light, mood: 'space', shadows: false, power: 0.6 }, camera: { to: [0.4, 2.8, 0], yaw: 14, pitch: 24, far: 30 } };
}

function house(): Scene {
  const s = insert(EMPTY, [
    { kind: 'box', name: 'Lawn', at: [0, 0.1, 0], size: [12, 0.2, 9], color: 'lime' },
    { kind: 'box', name: 'Walls', at: [-1, 1.95, -0.5], size: [5, 3.5, 4], color: 'white' },
    { kind: 'sketch', name: 'Roof', at: [-1, 3.7, 1.9], outline: [[-3, 0], [3, 0], [0, 2.1]], pull: -4.8, color: 'rose' },
    { kind: 'box', name: 'Door', at: [-1.9, 1.1, 1.52], size: [1, 1.8, 0.12], color: 'amber' },
    { kind: 'box', name: 'Window', at: [0.3, 2.1, 1.52], size: [1.3, 1.1, 0.12], color: 'sky', look: 'shiny' },
    { kind: 'box', name: 'Chimney', at: [0.4, 5.3, -1.2], size: [0.7, 1.8, 0.7], color: 'grey' },
    { kind: 'cylinder', name: 'Trunk', at: [4, 1, 1.4], size: [0.45, 1.6, 0.45], color: 'amber' },
    { kind: 'ball', name: 'Leaves', at: [4, 2.7, 1.4], size: [2.3, 2.5, 2.3], color: 'lime' },
    { kind: 'cylinder', name: 'Trunk', at: [4.4, 0.7, -2.2], size: [0.35, 1, 0.35], color: 'amber' },
    { kind: 'cone', name: 'Fir', at: [4.4, 2.7, -2.2], size: [2, 3.2, 2], color: 'lime' },
  ]).scene;
  return { ...s, light: { ...s.light, mood: 'day' }, camera: { to: [0.4, 2.2, 0], yaw: 30, pitch: 18, far: 28 } };
}

export const EXAMPLES: Example[] = [{ id: 'rocket', name: 'Rocket', make: rocket }, { id: 'spring', name: 'Spring and weight', make: spring }, { id: 'planets', name: 'Planets', make: planets }, { id: 'house', name: 'House', make: house }];
