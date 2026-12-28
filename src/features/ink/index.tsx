import { registerInsert } from '../../app/insert';
import { editorOf } from '../../app/PageView';
import { addPanel } from '../../app/slots';
import type { App } from '../../core/app';
import { registerCommands } from '../../core/commands';
import { registerBlock } from '../../editor/blocks';
import { carriers } from '../media/add';
import { barFor, pictureTools } from '../media/bar';
import { drawBlock, setData } from '../media/block';
import { readBytes } from '../media/drawing';
import { drawn } from '../media/files';
import { overPicture } from '../media/over';
import { pictureLayers } from '../media/picture';
import { chosenInk, chosenPicture, InkBlock, InkOver } from './block';
import { DRAWING, inkOf, lookOf, PICTURE, pictureOf } from './drawing';
import { readInk } from './file';
import { KEYS } from './keys';
import { drawOn, newInk, openBlock, PANEL, studio } from './open';
import { InkPanel } from './room';

/** Ink: handwriting and sketches, on a sheet in a page or over a picture. The studio is only loaded when it is opened. */
export function ink(app: App) {
  registerBlock(drawBlock(app, 'ink', 'Ink drawing', InkBlock));
  addPanel(PANEL, InkPanel, { whole: true });
  app.beforeClose.push(async () => app.panel.value !== PANEL || !studio.leave || studio.leave(true));

  registerInsert({ id: 'ink.drawing', title: 'Ink drawing', words: 'pen draw sketch write handwriting highlighter paint scribble', icon: 'pen', keys: 'Ctrl+Shift+I', order: 125, run: ({ app: a, tab }) => newInk(a, tab) });
  registerCommands(
    { id: 'ink.new', title: 'New ink drawing', group: 'Drawing', keys: ['Ctrl+Shift+I'], when: () => app.active.value !== null && !!editorOf(app.active.value), run: () => newInk(app, app.active.value!) },
    { id: 'ink.open', title: 'Open the selected ink drawing', group: 'Drawing', when: () => !!chosenInk(), run: () => { const s = chosenInk(); if (s) openBlock(s); } },
    { id: 'ink.over', title: 'Draw on the selected picture', group: 'Drawing', when: () => !!chosenPicture()?.ctx.editable, run: () => { const s = chosenPicture(); if (s) void drawOn(s); } },
    ...KEYS.map((k) => ({ id: `ink.keys.${k.id}`, title: k.title, group: 'Drawing' as const, keys: k.keys, scope: PANEL, shown: true, run() {} })),
  );
  barFor.set('ink', (s) => ({ name: 'Ink drawing', open: { icon: 'rename', label: 'Open the drawing  (Space)', run: () => openBlock(s) }, caption: 'Name' }));
  pictureTools.push((s) => {
    const on = !!inkOf(s.embed.value);
    return { icon: 'pen', label: on ? 'Change the ink' : 'Draw on it', on, run: () => void drawOn(s), more: on ? [{ label: 'Take the ink off', icon: 'eraser', run: () => setData(s, { ink: undefined }) }] : [] };
  });
  pictureLayers.push((s, crop) => <InkOver key="ink" s={s} crop={crop} />);
  overPicture.push((e) => { const f = inkOf(e); return f ? pictureOf(f) : null; });
  drawn.push({ type: 'ink', icon: 'pen', name: 'Ink drawing', file: DRAWING, picture: PICTURE, look: async (_a, _p, text) => { const { drawing } = readInk(text); return { picture: lookOf(drawing), empty: !drawing.strokes.length }; } });
  // Ink over a picture is named by its drawing; the picture of it goes along, and keeps the name that belongs to it.
  carriers.push({
    more: async (page, names) => { const there = new Set((await app.storage.files(page)).map((f) => f.name)); return names.filter((n) => n.toLowerCase().endsWith(DRAWING)).map(pictureOf).filter((n) => there.has(n)); },
    async after(page, names) {
      for (const [was, now] of names) {
        const made = names.get(pictureOf(was));
        if (was.toLowerCase().endsWith(DRAWING) && made && made !== pictureOf(now)) await app.storage.writeFile(page, pictureOf(now), await readBytes(app.storage, page, made), true);
      }
    },
  });
}
