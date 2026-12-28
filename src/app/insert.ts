// What can be put into a page: the menu that `/` opens, and the plus on every page. A feature adds its own things
// with `registerInsert`, and asks for a page that can hold them with `ensureRich`.
import type { App, Tab } from '../core/app';
import type { RichEditor } from '../editor/rich/rich';
import { isRich } from '../editor/rich/rich';
import type { PageContext, PageEditor } from '../editor/types';
import type { Embed } from '../format/embed';
import { plainToMarkdown } from '../format/markdown';
import type { Ref } from '../storage/types';
import type { IconName } from './Icon';
import { editors } from './PageView';

export interface InsertContext {
  app: App;
  tab: Tab;
  editor: RichEditor;
  page: PageContext;
  /** Put a picture, video, sound, 3D drawing or ink where the cursor is. */
  embed(e: Embed): void;
}
export interface InsertItem {
  /** `area.thing`, for example `write.table`. */
  id: string;
  title: string;
  /** More words that find it in the `/` menu. */
  words?: string;
  icon: IconName;
  keys?: string;
  /** Lower comes first. Words are 0 to 99, media from 100. */
  order?: number;
  /** Left out of the menus where it cannot go, such as a heading inside a table. */
  fits?(ed: RichEditor): boolean;
  run(ctx: InsertContext): void | Promise<void>;
}

const items: InsertItem[] = [];
export function registerInsert(...list: InsertItem[]) {
  for (const it of list) {
    if (items.some((x) => x.id === it.id)) throw new Error(`Two things to insert are called ${it.id}`);
    items.push(it);
  }
  items.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
}
export const insertItems = (): readonly InsertItem[] => items;
const fitting = (ed?: PageEditor) => items.filter((it) => !it.fits || !isRich(ed) || it.fits(ed));
const isWords = (it: InsertItem) => (it.order ?? 100) < 100;
/** Everything that can go where the cursor is, in the order of both menus. */
export const insertGroups = (ed?: PageEditor): { name: string; items: InsertItem[] }[] => [
  { name: 'Pictures, video and drawings', items: fitting(ed).filter((it) => !isWords(it)) },
  { name: 'Words', items: fitting(ed).filter(isWords) },
].filter((g) => g.items.length);

/** The things that fit what was typed after `/`, best first. */
export function matching(typed: string, ed?: PageEditor): InsertItem[] {
  const t = typed.trim().toLowerCase(), items = fitting(ed);
  if (!t) return items;
  const rank = (it: InsertItem) => {
    const title = it.title.toLowerCase(), all = `${title} ${(it.words ?? '').toLowerCase()}`;
    if (title.startsWith(t)) return 3;
    if (all.split(/[\s-]+/).some((w) => w.startsWith(t))) return 2;
    return t.split(/\s+/).every((w) => all.includes(w)) ? 1 : 0;
  };
  return items.map((it, i) => ({ it, i, r: rank(it) })).filter((x) => x.r).sort((a, b) => b.r - a.r || a.i - b.i).map((x) => x.it);
}

let app: App;
export const useApp = (a: App) => { app = a; };

/** Wait for the page's new editor: it is made when the tab is drawn next. */
async function editorFor(tab: Tab, kind: PageEditor['kind']): Promise<PageEditor | null> {
  for (let i = 0; i < 100; i++) {
    const ed = editors.get(tab.key);
    if (ed?.kind === kind) return ed;
    await new Promise((r) => setTimeout(r, 20));
  }
  return null;
}

/**
 * A page that can hold pictures, tables and drawings. A plain page is only turned into one after a yes, and its .txt
 * file is kept. Gives the page's place, which may be new, or null when the answer was no.
 */
export async function ensureRich(tab: Tab): Promise<Ref | null> {
  if (tab.session.kind === 'rich') return tab.session.ref;
  const yes = await app.ask({
    title: `Turn “${tab.session.title.value}” into a page?`,
    text: 'A plain page is a text file and holds words only. A page can also hold tables, pictures and drawings. Your words stay the same, and the old text file is kept in the trash and in the page’s history.',
    yes: 'Turn into a page',
  });
  if (!yes) return null;
  const ref = await app.makeRich(tab, plainToMarkdown);
  if (ref) await editorFor(tab, 'rich');
  return ref;
}

/** Insert something into the page of this tab. `back` letters before the cursor are what was typed to find it. */
export async function insertInto(tab: Tab, item: InsertItem, back = 0) {
  const turned = tab.session.kind !== 'rich';
  if (!(await ensureRich(tab))) return;
  const editor = editors.get(tab.key);
  if (!isRich(editor)) return;
  if (back) editor.insert('', back);
  // The cursor's place in the text file means nothing in the new page: go on at its end.
  if (turned) editor.focus('end');
  const now = app.tabs.value.find((t) => t.key === tab.key) ?? tab;
  await item.run({
    app, tab: now, editor, page: editor.page,
    embed: (e) => editor.insertBlocks([editor.editor.schema.nodes.embed.create(e)]),
  });
}
