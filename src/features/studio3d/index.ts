import { registerInsert } from '../../app/insert';
import { editorOf } from '../../app/PageView';
import { addPanel } from '../../app/slots';
import type { App } from '../../core/app';
import { registerCommands } from '../../core/commands';
import { registerBlock } from '../../editor/blocks';
import { barFor } from '../media/bar';
import { drawBlock } from '../media/block';
import { carriers, takers } from '../media/add';
import { drawn } from '../media/files';
import { chosenScene, openBlock, SceneBlock } from './block';
import { carryModels } from './copies';
import { DRAWING, PICTURE } from './drawing';
import { modelsNamed } from './file';
import { KEYS } from './keys';
import { newDrawing, PANEL, studio } from './open';
import { StudioPanel } from './room';

/** The 3D drawing studio. three.js and the studio itself are only loaded when a drawing is opened. */
export function studio3d(app: App) {
  registerBlock(drawBlock(app, 'scene', '3D drawing', SceneBlock));
  addPanel(PANEL, StudioPanel, { whole: true });
  app.beforeClose.push(async () => app.panel.value !== PANEL || !studio.leave || studio.leave(true));

  registerInsert({ id: '3d.drawing', title: '3D drawing', words: 'model shape solid cube draw sketch scene three dimensions', icon: 'cube', keys: 'Ctrl+Shift+D', order: 130, run: ({ app: a, tab }) => newDrawing(a, tab) });
  const here = () => app.active.value !== null && !!editorOf(app.active.value);
  registerCommands(
    { id: '3d.new', title: 'New 3D drawing', group: '3D', keys: ['Ctrl+Shift+D'], when: here, run: () => newDrawing(app, app.active.value!) },
    { id: '3d.open', title: 'Open the selected 3D drawing', group: '3D', when: () => !!chosenScene(), run: () => { const s = chosenScene(); if (s) openBlock(s); } },
    ...KEYS.map((k) => ({ id: `3d.keys.${k.id}`, title: k.title, group: '3D' as const, keys: k.keys, scope: PANEL, shown: true, run() {} })),
  );
  barFor.set('scene', (s) => ({ name: '3D drawing', open: { icon: 'rename', label: 'Open the drawing  (Space)', run: () => openBlock(s) }, caption: 'Name' }));
  drawn.push({ type: 'scene', name: '3D drawing', file: DRAWING, picture: PICTURE, needs: (page, file) => carryModels.named(app, page, file, modelsNamed), look: async (a, page, text) => (await import('./look')).look(a, page, text) });
  // A drawing on another page brings the model files it names.
  carriers.push({
    more: async (page, names) => (await Promise.all(names.filter((n) => n.toLowerCase().endsWith(DRAWING)).map((n) => carryModels.named(app, page, n, modelsNamed)))).flat(),
    after: (page, names) => carryModels.rename(app, page, names),
  });
  takers.push((tab, files) => {
    const models = files.filter((f) => /\.(glb|obj|stl)$/i.test(f.name));
    if (!models.length) return false;
    void newDrawing(app, tab, models);
    return true;
  });
}
