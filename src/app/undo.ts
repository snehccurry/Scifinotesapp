import type { App } from '../core/app';
import { pressed } from '../core/commands';

/**
 * Ctrl+Z in the lists brings back what was deleted last. Right after deleting it does so wherever the keyboard is: another
 * page has come to the front by then, and its words must not be undone instead.
 */
export function listenForUndo(app: App) {
  const busy = () => document.querySelector('dialog[open]') !== null || app.panel.value !== null;
  addEventListener('keydown', (e) => {
    if (busy() || ['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
    const row = (e.target as Element).closest?.('.side') && !(e.target as Element).closest('input');
    if (pressed(e) === 'ctrl+z' && (row || app.justThrown)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) void app.undoRemove(!!row);
    } else app.justThrown = false;
  }, true);
  addEventListener('pointerdown', () => { app.justThrown = false; }, true);
}
