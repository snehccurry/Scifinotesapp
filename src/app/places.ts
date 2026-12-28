// Where someone was on each page: how far down, and where the cursor stood. A page opens there again, also next time.
import type { App } from '../core/app';
import { follow } from '../core/names';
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
  const old = placesOf(app), next = Object.fromEntries(Object.entries(old).map(([r, p]) => [follow(r, from, to), p]));
  if (Object.keys(old).some((r) => !(r in next))) app.note('places', next);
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
