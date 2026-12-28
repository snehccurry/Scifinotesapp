// The sizes that a shape has when nobody said so.
import { clamp, type Vec3 } from './maths';
import type { Shape } from './model';

/** How round the edges are: enough to catch the light. */
export const softEdge = (size: Vec3) => Math.min(0.12, Math.min(...size) * 0.08);
export const wireOf = (s: Shape) => clamp(s.wire ?? Math.min(s.size[0], s.size[2]) * 0.11, 0.005, Math.min(s.size[0], s.size[2]) * 0.45);
export const roundsOf = (s: Shape) => s.rounds ?? 6;
