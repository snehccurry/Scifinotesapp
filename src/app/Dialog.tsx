import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { Icon } from './Icon';

/** A panel over the page. Keeps the focus inside, closes with Escape or a click outside, and gives the focus back. */
export function Dialog({ title, onClose, children, wide, bare, focusInside, class: cls = '' }: {
  title: string;
  onClose(): void;
  children: ComponentChildren;
  wide?: boolean;
  class?: string;
  /** No heading or padding: the content draws its own. */
  bare?: boolean;
  /** Something in the content has `autofocus`; otherwise the heading gets the focus, so nothing is pressed by accident. */
  focusInside?: boolean;
}) {
  const el = useRef<HTMLDialogElement>(null);
  // Before the next key can arrive: keys typed right after a shortcut must not land in the page behind.
  useLayoutEffect(() => {
    const d = el.current!, back = document.activeElement as HTMLElement | null;
    d.showModal();
    return () => { d.close(); back?.focus?.(); };
  }, []);
  return (
    <dialog ref={el} class={`dialog${wide ? ' is-wide' : ''}${bare ? ' is-bare' : ''} ${cls}`.trim()} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onPointerDown={(e) => e.target === el.current && onClose()}>
      <div class="dialog-body">
        {!bare && (
          <header>
            <h2 tabIndex={-1} autofocus={!focusInside}>{title}</h2>
            <button type="button" class="tool" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
          </header>
        )}
        {children}
      </div>
    </dialog>
  );
}
