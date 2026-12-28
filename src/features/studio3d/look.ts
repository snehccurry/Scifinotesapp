// The picture of a drawing that is not open, such as an earlier version of it. It takes the app's only stage for a moment.
import type { App } from '../../core/app';
import type { Look } from '../media/files';
import { HOME } from './camera';
import { NOTHING } from './drawing';
import { modelsNamed, readScene } from './file';
import { kitFor } from './kit';
import { Stage } from './stage';

export async function look(app: App, page: string, text: string): Promise<Look> {
  const { scene } = readScene(text), host = document.body.appendChild(document.createElement('div'));
  host.style.cssText = 'position:fixed;left:-9999px;top:0;width:480px;height:320px;visibility:hidden';
  const waiting = new Set(modelsNamed(text));
  let st: Stage | null = null, ready = () => {};
  const models = new Promise<void>((done) => { ready = done; if (!waiting.size) done(); setTimeout(done, 8000); });
  try {
    st = Stage.open(host, kitFor(app, () => page, (f) => { st?.modelChanged(f); waiting.delete(f); if (!waiting.size) ready(); }), scene.camera ?? HOME, { still: true, ground: false });
    st.show(scene);
    await models;
    const p = await st.picture({ view: scene.cover });
    return p ? { picture: p.blob, empty: false } : { picture: new Blob([NOTHING.slice()], { type: 'image/png' }), empty: true };
  } finally {
    st?.close();
    host.remove();
  }
}
