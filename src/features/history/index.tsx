// Earlier versions of a page: look at one, see what changed since, and bring it back.
import { signal } from '@preact/signals';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { editorOf } from '../../app/PageView';
import { Preview } from '../../app/Preview';
import { addNodeMenu, addPanel } from '../../app/slots';
import { SplitDialog } from '../../app/SplitDialog';
import type { App, Tab } from '../../core/app';
import { keysOf, registerCommands } from '../../core/commands';
import { around, lineDiff } from '../../core/diff';
import { depthOf } from '../../core/names';
import { plainToMarkdown } from '../../format/markdown';
import type { Ref, Version, VersionText } from '../../storage/types';

const of = signal<Ref | null>(null);
export function openHistory(app: App, page: Ref) {
  of.value = page;
  app.panel.value = 'history';
}

const day = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }), clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
const group = (at: number) => {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 864e5);
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : day.format(at);
};

/** Put an earlier text back. What is there now goes to the history first, so this can always be taken back. */
export async function restore(app: App, tab: Tab, version: VersionText, title = 'The earlier version is back.') {
  const { session } = tab, ed = editorOf(tab), text = version.format === 'txt' && session.format === 'md' ? plainToMarkdown(version.text) : version.text;
  if (!(await session.settle())) return app.tell('This page has to be saved first.', { tone: 'bad' });
  const was: VersionText = { text: session.text, format: session.format };
  ed?.setText(text);
  session.edit(() => ed?.text() ?? text);
  await session.flush(true);
  if (session.dirty) return; // the page says why
  app.tell(title, { action: { label: 'Undo', run: () => void restore(app, tab, was, 'As it was before.') } });
}

function HistoryPanel({ app }: { app: App }) {
  const page = of.value!, close = () => { app.panel.value = null; };
  const [list, setList] = useState<Version[] | null>(null), [now, setNow] = useState<string | null>(null), [text, setText] = useState<VersionText | null>(null), [present, setPresent] = useState<VersionText | null>(null), [view, setView] = useState<'page' | 'changes'>('page'), [bad, setBad] = useState('');
  const tab = app.tabs.value.find((t) => t.session.ref === page);
  const fail = (e: unknown) => setBad(app.words(e));
  useEffect(() => {
    void (async () => {
      await tab?.session.settle();
      const [l, d] = await Promise.all([app.storage.history(page), app.storage.readPage(page)]);
      setPresent({ text: d.text, format: d.format });
      setList(l);
      setNow(l[0]?.id ?? null);
    })().catch(fail);
  }, [page]);
  useEffect(() => {
    if (!now) return;
    let on = true;
    app.storage.historyRead(page, now).then((v) => { if (on) { setText(v); setBad(''); } }, fail);
    return () => { on = false; };
  }, [now, page]);
  const lines = useMemo(() => {
    if (!text || !present || view !== 'changes') return [];
    return around(lineDiff(text.format === 'txt' && present.format === 'md' ? plainToMarkdown(text.text) : text.text, present.text));
  }, [text, present, view]);
  const back = async () => {
    if (!text) return;
    close();
    const t = tab ?? (await app.openPage(page, { newTab: true }));
    if (t) await restore(app, t, text);
  };
  if (!list && !bad) return null;
  return (
    <SplitDialog title={`History of “${app.titleOf(page)}”`} onClose={close} now={now} onPick={setNow} onEnter={() => void back()}
      empty={bad || 'No earlier versions yet. While you write, the page before your changes is kept here every few minutes.'}
      items={(list ?? []).map((v) => ({ key: v.id, title: clock.format(v.at), side: `${Math.max(0.1, Math.round(v.size / 102.4) / 10)} KB`, group: group(v.at) }))}
      foot={<>
        <fieldset class="choice is-small"><legend class="for-readers">Show</legend>
          <div>{([['page', 'Page'], ['changes', 'What changed since']] as const).map(([v, t]) => <label key={v}><input type="radio" name="history-view" checked={view === v} onChange={() => setView(v)} /><span>{t}</span></label>)}</div>
        </fieldset>
        <span class="grow" />
        {bad && <small>{bad}</small>}
        <button type="button" class="solid" disabled={!text} onClick={() => void back()}>Bring this back</button>
      </>}>
      {text && view === 'page' && <Preview app={app} text={text.text} format={text.format} from={page} label="Earlier version" />}
      {text && view === 'changes' && (lines.length ? (
        <div class="changes" tabIndex={0} role="region" aria-label="What changed since">
          {lines.map((l, i) => (l ? <div key={i} data-kind={l.kind}><span class="for-readers">{l.kind === 'gone' ? 'Taken out: ' : l.kind === 'new' ? 'Added: ' : ''}</span>{l.text || ' '}</div> : <hr key={i} />))}
        </div>
      ) : <p class="hint">Nothing. The page is the same now.</p>)}
    </SplitDialog>
  );
}

export function history(app: App) {
  addPanel('history', HistoryPanel);
  addNodeMenu(30, (a, r) => (depthOf(r) === 3 ? [{ label: 'Page history', icon: 'history', keys: r === a.active.value?.session.ref ? keysOf('page.history') : undefined, run: () => openHistory(a, r) }] : []));
  registerCommands({ id: 'page.history', title: 'Page history', group: 'Pages', keys: ['Ctrl+Shift+H'], when: () => app.active.value !== null, run: () => openHistory(app, app.active.value!.session.ref) });
}
