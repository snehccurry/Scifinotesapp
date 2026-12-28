// Every file in a page's folder, on the page or not. What was removed from a page is still here, because Undo and
// earlier versions may need it; this is the place to see it and to clear it away.
import { useEffect, useState } from 'preact/hooks';
import { Dialog } from '../../app/Dialog';
import { Icon, type IconName } from '../../app/Icon';
import type { App } from '../../core/app';
import { escapeUrl, type Embed } from '../../format/embed';
import type { FileInfo, FileKind } from '../../storage/types';
import { blockOf, putOn } from './add';
import { bytes } from '../../core/say';

const ICON: Record<FileKind, IconName> = { image: 'picture', video: 'video', audio: 'sound', model: 'cube', drawing: 'cube', text: 'plain' };
const media = (f: FileInfo) => ['image', 'video', 'audio'].includes(f.kind);

/** A kind of drawing: its own file, the picture of it, and the other files it needs, such as 3D models. */
export interface Drawn { type: string; icon?: IconName; name: string; /** The ending of its file. */ file: string; picture: string; needs?(page: string, file: string): Promise<string[]>; /** The picture of a drawing from its text, for its earlier versions. */ look(app: App, page: string, text: string): Promise<Look> }
export interface Look { picture: Blob; empty: boolean }
export const drawn: Drawn[] = [];

/** One line of the list: a file, or a drawing with its picture. */
interface Row { key: string; title: string; files: FileInfo[]; what: string; size: number; block: Embed | null; picture: string | null; icon: IconName; ids?: string[] }
export const kindFor = (name: string) => drawn.find((d) => name.toLowerCase().endsWith(d.file) && name.length > d.file.length);

export function rows(list: FileInfo[]): Row[] {
  const taken = new Set<string>(), out: Row[] = [];
  for (const f of list) {
    const d = kindFor(f.name);
    if (!d) continue;
    const title = f.name.slice(0, -d.file.length), p = list.find((x) => x.name.toLowerCase() === (title + d.picture).toLowerCase());
    taken.add(f.name);
    if (p) taken.add(p.name);
    out.push({ key: f.name, title, files: p ? [f, p] : [f], what: d.name, size: f.size + (p?.size ?? 0), picture: p?.name ?? null, icon: d.icon ?? 'cube', block: { type: d.type, src: p?.name ?? title + d.picture, alt: title, data: { file: f.name } } });
  }
  for (const f of list) if (!taken.has(f.name)) out.push({ key: f.name, title: f.name, files: [f], what: '', size: f.size, picture: f.kind === 'image' ? f.name : null, icon: ICON[f.kind], block: media(f) ? blockOf(f) : null });
  return out;
}

export function FilesPanel({ app }: { app: App }) {
  const tab = app.active.value, close = () => { app.panel.value = null; };
  const [list, setList] = useState<FileInfo[] | null>(null), [bad, setBad] = useState(''), [gone, setGone] = useState<Row[]>([]), [needed, setNeeded] = useState<Map<string, string>>(new Map());
  const page = tab?.session.ref, say = (e: unknown) => setBad(app.words(e));
  const look = () => { if (page) app.storage.files(page).then(setList, (e) => { setList([]); if (tab!.session.kind === 'rich') say(e); }); };
  useEffect(look, [page]);
  // Which drawing a model belongs to.
  useEffect(() => {
    let on = true;
    void Promise.all((list ?? []).map(async (f) => { const d = kindFor(f.name); return d?.needs && page ? (await d.needs(page, f.name)).map((n): [string, string] => [n, f.name.slice(0, -d.file.length)]) : []; })).then((l) => { if (on) setNeeded(new Map(l.flat())); });
    return () => { on = false; };
  }, [list]);
  if (!tab || !page) return null;
  const words = tab.session.words, used = (r: Row) => r.files.some((f) => words.includes(escapeUrl(f.name)) || words.includes(f.name));
  // Messages at the bottom of the window cannot be reached while a panel is open, so everything happens in the list.
  const act = (work: Promise<unknown>) => { setBad(''); void work.then(look, (e) => { look(); say(e); }); };
  // Both lists change together, so a file never shows twice, or not at all, until the folder is read again.
  const trash = async (r: Row) => {
    const ids: string[] = [];
    for (const f of r.files) ids.push((await app.storage.trashFile(page, f.name)).id);
    setList((l) => (l ?? []).filter((x) => !r.files.some((f) => f.name === x.name)));
    setGone((g) => [...g, { ...r, key: ids[0], ids }]);
  };
  const back = async (r: Row) => {
    for (const id of r.ids!) await app.storage.trashRestore(id);
    setGone((g) => g.filter((x) => x !== r));
    setList((l) => [...(l ?? []).filter((x) => !r.files.some((f) => f.name === x.name)), ...r.files]);
  };
  const all = [...rows(list ?? []), ...gone].sort((a, b) => a.title.localeCompare(b.title));
  const Do = (icon: IconName, label: string, run: () => void, off = false) => <button type="button" class="tool" aria-label={label} title={label} disabled={off} onClick={run}><Icon name={icon} /></button>;
  return (
    <Dialog title="Files of this page" onClose={close}>
      {bad && <p role="alert">{bad}</p>}
      {list && !all.length && !bad && <p class="hint is-flush">No files yet. Drop a picture, a video or a sound on the page, or paste one.</p>}
      {all.length > 0 && <>
        <ul class="files">
          {all.map((r) => {
            const on = used(r), owner = needed.get(r.files[0].name), facts = r.ids ? 'In the trash' : [r.what, bytes(r.size), owner ? `Part of the drawing “${owner}”` : r.block ? (on ? '' : 'Not on the page') : 'Not used'].filter(Boolean).join(' · ');
            return (
              <li key={r.key} class={r.ids ? 'is-gone' : ''}>
                {r.picture && !r.ids ? <img src={app.storage.fileUrl(page, r.picture)} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} /> : <span class="files-kind"><Icon name={r.icon} /></span>}
                <span class="files-name"><b title={r.files[0].name}>{r.title}</b><small>{facts}</small></span>
                {r.ids ? <button type="button" class="quiet" onClick={() => act(back(r))}>Put back</button> : !owner && <>
                  {r.block && Do('plus', on ? 'Put on the page again' : 'Put on the page', () => { close(); void putOn(page, [r.block!]).catch((e) => app.tell(app.words(e), { tone: 'bad' })); })}
                  {Do('folder', 'Show in File Explorer', () => act(app.host.revealFile(page, r.files[0].name)))}
                  {Do('trash', on ? 'It is on the page. Remove it there first' : 'Move to the trash', () => act(trash(r)), on)}
                </>}
              </li>
            );
          })}
        </ul>
        <p class="hint is-flush">{all.length - gone.length === 1 ? '1 file' : `${all.length - gone.length} files`}, {bytes(list!.reduce((n, f) => n + f.size, 0))}. Earlier versions of the page may still show a file that is not on it now.</p>
      </>}
    </Dialog>
  );
}
