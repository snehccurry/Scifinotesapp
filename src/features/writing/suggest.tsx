// The small list that opens while typing: `/` for things to insert, `[[` for pages, `#` for tags.
import { signal } from '@preact/signals';
import { Float } from '../../app/Float';
import { Icon, type IconName } from '../../app/Icon';
import { insertGroups, insertInto, matching, type InsertItem } from '../../app/insert';
import { best } from '../../app/Picker';
import type { App } from '../../core/app';
import { pagesOf } from '../../core/links';
import { parentOf } from '../../core/names';
import type { EditorHooks } from '../../editor/hooks';
import type { PageEditor } from '../../editor/types';
import type { TagCount } from '../../storage/types';
import { makePage, putLink } from './link';

type Mark = '/' | '[[' | '#';
interface Row { key: string; icon: IconName; title: string; side?: string; /** The first of its group. */ head?: string; run(): void }
interface Open { ed: PageEditor; mark: Mark; rows: Row[]; at: number }
const open = signal<Open | null>(null);

/** What is being typed, if it is one of the three. Nothing opens for `and/or`, `5 / 2`, `a#b` or a heading. */
export function trigger(before: string, kind: 'plain' | 'rich'): { mark: Mark; typed: string; back: number } | null {
  const link = /\[\[([^[\]\n|]{0,80})$/.exec(before);
  if (link) return { mark: '[[', typed: link[1], back: link[0].length };
  const tag = /(?:^|[\s(])#(\p{L}[\p{L}\p{M}\p{N}_/-]*)$/u.exec(before);
  if (tag) return { mark: '#', typed: tag[1], back: tag[1].length + 1 };
  const slash = kind === 'rich' && /(?:^|\s)\/((?:\d{0,2}\p{L}[\p{L}\p{N} -]{0,20})?)$/u.exec(before);
  return slash ? { mark: '/', typed: slash[1], back: slash[1].length + 1 } : null;
}

export function suggestions(app: App): EditorHooks {
  /** Escape was pressed for the one that starts here: leave it alone until it is gone. */
  let shutAt: string | null = null;
  let tags: { at: number; list: TagCount[] } = { at: -1, list: [] };
  const freshTags = (ed: PageEditor) => {
    const at = app.changes.value;
    if (tags.at === at) return;
    tags.at = at;
    void app.storage.tags().then((list) => { tags = { at, list }; if (ed.dom.isConnected && ed.dom.contains(document.activeElement)) look(ed); }, () => {});
  };

  const rowsFor = (ed: PageEditor, t: NonNullable<ReturnType<typeof trigger>>): Row[] => {
    const tab = app.active.value;
    if (!tab) return [];
    if (t.mark === '/') {
      const row = (it: InsertItem, head?: string): Row => ({ key: it.id, icon: it.icon, title: it.title, side: it.keys, head, run: () => void insertInto(tab, it, t.back) });
      return t.typed ? matching(t.typed, ed).map((it) => row(it)) : insertGroups(ed).flatMap((g) => g.items.map((it, i) => row(it, i ? undefined : g.name)));
    }
    if (t.mark === '#') {
      freshTags(ed);
      const low = t.typed.toLowerCase();
      return tags.list.filter((x) => x.tag.toLowerCase().startsWith(low) && x.tag.toLowerCase() !== low).slice(0, 8)
        .map((x) => ({ key: x.tag, icon: 'tag', title: x.tag, side: x.count === 1 ? '1 page' : `${x.count} pages`, run: () => ed.insert(`#${x.tag} `, t.back) }));
    }
    const typed = t.typed.trim(), pages = pagesOf(app.tree.value).filter((p) => p.ref !== ed.page.ref());
    const rows: Row[] = best(pages, typed, (p) => p.title, 8, (p) => p.modified / 1e16 + (parentOf(p.ref) === parentOf(ed.page.ref()) ? 0.01 : 0))
      .map((p) => ({ key: p.ref, icon: p.kind === 'plain' ? 'plain' : 'page', title: p.title, side: parentOf(p.ref).replace('/', ' / '), run: () => putLink(app, ed, p, t.back) }));
    if (typed && !pages.some((p) => p.title.toLowerCase() === typed.toLowerCase())) {
      rows.push({
        key: ' new', icon: 'plus', title: `New page “${typed}”`,
        run() {
          // The link first, so nothing typed meanwhile gets in its way.
          ed.insert(`[[${typed}]]`, t.back);
          void makePage(app, ed, typed);
        },
      });
    }
    return rows;
  };

  const look = (ed: PageEditor) => {
    const before = ed.before(), t = before === null ? null : trigger(before, ed.kind);
    const start = t && before!.slice(0, before!.length - t.back + t.mark.length);
    if (!t || start !== shutAt) shutAt = null;
    const rows = t && start !== shutAt ? rowsFor(ed, t) : [];
    // A tag is only finished by Tab or after an arrow key: Enter after `#idea` should be a new line.
    open.value = rows.length ? { ed, mark: t!.mark, rows, at: t!.mark === '#' ? -1 : 0 } : null;
  };
  const pick = (o: Open, i: number) => {
    open.value = null;
    o.rows[Math.max(0, i)].run();
    o.ed.focus();
  };

  return {
    change(ed, why) {
      if (why === 'left') open.value = null;
      else if (why === 'typed' || open.value?.ed === ed) look(ed);
    },
    key(ed, e) {
      const o = open.value;
      if (!o || o.ed !== ed || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return false;
      const n = o.rows.length;
      if (e.key === 'ArrowDown') open.value = { ...o, at: (o.at + 1) % n };
      else if (e.key === 'ArrowUp') open.value = { ...o, at: (o.at - 1 + n) % n };
      else if (e.key === 'Tab' && !e.shiftKey) pick(o, o.at);
      else if (e.key === 'Enter' && !e.shiftKey && o.at >= 0) pick(o, o.at);
      else if (e.key === 'Escape') {
        const before = ed.before() ?? '', t = trigger(before, ed.kind);
        shutAt = t && before.slice(0, before.length - t.back + t.mark.length);
        open.value = null;
      } else return false;
      e.preventDefault();
      return true;
    },
  };
}

const NAMES: Record<Mark, string> = { '/': 'Insert', '[[': 'Link to a page', '#': 'Tags' };
export function Suggest() {
  const o = open.value;
  if (!o) return null;
  return (
    <Float at={() => o.ed.caret()} side="below" class="suggest">
      <div role="listbox" aria-label={NAMES[o.mark]}>
        {!o.rows[0].head && <h3>{NAMES[o.mark]}</h3>}
        {o.rows.map((r, i) => (<>
          {r.head && <h3 key={r.head} role="presentation">{r.head}</h3>}
          <div key={r.key} class="hit" role="option" aria-selected={i === o.at} ref={(el) => { if (i === o.at) (i ? el : el?.parentElement?.firstElementChild)?.scrollIntoView?.({ block: 'nearest' }); }}
            onPointerDown={(e) => { e.preventDefault(); open.value = null; r.run(); o.ed.focus(); }} onPointerMove={() => { if (i !== o.at) open.value = { ...o, at: i }; }}>
            <Icon name={r.icon} /><span>{r.title}</span>{r.side && (o.mark === '/' ? <kbd>{r.side}</kbd> : <small>{r.side}</small>)}
          </div>
        </>))}
      </div>
      <p class="for-readers" role="status">{o.at >= 0 ? `${o.rows[o.at].title}, ${o.at + 1} of ${o.rows.length}` : `${o.rows.length} suggestions. Press Tab to use the first.`}</p>
    </Float>
  );
}
