import { signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import type { App } from '../core/app';
import { keysOf } from '../core/commands';
import { depthOf, parentOf } from '../core/names';
import type { NotebookNode, PageMeta, Ref, SectionNode } from '../storage/types';
import { Icon } from './Icon';
import { showMenu, type MenuItem } from './Menu';
import { NameField } from './NameField';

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
  if (e.key === 'F2') app.renaming.value = r;
  else if (e.key === 'Delete') void app.remove(r);
  else return;
  e.preventDefault();
  e.stopPropagation();
}

export function Notebooks({ app }: { app: App }) {
  const menu = (e: MouseEvent, n: NotebookNode | SectionNode) => {
    const isSection = depthOf(n.ref) === 2, notebook = isSection ? parentOf(n.ref) : n.ref;
    showMenu(e, n.title, [
      { label: 'New section', icon: 'plus', run: () => void app.newSection(notebook) },
      ...(isSection ? [{ label: 'New page', icon: 'page' as const, run: () => { app.showSection(n.ref); void app.newPage(); } }] : []),
      'line',
      ...(isSection ? [{ colors: COLORS, now: n.color, pick: (c: string | null) => void app.storage.setColor(n.ref, c).then(() => app.reload()) }, 'line' as const] : []),
      { label: 'Rename', icon: 'rename', keys: 'F2', run: () => { app.renaming.value = n.ref; } },
      { label: 'Show in File Explorer', icon: 'folder', run: () => void app.host.reveal(n.ref) },
      { label: 'Move to trash', icon: 'trash', keys: 'Delete', danger: true, run: () => void app.remove(n.ref) },
    ] satisfies MenuItem[]);
  };
  const title = (n: NotebookNode | SectionNode) => app.renaming.value === n.ref
    ? <NameField value={n.title} label="Name" onDone={(v) => { app.renaming.value = null; if (v !== null) void app.rename(n.ref, v); }} />
    : <span class="row-title">{n.title}</span>;
  const tree = app.tree.value, here = app.section.value;
  return (
    <nav class="notebooks" aria-label="Notebooks">
      <header><h2>Notebooks</h2><button type="button" class="tool" title="New notebook" aria-label="New notebook" onClick={() => void app.newNotebook()}><Icon name="plus" /></button></header>
      <div class="rows" onKeyDown={rowKeys}>
        {tree.map((nb) => {
          const shut = closed.value.has(nb.ref);
          const flip = () => {
            const next = new Set(closed.value);
            if (!next.delete(nb.ref)) next.add(nb.ref);
            closed.value = next;
          };
          return (
            <div key={nb.ref} role="group" aria-label={nb.title}>
              <div class="row is-notebook" data-row role="button" tabIndex={0} aria-expanded={!shut} onClick={flip} onContextMenu={(e) => menu(e, nb)}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === 'Enter' || e.key === ' ' || (e.key === 'ArrowRight' && shut) || (e.key === 'ArrowLeft' && !shut)) { e.preventDefault(); flip(); }
                  else editKeys(app, nb.ref, e);
                }}>
                <Icon name="chevron" size={12} />{title(nb)}
              </div>
              {!shut && nb.sections.map((s) => (
                <div key={s.ref} class={`row is-section${s.ref === here ? ' is-here' : ''}`} data-row data-color={s.color ?? undefined} role="button" tabIndex={0} aria-current={s.ref === here || undefined}
                  onClick={() => app.showSection(s.ref)} onContextMenu={(e) => menu(e, s)}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); app.showSection(s.ref); } else editKeys(app, s.ref, e);
                  }}>
                  <i class="tag" />{title(s)}<span class="count" aria-label={`${s.pages.length} pages`}>{s.pages.length || ''}</span>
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

const STAMP = /^— \d\d \p{L}+ \d{4}, \d\d:\d\d —\s*(?=\S)/u;
const firstWords = (t: string | undefined) => (t ?? '').replace(STAMP, '').replace(/<!--.*?-->/g, '').replace(/^---\n[\s\S]*?\n---\n/, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^[ \t]*(#{1,6}|>|[-*+]|```\w*)[ \t]*/gm, '').replace(/[*_`\\]|<br>/g, '').trim().replace(/:?\s*\n\s*/g, ' · ').replace(/\s+/g, ' ').slice(0, 140);

export function Pages({ app }: { app: App }) {
  const sec = app.sectionNode.value, open = app.active.value?.session.ref;
  const press = useRef<{ timer?: ReturnType<typeof setTimeout>; held: boolean }>({ held: false });
  const click = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const picker = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { list.current?.querySelector('.is-here')?.scrollIntoView({ block: 'nearest' }); }, [open, sec?.ref, sec?.pages.length]);
  useEffect(() => () => { clearTimeout(press.current.timer); clearTimeout(click.current); }, []);

  const menu = (e: MouseEvent, p: PageMeta) => showMenu(e, p.title, [
    { label: 'Open', icon: 'page', run: () => void app.openPage(p.ref) },
    { label: 'Open in new tab', icon: 'plus', keys: 'Double-click', run: () => void app.openPage(p.ref, { newTab: true }) },
    { label: 'Open in new window', icon: 'window', run: () => void app.openWindow(p.ref) },
    'line',
    { label: 'Rename', icon: 'rename', keys: 'F2', run: () => { app.renaming.value = p.ref; } },
    { label: 'Duplicate', icon: 'copy', run: () => void app.duplicate(p.ref) },
    { label: 'Show in File Explorer', icon: 'folder', run: () => void app.host.reveal(p.ref) },
    { label: 'Move to trash', icon: 'trash', keys: 'Delete', danger: true, run: () => void app.remove(p.ref) },
    'line',
    { label: 'Single click opens a new tab', checked: app.settings.value.clickNewTab, run: () => app.set({ clickNewTab: !app.settings.value.clickNewTab }) },
  ]);

  // Click opens here, double-click or holding opens a new tab, and so do Ctrl+click and the middle button.
  const down = (e: PointerEvent, p: PageMeta) => {
    clearTimeout(press.current.timer);
    press.current.held = false;
    if (e.button !== 0) return;
    press.current.timer = setTimeout(() => { press.current.held = true; void app.openPage(p.ref, { newTab: true }); }, LONG_PRESS);
  };
  const up = () => clearTimeout(press.current.timer);
  const pick = (e: MouseEvent, p: PageMeta) => {
    if (press.current.held) return;
    clearTimeout(click.current);
    if (e.ctrlKey || e.detail === 2) return void app.openPage(p.ref, { newTab: true });
    if (e.detail > 2) return;
    const go = () => void app.openPage(p.ref, { newTab: app.settings.value.clickNewTab });
    if (e.detail === 0 || app.settings.value.clickNewTab || app.tabs.value.some((t) => t.session.ref === p.ref)) go();
    else click.current = setTimeout(go, 230); // it may still become a double-click
  };

  const newMenu = (e: MouseEvent) => showMenu(e.currentTarget as HTMLElement, 'New', [
    { label: 'Page', icon: 'page', keys: keysOf('page.new'), run: () => void app.newPage('rich') },
    { label: 'Plain page', icon: 'plain', keys: keysOf('page.newPlain'), run: () => void app.newPage('plain') },
    'line',
    { label: 'Import .txt or .md', icon: 'import', run: () => picker.current?.click() },
  ]);

  return (
    <section class="pages" aria-label="Pages">
      <header>
        <h2 data-color={sec?.color ?? undefined}><i class="tag" />{sec?.title ?? 'Pages'}</h2>
        {sec && <button type="button" class="tool" title="New page or import" aria-label="New page or import" aria-haspopup="menu" onClick={newMenu}><Icon name="more" /></button>}
      </header>
      <div class="rows" ref={list} onKeyDown={rowKeys}>
        {sec?.pages.map((p) => (
          <div key={p.ref} class={`row is-page${p.ref === open ? ' is-here' : ''}`} data-row role="button" tabIndex={0} aria-current={p.ref === open ? 'page' : undefined}
            onPointerDown={(e) => down(e, p)} onPointerUp={up} onPointerLeave={up} onPointerCancel={up}
            onClick={(e) => pick(e, p)} onAuxClick={(e) => { if (e.button === 1) void app.openPage(p.ref, { newTab: true }); }} onContextMenu={(e) => { up(); menu(e, p); }}
            onKeyDown={(e) => {
              if (e.target !== e.currentTarget) return;
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void app.openPage(p.ref, { newTab: e.ctrlKey || app.settings.value.clickNewTab }); } else editKeys(app, p.ref, e);
            }}>
            <Icon name={p.kind === 'plain' ? 'plain' : 'page'} />
            <span class="row-words">
              {app.renaming.value === p.ref
                ? <NameField value={p.title} label="Page name" onDone={(v) => { app.renaming.value = null; if (v !== null) void app.rename(p.ref, v); }} />
                : <span class="row-title">{p.title}</span>}
              <small>{firstWords(app.peeks.value[p.ref]) || 'Empty'}</small>
            </span>
          </div>
        ))}
        {sec && !sec.pages.length && <p class="hint">No pages in this section yet.</p>}
      </div>
      <footer>
        <button type="button" class="quiet" disabled={!sec} onClick={() => void app.newPage()} title={`New page  (${keysOf('page.new')})`}><Icon name="plus" />Page</button>
        <input ref={picker} type="file" accept=".txt,.md,.markdown" multiple hidden aria-hidden="true" onChange={(e) => {
          void app.importText([...(e.currentTarget.files ?? [])]);
          e.currentTarget.value = '';
        }} />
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
