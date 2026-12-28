import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { Icon } from './Icon';
import { editors } from './PageView';

/** The keyboard goes back to what had it. Into a page by way of its editor, which also puts the cursor back: the browser
 * alone finds no place for it in a page that begins with a box to tick, code or HTML, and what is typed next is lost. */
export function giveBack(to: HTMLElement | null | undefined) {
  const ed = to?.matches('[contenteditable=true]') && [...editors.values()].find((e) => e.dom.contains(to));
  if (ed) ed.focus();
  else to?.focus?.();
}

/** A panel over the page. Keeps the focus inside, closes with Escape or a click beside it, and gives the focus back. */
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
  const el = useRef<HTMLDialogElement>(null), beside = useRef(false);
  // Before the next key can arrive: keys typed right after a shortcut must not land in the page behind.
  useLayoutEffect(() => {
    const d = el.current!, back = document.activeElement as HTMLElement | null;
    d.showModal();
    return () => { d.close(); giveBack(back); };
  }, []);
  // Not before the button is up again: the rest of the click would go to what lies behind, and take the keyboard with it.
  return (
    <dialog ref={el} class={`dialog${wide ? ' is-wide' : ''}${bare ? ' is-bare' : ''} ${cls}`.trim()} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onPointerDown={(e) => { beside.current = e.target === el.current; }} onClick={(e) => beside.current && e.target === el.current && onClose()}>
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
