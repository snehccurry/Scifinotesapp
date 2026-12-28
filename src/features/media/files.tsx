// Every file in a page's folder, on the page or not. What was removed from a page is still here, because Undo and
// earlier versions may need it; this is the place to see it and to clear it away.
import { useEffect, useState } from 'preact/hooks';
import { Dialog } from '../../app/Dialog';
import { Icon, type IconName } from '../../app/Icon';
import type { App } from '../../core/app';
import { escapeUrl } from '../../format/embed';
import type { FileInfo, FileKind } from '../../storage/types';
import { blockOf, putOn } from './add';
import { bytes } from './maths';

const ICON: Record<FileKind, IconName> = { image: 'picture', video: 'video', audio: 'sound', model: 'glass', drawing: 'rename', text: 'plain' };
const media = (f: FileInfo) => ['image', 'video', 'audio'].includes(f.kind);

export function FilesPanel({ app }: { app: App }) {
  const tab = app.active.value, close = () => { app.panel.value = null; };
  const [list, setList] = useState<FileInfo[] | null>(null), [bad, setBad] = useState(''), [gone, setGone] = useState<{ file: FileInfo; id: string }[]>([]);
  const page = tab?.session.ref, say = (e: unknown) => setBad(app.words(e));
  const look = () => { if (page) app.storage.files(page).then(setList, (e) => { setList([]); if (tab!.session.kind === 'rich') say(e); }); };
  useEffect(look, [page]);
  if (!tab || !page) return null;
  const words = tab.session.words, used = (n: string) => words.includes(escapeUrl(n)) || words.includes(n);
  // Messages at the bottom of the window cannot be reached while a panel is open, so everything happens in the list.
  const act = (work: Promise<unknown>) => { setBad(''); void work.then(look, say); };
  // Both lists change together, so a file never shows twice, or not at all, until the folder is read again.
  const trash = async (f: FileInfo) => {
    const item = await app.storage.trashFile(page, f.name);
    setList((l) => (l ?? []).filter((x) => x.name !== f.name));
    setGone((g) => [...g, { file: f, id: item.id }]);
  };
  const back = async (f: FileInfo, id: string) => {
    await app.storage.trashRestore(id);
    setGone((g) => g.filter((x) => x.id !== id));
    setList((l) => [...(l ?? []).filter((x) => x.name !== f.name), f]);
  };
  const all = [...(list ?? []).map((file) => ({ file, id: '' })), ...gone].sort((a, b) => a.file.name.localeCompare(b.file.name));
  const Do = (icon: IconName, label: string, run: () => void, off = false) => <button type="button" class="tool" aria-label={label} title={label} disabled={off} onClick={run}><Icon name={icon} /></button>;
  return (
    <Dialog title="Files of this page" onClose={close}>
      {bad && <p role="alert">{bad}</p>}
      {list && !all.length && !bad && <p class="hint is-flush">No files yet. Drop a picture, a video or a sound on the page, or paste one.</p>}
      {all.length > 0 && <>
        <ul class="files">
          {all.map(({ file: f, id }) => {
            const on = used(f.name);
            return (
              <li key={id || f.name} class={id ? 'is-gone' : ''}>
                {f.kind === 'image' && !id ? <img src={app.storage.fileUrl(page, f.name)} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} /> : <span class="files-kind"><Icon name={ICON[f.kind]} /></span>}
                <span class="files-name"><b title={f.name}>{f.name}</b><small>{id ? 'In the trash' : `${bytes(f.size)}${on ? '' : media(f) ? ' · Not on the page' : ' · Part of a drawing'}`}</small></span>
                {id ? <button type="button" class="quiet" onClick={() => act(back(f, id))}>Put back</button> : media(f) && <>
                  {Do('plus', on ? 'Put on the page again' : 'Put on the page', () => { close(); void putOn(page, [blockOf(f)]).catch((e) => app.tell(app.words(e), { tone: 'bad' })); })}
                  {Do('folder', 'Show in File Explorer', () => act(app.host.revealFile(page, f.name)))}
                  {Do('trash', on ? 'It is on the page. Remove it there first' : 'Move to the trash', () => act(trash(f)), on)}
                </>}
              </li>
            );
          })}
        </ul>
        <p class="hint is-flush">{list!.length === 1 ? '1 file' : `${list!.length} files`}, {bytes(list!.reduce((n, f) => n + f.size, 0))}. Earlier versions of the page may still show a file that is not on it now.</p>
      </>}
    </Dialog>
  );
}
