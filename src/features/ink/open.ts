// Opening and leaving the ink studio. Kept apart from the studio itself, which is only loaded when it is needed.
import { signal } from '@preact/signals';
import { ensureRich } from '../../app/insert';
import type { App, Tab } from '../../core/app';
import { follow } from '../../core/names';
import type { Embed } from '../../format/embed';
import type { Ref } from '../../storage/types';
import type { Shown } from '../media/block';
import { followPages, movers } from '../media/drawing';
import { inkOf, type Source } from './drawing';

export const PANEL = 'ink';
export const opening = signal<Source | null>(null);
/** Filled in by the open studio: save, then close. False when somebody wants to stay. */
export const studio: { leave: ((ask: boolean) => Promise<boolean>) | null } = { leave: null };
/** The page may get its name while the studio is still loading. */
const hear = (from: Ref, to: Ref) => { if (opening.value) opening.value.page = follow(opening.value.page, from, to); };

export function openInk(app: App, source: Source) {
  if (app.panel.value === PANEL) return;
  followPages(app);
  if (!movers.includes(hear)) movers.push(hear);
  opening.value = source;
  app.panel.value = PANEL;
}
/** Start a drawing on this page. A plain page asks first whether it may become a page. */
export async function newInk(app: App, tab: Tab) {
  const page = await ensureRich(tab);
  if (page) openInk(app, { page });
}
export const drawingOf = (e: Embed) => (typeof e.data.file === 'string' ? e.data.file : e.src.replace(/\.svg$/i, '.json'));
export const openBlock = (s: Shown) => openInk(s.app, { page: s.ctx.page.ref(), file: drawingOf(s.embed.value), src: s.embed.value.src, name: s.embed.value.alt, readOnly: !s.ctx.editable });

/** Draw on a picture. Its file stays as it is: the ink is a drawing of its own that lies over it. */
export async function drawOn(s: Shown) {
  const e = s.embed.value, img = s.dom.querySelector('img'), ink = inkOf(e), pos = s.ctx.pos();
  if (!img) return;
  await img.decode().catch(() => {});
  // The sheet is as big as the picture, within reason: a line has the same thickness on a small one and on a photo.
  const [w, h] = [img.naturalWidth || 1200, img.naturalHeight || 800], long = Math.max(w, h), k = Math.max(800, Math.min(1600, long)) / long;
  let nth = -1;
  s.ctx.editor.state.doc.descendants((n, p) => { if (n.type.name === 'embed' && n.attrs.type === 'image' && n.attrs.src === e.src && pos !== undefined && p <= pos) nth++; });
  const name = `Ink on ${e.src.replace(/\.[^.]+$/, '')}`;
  openInk(s.app, { page: s.ctx.page.ref(), ...(ink ? { file: ink, src: ink.replace(/\.json$/i, '.svg') } : {}), name, readOnly: !s.ctx.editable, over: { src: e.src, w: Math.round(w * k), h: Math.round(h * k), nth: Math.max(0, nth) } });
}
