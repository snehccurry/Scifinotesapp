import type { App } from '../../core/app';
import { linkTo } from '../../core/links';
import { parentOf } from '../../core/names';
import { StoreError, type PageMeta, type Ref } from '../../storage/types';
import { addresses, decode, resolve, type Incoming, type Plan, type PlanPage } from './plan';

export interface ImportResult { pages: number; files: number; first: Ref | null; bad: string[]; stopped: boolean; /** Files that no page uses. */ left: string[] }

const escapeUrl = (s: string) => encodeURIComponent(s).replace(/[()'*!]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
/** A text file bigger than this is not notes, and would only make the app slow. */
const MOST = 20 * 1024 * 1024;

/** Bring files in as pages. Each page is complete before the next one starts, so stopping never leaves half a page. */
export async function importPlan(app: App, plan: Plan, into: Ref | null, o: { onStep?(done: number, name: string): void; signal?: AbortSignal } = {}): Promise<ImportResult> {
  const s = app.storage, out: ImportResult = { pages: 0, files: 0, first: null, bad: [], stopped: false, left: [] }, used = new Set<string>();
  const made = new Map<string, PageMeta>(); // by the place it came from
  const links: { page: PageMeta; path: string }[] = [], notebooks = new Map<string, Ref>();
  const stop = () => { out.stopped ||= o.signal?.aborted ?? false; return out.stopped; };
  let step = 0;

  const one = async (p: PlanPage, section: Ref) => {
    if (p.source.file.size > MOST) throw new StoreError('badRef', 'It is too big to be a page.');
    let text = decode(new Uint8Array(await p.source.file.arrayBuffer()));
    const meta = await s.createPage(section, p.title, p.kind, p.kind === 'plain' ? text : ''), path = p.source.path;
    out.first ??= meta.ref;
    if (p.kind === 'rich') {
      try {
        const names = new Map<Incoming, string>(), add = async (f: Incoming) => {
          if (names.has(f)) return names.get(f)!;
          const info = await s.addFile(meta.ref, f.file, f.path.split('/').pop()!, { signal: o.signal });
          names.set(f, info.name);
          used.add(f.path);
          out.files++;
          return info.name;
        };
        for (const f of p.own) await add(f).catch((e) => { if (e.code !== 'badRef') throw e; out.bad.push(`${f.path}: ${app.words(e)}`); });
        // The files the page shows or links to come into its own folder, and their addresses follow.
        const all = [...plan.byPath.values()], edits: { from: number; to: number; text: string }[] = [];
        let other = false;
        for (const a of addresses(text)) {
          const wiki = a.href.startsWith('[['), name = a.href.slice(2).toLowerCase();
          const file = wiki ? all.find((f) => f.path.toLowerCase().split('/').pop() === name.split('/').pop()) : plan.byPath.get(resolve(path, a.href) ?? '');
          if (!file) { other ||= !wiki && resolve(path, a.href) !== null; continue; }
          if (/\.(txt|md|markdown)$/i.test(file.path) || /^page\.md$/i.test(file.path.split('/').pop()!)) { other = true; continue; }
          try {
            const now = escapeUrl(await add(file));
            edits.push({ from: a.from, to: a.to, text: wiki ? `![${file.path.split('/').pop()!.replace(/\.[^.]+$/, '').replace(/[[\]\\]/g, '\\$&')}](files/${now})` : `files/${now}` });
          } catch (e) {
            if (!(e instanceof StoreError) || e.code !== 'badRef') throw e;
            out.bad.push(`${file.path}: ${e.message}`);
          }
        }
        for (const e of edits.reverse()) text = text.slice(0, e.from) + e.text + text.slice(e.to);
        const doc = await s.readPage(meta.ref);
        await s.savePage(meta.ref, text, doc.rev);
        if (other) links.push({ page: meta, path });
      } catch (e) {
        await s.trash(meta.ref).catch(() => {});
        throw e;
      }
    }
    made.set(path.toLowerCase(), meta);
    out.pages++;
  };

  for (const sec of plan.sections) {
    if (stop() || !sec.pages.length) continue;
    let section: Ref;
    try {
      if (sec.section === null) section = into ?? (await s.createSection(await notebook('Imported'), 'Notes'));
      else section = await s.createSection(sec.notebook === null ? (into ? parentOf(into) : await notebook('Imported')) : await notebook(sec.notebook), sec.section);
    } catch (e) {
      out.bad.push(`${sec.section ?? ''}: ${app.words(e)}`);
      break;
    }
    for (const p of sec.pages) {
      if (stop()) break;
      o.onStep?.(step++, p.title);
      try {
        await one(p, section);
      } catch (e) {
        if (stop()) break;
        out.bad.push(`${p.source.path}: ${app.words(e)}`);
        // The disk is full or gone: the rest would only fail in the same way.
        if (e instanceof StoreError && e.code === 'io' && out.bad.length > 2) { out.stopped = true; break; }
      }
    }
  }

  // Now that every page has its place, links between them can be written.
  for (const { page, path } of links) {
    const doc = await s.readPage(page.ref).catch(() => null);
    if (!doc) continue;
    let text = doc.text;
    for (const a of addresses(doc.text).reverse()) {
      const to = a.href.startsWith('[[') || a.href.startsWith('files/') ? undefined : made.get(resolve(path, a.href) ?? '');
      if (!to) continue;
      to.id ??= await s.ensureId(to.ref);
      text = text.slice(0, a.from) + linkTo(page.ref, to) + text.slice(a.to);
    }
    if (text !== doc.text) await s.savePage(page.ref, text, doc.rev).catch((e) => out.bad.push(`${path}: ${app.words(e)}`));
  }
  out.left = plan.left.filter((f) => !used.has(f) && !out.bad.some((b) => b.startsWith(`${f}:`)));
  return out;

  async function notebook(title: string) {
    if (!notebooks.has(title)) notebooks.set(title, await s.createNotebook(title));
    return notebooks.get(title)!;
  }
}

/** Files and folders that were dropped, with everything inside the folders. */
export async function dropped(data: DataTransfer): Promise<Incoming[]> {
  const entries = [...data.items].map((i) => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => !!e);
  if (!entries.length) return [...data.files].map((file) => ({ path: file.name, file }));
  const out: Incoming[] = [];
  const walk = async (e: FileSystemEntry, dir: string): Promise<void> => {
    if (e.name.startsWith('.')) return;
    if (e.isFile) {
      const file = await new Promise<File | null>((ok) => (e as FileSystemFileEntry).file(ok, () => ok(null)));
      if (file) out.push({ path: dir + e.name, file });
      return;
    }
    const reader = (e as FileSystemDirectoryEntry).createReader();
    for (;;) { // it hands them over about a hundred at a time
      const some = await new Promise<FileSystemEntry[]>((ok) => reader.readEntries(ok, () => ok([])));
      if (!some.length) return;
      for (const x of some) await walk(x, `${dir}${e.name}/`);
    }
  };
  for (const e of entries) await walk(e, '');
  return out;
}
export const picked = (files: FileList | File[]): Incoming[] => [...files].map((file) => ({ path: file.webkitRelativePath || file.name, file }));
