// Every step back and forward in a drawing, flat or in 3D. A step is a whole drawing with what was selected in it;
// drawings share what they have in common, so hundreds of steps cost little.

export interface Step<S, P = string> { scene: S; picked: P[]; /** What was done to get here, for the tip on Undo. */ what: string }
const MOST = 500, SOON = 1200;

export class Steps<S, P = string> {
  private past: Step<S, P>[] = [];
  private next: Step<S, P>[] = [];
  private now: Step<S, P>;
  private last: { key: string; at: number } | null = null;
  constructor(scene: S, private clock: () => number = Date.now) { this.now = { scene, picked: [], what: '' }; }

  get scene() { return this.now.scene; }
  get back(): string | null { return this.past.length ? this.now.what : null; }
  get forward(): string | null { return this.next.at(-1)?.what ?? null; }

  /** `key` joins changes that belong together, such as the letters of a number or a colour being dragged about. */
  add(scene: S, picked: P[], what: string, key = '') {
    if (scene === this.now.scene) { this.now = { ...this.now, picked }; return; }
    const at = this.clock(), joins = key !== '' && this.last?.key === key && at - this.last.at < SOON && !this.next.length;
    if (!joins) this.past = [...this.past, this.now].slice(-MOST);
    this.now = { scene, picked, what };
    this.next = [];
    this.last = { key, at };
  }
  /** What is selected is not a step of its own, but comes back with one. */
  pick(picked: P[]) { this.now = { ...this.now, picked }; }
  undo(): Step<S, P> | null {
    const p = this.past.at(-1);
    if (!p) return null;
    this.next = [...this.next, this.now];
    this.past = this.past.slice(0, -1);
    this.now = p;
    this.last = null;
    return p;
  }
  redo(): Step<S, P> | null {
    const n = this.next.at(-1);
    if (!n) return null;
    this.past = [...this.past, this.now];
    this.next = this.next.slice(0, -1);
    this.now = n;
    this.last = null;
    return n;
  }
}
