// Dragging notebooks, sections and pages to another place. With the pointer events of the row itself, not the
// browser's drag and drop, so it looks the same everywhere and Escape always stops it.
import { signal } from '@preact/signals';
import type { App } from '../core/app';
import { depthOf, follow, parentOf } from '../core/names';
import type { Ref } from '../storage/types';

type Where = 'before' | 'after' | 'into';
interface Drag { ref: Ref; label: string; x: number; y: number; over: { ref: Ref; where: Where } | null }
export const drag = signal<Drag | null>(null);
/** True for the click that comes right after a drag, which must not open anything. */
let justDropped = false;
export const wasDragged = () => justDropped;

/** What would happen here: beside something of the same kind, or into something one level up. */
export function target(ref: Ref, over: Ref | null, half: 'top' | 'bottom'): Drag['over'] {
  if (!over || over === ref) return null;
  if (depthOf(over) === depthOf(ref)) return { ref: over, where: half === 'top' ? 'before' : 'after' };
  return depthOf(over) === depthOf(ref) - 1 && over !== parentOf(ref) ? { ref: over, where: 'into' } : null;
}
/** Where that is, counted without the thing that is being moved. */
export function placeFor(app: App, ref: Ref, at: { ref: Ref; where: Where }): { parent: Ref; index?: number } {
  if (at.where === 'into') return { parent: at.ref };
  const parent = parentOf(at.ref), list = siblings(app, parent).filter((r) => r !== ref);
  return { parent, index: list.indexOf(at.ref) + (at.where === 'after' ? 1 : 0) };
}
export function siblings(app: App, parent: Ref): Ref[] {
  const tree = app.tree.value;
  if (!parent) return tree.map((n) => n.ref);
  for (const n of tree) {
    if (n.ref === parent) return n.sections.map((s) => s.ref);
    for (const s of n.sections) if (s.ref === parent) return s.pages.map((p) => p.ref);
  }
  return [];
}
/** Alt+Up, Alt+Down on a row. */
export async function nudge(app: App, ref: Ref, by: 1 | -1) {
  const list = siblings(app, parentOf(ref)), i = list.indexOf(ref), to = i + by;
  if (i >= 0 && to >= 0 && to < list.length) await app.move(ref, parentOf(ref), to);
}

export function startDrag(app: App, e: PointerEvent, ref: Ref, label: string, onStart: () => void = () => {}) {
  if (e.button !== 0 || e.pointerType === 'touch') return; // a finger scrolls the list; "Move to" is in the menu
  const { clientX: x0, clientY: y0 } = e;
  const hear = (from: Ref, to: Ref) => { ref = follow(ref, from, to); }; // the press may have kept a new name for it
  app.onMoved.push(hear);
  const move = (m: PointerEvent) => {
    if (!drag.value && Math.hypot(m.clientX - x0, m.clientY - y0) < 7) return;
    if (!drag.value) onStart();
    const row = document.elementFromPoint(m.clientX, m.clientY)?.closest<HTMLElement>('[data-ref]'), r = row?.getBoundingClientRect();
    const list = row?.closest('.rows');
    if (list) { // near an edge the list moves along
      const box = list.getBoundingClientRect();
      if (m.clientY < box.top + 24) list.scrollBy(0, -10);
      if (m.clientY > box.bottom - 24) list.scrollBy(0, 10);
    }
    drag.value = { ref, label, x: m.clientX, y: m.clientY, over: target(ref, row?.dataset.ref ?? null, r && m.clientY < r.top + r.height / 2 ? 'top' : 'bottom') };
  };
  const end = (drop: boolean) => {
    app.onMoved.splice(app.onMoved.indexOf(hear), 1);
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', stop);
    removeEventListener('keydown', key, true);
    const d = drag.value;
    drag.value = null;
    if (!d) return;
    justDropped = true;
    setTimeout(() => { justDropped = false; }, 0);
    if (drop && d.over) {
      const { parent, index } = placeFor(app, ref, d.over);
      void app.move(ref, parent, index);
    }
  };
  const up = () => end(true), stop = () => end(false);
  const key = (k: KeyboardEvent) => { if (k.key === 'Escape' && drag.value) { k.preventDefault(); k.stopPropagation(); stop(); } };
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  addEventListener('pointercancel', stop);
  addEventListener('keydown', key, true);
}
export const dropClass = (r: Ref) => (drag.value?.over?.ref === r ? ` is-drop-${drag.value.over.where}` : drag.value?.ref === r ? ' is-dragged' : '');
