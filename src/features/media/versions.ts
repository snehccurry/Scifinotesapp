// Earlier versions of the drawings of a page. A drawing's file and its picture always go together.
import type { App } from '../../core/app';
import type { FileInfo, Ref } from '../../storage/types';
import { refresh } from './block';
import { readText } from './drawing';
import { kindFor } from './files';

export interface PastDrawing { file: string; title: string; what: string }
/** The drawings a page has now. */
export const drawingsIn = (list: FileInfo[]): PastDrawing[] => list.flatMap((f) => { const k = kindFor(f.name); return k ? [{ file: f.name, title: f.name.slice(0, -k.file.length), what: k.name }] : []; });
export const lookAt = (app: App, page: Ref, file: string, text: string) => kindFor(file)!.look(app, page, text);

/** Put an earlier version of a drawing back, with its picture. What is there now is kept, so this can be taken back too. */
export async function bringBack(app: App, page: Ref, file: string, id: string, said = 'The earlier drawing is back.'): Promise<void> {
  const k = kindFor(file);
  if (!k) return;
  try {
    const was = await app.storage.fileRestore(page, file, id), picture = file.slice(0, -k.file.length) + k.picture;
    const { picture: blob } = await k.look(app, page, await readText(app.storage, page, file));
    await app.storage.writeFile(page, picture, new Uint8Array(await blob.arrayBuffer()), true);
    refresh(picture);
    app.tell(said, was ? { action: { label: 'Undo', run: () => void bringBack(app, page, file, was, 'As it was before.') } } : {});
  } catch (e) { app.tell(app.words(e), { tone: 'bad' }); }
}
