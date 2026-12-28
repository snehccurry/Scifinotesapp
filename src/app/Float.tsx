import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';

/** Something small beside a place on the page: above it, or below when there is no room. It follows when the page scrolls. */
export function Float({ at, side = 'above', end, class: cls = '', role, label, children }: {
  at(): DOMRect | null | undefined;
  side?: 'above' | 'below';
  /** Line up with the right end of the place. */
  end?: boolean;
  class?: string;
  role?: 'toolbar' | 'group';
  label?: string;
  children: ComponentChildren;
}) {
  const box = useRef<HTMLDivElement>(null);
  const place = () => {
    const b = box.current, r = at();
    if (!b) return;
    // How high it can be without covering the line it belongs to.
    if (r) b.style.setProperty('--room', `${Math.round(Math.max(120, r.top - 14, innerHeight - r.bottom - 12))}px`);
    const view = document.querySelector('.page:not([hidden]) .page-scroll')?.getBoundingClientRect(), { width, height } = b.getBoundingClientRect();
    const seen = r && (!view || (r.bottom > view.top - 4 && r.top < view.bottom + 4));
    b.style.visibility = seen ? '' : 'hidden';
    if (!seen) return;
    const above = r.top - height - 8, below = r.bottom + 6, top = view?.top ?? 0;
    const y = side === 'above' ? (above >= Math.min(top, r.top) || below + height > innerHeight ? above : below) : below + height > innerHeight - 4 && above > 4 ? above : below;
    b.style.left = `${Math.round(Math.max(6, Math.min(end ? r.right - width : r.left, innerWidth - width - 6)))}px`;
    b.style.top = `${Math.round(Math.max(6, Math.min(y, innerHeight - height - 6)))}px`;
  };
  useLayoutEffect(place);
  useEffect(() => {
    addEventListener('scroll', place, true);
    addEventListener('resize', place);
    return () => { removeEventListener('scroll', place, true); removeEventListener('resize', place); };
  });
  return <div ref={box} class={`float ${cls}`} role={role} aria-label={label}>{children}</div>;
}
