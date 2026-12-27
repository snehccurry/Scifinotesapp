import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { App, Tab } from '../core/app';
import type { SaveState } from '../core/session';
import { plainEditor } from '../editor/plain/plain';
import { richEditor } from '../editor/rich/rich';
import type { PageEditor } from '../editor/types';
import { Icon } from './Icon';
import { slots } from './slots';

/** The editor of each open tab, for features that work on the page in front. */
export const editors = new Map<number, PageEditor>();

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

function SaveMark({ state }: { state: SaveState }) {
  const [text, bad] = state.is === 'failed' ? ['Not saved yet', true] : state.is === 'conflict' ? ['Waiting for you', true] : state.is === 'saved' ? [state.at ? `Saved ${clock.format(state.at)}` : 'Saved', false] : ['Editing', false];
  return <span class={`save-mark${bad ? ' is-bad' : ''}`} data-state={state.is}>{text}</span>;
}

export function PageView({ app, tab }: { app: App; tab: Tab }) {
  const { session } = tab, here = app.activeKey.value === tab.key;
  const host = useRef<HTMLDivElement>(null), title = useRef<HTMLTextAreaElement>(null);
  const editor = useRef<PageEditor | undefined>(undefined);
  const [seen, setSeen] = useState(here); // editors are made when their tab is first looked at
  useLayoutEffect(() => { if (here) setSeen(true); }, [here]);

  // In the same frame as the title, so a page never shows without its words and no typed key is lost.
  useLayoutEffect(() => {
    if (!seen || !host.current) return;
    const make = session.format === 'md' ? richEditor : plainEditor;
    const ed = make({
      text: session.text,
      label: 'Page text',
      page: { ref: () => session.ref, storage: app.storage, fileUrl: (n) => app.storage.fileUrl(session.ref, n) },
      onEdit: (read) => session.edit(read),
    });
    host.current.replaceChildren(ed.dom);
    editor.current = ed;
    editors.set(tab.key, ed);
    return () => { editors.delete(tab.key); ed.destroy(); };
  }, [seen, session]);

  // Come back to a page that another app may have changed.
  useEffect(() => {
    const look = () => void session.refresh().then((t) => { if (t !== null) editor.current?.setText(t); });
    addEventListener('focus', look);
    return () => removeEventListener('focus', look);
  }, [session]);

  const want = app.wantTitle.value === tab.key;
  useLayoutEffect(() => {
    if (!here) return;
    if (want) {
      title.current?.focus();
      title.current?.select();
      app.wantTitle.value = null;
    } else if (seen && document.activeElement === document.body) editor.current?.focus();
  }, [here, want, seen]);

  const shown = session.title.value;
  const fit = () => {
    const t = title.current;
    if (t) { t.style.height = '0'; t.style.height = `${t.scrollHeight}px`; }
  };
  useLayoutEffect(() => { if (title.current) { title.current.value = shown; fit(); } }, [shown, here]);
  useEffect(() => {
    if (!title.current || typeof ResizeObserver === 'undefined') return;
    let w = 0;
    const o = new ResizeObserver(([e]) => { if (e.contentRect.width !== w) { w = e.contentRect.width; fit(); } });
    o.observe(title.current);
    return () => o.disconnect();
  }, []);
  const rename = async () => {
    const v = title.current!.value.replace(/\s+/g, ' ').trim();
    if (v && v !== shown) await app.rename(session.ref, v);
    if (title.current) { title.current.value = session.title.value; fit(); }
  };

  const state = session.state.value;
  return (
    <section class="page" id={`page-${tab.key}`} role={app.host.page ? undefined : 'tabpanel'} aria-label={shown} hidden={!here} data-kind={session.kind}>
      {state.is === 'conflict' && (
        <div class="banner" role="alert">
          <Icon name="alert" /><p>This page was also changed outside the app. The one you don’t pick is kept in the page’s history.</p>
          <button type="button" onClick={() => void session.resolve('mine').catch((e) => app.tell(app.words(e), { tone: 'bad' }))}>Keep what’s here</button>
          <button type="button" onClick={() => void session.resolve('theirs').then((t) => t !== null && editor.current?.setText(t)).catch((e) => app.tell(app.words(e), { tone: 'bad' }))}>Use the other one</button>
        </div>
      )}
      {state.is === 'failed' && (
        <div class="banner" role="alert">
          <Icon name="alert" /><p>{state.message} Your words are still here, and saving will be tried again.</p>
          <button type="button" onClick={() => void session.flush()}>Try now</button>
        </div>
      )}
      <div class="page-scroll">
        <div class="page-column">
          <textarea ref={title} class="page-title" rows={1} aria-label="Page title" maxLength={200} spellcheck={false} defaultValue={shown} onInput={fit} onBlur={() => void rename()}
            onKeyDown={(e) => {
              if (e.isComposing) return;
              if (e.key === 'Enter') { e.preventDefault(); editor.current?.focus('start'); }
              if (e.key === 'Escape') { e.currentTarget.value = shown; editor.current?.focus(); }
            }} />
          <div class="page-line">
            <time dateTime={new Date(session.created).toISOString()}>{day.format(session.created)}</time>
            <SaveMark state={state} />
            <span class="grow" />
            {slots.pageTools.map((t) => <t.view key={t.id} app={app} tab={tab} />)}
          </div>
          <div class="page-body" ref={host} />
        </div>
      </div>
    </section>
  );
}
