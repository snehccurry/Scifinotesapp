// The buttons at the right of the line under a page's title, and the list of pages that link here.
import { useEffect, useState } from 'preact/hooks';
import { Icon } from '../../app/Icon';
import { insertInto, insertItems } from '../../app/insert';
import { showMenu, type MenuItem } from '../../app/Menu';
import { editorOf } from '../../app/PageView';
import { slots } from '../../app/slots';
import type { App, Tab } from '../../core/app';
import { command, keysOf, run } from '../../core/commands';
import { parentOf } from '../../core/names';
import { isRich } from '../../editor/rich/rich';
import type { Backlink } from '../../storage/types';

type P = { app: App; tab: Tab };

export const insertMenu = (tab: Tab): MenuItem[] => {
  const words = insertItems().filter((i) => (i.order ?? 100) < 100), rest = insertItems().filter((i) => (i.order ?? 100) >= 100);
  const line = (i: (typeof words)[number]): MenuItem => ({ label: i.title, icon: i.icon, keys: i.keys, run: () => void insertInto(tab, i) });
  return [...rest.map(line), 'line', ...words.map(line)];
};

export function InsertTool({ tab }: P) {
  return <button type="button" class="tool" aria-haspopup="menu" aria-label="Insert" title="Insert  (/)" onClick={(e) => showMenu(e.currentTarget, 'Insert', insertMenu(tab))}><Icon name="plus" /></button>;
}

/** The headings of the page. Going to one puts the cursor there. */
export function outline(tab: Tab): MenuItem[] {
  const ed = editorOf(tab), out: MenuItem[] = [];
  if (!isRich(ed)) return out;
  ed.editor.state.doc.descendants((n, pos) => {
    if (n.type.name !== 'heading') return !n.isTextblock;
    if (n.textContent.trim()) {
      out.push({
        label: n.textContent, deep: n.attrs.level - 1,
        run() {
          ed.editor.commands.setTextSelection(pos + 1);
          (ed.editor.view.nodeDOM(pos) as HTMLElement | null)?.scrollIntoView({ block: 'start', behavior: document.documentElement.dataset.motion === 'less' || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
          ed.focus();
        },
      });
    }
    return false;
  });
  return out;
}
export function OutlineTool({ tab }: P) {
  if (tab.session.kind !== 'rich') return null;
  const open = (e: MouseEvent) => {
    const all = outline(tab);
    showMenu(e.currentTarget as HTMLElement, 'Headings', all.length ? all : [{ label: 'No headings yet', off: true, run() {} }]);
  };
  return <button type="button" class="tool" aria-haspopup="menu" aria-label="Headings" title="Headings" onClick={open}><Icon name="outline" /></button>;
}

const count = (text: string) => text.match(/[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
const from = (id: string, icon: MenuItem extends infer M ? (M extends { icon?: infer I } ? I : never) : never): MenuItem[] => {
  const c = command(id);
  return c && (c.when?.() ?? true) ? [{ label: c.title, icon, keys: keysOf(id), run: () => run(id) }] : [];
};
export function MoreTool({ app, tab }: P) {
  const open = (e: MouseEvent) => {
    const ed = editorOf(tab), r = tab.session.ref, text = isRich(ed) ? ed.editor.state.doc.textBetween(0, ed.editor.state.doc.content.size, ' ', ' ') : ed?.text() ?? '', n = count(text);
    showMenu(e.currentTarget as HTMLElement, 'This page', [
      ...from('find.open', 'search'),
      'line',
      ...slots.nodeMenu.flatMap((m) => m.items(app, r)),
      ...from('page.duplicate', 'copy'),
      ...from('page.reveal', 'folder'),
      'line',
      ...(app.host.page ? [] : [{ label: 'Move to trash', icon: 'trash', danger: true, run: () => void app.remove(r) } satisfies MenuItem, 'line' as const]),
      { label: n === 1 ? '1 word' : `${n} words`, off: true, run() {} },
    ]);
  };
  return <button type="button" class="tool" aria-haspopup="menu" aria-label="This page" title="This page" onClick={open}><Icon name="more" /></button>;
}

export function Backlinks({ app, tab }: P) {
  const [list, setList] = useState<Backlink[]>([]);
  const ref = tab.session.ref, seen = app.changes.value;
  useEffect(() => {
    let on = true;
    // Not on every save while someone types.
    const t = setTimeout(() => app.storage.backlinks(ref).then((l) => { if (on) setList(l); }, () => {}), list.length ? 600 : 150);
    return () => { on = false; clearTimeout(t); };
  }, [ref, seen]);
  if (!list.length) return null;
  return (
    <aside class="backlinks" aria-label="Linked from">
      <h2>Linked from</h2>
      {list.slice(0, 30).map((b) => (
        <button key={b.ref} type="button" class="chip" title={parentOf(b.ref).replace('/', ' / ')} onClick={(e) => void app.openPage(b.ref, { newTab: e.ctrlKey })}>
          <Icon name={b.kind === 'plain' ? 'plain' : 'page'} /><span>{b.title}</span>
        </button>
      ))}
      {list.length > 30 && <span class="hint">and {list.length - 30} more</span>}
    </aside>
  );
}
