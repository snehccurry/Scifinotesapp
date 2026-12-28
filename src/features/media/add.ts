// The one way files get into a page: pasted, dropped, picked, captured or recorded. Each copy shows its progress where
// it will be, can be cancelled, and finds its place again when words are typed above it, when the page is renamed or
// moved, and even when its tab was closed meanwhile.
import { signal, type Signal } from '@preact/signals';
import { Extension } from '@tiptap/core';
import { Fragment, Slice, type Node as PMNode, type ResolvedPos } from '@tiptap/pm/model';
import { NodeSelection, Plugin, PluginKey, TextSelection, type EditorState } from '@tiptap/pm/state';
import { dropPoint } from '@tiptap/pm/transform';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { ensureRich } from '../../app/insert';
import { editorOf, editors } from '../../app/PageView';
import type { App, Tab } from '../../core/app';
import { momentIn, momentLink } from '../../core/links';
import { isMedia } from '../../core/kinds';
import { follow, splitExt } from '../../core/names';
import type { PageContext } from '../../editor/types';
import { isRich, type RichEditor } from '../../editor/rich/rich';
import { registerRichPart } from '../../editor/rich/schema';
import { withFiles, writeEmbed, type Embed } from '../../format/embed';
import { StoreError, type FileInfo, type Ref } from '../../storage/types';
import { some, type Source } from './clip';

export interface Job {
  id: number;
  page: Ref;
  title: string;
  sources: Source[];
  state: Signal<'waiting' | 'copying' | 'failed'>;
  /** 0 to 1. */
  part: Signal<number>;
  message: string;
  /** It was tried once more already. */
  second: boolean;
  stop: AbortController;
  /** Copies that are done: the name it had, and the one it has now. */
  names: Map<string, string>;
  last: FileInfo | null;
  /** What to put on the page when all is there. */
  make: (job: Job) => Slice | Embed[];
  /** Or do something else with it, such as giving a missing picture its file back. */
  use?: (info: FileInfo) => void;
  /** The copies are there, and not on the page yet. */
  after?: (job: Job) => Promise<void>;
  end(ok: boolean): void;
}
export const jobs = signal<Job[]>([]);

/** Files that name other files, such as a 3D drawing with its models. What they name is copied with them. */
export const carriers: { /** Of these files of a page: what else is needed. */ more(page: Ref, names: string[]): Promise<string[]>; /** All are copied. From old names to the ones on this page. */ after(page: Ref, names: Map<string, string>): Promise<void> }[] = [];
/** Files that are no picture, video or sound, dropped or pasted on a page. True when somebody took them. */
export const takers: ((tab: Tab, files: File[]) => boolean)[] = [];

let app: App, ids = 0, running = false;

// -------------------------------------------------------- places in a page ---

type Mark = { add: Job; at: number } | { drop: number };
const key = new PluginKey<DecorationSet>('scifiArriving');
let draw: (job: Job, ed: EditorView) => { dom: HTMLElement; destroy(): void } = () => ({ dom: document.createElement('div'), destroy() {} });
export const drawWith = (f: typeof draw) => { draw = f; };

const places = new Plugin<DecorationSet>({
  key,
  state: {
    init: () => DecorationSet.empty,
    apply(tr, set) {
      const m = tr.getMeta(key) as Mark | undefined;
      set = set.map(tr.mapping, tr.doc);
      if (m && 'drop' in m) return set.remove(set.find(undefined, undefined, (s) => s.id === m.drop));
      if (!m) return set;
      let shown: { destroy(): void } | undefined;
      return set.add(tr.doc, [Decoration.widget(m.at, (view) => { const d = draw(m.add, view); shown = d; return d.dom; }, {
        id: m.add.id, key: `arriving-${m.add.id}`, side: 1, ignoreSelection: true, stopEvent: () => true, destroy: () => shown?.destroy(),
      })]);
    },
  },
  props: { decorations(s) { return key.getState(s); } },
});
registerRichPart({ extensions: () => [Extension.create({ name: 'arriving', addProseMirrorPlugins: () => [places] })] });

/** Where a block fits: at a place in the page, or at the cursor. An empty line stays below it, ready to type in. */
export function spotFor(state: EditorState, at?: number): number {
  const { doc, selection: s } = state, type = state.schema.nodes.embed, end = doc.content.size;
  const empty = ($p: ResolvedPos) => $p.parent.isTextblock && !$p.parent.content.size && $p.node(-1).canReplaceWith($p.index(-1), $p.index(-1), type);
  if (at !== undefined) {
    // Below the last line is on the last line, when that is empty.
    const last = doc.lastChild, below = at >= end && last?.isTextblock && !last.content.size;
    const to = below ? end - 1 : Math.max(0, Math.min(at, end)), $to = doc.resolve(to);
    return empty($to) ? $to.before() : dropPoint(doc, to, new Slice(Fragment.from(type.create()), 0, 0)) ?? end;
  }
  let $p = s instanceof NodeSelection ? doc.resolve(s.to) : s.$to;
  for (let d = $p.depth; d > 0; d--) if ($p.node(d).type.name === 'table') $p = doc.resolve($p.after(d));
  if (empty($p)) return $p.before();
  for (let d = $p.depth; d >= 0; d--) {
    if ($p.node(d).isTextblock) continue;
    const i = $p.indexAfter(d);
    if ($p.node(d).canReplaceWith(i, i, type)) return d === $p.depth ? $p.pos : $p.after(d + 1);
  }
  return end;
}

/** Until something else is typed or clicked, the cursor goes along below what was just added. */
const along = new WeakSet<RichEditor>();
let mine = false;
export const cursorMoved = (ed: RichEditor) => { if (!mine) along.delete(ed); };
const quietly = (f: () => void) => { mine = true; try { f(); } finally { mine = false; } };

/** Put something at a place, as one undo step, with a line below it to go on writing. */
export function placeAt(ed: RichEditor, at: number, what: Slice | Embed[]) {
  const { view, state } = ed.editor, { schema } = state;
  const content = what instanceof Slice ? what : new Slice(Fragment.from(what.map((e) => schema.nodes.embed.create(e))), 0, 0);
  if (!content.size) return;
  const tr = state.tr.setMeta('addToHistory', true), was = tr.doc.content.size;
  tr.replaceRange(at, at, content);
  const end = Math.min(at + tr.doc.content.size - was, tr.doc.content.size);
  if (tr.doc.lastChild?.type.name === 'embed') tr.insert(tr.doc.content.size, schema.nodes.paragraph.create());
  if (along.has(ed)) {
    const $end = tr.doc.resolve(end), next = $end.nodeAfter;
    if (next?.isTextblock) tr.setSelection(TextSelection.create(tr.doc, end + 1));
    else if ($end.parent.canReplaceWith($end.index(), $end.index(), schema.nodes.paragraph)) {
      tr.insert(end, schema.nodes.paragraph.create());
      tr.setSelection(TextSelection.create(tr.doc, end + 1));
    }
    tr.scrollIntoView();
  }
  quietly(() => view.dispatch(tr));
}

export const tabFor = (page: Ref): Tab | undefined => app.tabs.value.find((t) => t.session.ref === page);
const editorFor = (page: Ref): RichEditor | null => {
  const ed = editorOf(tabFor(page));
  return isRich(ed) && !ed.editor.isDestroyed ? ed : null;
};
/** The tab an editor belongs to. */
export const tabOf = (page: PageContext): Tab | undefined => app.tabs.value.find((t) => editors.get(t.key)?.page === page);

/** The page is not open here: add the lines at its end, in the file. */
async function toFile(page: Ref, lines: string[]) {
  for (let i = 0; ; i++) {
    const d = await app.storage.readPage(page);
    try {
      await app.storage.savePage(page, `${d.text.replace(/\s+$/, '')}${d.text.trim() ? '\n\n' : ''}${lines.join('\n\n')}\n`, d.rev);
      return;
    } catch (e) {
      if (!(e instanceof StoreError) || e.code !== 'conflict' || i > 3) throw e;
    }
  }
}

/** Put blocks on a page, open or not. The files are there already, so the page is saved at once. */
export async function putOn(page: Ref, what: Slice | Embed[], spot?: { ed: RichEditor; at: number } | null) {
  const ed = spot?.ed ?? editorFor(page);
  if (!ed) return void (await app.change(() => toFile(page, (what instanceof Slice ? embedsIn(what) : what).map(writeEmbed))));
  placeAt(ed, Math.min(spot?.at ?? spotFor(ed.editor.state), ed.editor.state.doc.content.size), what);
  await tabFor(page)?.session.flush();
}

// ------------------------------------------------------------------- copies ---

const put = (j: Job, on: boolean) => { jobs.value = on ? [...jobs.value, j] : jobs.value.filter((x) => x !== j); };
function dropMark(j: Job): { ed: RichEditor; at: number } | null {
  const ed = editorFor(j.page);
  if (!ed) return null;
  const { view, state } = ed.editor, at = key.getState(state)?.find(undefined, undefined, (s) => s.id === j.id)[0]?.from;
  if (at !== undefined) quietly(() => view.dispatch(state.tr.setMeta(key, { drop: j.id }).setMeta('addToHistory', false)));
  return { ed, at: at ?? ed.editor.state.doc.content.size };
}

export function cancel(j: Job) {
  j.stop.abort();
  // One that waits or failed has nothing to undo; one that is being copied ends by itself.
  if (j.state.value !== 'copying') { dropMark(j); put(j, false); j.end(false); }
}
export function again(j: Job) {
  j.stop = new AbortController();
  j.second = false;
  j.state.value = 'waiting';
  void work();
}

async function copy(j: Job) {
  const sizes = j.sources.map((s) => ('file' in s ? s.file.size : 1)), all = sizes.reduce((a, b) => a + b, 0) || 1;
  let done = 0;
  for (const [i, s] of j.sources.entries()) {
    const old = s.name, o = { signal: j.stop.signal, onProgress: (a: number, b: number) => { j.part.value = (done + (b ? a / b : 1) * sizes[i]) / all; } };
    if (!j.names.has(old)) {
      try {
        j.last = 'file' in s ? await app.storage.addFile(j.page, s.file, s.name, o) : await app.storage.copyFile(s.page, s.name, j.page, o);
        j.names.set(old, j.last.name);
      } catch (e) {
        // A block whose file was already missing stays a block that says so.
        const lost = 'page' in s && e instanceof StoreError && e.code === 'notFound' && await app.storage.files(s.page).then((l) => !l.some((f) => f.name === s.name), () => false);
        if (!lost) throw e;
      }
    }
    done += sizes[i];
  }
}

async function work() {
  if (running) return;
  running = true;
  try {
    for (let j; (j = jobs.value.find((x) => x.state.value === 'waiting')); ) {
      j.state.value = 'copying';
      try {
        await copy(j);
        await j.after?.(j);
        if (j.stop.signal.aborted) throw new StoreError('cancelled', '');
        const spot = dropMark(j);
        put(j, false);
        if (j.use) j.use(j.last!);
        else await putOn(j.page, j.make(j), spot);
        j.end(true);
      } catch (e) {
        if (!j.second && !j.stop.signal.aborted && e instanceof StoreError && e.code === 'notFound') {
          // The page may be getting another name or place at this moment. Its new one is known here a little later.
          j.second = true;
          await new Promise((r) => setTimeout(r, 400));
          j.state.value = 'waiting';
          continue;
        }
        const gone = !app.page(j.page);
        if (j.stop.signal.aborted || gone) {
          dropMark(j);
          put(j, false);
          if (gone && !j.stop.signal.aborted) app.tell(`${j.title} was not added: its page is gone.`, { tone: 'bad' });
          j.end(false);
        } else {
          j.message = app.words(e);
          j.state.value = 'failed';
        }
      }
    }
  } finally {
    running = false;
  }
}

function start(page: Ref, sources: Source[], title: string, make: Job['make'], at?: number, more: Partial<Job> = {}): Promise<boolean> {
  return new Promise((end) => {
    const j: Job = { id: ++ids, page, title, sources, state: signal('waiting'), part: signal(0), message: '', second: false, stop: new AbortController(), names: new Map(), last: null, make, end, ...more };
    put(j, true);
    const ed = editorFor(page);
    if (ed) {
      const { state, view } = ed.editor;
      quietly(() => view.dispatch(state.tr.setMeta(key, { add: j, at: Math.min(at ?? spotFor(state), state.doc.content.size) }).setMeta('addToHistory', false)));
    }
    void work();
  });
}

/** A block for a file. A video or sound gets its name as a caption, so other apps show a link with words. */
export const blockOf = (f: FileInfo, more: Partial<Embed> = {}): Embed => ({ type: f.kind, src: f.name, alt: f.kind === 'image' ? '' : splitExt(f.name)[0], data: {}, ...more });

/**
 * Add files to a page, one block each, where the cursor is or at a place in it. A plain page asks first whether it may
 * become a page. Resolves when every one of them is there, was cancelled, or failed and was given up. Gives the page's
 * place, or null when nothing was done.
 */
export async function addFiles(tab: Tab, files: Source[], o: { at?: number; more?: Partial<Embed>; along?: boolean } = {}): Promise<Ref | null> {
  const odd = files.filter((f) => !isMedia(f.name)), empty = files.filter((f) => !odd.includes(f) && 'file' in f && !f.file.size);
  const good = files.filter((f) => !odd.includes(f) && !empty.includes(f));
  if (odd.length) app.tell(`${some(odd.map((f) => f.name))} can’t go on a page. Pictures, videos and sounds can.`, { tone: 'bad' });
  if (empty.length) app.tell(`${some(empty.map((f) => f.name))} can’t be added: the file is empty.`, { tone: 'bad' });
  if (!good.length) return null;
  const plain = tab.session.kind !== 'rich', page = await ensureRich(tab);
  if (!page) return null;
  const ed = editorFor(page);
  if (ed) {
    if (plain) quietly(() => ed.focus('end'));
    if (o.along ?? o.at === undefined) along.add(ed);
  }
  const at = plain ? undefined : o.at, spot = ed ? spotFor(ed.editor.state, at) : undefined;
  await Promise.all(good.map((s) => start(page, [s], `“${s.name}”`, (j) => [blockOf(j.last!, o.more)], spot)));
  return page;
}

/** Give a missing picture or video a file again. The progress shows below the block. */
export const giveFile = (page: Ref, s: Source, at: number | undefined, use: (f: FileInfo) => void) => start(page, [s], `“${s.name}”`, () => [], at, { use });

export function embedsIn(s: Slice | PMNode): Embed[] {
  const all: Embed[] = [];
  (s instanceof Slice ? s.content : s.content).descendants((n) => { if (n.type.name === 'embed') all.push(n.attrs as Embed); });
  return all;
}
/** The same blocks after their files got other names: pictures, videos, and links to moments in them. */
export function renameIn(s: Slice, now: Map<string, string>): Slice {
  const each = (f: Fragment): Fragment => {
    const out: PMNode[] = [];
    f.forEach((n) => {
      if (n.type.name === 'embed') return void out.push(n.type.create(withFiles(n.attrs as Embed, now), null, n.marks));
      const marks = n.marks.map((m) => {
        const to = m.type.name === 'link' ? momentIn(String(m.attrs.href)) : null, name = to && now.get(to.file);
        return name && to ? m.type.create({ ...m.attrs, href: momentLink(name, to.at ?? 0) }) : m;
      });
      out.push(n.isText ? n.mark(marks) : n.copy(each(n.content)));
    });
    return Fragment.from(out);
  };
  return new Slice(each(s.content), s.openStart, s.openEnd);
}
/** Blocks copied on another page: their files are copied first, then the blocks appear with the names they have here. */
export async function bringBlocks(tab: Tab, from: Ref, slice: Slice, files: string[], at?: number) {
  const ed = editorFor(tab.session.ref);
  if (!ed) return;
  if (at === undefined) along.add(ed);
  const more = (await Promise.all(carriers.map((c) => c.more(from, files)))).flat(), all = [...new Set([...files, ...more])];
  await start(tab.session.ref, all.map((name) => ({ page: from, name })), files.length === 1 ? `“${files[0]}”` : `${files.length} files`, (j) => renameIn(slice, j.names), spotFor(ed.editor.state, at), {
    after: async (j) => { for (const c of carriers) await c.after(j.page, j.names); },
  });
}

/** The window is closing while files are still on their way. */
async function mayClose(): Promise<boolean> {
  const busy = jobs.value.filter((j) => j.state.value !== 'failed');
  if (busy.length && !app.quitting) {
    const ok = await app.ask({ title: busy.length === 1 ? `Stop copying ${busy[0].title}?` : `Stop copying ${busy.length} files?`, text: 'It is not on the page yet. What was copied so far is removed again; the file it comes from stays where it is.', yes: 'Stop and close', danger: true });
    if (!ok) return false;
  }
  const still = jobs.value.filter((j) => j.state.value === 'copying');
  jobs.value.forEach(cancel);
  for (let i = 0; i < 100 && still.some((j) => jobs.value.includes(j)); i++) await new Promise((r) => setTimeout(r, 20));
  return true;
}

export function importing(a: App) {
  app = a;
  app.beforeClose.push(mayClose);
  app.onMoved.push((from, to) => { for (const j of jobs.value) j.page = follow(j.page, from, to); });
}
