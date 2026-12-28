import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { App } from '../core/app';
import { keysOf } from '../core/commands';
import { depthOf, parentOf } from '../core/names';
import { firstWords } from '../core/peek';
import type { NotebookNode, PageMeta, Ref, SectionNode } from '../storage/types';
import { dropClass, nudge, startDrag, wasDragged } from './drag';
import { Icon } from './Icon';
import { showMenu, type MenuItem } from './Menu';
import { NameField } from './NameField';
import { editorOf } from './PageView';
import { slots } from './slots';

export const COLORS = ['cyan', 'violet', 'rose', 'amber', 'lime', 'sky'];
const LONG_PRESS = 450;
const closed = signal<ReadonlySet<Ref>>(new Set());

/** Arrow keys, Home and End move between the rows of a list; Tab leaves it. */
function rowKeys(e: KeyboardEvent) {
  const by = { ArrowDown: 1, ArrowUp: -1, Home: -1e6, End: 1e6 }[e.key];
  if (!by || e.ctrlKey || e.altKey) return;
  const rows = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[data-row]')];
  const i = rows.indexOf((e.target as HTMLElement).closest<HTMLElement>('[data-row]')!);
  if (i < 0) return;
  e.preventDefault();
  rows[Math.max(0, Math.min(rows.length - 1, i + by))]?.focus();
}

function editKeys(app: App, r: Ref, e: KeyboardEvent) {
  const by = e.altKey && { ArrowUp: -1, ArrowDown: 1 }[e.key];
  if (e.key === 'F2') app.renaming.value = r;
  else if (e.key === 'Delete') { if (!e.repeat) void app.remove(r, true); } // a key held down must not empty the list
  else if (by) void nudge(app, r, by as 1 | -1).then(() => requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-ref="${CSS.escape(r)}"]`)?.focus()));
  else return;
  e.preventDefault();
  e.stopPropagation();
}
const named = (app: App, r: Ref) => (name: string | null, byKey: boolean) => {
  app.renaming.value = null;
  if (byKey) app.focusRow(r);
  if (name !== null) void app.rename(r, name);
};
/** What a menu of a notebook, section or page has besides its own lines. */
const extra = (app: App, r: Ref): MenuItem[] => slots.nodeMenu.flatMap((m) => m.items(app, r));

export function Notebooks({ app }: { app: App }) {
  const menu = (e: MouseEvent, n: NotebookNode | SectionNode) => {
    const isSection = depthOf(n.ref) === 2, notebook = isSection ? parentOf(n.ref) : n.ref;
    showMenu(e, n.title, [
      { label: 'New section', icon: 'plus', run: () => void app.newSection(notebook) },
      ...(isSection ? [{ label: 'New page', icon: 'page' as const, run: () => { app.showSection(n.ref); void app.newPage(); } }] : []),
      'line',
      ...(isSection ? [{ colors: COLORS, now: n.color, pick: (c: string | null) => void app.storage.setColor(n.ref, c).then(() => app.reload()) }, 'line' as const] : []),
      { label: 'Rename', icon: 'rename', keys: 'F2', run: () => { app.renaming.value = n.ref; } },
      ...extra(app, n.ref),
      { label: 'Show in File Explorer', icon: 'folder', run: () => void app.host.reveal(n.ref) },
      'line',
      { label: 'Move to trash', icon: 'trash', keys: 'Delete', danger: true, run: () => void app.remove(n.ref, true) },
    ] satisfies MenuItem[]);
  };
  const title = (n: NotebookNode | SectionNode) => app.renaming.value === n.ref
    ? <NameField value={n.title} label="Name" onDone={named(app, n.ref)} />
    : <span class="row-title">{n.title}</span>;
  const tree = app.tree.value, here = app.section.value, want = app.wantRow.value, list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = want && list.current?.querySelector<HTMLElement>(`[data-ref="${CSS.escape(want)}"]`);
    if (row && app.renaming.value !== want) { app.wantRow.value = null; row.focus(); }
  });
  // Tab stops once in the list, on the section that is open. The arrow keys go on from there.
  const home = here && tree.find((n) => n.sections.some((s) => s.ref === here)), stop = home ? (closed.value.has(home.ref) ? home.ref : here) : tree[0]?.ref;
  return (
    <nav class="notebooks" aria-label="Notebooks">
      <header><h2>Notebooks</h2><button type="button" class="tool" title="New notebook" aria-label="New notebook" onClick={() => void app.newNotebook()}><Icon name="plus" /></button></header>
      <div class="rows" ref={list} onKeyDown={rowKeys}>
        {tree.map((nb) => {
          const shut = closed.value.has(nb.ref);
          const flip = () => {
            const next = new Set(closed.value);
            if (!next.delete(nb.ref)) next.add(nb.ref);
            closed.value = next;
          };
          return (
            <div key={nb.ref} role="group" aria-label={nb.title}>
              <div class={`row is-notebook${dropClass(nb.ref)}`} data-row data-ref={nb.ref} role="button" tabIndex={nb.ref === stop ? 0 : -1} aria-expanded={!shut} onClick={() => wasDragged() || flip()} onContextMenu={(e) => menu(e, nb)}
                onPointerDown={(e) => app.renaming.value !== nb.ref && startDrag(app, e, nb.ref, nb.title)}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === 'Enter' || e.key === ' ' || (e.key === 'ArrowRight' && shut) || (e.key === 'ArrowLeft' && !shut)) { e.preventDefault(); flip(); }
                  else editKeys(app, nb.ref, e);
                }}>
                <Icon name="chevron" size={12} />{title(nb)}
              </div>
              {!shut && nb.sections.map((s) => (
                <div key={s.ref} class={`row is-section${s.ref === here ? ' is-here' : ''}${dropClass(s.ref)}`} data-row data-ref={s.ref} data-color={s.color ?? undefined} role="button" tabIndex={s.ref === stop ? 0 : -1} aria-current={s.ref === here || undefined}
                  onClick={() => wasDragged() || app.showSection(s.ref)} onContextMenu={(e) => menu(e, s)}
                  onPointerDown={(e) => app.renaming.value !== s.ref && startDrag(app, e, s.ref, s.title)}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); app.showSection(s.ref); } else editKeys(app, s.ref, e);
                  }}>
                  <i class="tag" />{title(s)}<span class="count" aria-label={s.pages.length === 1 ? '1 page' : `${s.pages.length} pages`}>{s.pages.length || ''}</span>
                </div>
              ))}
              {!shut && !nb.sections.length && <button type="button" class="row is-hint" onClick={() => void app.newSection(nb.ref)}>Add a section</button>}
            </div>
          );
        })}
        {!tree.length && <p class="hint">No notebooks yet.</p>}
      </div>
      <footer><button type="button" class="quiet" onClick={() => void app.newSection()}><Icon name="plus" />Section</button></footer>
    </nav>
  );
}

/** Rows have one height, so a section with thousands of pages only draws the ones that can be seen. */
export const ROW = 52;
const SPARE = 8;

export function Pages({ app }: { app: App }) {
  const sec = app.sectionNode.value, open = app.active.value?.session.ref, pages = sec?.pages ?? [];
  const press = useRef<{ timer?: ReturnType<typeof setTimeout>; held: boolean }>({ held: false });
  const click = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const list = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState({ from: 0, to: 30 }), focusOn = useRef<number | null>(null);
  const look = () => {
    const l = list.current;
    if (!l) return;
    const from = Math.max(0, Math.floor(l.scrollTop / ROW) - SPARE), to = Math.ceil((l.scrollTop + (l.clientHeight || 1200)) / ROW) + SPARE;
    if (from !== seen.from || to !== seen.to) setSeen({ from, to });
  };
  /** Bring a row into view by its number: it may not be drawn yet. */
  const show = (i: number) => {
    const l = list.current;
    if (!l || i < 0) return;
    if (i * ROW < l.scrollTop) l.scrollTop = i * ROW;
    else if ((i + 1) * ROW > l.scrollTop + l.clientHeight) l.scrollTop = (i + 1) * ROW - l.clientHeight + 8;
  };
  useLayoutEffect(() => { show(pages.findIndex((p) => p.ref === open)); look(); }, [open, sec?.ref, pages.length]);
  const want = app.wantRow.value;
  useLayoutEffect(() => {
    const i = want ? pages.findIndex((p) => p.ref === want) : -1;
    if (i < 0) return;
    app.wantRow.value = null;
    focusOn.current = i;
    show(i);
    look();
    setSeen((s) => ({ ...s }));
  }, [want, pages]);
  useLayoutEffect(() => {
    if (focusOn.current === null) return;
    const row = list.current?.querySelector<HTMLElement>(`[data-i="${focusOn.current}"]`);
    if (row) { focusOn.current = null; row.focus(); }
  });
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined' || !list.current) return;
    const o = new ResizeObserver(look);
    o.observe(list.current);
    return () => o.disconnect();
  }, [seen]);
  useEffect(() => () => { clearTimeout(press.current.timer); clearTimeout(click.current); }, []);
  const drawn = pages.slice(seen.from, seen.to), stop = drawn.some((p) => p.ref === open) ? open : drawn[0]?.ref;
  useEffect(() => { void app.peekAt(drawn.map((p) => p.ref)); }, [drawn.map((p) => p.ref).join('|'), app.tree.value]);

  const menu = (e: MouseEvent, p: PageMeta) => showMenu(e, p.title, [
    { label: 'Open', icon: 'page', run: () => void app.openPage(p.ref) },
    { label: 'Open in new tab', icon: 'plus', keys: 'Double-click', run: () => void app.openPage(p.ref, { newTab: true }) },
    { label: 'Open in new window', icon: 'window', run: () => void app.openWindow(p.ref) },
    'line',
    { label: 'Rename', icon: 'rename', keys: 'F2', run: () => { app.renaming.value = p.ref; } },
    { label: 'Duplicate', icon: 'copy', run: () => void app.duplicate(p.ref) },
    ...extra(app, p.ref),
    { label: 'Show in File Explorer', icon: 'folder', run: () => void app.host.reveal(p.ref) },
    'line',
    { label: 'Move to trash', icon: 'trash', keys: 'Delete', danger: true, run: () => void app.remove(p.ref, true) },
    'line',
    { label: 'Single click opens a new tab', checked: app.settings.value.clickNewTab, run: () => app.set({ clickNewTab: !app.settings.value.clickNewTab }) },
  ]);

  // Click opens here, double-click or holding opens a new tab, and so do Ctrl+click and the middle button.
  const down = (e: PointerEvent, p: PageMeta) => {
    clearTimeout(press.current.timer);
    press.current.held = false;
    if (e.button !== 0 || app.renaming.value === p.ref) return;
    press.current.timer = setTimeout(() => { press.current.held = true; void app.openPage(p.ref, { newTab: true }); }, LONG_PRESS);
    startDrag(app, e, p.ref, p.title, up);
  };
  const up = () => clearTimeout(press.current.timer);
  const pick = (e: MouseEvent, p: PageMeta) => {
    if (press.current.held || wasDragged()) return;
    clearTimeout(click.current);
    if (e.ctrlKey || e.detail === 2) return void app.openPage(p.ref, { newTab: true });
    if (e.detail > 2) return;
    const go = () => void app.openPage(p.ref, { newTab: app.settings.value.clickNewTab });
    if (e.detail === 0 || app.settings.value.clickNewTab || app.tabs.value.some((t) => t.session.ref === p.ref)) go();
    else click.current = setTimeout(go, 230); // it may still become a double-click
  };
  const keys = (e: KeyboardEvent) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-i]'), page = Math.max(1, Math.floor((list.current?.clientHeight ?? 300) / ROW) - 1);
    const by = { ArrowDown: 1, ArrowUp: -1, Home: -1e9, End: 1e9, PageDown: page, PageUp: -page }[e.key];
    if (!by || !row || e.ctrlKey || e.altKey || e.target !== row) return;
    e.preventDefault();
    const i = Math.max(0, Math.min(pages.length - 1, Number(row.dataset.i) + by));
    focusOn.current = i;
    show(i);
    look();
    setSeen((s) => ({ ...s }));
  };

  const openRow = async (r: Ref, newTab: boolean, goIn: boolean) => {
    const tab = await app.openPage(r, { newTab });
    if (tab && goIn) requestAnimationFrame(() => editorOf(tab)?.focus());
  };

  const newMenu = (e: MouseEvent) => showMenu(e.currentTarget as HTMLElement, 'New', [
    { label: 'Page', icon: 'page', keys: keysOf('page.new'), run: () => void app.newPage('rich') },
    { label: 'Plain page', icon: 'plain', keys: keysOf('page.newPlain'), run: () => void app.newPage('plain') },
    ...slots.newMenu.flatMap((m) => m.items(app, sec!.ref)),
  ]);

  return (
    <section class="pages" aria-label="Pages">
      <header>
        <h2 data-color={sec?.color ?? undefined}><i class="tag" />{sec?.title ?? 'Pages'}</h2>
        {sec && <button type="button" class="tool" title="New page, template or import" aria-label="New page, template or import" aria-haspopup="menu" onClick={newMenu}><Icon name="more" /></button>}
      </header>
      <div class="rows" ref={list} onKeyDown={keys} onScroll={look} role="list" aria-label={sec ? `Pages in ${sec.title}` : 'Pages'}>
        {seen.from > 0 && <div style={{ height: `${Math.min(seen.from, pages.length) * ROW}px` }} />}
        {drawn.map((p, k) => (
          <div key={p.ref} class={`row is-page${p.ref === open ? ' is-here' : ''}${dropClass(p.ref)}`} data-row data-i={seen.from + k} data-ref={p.ref} role="listitem" aria-posinset={seen.from + k + 1} aria-setsize={pages.length} aria-label={p.kind === 'plain' ? `${p.title}, plain page` : p.title} tabIndex={p.ref === stop ? 0 : -1} aria-current={p.ref === open ? 'page' : undefined}
            onPointerDown={(e) => down(e, p)} onPointerUp={up} onPointerLeave={up} onPointerCancel={up}
            onClick={(e) => pick(e, p)} onAuxClick={(e) => { if (e.button === 1) void app.openPage(p.ref, { newTab: true }); }} onContextMenu={(e) => { up(); menu(e, p); }}
            onKeyDown={(e) => {
              if (e.target !== e.currentTarget) return;
              // Enter goes on to the words. Space only shows the page, and the arrow keys go on in the list.
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void openRow(p.ref, e.ctrlKey || app.settings.value.clickNewTab, e.key === 'Enter'); } else editKeys(app, p.ref, e);
            }}>
            <Icon name={p.kind === 'plain' ? 'plain' : 'page'} />
            <span class="row-words">
              {app.renaming.value === p.ref
                ? <NameField value={p.title} label="Page name" onDone={named(app, p.ref)} />
                : <span class="row-title">{p.title}</span>}
              <small>{app.peeks.value[p.ref] === undefined ? '' : firstWords(app.peeks.value[p.ref], p.kind === 'plain') || 'Empty'}</small>
            </span>
          </div>
        ))}
        {seen.to < pages.length && <div style={{ height: `${(pages.length - seen.to) * ROW}px` }} />}
        {sec && !pages.length && <p class="hint">No pages in this section yet.</p>}
      </div>
      <footer>
        <button type="button" class="quiet" disabled={!sec} onClick={() => void app.newPage()} title={`New page  (${keysOf('page.new')})`}><Icon name="plus" />Page</button>
      </footer>
    </section>
  );
}

/** The edge between two columns: drag it, or focus it and use the arrow keys. */
export function Splitter({ label, value, onSet }: { label: string; value: number; onSet(v: number): void }) {
  const from = useRef<{ x: number; v: number } | null>(null);
  const set = (v: number) => onSet(Math.max(150, Math.min(420, Math.round(v))));
  return (
    <div class="splitter" role="separator" tabIndex={0} aria-orientation="vertical" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={150} aria-valuemax={420}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); from.current = { x: e.clientX, v: value }; }}
      onPointerMove={(e) => from.current && set(from.current.v + e.clientX - from.current.x)}
      onPointerUp={() => { from.current = null; }}
      onDblClick={() => set(220)}
      onKeyDown={(e) => { if (e.key === 'ArrowLeft') set(value - 10); else if (e.key === 'ArrowRight') set(value + 10); }} />
  );
}
