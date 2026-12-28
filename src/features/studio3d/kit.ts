// The app's colours and font for a stage, and the model files of a page, which are read once.
import type { Object3D } from 'three';
import type { App } from '../../core/app';
import { readBytes } from './drawing';
import { kindOf, readModel } from './models';
import type { Kit } from './objects';

export const isStill = (app: App) => app.settings.value.motion === 'less' || (app.settings.value.motion === 'system' && matchMedia('(prefers-reduced-motion: reduce)').matches);

export function kitFor(app: App, page: () => string, ready: (file: string) => void): Kit & { give(file: string, o: Object3D): void } {
  const css = getComputedStyle(document.documentElement), models = new Map<string, Object3D | 'wait' | 'gone'>();
  const read = async (file: string) => {
    const kind = kindOf(file);
    try { return kind ? ((await readModel(kind, await readBytes(app.storage, page(), file))).object as Object3D) : 'gone'; } catch { return 'gone'; }
  };
  return {
    font: css.getPropertyValue('--font').trim(),
    hex: (c) => (c.startsWith('#') ? c : css.getPropertyValue(`--c-${c}`).trim() || '#7cc4ff'),
    give: (file, o) => { models.set(file, o); },
    model(file) {
      const m = models.get(file);
      if (m) return m;
      models.set(file, 'wait');
      void read(file).then((r) => { models.set(file, r); ready(file); });
      return 'wait';
    },
  };
}
