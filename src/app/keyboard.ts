// The browser puts the keyboard nowhere when the thing that has it goes away or turns itself off, such as a button that
// did its work or a message that was read. What someone types next would be lost without a sign.
import type { App } from '../core/app';
import { front } from './PageView';
import { slots } from './slots';

/** What had the keyboard last. It may be out of the window by now. */
let last: Element | null = null;
/** Taken away, turned off or hidden. What was let go of on purpose is still there. */
const gone = (el: Element) => !el.isConnected || el.matches(':disabled') || el.closest('[hidden], [inert]') !== null;

/** In the page itself: its title, its words and what is in them. */
const inPage = (el: EventTarget | null) => (el as Element | null)?.closest?.('.page-column') != null;

/** In a panel: the row that is picked, or its heading, where no key presses anything by accident. Else the page. */
function home(app: App) {
  const panel = [...document.querySelectorAll('dialog[open]')].at(-1);
  if (panel) (panel.querySelector<HTMLElement>('[role=option][tabindex="0"]') ?? panel.querySelector<HTMLElement>('[tabindex="-1"], input'))?.focus();
  // A studio hears its keys wherever the keyboard is.
  else if (!app.panel.value || !slots.whole.has(app.panel.value)) front(app)?.focus();
}

/** Watch over it for as long as the window is there. Gives a way to stop. */
export function keepKeyboard(app: App): () => void {
  let pressing = false;
  // Somebody pressed a key or a button. Where the keyboard goes until that is done was meant to happen, and a page that
  // was asked for before must not take it away. Whoever clicks into this page or types its title wants to stay on it.
  const press = (e: Event) => {
    const n = ++app.presses;
    pressing = true;
    setTimeout(() => { if (n === app.presses) pressing = false; });
    if (e.type === 'mousedown' && inPage(e.target)) app.goesOn();
  };
  const here = (e: FocusEvent) => {
    last = e.target as Element;
    if (!pressing) return;
    app.movedAt = app.presses;
    if (inPage(last) && last.matches('input, textarea')) app.goesOn();
  };
  // The browser is on its way from one thing to another. It says so before it is there, and leaving may already draw the
  // window again, such as when a name in the list is done. The place someone clicked on must not lose the keyboard then.
  let moving = false;
  const leave = (e: FocusEvent) => {
    if (!e.relatedTarget) return;
    moving = true;
    setTimeout(() => { moving = false; look(); });
  };
  // Called right after the window was drawn again, so before the next key, and after everything that moves the keyboard itself.
  const look = () => {
    const now = document.activeElement;
    if (moving || app.making || (now && now !== document.body && !gone(now)) || !last || !gone(last) || app.wantRow.value) return;
    pressing = false; // nobody asked for this move
    home(app);
  };
  const watch = new MutationObserver(look);
  for (const t of ['keydown', 'mousedown']) addEventListener(t, press, true);
  document.addEventListener('blur', leave, true);
  document.addEventListener('focusin', here);
  watch.observe(document.body, { subtree: true, childList: true, attributeFilter: ['disabled', 'hidden', 'inert'] });
  return () => {
    for (const t of ['keydown', 'mousedown']) removeEventListener(t, press, true);
    document.removeEventListener('blur', leave, true);
    document.removeEventListener('focusin', here);
    watch.disconnect();
  };
}
