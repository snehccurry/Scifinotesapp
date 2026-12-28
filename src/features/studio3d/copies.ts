// Taking a drawing to another page: the models it names go along, and it gets to know the names they have there.
import type { App } from '../../core/app';
import type { Ref } from '../../storage/types';
import { DRAWING, readText } from './drawing';
import { renameModels } from './file';

export const carryModels = {
  named: (app: App, page: Ref, file: string, read: (text: string) => string[]) => readText(app.storage, page, file).then(read, () => []),
  /** `names`: what each copied file was called, and what it is called on this page. */
  async rename(app: App, page: Ref, names: Map<string, string>) {
    const moved = new Map([...names].filter(([a, b]) => a !== b && !a.toLowerCase().endsWith('.json')));
    if (!moved.size) return;
    for (const [was, now] of names) {
      if (!was.toLowerCase().endsWith(DRAWING)) continue;
      const text = await readText(app.storage, page, now), next = renameModels(text, moved);
      if (next !== text) await app.storage.writeFile(page, now, next, true);
    }
  },
};
