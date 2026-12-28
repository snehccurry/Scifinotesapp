// Earlier versions of the drawings of a page. A drawing's file and its picture always go together.
import type { App } from '../../core/app';
import { escapeUrl, filesOf, readEmbed } from '../../format/embed';
import type { FileInfo, Ref, TrashItem } from '../../storage/types';
import { refresh } from './block';
import { follower, readText } from './drawing';
import { kindFor } from './files';

export interface PastDrawing { file: string; title: string; what: string }
/** The drawings a page has now. */
export const drawingsIn = (list: Pick<FileInfo, 'name'>[]): PastDrawing[] => list.flatMap((f) => { const k = kindFor(f.name); return k ? [{ file: f.name, title: f.name.slice(0, -k.file.length), what: k.name }] : []; });
/** The same, and the ones that are gone from it, as long as they have earlier versions. */
export async function drawingsOf(app: App, page: Ref): Promise<PastDrawing[]> {
  const [there, gone] = await Promise.all([app.storage.files(page), app.storage.goneDrawings(page)]);
  const past = await Promise.all(gone.map((d) => app.storage.fileHistory(page, d.name)));
  return [...drawingsIn(there), ...drawingsIn(gone.filter((_d, i) => past[i].length)).map((d) => ({ ...d, what: `${d.what}, not in the files of the page any more` }))];
}
/** An earlier text of a page can show drawings that went to the trash since: they, and the names of their pictures, which may be there too. */
async function thrown(app: App, page: Ref, text: string): Promise<{ item: TrashItem; picture: string; seen?: TrashItem }[]> {
  const named = new Set(text.split('\n').flatMap((l) => { const e = readEmbed(l); return e ? filesOf(e) : []; }));
  const gone = named.size ? (await app.storage.goneDrawings(page)).filter((d) => d.trash && named.has(d.name)) : [];
  if (!gone.length) return [];
  const bin = await app.storage.trashList(), there = new Set((await app.storage.files(page)).map((f) => f.name));
  return gone.flatMap(({ name, trash }) => {
    const k = kindFor(name), item = bin.find((i) => i.id === trash);
    if (!k || !item) return [];
    // Its picture was deleted from the same place, which can have another name now.
    const picture = name.slice(0, -k.file.length) + k.picture;
    return [{ item, picture, seen: there.has(picture) ? undefined : bin.find((i) => i.kind === 'file' && i.from === item.from.slice(0, -name.length) + picture) }];
  });
}
/** Those drawings come back from the trash. */
export async function fetchBack(app: App, page: Ref, text: string): Promise<void> {
  for (const { item, picture, seen } of await thrown(app, page, text)) {
    for (const i of [seen, item]) if (i) await app.storage.trashRestore(i.id);
    refresh(picture);
  }
}
/** Where their pictures are to be seen until then: by name, the id in the trash. */
export const seenInTrash = async (app: App, page: Ref, text: string) => new Map((await thrown(app, page, text)).flatMap(({ picture, seen }): [string, string][] => (seen ? [[picture, seen.id]] : [])));
export const lookAt = (app: App, page: Ref, file: string, text: string) => kindFor(file)!.look(app, page, text);

/** Put an earlier version of a drawing back, with its picture. What is there now is kept, so this can be taken back too. */
export async function bringBack(app: App, page: Ref, file: string, id: string, said = 'The earlier drawing is back.'): Promise<void> {
  const k = kindFor(file), at = follower(app, page); // the page can get another name before somebody presses Undo
  if (!k) return at.stop();
  try {
    const was = await app.storage.fileRestore(at.ref, file, id), picture = file.slice(0, -k.file.length) + k.picture;
    const { picture: blob } = await k.look(app, at.ref, await readText(app.storage, at.ref, file));
    await app.storage.writeFile(at.ref, picture, new Uint8Array(await blob.arrayBuffer()), true);
    refresh(picture);
    const words = app.tabs.value.find((t) => t.session.ref === at.ref)?.session.words ?? (await app.storage.readPage(at.ref)).text;
    // Nobody would see that a drawing came back that is not on the page.
    if (!words.includes(file) && !words.includes(escapeUrl(picture))) said += ' It is not on the page: you find it in “Files of this page”.';
    app.tell(said, was ? { action: { label: 'Undo', run: () => void bringBack(app, at.ref, file, was, 'As it was before.') } } : {});
  } catch (e) { app.tell(app.words(e), { tone: 'bad' }); }
  setTimeout(at.stop, 10_000); // the message is gone by then
}
