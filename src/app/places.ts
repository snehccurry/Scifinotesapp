// Where someone was on each page: how far down, and where the cursor stood. A page opens there again, also next time.
import type { App } from '../core/app';
import type { Node as PMNode } from '@tiptap/pm/model';
import { follow, isPlainName } from '../core/names';
import type { PageEditor } from '../editor/types';
import type { Ref } from '../storage/types';

/** Pixels from the top, and the cursor as its editor counts. */
export type Place = [top: number, cursor: number];
const MOST = 200;

/** The places by page, the last used one at the end. */
export const placesOf = (app: App): Record<Ref, Place> => (app.settings.value.more.places as Record<Ref, Place> | undefined) ?? {};

export function keepPlace(app: App, page: Ref, place: Place) {
  const { [page]: old, ...rest } = placesOf(app);
  if (old ? old[0] === place[0] && old[1] === place[1] : !place[0] && !place[1]) return;
  app.note('places', Object.fromEntries([...Object.entries(rest), [page, place]].slice(-MOST)));
}

/** A page, section or notebook has a new name or place. */
export function movePlaces(app: App, from: Ref, to: Ref) {
  const old = placesOf(app), next = Object.fromEntries(Object.entries(old).map(([r, p]) => { const at = follow(r, from, to); return [at, isPlainName(r) && !isPlainName(at) ? [p[0], 0] : p]; }));
  if (Object.keys(old).some((r) => !(r in next))) app.note('places', next);
}

/**
 * The cursor in a page that was a plain one until now, from the words before it there. The letters are the same, but the
 * two editors count the lines between them in different ways, and a bullet is no letter any more.
 */
export function placeIn(doc: PMNode, before: string): number {
  const words = before.replace(/^• /gm, ''), line = words.slice(words.lastIndexOf('\n') + 1), first = !line.trim(); // before the first letter of a line
  let left = words.replace(/\s/g, '').length + (first ? 1 : 0), at = -1;
  doc.descendants((n, pos) => {
    const t = n.text ?? '';
    for (let i = 0; i < t.length && at < 0; i++) {
      if (!t[i].trim() || --left) continue;
      const gap = first ? 0 : Math.min(line.length - line.trimEnd().length, t.length - i - 1 - t.slice(i + 1).trimStart().length);
      at = pos + i + (first ? 0 : 1 + gap);
    }
    return at < 0;
  });
  return at < 0 ? doc.content.size : at;
}

/**
 * Go back to a place. Pictures and videos get their height only when they are loaded, so the page is held there until it
 * stands still, or until somebody or something else moves it. Gives a way to stop.
 */
export function goBackTo(scroller: HTMLElement, content: HTMLElement, ed: PageEditor, [top, cursor]: Place): () => void {
  if (cursor) ed.setCursor(cursor);
  if (!top) return () => {};
  let put = -1;
  const go = () => { scroller.scrollTop = top; put = scroller.scrollTop; if (put >= top - 1) late = Math.min(late, performance.now() + 700); };
  let late = performance.now() + 4000;
  const stop = () => {
    watch.disconnect();
    scroller.style.overflowAnchor = '';
    for (const t of ['wheel', 'pointerdown', 'keydown']) scroller.removeEventListener(t, stop);
    scroller.removeEventListener('scroll', moved);
  };
  const moved = () => { if (Math.abs(scroller.scrollTop - put) > 1) stop(); };
  const watch = new ResizeObserver(() => (performance.now() > late ? stop() : go()));
  scroller.style.overflowAnchor = 'none';
  go();
  watch.observe(content);
  for (const t of ['wheel', 'pointerdown', 'keydown']) scroller.addEventListener(t, stop, { passive: true });
  scroller.addEventListener('scroll', moved, { passive: true });
  return stop;
}
