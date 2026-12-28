// Earlier versions of a page and of its drawings: look at one, see what changed since, and bring it back.
import { signal } from '@preact/signals';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Icon } from '../../app/Icon';
import { editorOf } from '../../app/PageView';
import { Preview } from '../../app/Preview';
import { addNodeMenu, addPanel } from '../../app/slots';
import { SplitDialog } from '../../app/SplitDialog';
import type { App, Tab } from '../../core/app';
import { keysOf, registerCommands } from '../../core/commands';
import { around, lineDiff } from '../../core/diff';
import { depthOf } from '../../core/names';
import { clock, dayOf } from '../../core/say';
import { plainToMarkdown } from '../../format/markdown';
import type { Ref, Version, VersionText } from '../../storage/types';
import { kindFor } from '../media/files';
import { bringBack, drawingsOf, fetchBack, lookAt, seenInTrash, type PastDrawing } from '../media/versions';

const of = signal<{ page: Ref; file: string | null } | null>(null);
/** `file`: one of the page's drawings instead of its words. */
export function openHistory(app: App, page: Ref, file: string | null = null) {
  of.value = { page, file };
  app.panel.value = 'history';
}

/** Put an earlier text back. What is there now goes to the history first, so this can always be taken back. */
export async function restore(app: App, tab: Tab, version: VersionText, title = 'The earlier version is back.') {
  const { session } = tab, ed = editorOf(tab), text = version.format === 'txt' && session.format === 'md' ? plainToMarkdown(version.text) : version.text;
  if (!(await session.settle())) return app.tell('This page has to be saved first.', { tone: 'bad' });
  const was: VersionText = { text: session.text, format: session.format };
  ed?.setText(text);
  session.edit(() => ed?.text() ?? text);
  await session.flush(true);
  if (session.dirty) return; // the page says why
  if (session.kind === 'rich') await fetchBack(app, session.ref, session.text).catch((e) => app.tell(app.words(e), { tone: 'bad' }));
  app.tell(title, { action: { label: 'Undo', run: () => void restore(app, tab, was, 'As it was before.') } });
}

/** What is shown: the words of the page, or one of its drawings by its file. */
interface Shown { file: string | null; list: Version[]; present: VersionText | null }

function HistoryPanel({ app }: { app: App }) {
  const { page, file: first } = of.value!, close = () => { app.panel.value = null; };
  const [file, setFile] = useState(first), [at, setAt] = useState<Shown | null>(null), [now, setNow] = useState<string | null>(null), [bad, setBad] = useState(''), [drawings, setDrawings] = useState<PastDrawing[]>([]);
  const [text, setText] = useState<(VersionText & { thrown?: Map<string, string> }) | null>(null), [view, setView] = useState<'page' | 'changes'>('page'), [look, setLook] = useState<{ key: string; url: string; empty: boolean } | null>(null);
  const tab = app.tabs.value.find((t) => t.session.ref === page);
  const picked = useRef(false); // somebody chose the version that is shown
  const fail = (e: unknown) => setBad(app.words(e));
  useEffect(() => { void drawingsOf(app, page).then(setDrawings, () => {}); }, [page]);
  useEffect(() => {
    let on = true;
    picked.current = false;
    void (async () => {
      let present: VersionText | null = null, list: Version[];
      if (file) list = await app.storage.fileHistory(page, file);
      else {
        await tab?.session.settle();
        const [l, d] = await Promise.all([app.storage.history(page), app.storage.readPage(page)]);
        [list, present] = [l, { text: d.text, format: d.format }];
      }
      if (!on) return;
      setBad('');
      setAt({ file, list, present });
      setNow(list[0]?.id ?? null);
    })().catch((e) => { if (on) fail(e); });
    return () => { on = false; };
  }, [page, file]);
  const shown = at?.file === file ? now : null;
  useEffect(() => {
    if (!shown) return;
    let on = true, url = '';
    // Drawings that come back with this version are shown, also while they are still in the trash.
    if (!file) app.storage.historyRead(page, shown).then(async (v) => ({ ...v, thrown: v.format === 'md' ? await seenInTrash(app, page, v.text).catch(() => undefined) : undefined })).then((v) => { if (on) { setText(v); setBad(''); } }, (e) => { if (on) fail(e); });
    // Going through the list with the arrow keys must not draw every one of them.
    const t = file ? setTimeout(() => void app.storage.fileHistoryRead(page, file, shown).then((x) => (on ? lookAt(app, page, file, x) : null)).then((l) => {
      if (!l || !on) return;
      // A drawing that was wiped begins with the last version that has something in it.
      const older = l.empty && !picked.current ? at!.list[at!.list.findIndex((v) => v.id === shown) + 1] : undefined;
      if (older) return setNow(older.id);
      setLook({ key: shown, url: (url = URL.createObjectURL(l.picture)), empty: l.empty });
      setBad('');
    }).catch((e) => { if (on) fail(e); }), 90) : undefined;
    return () => { on = false; clearTimeout(t); if (url) URL.revokeObjectURL(url); };
  }, [shown, file, page]);
  const present = at?.present;
  const lines = useMemo(() => {
    if (!text || !present || view !== 'changes') return [];
    return around(lineDiff(text.format === 'txt' && present.format === 'md' ? plainToMarkdown(text.text) : text.text, present.text));
  }, [text, present, view]);
  const back = async () => {
    if (!shown || (!file && !text)) return;
    close();
    if (file) return bringBack(app, page, file, shown);
    const t = tab ?? (await app.openPage(page, { newTab: true }));
    if (t) await restore(app, t, text!);
  };
  if (!at && !bad) return null;
  const drawing = drawings.find((d) => d.file === file);
  return (
    <SplitDialog title={`History of “${app.titleOf(page)}”`} onClose={close} now={now} onPick={(id) => { picked.current = true; setNow(id); }} onEnter={() => void back()}
      top={(drawings.length > 0 || file) && (
        <div class="split-top" role="group" aria-label="History of" onWheel={(e) => { if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY; }}>
          {[{ file: null, title: 'Words of the page', what: '' }, ...drawings].map((d) => <button key={d.file ?? ''} type="button" class={`chip${d.file === file ? ' is-on' : ''}`} aria-pressed={d.file === file} title={d.what || undefined} onClick={() => setFile(d.file)}>{d.file && <Icon name={kindFor(d.file)?.icon ?? 'cube'} size={12} />}<span>{d.title}</span></button>)}
        </div>
      )}
      empty={bad || (file ? 'No earlier versions of this drawing yet. While you draw, it is kept here every few minutes, and always before most of it goes.' : 'No earlier versions yet. While you write, the page before your changes is kept here every few minutes.')}
      items={(at?.list ?? []).map((v) => ({ key: v.id, title: clock(v.at), side: `${Math.max(0.1, Math.round(v.size / 102.4) / 10)} KB`, group: dayOf(v.at) }))}
      foot={<>
        {!file && <fieldset class="choice is-small"><legend class="for-readers">Show</legend>
          <div>{([['page', 'Page'], ['changes', 'What changed since']] as const).map(([v, t]) => <label key={v}><input type="radio" name="history-view" checked={view === v} onChange={() => setView(v)} /><span>{t}</span></label>)}</div>
        </fieldset>}
        <span class="grow" />
        {bad && <small>{bad}</small>}
        <button type="button" class="solid" disabled={!shown || (!file && !text)} onClick={() => void back()}>Bring this back</button>
      </>}>
      {file ? look?.key === shown && (look?.empty ? <p class="hint">There is nothing in this version.</p> : <img class="past-drawing" src={look?.url} alt={`${drawing?.title ?? 'The drawing'} as it was`} draggable={false} />) : <>
        {text && view === 'page' && <Preview app={app} text={text.text} format={text.format} from={page} label="Earlier version" thrown={text.thrown} />}
        {text && view === 'changes' && (lines.length ? (
          <div class="changes" tabIndex={0} role="region" aria-label="What changed since">
            {lines.map((l, i) => (l ? <div key={i} data-kind={l.kind}><span class="for-readers">{l.kind === 'gone' ? 'Taken out: ' : l.kind === 'new' ? 'Added: ' : ''}</span>{l.text || ' '}</div> : <hr key={i} />))}
          </div>
        ) : <p class="hint">Nothing. The page is the same now.</p>)}
      </>}
    </SplitDialog>
  );
}

export function history(app: App) {
  addPanel('history', HistoryPanel);
  addNodeMenu(30, (a, r) => (depthOf(r) === 3 ? [{ label: 'Page history', icon: 'history', keys: r === a.active.value?.session.ref ? keysOf('page.history') : undefined, run: () => openHistory(a, r) }] : []));
  registerCommands({ id: 'page.history', title: 'Page history', group: 'Pages', keys: ['Ctrl+Shift+H'], when: () => app.active.value !== null, run: () => openHistory(app, app.active.value!.session.ref) });
}
