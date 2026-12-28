// Opening and leaving the studio. Kept apart from the studio itself, which is only loaded when it is needed.
import { signal } from '@preact/signals';
import type { App } from '../../core/app';
import type { Embed } from '../../format/embed';
import { ensureRich } from '../../app/insert';
import { follow } from '../../core/names';
import type { Ref } from '../../storage/types';
import type { Tab } from '../../core/app';
import type { Source } from './drawing';

export const PANEL = 'studio3d';
export const opening = signal<Source | null>(null);
/** Filled in by the open studio: save, then close. False when somebody wants to stay. */
export const studio: { leave: ((ask: boolean) => Promise<boolean>) | null } = { leave: null };

/** Told about every page that gets another name or place. */
export const movers: ((from: Ref, to: Ref) => void)[] = [];
const listening = new WeakSet<App>();
/** A page can get its name while the studio is still loading: someone types a title, presses Enter and starts to draw. */
export function followPages(app: App) {
  if (listening.has(app)) return;
  listening.add(app);
  app.onMoved.push((from, to) => { if (opening.value) opening.value.page = follow(opening.value.page, from, to); movers.forEach((f) => f(from, to)); });
}

export function openStudio(app: App, source: Source) {
  if (app.panel.value === PANEL) return;
  followPages(app);
  opening.value = source;
  app.panel.value = PANEL;
}
/** Start a drawing on this page. A plain page asks first whether it may become a page. */
export async function newDrawing(app: App, tab: Tab, models?: File[]) {
  const page = await ensureRich(tab);
  if (page) openStudio(app, { page, models });
}
export const drawingOf = (e: Embed) => (typeof e.data.file === 'string' ? e.data.file : e.src.replace(/\.png$/i, '.json'));
