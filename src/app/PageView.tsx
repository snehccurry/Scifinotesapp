import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import type { App, Tab } from '../core/app';
import { isPlainName } from '../core/names';
import type { SaveState } from '../core/session';
import { plainEditor } from '../editor/plain/plain';
import { isRich, richEditor } from '../editor/rich/rich';
import type { PageEditor } from '../editor/types';
import { Icon } from './Icon';
import { goBackTo, keepPlace, placeIn, placesOf } from './places';
import { slots } from './slots';

/** The editor of each open tab, for features that work on the page in front. */
export const editors = new Map<number, PageEditor>();
/** Goes up when an editor was made or closed. */
export const editorsChanged = signal(0);
export const editorOf = (tab: Tab | null | undefined) => (tab ? editors.get(tab.key) : undefined);
/** The editor of the page in front. What is drawn from it is drawn again when another page comes to the front. */
export const front = (app: App) => (editorsChanged.value, editorOf(app.active.value));
/** How often the page in front looks whether another program changed its file. */
const LOOK_EVERY = 3000;

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

function SaveMark({ state }: { state: SaveState }) {
  const [text, bad] = state.is === 'failed' ? ['Not saved yet', true] : state.is === 'conflict' || state.is === 'gone' ? ['Waiting for you', true] : state.is === 'saved' ? [state.at ? `Saved ${clock.format(state.at)}` : 'Saved', false] : ['Editing', false];
  return <span class={`save-mark${bad ? ' is-bad' : ''}`} data-state={state.is}>{text}</span>;
}

export function PageView({ app, tab }: { app: App; tab: Tab }) {
  const { session } = tab, here = app.activeKey.value === tab.key;
  const host = useRef<HTMLDivElement>(null), scroll = useRef<HTMLDivElement>(null), title = useRef<HTMLTextAreaElement>(null);
  const editor = useRef<PageEditor | undefined>(undefined);
  const [seen, setSeen] = useState(here); // editors are made when their tab is first looked at
  useLayoutEffect(() => { if (here) setSeen(true); }, [here]);

  // In the same frame as the title, so a page never shows without its words and no typed key is lost.
  useLayoutEffect(() => {
    if (!seen || !host.current) return;
    const make = session.format === 'md' ? richEditor : plainEditor;
    const ed = make({
      text: session.words,
      label: 'Page text',
      page: {
        ref: () => session.ref,
        storage: app.storage,
        fileUrl: (n) => app.storage.fileUrl(session.ref, n),
        target: (href) => app.follow(session.ref, href),
        address: (to) => app.address(session.ref, to),
      },
      onEdit: (read) => session.edit(read),
    });
    host.current.replaceChildren(ed.dom);
    editor.current = ed;
    editors.set(tab.key, ed);
    editorsChanged.value++;
    if (words.current !== null && isRich(ed)) ed.setCursor(placeIn(ed.editor.state.doc, words.current));
    words.current = null;
    const was = placesOf(app)[session.ref], stop = was && typeof ResizeObserver !== 'undefined' ? goBackTo(scroll.current!, scroll.current!.firstElementChild as HTMLElement, ed, was) : undefined;
    return () => { stop?.(); note(); editors.delete(tab.key); ed.destroy(); editorsChanged.value++; };
  }, [seen, session]);
  // Where the reader is, noted when the page is left and when the window is closed or loses the focus.
  const top = useRef(0);
  /** A plain page that is turned into a page: its words before the cursor. */
  const words = useRef<string | null>(null);
  const note = () => {
    const ed = editor.current;
    if (!ed) return;
    const other = ed.kind === 'plain' && !isPlainName(session.ref);
    if (other) words.current = ed.text().slice(0, ed.cursor());
    keepPlace(app, session.ref, [Math.round(top.current), other ? 0 : ed.cursor()]);
  };
  useEffect(() => {
    if (!here) return;
    addEventListener('blur', note);
    app.leaving.add(note);
    return () => { removeEventListener('blur', note); app.leaving.delete(note); note(); };
  }, [here, session]);

  // Another app may have changed the page: look when the window is used again, and now and then while it is seen.
  useEffect(() => {
    const look = () => void session.refresh().then((t) => { if (t !== null) editor.current?.setText(t); });
    addEventListener('focus', look);
    const timer = here ? setInterval(() => { if (document.visibilityState === 'visible') look(); }, LOOK_EVERY) : undefined;
    return () => { removeEventListener('focus', look); clearInterval(timer); };
  }, [session, here]);
  // A page this one links to may have a new name, or be gone.
  const tree = app.tree.value;
  useEffect(() => editor.current?.freshLinks(), [tree]);

  // However the page came to the front, the next key goes into it: into the title of a new page, else into its words, once
  // no panel lies over them. Only a name that is being typed in the lists is left alone.
  const want = app.wantTitle.value === tab.key, called = app.wantPage.value === tab.key && !app.panel.value && !app.question.value;
  useLayoutEffect(() => {
    if (!here || !seen || !(want || called)) return;
    if (want) {
      title.current?.focus();
      title.current?.select();
      app.wantTitle.value = null;
    } else if (!app.renaming.value) editor.current?.focus();
    app.wantPage.value = null;
  }, [here, want, called, seen]);

  const shown = session.title.value;
  const fit = () => {
    const t = title.current;
    if (t) { t.style.height = '0'; t.style.height = `${t.scrollHeight}px`; }
  };
  // What is being typed there is never replaced. It is kept when the field is left: see `letGo` in core/app.ts.
  const typing = useRef(false);
  const put = () => {
    if (title.current && !typing.current) title.current.value = session.title.value;
    fit();
  };
  useLayoutEffect(put, [shown]);
  useLayoutEffect(fit, [here]);
  useEffect(() => {
    if (!title.current || typeof ResizeObserver === 'undefined') return;
    let w = 0;
    const o = new ResizeObserver(([e]) => { if (e.contentRect.width !== w) { w = e.contentRect.width; fit(); } });
    o.observe(title.current);
    return () => o.disconnect();
  }, []);
  const rename = async (typed: string) => {
    typing.current = false;
    const v = typed.replace(/\s+/g, ' ').trim();
    if (v && v !== shown) await app.rename(session.ref, v);
    put();
  };

  const state = session.state.value;
  return (
    <section class="page" id={`page-${tab.key}`} role={app.host.page ? undefined : 'tabpanel'} aria-label={shown} hidden={!here} data-kind={session.kind}>
      {state.is === 'conflict' && (
        <div class="banner" role="alert">
          <Icon name="alert" /><p>This page was also changed outside the app. The one you don’t pick is kept in the page’s history.</p>
          <div>
            <button type="button" onClick={() => void session.resolve('mine').catch((e) => app.tell(app.words(e), { tone: 'bad' }))}>Keep what’s here</button>
            <button type="button" onClick={() => void session.resolve('theirs').then((t) => t !== null && editor.current?.setText(t)).catch((e) => app.tell(app.words(e), { tone: 'bad' }))}>Use the other one</button>
          </div>
        </div>
      )}
      {state.is === 'gone' && (
        <div class="banner" role="alert">
          <Icon name="alert" /><p>This page’s file is gone: it was moved, renamed or deleted outside the app. Your words are still here.</p>
          <div>
            <button type="button" onClick={() => void app.putBack(tab)}>Make the page again</button>
            <button type="button" onClick={() => void app.closeTab(tab.key)}>Close it</button>
          </div>
        </div>
      )}
      {state.is === 'failed' && (
        <div class="banner" role="alert">
          <Icon name="alert" /><p>{state.message} Your words are still here, and saving will be tried again.</p>
          <button type="button" onClick={() => void session.flush()}>Try now</button>
        </div>
      )}
      {here && slots.pageBars.map((b) => <b.view key={b.id} app={app} tab={tab} />)}
      <div class="page-scroll" ref={scroll} onScroll={(e) => { top.current = e.currentTarget.scrollTop; }}>
        <div class="page-column">
          <textarea ref={title} class="page-title" rows={1} aria-label="Page title" maxLength={200} spellcheck={false} defaultValue={shown} onInput={() => { typing.current = true; fit(); }} onBlur={(e) => void rename(e.currentTarget.value)}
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
          {here && slots.pageFoot.map((f) => <f.view key={f.id} app={app} tab={tab} />)}
        </div>
      </div>
    </section>
  );
}
