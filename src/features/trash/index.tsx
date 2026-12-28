// The trash: look at what is in it, put it back, or delete it for good.
import { useEffect, useState } from 'preact/hooks';
import { Icon } from '../../app/Icon';
import { Preview } from '../../app/Preview';
import { addPanel, slots } from '../../app/slots';
import { SplitDialog } from '../../app/SplitDialog';
import type { App } from '../../core/app';
import { kindOf } from '../../core/kinds';
import { registerCommands } from '../../core/commands';
import { depthOf, parentOf } from '../../core/names';
import { bytes, clock, count, dayOf } from '../../core/say';
import type { Ref, TrashItem, TrashLook } from '../../storage/types';

/** When it went there. The first app wrote the time only into the name. */
export function when(i: Pick<TrashItem, 'id' | 'at'>): number {
  if (i.at) return i.at;
  const m = /^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d) /.exec(i.id);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : 0;
}
const KIND = { notebook: 'Notebook', section: 'Section', page: '', file: 'File' };
/** Where it was: `Physics / Waves`. For a file that is its page. */
const from = (i: TrashItem) => (i.kind === 'file' ? parentOf(parentOf(i.from)).replace(/\.txt$/i, '') : parentOf(i.from)).split('/').filter(Boolean).join(' / ');
const inside = (l: TrashLook) => [l.pageCount ? count(l.pageCount, 'page') : '', l.files ? count(l.files, 'file') : '', l.size < 1000 ? 'less than 1 KB' : bytes(l.size)].filter(Boolean).join(', ');

function TrashPanel({ app }: { app: App }) {
  const [items, setItems] = useState<TrashItem[] | null>(null), [now, setNow] = useState<string | null>(null), [look, setLook] = useState<{ id: string; look: TrashLook } | null>(null);
  const [note, setNote] = useState<{ text: string; bad?: boolean; open?: Ref } | null>(null), [busy, setBusy] = useState(false);
  const close = () => { app.panel.value = null; }, bad = (e: unknown) => setNote({ text: app.words(e), bad: true });
  const read = async (next?: string | null) => {
    const l = await app.storage.trashList();
    setItems(l);
    setNow((was) => l.find((x) => x.id === (next ?? was))?.id ?? l[0]?.id ?? null);
  };
  useEffect(() => { read().catch((e) => { setItems([]); bad(e); }); }, []);
  const item = items?.find((x) => x.id === now) ?? null;
  const picture = item?.kind === 'file' && kindOf(item.title) === 'image';
  useEffect(() => {
    if (!now) return;
    let on = true;
    app.storage.trashLook(now).then((l) => on && setLook({ id: now, look: l }), (e) => on && bad(e));
    return () => { on = false; };
  }, [now]);
  const seen = look && look.id === now ? look.look : null;
  /** It is not in the trash any more, so the message with its Undo goes as well. */
  const hush = (id: string) => app.toasts.value.filter((t) => t.about === id).forEach((t) => app.hush(t.id));
  /** One thing at a time; the list then stands on the one below. */
  const act = async (work: () => Promise<{ text: string; open?: Ref } | null>) => {
    if (busy) return;
    const i = items!.findIndex((x) => x.id === now);
    let next = now; // after a no, or when it did not work, the same thing stays picked
    setBusy(true);
    setNote(null);
    try {
      const done = await work();
      if (done) { setNote(done); next = items![i + 1]?.id ?? items![i - 1]?.id ?? null; }
    } catch (e) { bad(e); }
    await read(next).catch(bad);
    setBusy(false);
  };
  const back = () => item && void act(async () => {
    const r = await app.storage.trashRestore(item.id);
    hush(item.id);
    await app.reload();
    app.host.announce({ kind: 'changed' });
    return { text: item.kind === 'file' ? `“${item.title}” is back in the files of “${app.titleOf(r)}”.` : `“${app.titleOf(r)}” is back${depthOf(r) > 1 ? ` in ${app.titleOf(parentOf(r))}` : ''}.`, open: r };
  });
  const forGood = () => item && void act(async () => {
    const what = seen && item.kind !== 'file' && (seen.files || seen.pageCount) ? `With it ${seen.files + seen.pageCount === 1 ? 'goes' : 'go'} ${[seen.pageCount ? count(seen.pageCount, 'page') : '', seen.files ? count(seen.files, 'file') : ''].filter(Boolean).join(' and ')}.` : '';
    if (!(await app.ask({ title: `Delete “${item.title}” for good?`, text: `${what} This can’t be undone.`.trim(), yes: 'Delete for good', danger: true }))) return null;
    await app.storage.trashDelete(item.id);
    hush(item.id);
    return { text: `“${item.title}” is deleted.` };
  });
  const empty = () => void act(async () => {
    const all = items!;
    if (!(await app.ask({ title: 'Empty the trash?', text: `${all.length === 1 ? 'The one thing in it is' : `All ${all.length} things in it are`} deleted for good. This can’t be undone.`, yes: 'Empty the trash', danger: true }))) return null;
    const stuck: string[] = [];
    for (const i of all) await app.storage.trashDelete(i.id).then(() => hush(i.id), () => { stuck.push(i.title); });
    if (stuck.length) throw new Error(`${count(stuck.length, 'thing')} could not be deleted. Something else may be using “${stuck[0]}”.`);
    return { text: 'The trash is empty.' };
  });
  const open = (r: Ref) => { close(); if (depthOf(r) === 3) void app.openPage(r, { newTab: true }); else app.showSection(depthOf(r) === 2 ? r : (app.tree.value.find((n) => n.ref === r)?.sections[0]?.ref ?? null)); };
  if (!items) return null;
  const said = <div class="split-note" role="status">{note && <p class={note.bad ? 'is-bad' : ''}>{note.bad && <Icon name="alert" />}<span>{note.text}</span>{note.open && <button type="button" class="quiet" onClick={() => open(note.open!)}>Open it</button>}</p>}</div>;
  return (
    <SplitDialog title="Trash" onClose={close} now={now} onPick={(k) => { setNow(k); setNote(null); }} onEnter={back}
      empty={<div class="trash-empty">{said}<p>The trash is empty. What you delete waits here until you put it back or delete it for good.</p></div>}
      items={items.map((i) => {
        const at = when(i);
        return { key: i.id, title: i.title, side: at ? clock(at) : undefined, about: [KIND[i.kind], from(i)].filter(Boolean).join(' · ') || undefined, group: at ? dayOf(at) : 'Earlier' };
      })}
      foot={<>
        <button type="button" class="quiet is-danger" disabled={busy} onClick={empty}>Empty the trash</button>
        <span class="grow" />
        <button type="button" class="quiet is-danger" disabled={busy || !item} onClick={forGood}>Delete for good</button>
        <button type="button" class="solid" disabled={busy || !item} onClick={back}>Put back</button>
      </>}>
      {said}
      {item && seen && (seen.text !== null && seen.text.trim() ? <Preview app={app} text={seen.text} format={seen.format || 'txt'} from={item.from || 'None/None/None'} label={`Words of ${item.title}`} trashed={item.id} /> : (
        <div class="trash-look">
          {picture ? <img src={app.storage.trashUrl(item.id)} alt={item.title} /> : <Icon name={item.kind === 'notebook' ? 'notebook' : item.kind === 'section' ? 'folder' : item.kind === 'file' ? 'files' : 'page'} size={26} />}
          <p>{seen.pageCount ? 'These pages are in it:' : item.kind === 'page' ? 'This page has no words.' : item.kind === 'file' ? 'It goes back to the files of its page.' : 'It has no pages.'}</p>
          {seen.pages.length > 0 && <ul class="plain-list" tabIndex={0} aria-label="Pages">{seen.pages.map((p, i) => <li key={i}>{p}</li>)}{seen.pageCount > seen.pages.length && <li>and {seen.pageCount - seen.pages.length} more</li>}</ul>}
        </div>
      ))}
      {item && seen && <p class="split-facts">{inside(seen).replace(/^l/, 'L')}</p>}
    </SplitDialog>
  );
}

export function trash(app: App) {
  if (app.host.page) return;
  addPanel('trash', TrashPanel);
  registerCommands({ id: 'app.trash', title: 'Trash', group: 'Pages', keys: ['Ctrl+Shift+Delete'], run: () => { app.panel.value = 'trash'; } });
  slots.appMenu.push({ command: 'app.trash', order: 20 });
}
