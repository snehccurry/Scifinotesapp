import { cleanName, depthOf, follow, isInside, isPlainName, joinRef, lastOf, parentOf, splitExt } from '../core/names';
import type { AddFileOptions, FileInfo, FileKind, NotebookNode, PageDoc, PageKind, PageMeta, Ref, Storage, TrashItem, Version } from './types';
import { StoreError } from './types';

interface Node { ref: Ref; title: string; color: string | null; order: number; page?: Page }
interface Page { kind: PageKind; id: string | null; text: string; created: number; modified: number; files: Map<string, Uint8Array>; past: { id: string; at: number; text: string; format: 'txt' | 'md' }[] }
interface Bin { item: TrashItem; nodes: Node[] }

const KINDS: [RegExp, FileKind, string][] = [
  [/\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i, 'image', 'image/'],
  [/\.(mp4|m4v|mov|webm|mkv|ogv)$/i, 'video', 'video/'],
  [/\.(mp3|m4a|aac|wav|ogg|opus|flac|weba)$/i, 'audio', 'audio/'],
  [/\.(glb|obj|stl)$/i, 'model', 'model/'],
  [/\.json$/i, 'drawing', 'application/json'],
  [/\.vtt$/i, 'text', 'text/vtt'],
];

/** Notes that live in memory. Behaves like the real folder; used by unit tests and `npm run dev`. */
export class MemoryStorage implements Storage {
  private nodes = new Map<Ref, Node>();
  private bin = new Map<string, Bin>();
  private urls = new Map<string, string>();
  private n = 0;
  /** Tests can make the next save fail, as a full disk would. */
  failNextSave: StoreError | null = null;

  private uid() { return `m${(++this.n).toString(36)}`; }
  private rev(t: string) { return `${t.length}-${[...t].reduce((h, c) => (Math.imul(h, 31) + c.codePointAt(0)!) | 0, 7) >>> 0}`; }
  private get(r: Ref, depth: number): Node {
    if (!r || r.split('/').some((p) => !p || p.startsWith('.') || /[<>:"\\|?*]/.test(p))) throw new StoreError('badRef', `“${r}” is not a name this app can open.`);
    if (depthOf(r) !== depth) throw new StoreError('badRef', 'That is not the right kind of item for this.');
    const n = this.nodes.get(r);
    if (!n) throw new StoreError('notFound', `“${lastOf(r)}” is no longer there.`);
    return n;
  }
  private page(r: Ref): Page { return this.get(r, 3).page!; }
  private free(parent: Ref, stem: string, ext: string, keep?: Ref) {
    const taken = new Set([...this.nodes.keys()].filter((k) => k !== keep).map((k) => k.toLowerCase()));
    for (let i = 1; ; i++) {
      const name = i === 1 ? stem + ext : `${stem} (${i})${ext}`;
      if (!taken.has(joinRef(parent, name).toLowerCase())) return name;
    }
  }
  private put(ref: Ref, title: string, page?: Page): Node {
    const node: Node = { ref, title, color: null, order: ++this.n, page };
    this.nodes.set(ref, node);
    return node;
  }
  private titleFor(title: string, name: string) { return cleanName(title) === title.trim() ? name : title.trim(); }
  private kids(parent: Ref) {
    return [...this.nodes.values()].filter((n) => parentOf(n.ref) === parent && depthOf(n.ref) === (parent ? depthOf(parent) + 1 : 1)).sort((a, b) => a.order - b.order);
  }
  private meta(n: Node): PageMeta {
    const p = n.page!;
    return { ref: n.ref, title: n.title, kind: p.kind, id: p.id, created: p.created, modified: p.modified };
  }
  private relocate(from: Ref, to: Ref) {
    for (const n of [...this.nodes.values()].filter((x) => isInside(x.ref, from))) {
      this.nodes.delete(n.ref);
      n.ref = follow(n.ref, from, to);
      this.nodes.set(n.ref, n);
    }
  }

  async tree(): Promise<NotebookNode[]> {
    return this.kids('').map((nb) => ({
      ref: nb.ref, title: nb.title, color: nb.color,
      sections: this.kids(nb.ref).map((s) => ({ ref: s.ref, title: s.title, color: s.color, pages: this.kids(s.ref).map((p) => this.meta(p)) })),
    }));
  }
  async peek(section: Ref) {
    this.get(section, 2);
    return Object.fromEntries(this.kids(section).map((p) => [p.ref, p.page!.text.slice(0, 600)]));
  }
  async createNotebook(title: string) {
    const name = this.free('', cleanName(title), '');
    return this.put(name, this.titleFor(title, name)).ref;
  }
  async createSection(notebook: Ref, title: string) {
    this.get(notebook, 1);
    const name = this.free(notebook, cleanName(title), '');
    return this.put(joinRef(notebook, name), this.titleFor(title, name)).ref;
  }
  async createPage(section: Ref, title: string, kind: PageKind, text = '') {
    this.get(section, 2);
    const name = this.free(section, cleanName(title), kind === 'plain' ? '.txt' : '');
    const now = Date.now();
    const shown = kind === 'plain' ? splitExt(name)[0] : name;
    return this.meta(this.put(joinRef(section, name), this.titleFor(title, shown), { kind, id: this.uid(), text: text.replace(/\r\n?/g, '\n'), created: now, modified: now, files: new Map(), past: [] }));
  }
  async copyPage(page: Ref, section: Ref) {
    const from = this.get(page, 3), p = from.page!;
    this.get(section, 2);
    const [stem, ext] = p.kind === 'plain' ? splitExt(lastOf(page)) : [lastOf(page), ''];
    const name = this.free(section, stem, ext);
    return this.meta(this.put(joinRef(section, name), p.kind === 'plain' ? splitExt(name)[0] : name, { ...p, id: this.uid(), files: new Map(p.files), past: [] }));
  }
  async makeRich(page: Ref, md: string) {
    const n = this.get(page, 3), p = n.page!;
    if (p.kind === 'rich') return this.meta(n);
    const name = this.free(parentOf(page), splitExt(lastOf(page))[0], '');
    const twin: Node = { ...n, page: { ...p, files: new Map(), past: [...p.past] } };
    p.past.unshift({ id: `${this.uid()}.txt`, at: p.modified, text: p.text, format: 'txt' });
    this.relocate(page, joinRef(parentOf(page), name));
    p.kind = 'rich';
    p.text = md;
    const id = this.uid();
    this.bin.set(id, { item: { id, title: twin.title, kind: 'page', from: page, at: Date.now() }, nodes: [twin] });
    return this.meta(n);
  }
  async readPage(page: Ref): Promise<PageDoc> {
    const n = this.get(page, 3), p = n.page!;
    return { ...this.meta(n), text: p.text, rev: this.rev(p.text), format: p.kind === 'rich' || /\.md$/i.test(page) ? 'md' : 'txt' };
  }
  async savePage(page: Ref, text: string, base: string | null, keep = false) {
    const p = this.page(page);
    if (this.failNextSave) {
      const e = this.failNextSave;
      this.failNextSave = null;
      throw e;
    }
    const rev = this.rev(p.text);
    text = text.replace(/\r\n?/g, '\n');
    if (text === p.text) return { rev, at: p.modified, changed: false };
    if (base !== null && base !== rev) throw new StoreError('conflict', 'This page was changed outside the app.', { text: p.text, rev });
    const last = p.past[0];
    if (p.text && (keep || !last || p.modified - last.at >= 300_000 || Date.now() - p.modified >= 300_000)) {
      p.past.unshift({ id: `${this.uid()}.${p.kind === 'rich' ? 'md' : 'txt'}`, at: p.modified, text: p.text, format: p.kind === 'rich' ? 'md' : 'txt' });
    }
    p.text = text;
    p.modified = Date.now();
    return { rev: this.rev(text), at: p.modified, changed: true };
  }
  async ensureId(page: Ref) { return (this.page(page).id ??= this.uid()); }

  async rename(ref: Ref, title: string) {
    const n = this.get(ref, depthOf(ref));
    const ext = n.page?.kind === 'plain' ? splitExt(lastOf(ref))[1] : '';
    const name = this.free(parentOf(ref), cleanName(title), ext, ref);
    const to = joinRef(parentOf(ref), name);
    if (to !== ref) this.relocate(ref, to);
    n.title = this.titleFor(title, ext ? splitExt(name)[0] : name);
    return { from: ref, to };
  }
  async move(ref: Ref, parent: Ref, index?: number) {
    const n = this.get(ref, depthOf(ref));
    if (depthOf(ref) === 1 ? parent !== '' : !this.get(parent, depthOf(ref) - 1)) throw new StoreError('badRef', 'A notebook cannot go inside another one.');
    let to = ref;
    if (parent !== parentOf(ref)) {
      const [stem, ext] = n.page?.kind === 'plain' ? splitExt(lastOf(ref)) : [lastOf(ref), ''];
      to = joinRef(parent, this.free(parent, stem, ext));
      this.relocate(ref, to);
    }
    const rest = this.kids(parent).filter((k) => k !== n);
    rest.splice(index ?? rest.length, 0, n);
    rest.forEach((k) => (k.order = ++this.n));
    return { from: ref, to };
  }
  async setOrder(parent: Ref, names: string[]) {
    const kids = this.kids(parent), at = (k: Node) => (names.includes(lastOf(k.ref)) ? names.indexOf(lastOf(k.ref)) : names.length);
    kids.sort((a, b) => at(a) - at(b)).forEach((k) => (k.order = ++this.n));
  }
  async setColor(ref: Ref, color: string | null) { this.get(ref, depthOf(ref)).color = color; }

  async trash(ref: Ref) {
    const n = this.get(ref, depthOf(ref)), id = this.uid();
    const item: TrashItem = { id, title: n.title, kind: (['notebook', 'section', 'page'] as const)[depthOf(ref) - 1], from: ref, at: Date.now() };
    const nodes = [...this.nodes.values()].filter((x) => isInside(x.ref, ref));
    nodes.forEach((x) => this.nodes.delete(x.ref));
    this.bin.set(id, { item, nodes });
    return item;
  }
  async trashList() { return [...this.bin.values()].map((b) => b.item).reverse(); }
  async trashRestore(id: string) {
    const b = this.bin.get(id);
    if (!b) throw new StoreError('notFound', 'That is no longer in the trash.');
    const { from, kind } = b.item, parent = parentOf(from);
    if (kind !== 'notebook' && !this.nodes.has(parent.split('/')[0])) this.put(parent.split('/')[0], parent.split('/')[0]);
    if (kind === 'page' && !this.nodes.has(parent)) this.put(parent, lastOf(parent));
    const [stem, ext] = kind === 'page' && isPlainName(from) ? splitExt(lastOf(from)) : [lastOf(from), ''];
    const to = joinRef(parent, this.free(parent, stem, ext));
    for (const n of b.nodes) {
      if (n.ref === from && to !== from) n.title = splitExt(lastOf(to))[0];
      n.ref = follow(n.ref, from, to);
      this.nodes.set(n.ref, n);
    }
    this.bin.delete(id);
    return to;
  }
  async trashDelete(id: string) {
    if (!this.bin.delete(id)) throw new StoreError('notFound', 'That is no longer in the trash.');
  }

  async history(page: Ref): Promise<Version[]> { return this.page(page).past.map((v) => ({ id: v.id, at: v.at, size: v.text.length })); }
  async historyRead(page: Ref, id: string) {
    const v = this.page(page).past.find((x) => x.id === id);
    if (!v) throw new StoreError('notFound', 'That file is no longer there.');
    return { text: v.text, format: v.format };
  }

  private info(name: string, size: number): FileInfo {
    const k = KINDS.find(([re]) => re.test(name));
    if (!k) throw new StoreError('badRef', `${splitExt(name)[1].toLowerCase() || 'This file'} files can’t be added to a page.`);
    return { name, size, kind: k[1], mime: k[2].endsWith('/') ? k[2] + splitExt(name)[1].slice(1) : k[2] };
  }
  private rich(page: Ref) {
    const p = this.page(page);
    if (p.kind === 'plain') throw new StoreError('plainPage', 'A plain text page can’t hold pictures, videos or drawings.');
    return p;
  }
  async files(page: Ref) { return [...this.rich(page).files].map(([n, b]) => this.info(n, b.length)).sort((a, b) => (a.name < b.name ? -1 : 1)); }
  fileUrl(page: Ref, name: string) {
    const bytes = this.nodes.get(page)?.page?.files.get(name);
    if (!bytes) return 'about:blank#missing';
    const key = `${page}/${name}/${bytes.length}`;
    if (!this.urls.has(key)) this.urls.set(key, URL.createObjectURL(new Blob([bytes as BlobPart], { type: this.info(name, 0).mime })));
    return this.urls.get(key)!;
  }
  private store(page: Ref, name: string, bytes: Uint8Array, replace: boolean) {
    const p = this.rich(page), base = name.split(/[/\\]/).pop()!;
    this.info(base, 0);
    const [stem, ext] = [cleanName(splitExt(base)[0]), splitExt(base)[1].toLowerCase()];
    let file = stem + ext;
    for (let i = 2; !replace && p.files.has(file); i++) file = `${stem} (${i})${ext}`;
    p.files.set(file, bytes);
    return this.info(file, bytes.length);
  }
  async addFile(page: Ref, file: Blob, name: string, o: AddFileOptions = {}) {
    this.rich(page);
    this.info(name, 0);
    const bytes = new Uint8Array(await file.arrayBuffer());
    for (let i = 1; i <= 4; i++) {
      if (o.signal?.aborted) throw new StoreError('cancelled', 'The copy was cancelled.');
      o.onProgress?.(Math.round((bytes.length * i) / 4), bytes.length);
      await Promise.resolve();
    }
    return this.store(page, name, bytes, false);
  }
  async writeFile(page: Ref, name: string, data: Uint8Array | string, replace: boolean) {
    return this.store(page, name, typeof data === 'string' ? new TextEncoder().encode(data) : data, replace);
  }
}
