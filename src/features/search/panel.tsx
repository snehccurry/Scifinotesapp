// Search the words of every page (Ctrl+Shift+F). Empty, it shows the tags.
import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Dialog } from '../../app/Dialog';
import { Icon } from '../../app/Icon';
import { editorOf } from '../../app/PageView';
import type { App } from '../../core/app';
import { parentOf } from '../../core/names';
import type { PageHit, Part, Ref, SearchResults, TagCount } from '../../storage/types';
import { findAt } from './find';

/** Kept while the app runs, so the search is still there when someone comes back to it. */
const asked = signal({ text: '', matchCase: false, wholeWords: false, only: false });
export function openSearch(app: App, text?: string) {
  if (text !== undefined) asked.value = { ...asked.value, text, matchCase: false };
  app.panel.value = 'search';
}

const Lit = ({ parts }: { parts: Part[] }) => <>{parts.map(([t, hit], i) => (hit ? <mark key={i}>{t}</mark> : t))}</>;
type Row = { hit: PageHit; line: number };

/** The page, and the place on it. */
async function show(app: App, { hit, line }: Row, newTab: boolean) {
  const wish = app.wish(), tab = await app.openPage(hit.ref, { newTab, wish });
  const at = hit.lines[line];
  if (!tab || !at) return;
  for (let i = 0; i < 50 && !editorOf(tab); i++) await new Promise((r) => setTimeout(r, 20));
  if (app.activeKey.value !== tab.key || app.movedAt > wish.at) return; // the person went on somewhere else meanwhile
  editorOf(tab)?.focus();
  findAt(app, at.word, at.n + 1);
}

export function SearchPanel({ app }: { app: App }) {
  const q = asked.value, field = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null);
  const [res, setRes] = useState<SearchResults | null>(null), [bad, setBad] = useState(''), [tags, setTags] = useState<TagCount[] | null>(null), [at, setAt] = useState(0);
  const near = app.section.value, inside: Ref | null = q.only && near ? near : null;
  const close = () => { app.panel.value = null; };
  const set = (patch: Partial<typeof q>) => { asked.value = { ...asked.value, ...patch }; };
  useLayoutEffect(() => field.current?.select(), []);
  useEffect(() => { void app.storage.tags().then(setTags, () => setTags([])); }, []);
  useEffect(() => {
    if (!q.text.trim()) return setRes(null);
    let on = true;
    const t = setTimeout(async () => {
      try {
        // Words that were typed a moment ago should be found too.
        await Promise.all(app.tabs.value.map((x) => x.session.flush()));
        const r = await app.storage.search({ text: q.text, matchCase: q.matchCase, wholeWords: q.wholeWords, inside });
        if (on) { setRes(r); setBad(''); setAt(0); }
      } catch (e) {
        if (on) setBad(app.words(e));
      }
    }, 120);
    return () => { on = false; clearTimeout(t); };
  }, [q.text, q.matchCase, q.wholeWords, inside]);

  const rows = useMemo<Row[]>(() => (res?.hits ?? []).flatMap((hit) => (hit.lines.length ? hit.lines.map((_, line) => ({ hit, line })) : [{ hit, line: 0 }])), [res]);
  const go = (r: Row | undefined, newTab = false) => { if (r) { close(); void show(app, r, newTab); } };
  const step = (by: number) => {
    if (!rows.length) return;
    setAt((at + by + rows.length) % rows.length);
    requestAnimationFrame(() => list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }));
  };
  const flip = (key: 'matchCase' | 'wholeWords', label: string, sign: string) => (
    <button type="button" class={`tool sign${q[key] ? ' is-on' : ''}`} aria-pressed={q[key]} aria-label={label} title={label} onClick={() => { set({ [key]: !q[key] }); field.current?.focus(); }}>{sign}</button>
  );
  const typed = q.text.trim();
  return (
    <Dialog title="Search all pages" onClose={close} bare>
      <div class="palette is-search">
        <label class="palette-field"><Icon name="search" />
          <input ref={field} autofocus type="text" role="combobox" aria-expanded="true" aria-controls="search-list" aria-activedescendant={rows[at] ? `found-${at}` : undefined} aria-label="Search all pages" placeholder="Search the words of every page" autocomplete="off" spellcheck={false} value={q.text}
            onInput={(e) => set({ text: e.currentTarget.value })}
            onKeyDown={(e) => {
              if (e.isComposing) return;
              if (e.key === 'ArrowDown') step(1);
              else if (e.key === 'ArrowUp') step(-1);
              else if (e.key === 'Enter') go(rows[at], e.ctrlKey);
              else return;
              e.preventDefault();
            }} />
          {flip('matchCase', 'Match capital letters', 'Aa')}{flip('wholeWords', 'Whole words only', 'ab|')}
        </label>
        {near && (
          <div class="search-where" role="group" aria-label="Where to search">
            {[false, true].map((only) => <button key={String(only)} type="button" class={`chip${q.only === only ? ' is-on' : ''}`} aria-pressed={q.only === only} onClick={() => { set({ only }); field.current?.focus(); }}>{only ? app.titleOf(near) : 'All notebooks'}</button>)}
            <span class="grow" />
            <small role="status">{bad || (!typed || !res ? '' : res.total === 0 ? 'Nothing found' : res.total === 1 ? '1 page' : `${res.total} pages`)}</small>
          </div>
        )}
        <div class="palette-list" id="search-list" role="listbox" aria-label="Results" ref={list}>
          {!typed && (
            <div class="tag-list">
              <h3>Tags</h3>
              {tags?.map((t) => <button key={t.tag} type="button" class="chip" onClick={() => { set({ text: `#${t.tag}` }); field.current?.focus(); }}><Icon name="tag" size={12} />{t.tag}<small>{t.count}</small></button>)}
              {tags?.length === 0 && <p class="hint">Write #exam or any other word after # on a page, and it shows up here.</p>}
            </div>
          )}
          {typed && res?.total === 0 && <p class="hint">No page has {q.text.includes(' ') && !q.text.includes('"') ? 'all of these words' : `“${typed}”`}{inside ? ` in ${app.titleOf(inside)}` : ''}.</p>}
          {typed && res?.hits.map((h) => {
            const first = rows.findIndex((r) => r.hit === h);
            return (
              <div key={h.ref} role="group" aria-label={app.titleOf(h.ref)} class="found-page">
                <div class="found-title"><Icon name={h.kind === 'plain' ? 'plain' : 'page'} /><b><Lit parts={h.title} /></b><small>{parentOf(h.ref).replace('/', ' / ')}</small>{h.count > h.lines.length && <small class="count">{h.count}</small>}</div>
                {(h.lines.length ? h.lines : [null]).map((l, i) => (
                  <div key={i} id={`found-${first + i}`} class="hit" role="option" aria-selected={first + i === at} onPointerMove={() => first + i !== at && setAt(first + i)} onClick={(e) => go(rows[first + i], e.ctrlKey)}>
                    <span>{l ? <Lit parts={l.parts} /> : 'In the title'}</span>
                  </div>
                ))}
              </div>
            );
          })}
          {res && res.total > res.hits.length && <p class="hint">The first {res.hits.length} pages are shown. Type more to find the right one.</p>}
        </div>
      </div>
    </Dialog>
  );
}
