// The browser puts the keyboard nowhere when the thing that has it goes away or turns itself off, such as a button that
// did its work or a message that was read. What someone types next would be lost without a sign.
import type { App } from '../core/app';
import { front } from './PageView';
import { slots } from './slots';

/** What had the keyboard last. It may be out of the window by now. */
let last: Element | null = null;
/** Taken away, turned off or hidden. What was let go of on purpose is still there. */
const gone = (el: Element) => !el.isConnected || el.matches(':disabled') || el.closest('[hidden], [inert]') !== null;

/** In a panel: the row that is picked, or its heading, where no key presses anything by accident. Else the page. */
function home(app: App) {
  const panel = [...document.querySelectorAll('dialog[open]')].at(-1);
  if (panel) (panel.querySelector<HTMLElement>('[role=option][tabindex="0"]') ?? panel.querySelector<HTMLElement>('[tabindex="-1"], input'))?.focus();
  // A studio hears its keys wherever the keyboard is.
  else if (!app.panel.value || !slots.whole.has(app.panel.value)) front(app)?.focus();
}

/** Watch over it for as long as the window is there. Gives a way to stop. */
export function keepKeyboard(app: App): () => void {
  const here = (e: FocusEvent) => { last = e.target as Element; };
  // Called right after the window was drawn again, so before the next key, and after everything that moves the keyboard itself.
  const watch = new MutationObserver(() => {
    const now = document.activeElement;
    if ((now && now !== document.body && !gone(now)) || !last || !gone(last) || app.wantRow.value) return;
    home(app);
  });
  document.addEventListener('focusin', here);
  watch.observe(document.body, { subtree: true, childList: true, attributeFilter: ['disabled', 'hidden', 'inert'] });
  return () => { document.removeEventListener('focusin', here); watch.disconnect(); };
}
