import type { App } from '../core/app';
import { registerCommands } from '../core/commands';
import { editorOf } from './PageView';

/** The parts of the window in the order F6 visits them, and what gets the focus in each: the first of these that is there. */
const PARTS: [part: string, ...first: string[]][] = [
  ['.titlebar', 'button:not(:disabled)'],
  ['.notebooks', '.rows [tabindex="0"]', 'button'],
  ['.pages', '.rows [tabindex="0"]', 'button:not(:disabled)'],
  ['.tabs', '[role="tab"][tabindex="0"]', 'button'],
  ['.page:not([hidden]), .empty', '[contenteditable="true"]', 'button'],
  ['.toasts', 'button'],
];

/** Tab makes a step to the right on a page, so F6 is the way out of it. */
export function goToPart(app: App, by: 1 | -1): void {
  const there = PARTS.flatMap(([part, ...first]) => {
    const el = document.querySelector<HTMLElement>(part), to = first.map((f) => el?.querySelector<HTMLElement>(f)).find(Boolean);
    return el && to && !el.closest('[inert]') ? [{ el, to }] : [];
  });
  if (!there.length) return;
  const now = there.findIndex((p) => p.el.contains(document.activeElement)), next = now < 0 ? 0 : (now + by + there.length) % there.length;
  const { el, to } = there[next], page = app.active.value;
  if (el.matches('.page') && page) editorOf(page)?.focus();
  else to.focus();
}

export function registerParts(app: App): void {
  registerCommands(
    { id: 'app.nextPart', title: 'Go to the next part of the window', group: 'App', keys: ['F6'], run: () => goToPart(app, 1) },
    { id: 'app.lastPart', title: 'Go to the part before', group: 'App', keys: ['Shift+F6'], run: () => goToPart(app, -1) },
  );
}
