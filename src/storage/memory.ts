import { cleanName, depthOf, follow, isInside, isPlainName, joinRef, lastOf, parentOf, splitExt } from '../core/names';
import { findAll, finder } from '../core/find';
import { byTitle, pageAt, pagesOf, placeOf } from '../core/links';
import { kindOf, mimeOf } from '../core/kinds';
import { readWords, type Words } from '../core/words';
import type { AddFileOptions, FileInfo, NotebookNode, PageDoc, PageKind, PageMeta, Part, Ref, SearchLine, SearchQuery, SearchResults, Storage, TagCount, TrashItem, Version } from './types';
import { StoreError } from './types';

interface Node { ref: Ref; title: string; color: string | null; order: number; page?: Page }
interface Page { kind: PageKind; id: string | null; text: string; created: number; modified: number; files: Map<string, Uint8Array>; past: { id: string; at: number; text: string; format: 'txt' | 'md' }[]; /** Earlier versions of its drawings. */ drawn?: Map<string, Past> }
type Past = { id: string; at: number; text: string }[];
interface Bin { item: TrashItem; nodes: Node[]; file?: Uint8Array; /** For a file: the id of its page. */ page?: string | null; /** For a drawing: its earlier versions. */ past?: Past }
/** The same rules as in history.rs, transfer.rs and store.rs: nothing is in it; a fifth of a drawing went, or a third of a page, or all.
 * What is left after `muchLess` went is kept too, before something else takes its place. */
const blank = (t: string) => /"(things|strokes)": \[\]/.test(t.slice(-4000)) || !t.trim();
const wiped = (old: string, now: string) => blank(now) && !blank(old);
const lostAPart = (old: string, now: string) => (old.length > now.length + 40 && now.length * 5 < old.length * 4) || wiped(old, now);
const muchLess = (old: string, now: string) => (old.length > now.length + 200 && now.length * 3 < old.length * 2) || wiped(old, now);

/** Notes that live in memory. Behaves like the real folder; used by unit tests and `npm run dev`. */
export class MemoryStorage implements Storage {
  private nodes = new Map<Ref, Node>();
  private bin = new Map<string, Bin>();
  private urls = new WeakMap<Uint8Array, string>();
  private n = 0;
  /** Tests can make the next save fail, as a full disk would. */
  failNextSave: StoreError | null = null;
  /** The same for every save until it is null again. */
  failSaves: StoreError | null = null;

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
    this.followInBin(from, to, depthOf(from) < 3);
  }
  /** What was deleted from here finds its way back: everything, or only the files of the pages that are here now. */
  private followInBin(from: Ref, to: Ref, all: boolean) {
    for (const b of this.bin.values()) {
      const old = b.item.from, now = follow(old, from, to);
      if (old === from || !(all || (b.file && this.nodes.get(now.split('/').slice(0, 3).join('/'))?.page?.id === b.page))) continue;
      b.item.from = now;
      for (const n of b.nodes) n.ref = follow(n.ref, old, now);
    }
  }

  async tree(): Promise<NotebookNode[]> {
    return this.kids('').map((nb) => ({
      ref: nb.ref, title: nb.title, color: nb.color,
      sections: this.kids(nb.ref).map((s) => ({ ref: s.ref, title: s.title, color: s.color, pages: this.kids(s.ref).map((p) => this.meta(p)) })),
    }));
  }
  async peek(pages: Ref[]) {
    return Object.fromEntries(pages.flatMap((r) => { const p = this.nodes.get(r)?.page; return p ? [[r, p.text.slice(0, 600)]] : []; }));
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
    return this.meta(this.put(joinRef(section, name), p.kind === 'plain' ? splitExt(name)[0] : name, { ...p, id: this.uid(), files: new Map(p.files), past: [], drawn: undefined }));
  }
  async makeRich(page: Ref, md: string) {
    const n = this.get(page, 3), p = n.page!;
    if (p.kind === 'rich') return this.meta(n);
    const name = this.free(parentOf(page), splitExt(lastOf(page))[0], '');
    const twin: Node = { ...n, page: { ...p, id: null, files: new Map(), past: [...p.past] } };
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
    if (this.failSaves) throw this.failSaves;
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
    if ((p.text || last) && p.text !== last?.text && (keep || !last || p.modified - last.at >= 300_000 || Date.now() - p.modified >= 300_000 || muchLess(p.text, text) || muchLess(last.text, p.text))) {
      p.past.unshift({ id: `${this.uid()}.${p.kind === 'rich' ? 'md' : 'txt'}`, at: p.modified, text: p.text, format: p.kind === 'rich' ? 'md' : 'txt' });
    }
    p.text = text;
    p.modified = Date.now();
    return { rev: this.rev(text), at: p.modified, changed: true };
  }
  async putBack(page: Ref, text: string) {
    const [nb, sec, name] = page.split('/');
    if (!name) throw new StoreError('badRef', 'That is not the right kind of item for this.');
    if (!this.nodes.has(nb)) this.put(nb, nb);
    if (!this.nodes.has(`${nb}/${sec}`)) this.put(`${nb}/${sec}`, sec);
    return this.createPage(`${nb}/${sec}`, isPlainName(name) ? splitExt(name)[0] : name, isPlainName(name) ? 'plain' : 'rich', text);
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
  async trashFile(page: Ref, name: string) {
    const file = this.file(page, name), id = this.uid();
    const item: TrashItem = { id, title: name, kind: 'file', from: `${page}/files/${name}`, at: Date.now() };
    const p = this.rich(page), past = p.drawn?.get(name);
    p.files.delete(name);
    p.drawn?.delete(name);
    this.bin.set(id, { item, nodes: [], file, page: await this.ensureId(page), past });
    return item;
  }
  async trashList() { return [...this.bin.values()].map((b) => b.item).reverse(); }
  async trashLook(id: string) {
    const b = this.bin.get(id);
    if (!b) throw new StoreError('notFound', 'That is no longer in the trash.');
    const pages = b.nodes.filter((n) => n.page), one = b.item.kind === 'page' ? pages[0].page! : null, title = (r: Ref) => b.nodes.find((n) => n.ref === r)?.title ?? lastOf(r);
    const files = b.file ? [b.file] : pages.flatMap((n) => [...(n.page!.files?.values() ?? [])]);
    const names = one || b.file ? [] : pages.map((n) => (b.item.kind === 'notebook' ? `${title(parentOf(n.ref))} / ${n.title}` : n.title));
    return {
      text: one?.text ?? null, format: one ? (one.kind === 'rich' ? 'md' as const : 'txt' as const) : '' as const, pages: names.slice(0, 200), pageCount: names.length, files: files.length,
      size: files.reduce((n, f) => n + f.length, 0) + pages.reduce((n, p) => n + p.page!.text.length, 0),
    };
  }
  async trashRestore(id: string) {
    const b = this.bin.get(id);
    if (!b) throw new StoreError('notFound', 'That is no longer in the trash.');
    const { from, kind } = b.item, parent = parentOf(from);
    if (b.file) {
      const page = [...this.nodes.values()].find((n) => n.page?.id === b.page && n.page!.kind === 'rich');
      const away = [...this.bin.values()].find((x) => x.nodes.some((n) => n.page?.id === b.page));
      if (!page) throw new StoreError('notFound', away ? `The page this file belongs to is in the trash too. Put back “${away.item.title}” first.` : 'The page this file belongs to is gone. The file stays in the trash.');
      const name = this.store(page.ref, lastOf(from), b.file, false, true).name;
      if (b.past) (page.page!.drawn ??= new Map()).set(name, [...b.past, ...(page.page!.drawn.get(name) ?? [])].sort((x, y) => y.at - x.at));
      this.bin.delete(id);
      return page.ref;
    }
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
    if (to !== from) this.followInBin(from, to, false);
    return to;
  }
  async trashDelete(id: string) {
    if (!this.bin.delete(id)) throw new StoreError('notFound', 'That is no longer in the trash.');
  }

  private words(n: Node): Words { return readWords(n.page!.text, n.page!.kind === 'rich'); }
  private everyPage() { return this.kids('').flatMap((nb) => this.kids(nb.ref).flatMap((s) => this.kids(s.ref))); }
  async search(q: SearchQuery): Promise<SearchResults> {
    const terms = q.text.replace(/[“”]/g, '"').split('"').flatMap((p, i) => (i % 2 ? [p.trim()] : p.split(/\s+/))).filter(Boolean);
    if (!terms.length) return { hits: [], total: 0 };
    const res = terms.map((t) => {
      const re = finder({ text: t, matchCase: q.matchCase ?? false, wholeWords: (q.wholeWords ?? false) && !t.startsWith('#') })!;
      return /^#./.test(t) ? new RegExp(`${re.source}(?![\\p{Alphabetic}\\p{N}_-])`, re.flags) : re;
    });
    const cut = (s: string): Part[] => {
      const spans = res.flatMap((re) => findAll(s, re)).sort((a, b) => a.from - b.from), out: Part[] = [];
      let at = 0;
      for (const { from, to } of spans) {
        if (from < at) continue;
        if (from > at) out.push([s.slice(at, from), false]);
        out.push([s.slice(from, to), true]);
        at = to;
      }
      if (at < s.length || !out.length) out.push([s.slice(at), false]);
      return out;
    };
    const found = this.everyPage().filter((n) => !q.inside || (isInside(n.ref, q.inside) && n.ref !== q.inside)).flatMap((n) => {
      const text = this.words(n).text, lines: SearchLine[] = [], before = terms.map(() => 0);
      if (!res.every((re) => findAll(n.title, re).length || findAll(text, re).length)) return [];
      for (const line of text.split('\n')) {
        const hits = res.map((re) => findAll(line, re));
        const first = hits.map((h, i) => [h[0]?.from ?? Infinity, i]).sort((a, b) => a[0] - b[0])[0];
        if (first[0] !== Infinity) lines.push({ parts: cut(line.trimStart()), word: terms[first[1]], n: before[first[1]] });
        hits.forEach((h, i) => { before[i] += h.length; });
      }
      const inTitle = res.filter((re) => findAll(n.title, re).length).length;
      return [{ rank: inTitle === res.length ? 2 : inTitle ? 1 : 0, at: n.page!.modified, hit: { ref: n.ref, title: cut(n.title), kind: n.page!.kind, count: before.reduce((a, b) => a + b, 0), lines: lines.slice(0, 4) } }];
    }).sort((a, b) => b.rank - a.rank || b.at - a.at);
    return { hits: found.slice(0, 100).map((f) => f.hit), total: found.length };
  }
  async tags(): Promise<TagCount[]> {
    const all = new Map<string, TagCount>();
    for (const n of this.everyPage()) {
      for (const [low, tag] of new Map(this.words(n).tags.map((t) => [t.toLowerCase(), t]))) {
        const c = all.get(low) ?? { tag, count: 0 };
        c.count++;
        all.set(low, c);
      }
    }
    return [...all.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  }
  async backlinks(page: Ref) {
    this.get(page, 3);
    const tree = await this.tree(), all = pagesOf(tree), known = new Set(all.map((p) => p.id));
    return this.everyPage().filter((n) => n.ref !== page && this.words(n).links.some((l) => {
      if ('title' in l) return byTitle(tree, page, l.title)?.ref === page;
      const href = l.path.split('/').map(encodeURIComponent).join('/').replace(/%2E/g, '.');
      if (l.id && known.has(l.id)) return pageAt(tree, n.ref, `${href}#p=${l.id}`)?.ref === page;
      return placeOf(n.ref, href)?.toLowerCase() === page.toLowerCase();
    })).map((n) => ({ ref: n.ref, title: n.title, kind: n.page!.kind }));
  }

  async history(page: Ref): Promise<Version[]> { return this.page(page).past.map((v) => ({ id: v.id, at: v.at, size: v.text.length })); }
  async historyRead(page: Ref, id: string) {
    const v = this.page(page).past.find((x) => x.id === id);
    if (!v) throw new StoreError('notFound', 'That file is no longer there.');
    return { text: v.text, format: v.format };
  }

  /** What this page has in the trash, the last one first. */
  private thrown(page: Ref) { const { id } = this.rich(page); return [...this.bin.values()].reverse().filter((b) => b.file && b.page === id && kindOf(b.item.title) === 'drawing'); }
  async goneDrawings(page: Ref) {
    const p = this.rich(page), all = new Map([...(p.drawn?.keys() ?? [])].map((n): [string, string | null] => [n, null]));
    for (const { item } of this.thrown(page).reverse()) all.set(item.title, item.id);
    return [...all].filter(([n]) => !p.files.has(n)).map(([name, trash]) => ({ name, trash })).sort((a, b) => (a.name < b.name ? -1 : 1));
  }
  /** The earlier versions of a drawing: with the page, or in the trash together with the drawing. */
  private drawnPast(page: Ref, name: string): Past {
    const p = this.rich(page);
    return p.drawn?.get(name) ?? (p.files.has(name) ? null : this.thrown(page).find((b) => b.item.title === name && b.past)?.past) ?? [];
  }
  async fileHistory(page: Ref, name: string): Promise<Version[]> { return this.drawnPast(page, name).map((v) => ({ id: v.id, at: v.at, size: v.text.length })); }
  async fileHistoryRead(page: Ref, name: string, id: string) {
    const v = this.drawnPast(page, name).find((x) => x.id === id);
    if (!v) throw new StoreError('notFound', 'That file is no longer there.');
    return v.text;
  }
  async fileRestore(page: Ref, name: string, id: string) {
    const text = await this.fileHistoryRead(page, name, id), p = this.rich(page), old = p.files.get(name), past = this.drawnPast(page, name), now = old && new TextDecoder().decode(old);
    const was = past[0].text === now ? past[0].id : `${this.uid()}.json`; // the same drawing is one version
    for (const b of this.thrown(page)) if (b.past === past) b.past = undefined;
    (p.drawn ??= new Map()).set(name, now !== undefined && was !== past[0].id ? [{ id: was, at: Math.max(Date.now(), past[0].at + 1), text: now }, ...past] : past);
    p.files.set(name, new TextEncoder().encode(text));
    return old ? was : null;
  }

  private info(name: string, size: number): FileInfo {
    const kind = kindOf(name);
    if (!kind) throw new StoreError('badRef', `${splitExt(name)[1].toLowerCase() || 'This file'} files can’t be added to a page.`);
    return { name, size, kind, mime: mimeOf(name)! };
  }
  private rich(page: Ref) {
    const p = this.page(page);
    if (p.kind === 'plain') throw new StoreError('plainPage', 'A plain text page can’t hold pictures, videos or drawings.');
    return p;
  }
  private file(page: Ref, name: string) {
    const f = this.rich(page).files.get(name);
    if (!f) throw new StoreError('notFound', `“${name}” is missing from this page.`);
    return f;
  }
  async files(page: Ref) { return [...this.rich(page).files].map(([n, b]) => this.info(n, b.length)).sort((a, b) => (a.name < b.name ? -1 : 1)); }
  fileUrl(page: Ref, name: string) { return this.url(name, this.nodes.get(page)?.page?.files.get(name)); }
  trashUrl(id: string, name?: string) {
    const b = this.bin.get(id);
    return this.url(name ?? b?.item.title ?? '', name ? b?.nodes[0]?.page?.files.get(name) : b?.file);
  }
  private url(name: string, bytes?: Uint8Array) {
    if (!bytes) return 'about:blank#missing';
    if (!this.urls.has(bytes)) this.urls.set(bytes, URL.createObjectURL(new Blob([bytes as BlobPart], { type: this.info(name, 0).mime })));
    return this.urls.get(bytes)!;
  }
  private store(page: Ref, name: string, bytes: Uint8Array, replace: boolean, back = false, keep = false) {
    const p = this.rich(page), base = name.split(/[/\\]/).pop()!;
    this.info(base, 0);
    if (replace) {
      if (base !== name) throw new StoreError('badRef', `“${name}” is not a name this app can open.`);
      const old = p.files.get(name);
      if (old && kindOf(name) === 'drawing') {
        const past = p.drawn?.get(name) ?? [], now = Date.now(), was = new TextDecoder().decode(old);
        if (past[0]?.text !== was && (keep || !past.length || now - past[0].at >= 300_000 || lostAPart(was, new TextDecoder().decode(bytes)) || muchLess(past[0].text, was))) (p.drawn ??= new Map()).set(name, [{ id: `${this.uid()}.json`, at: now, text: was }, ...past]);
      }
      p.files.set(name, bytes);
      return this.info(name, bytes.length);
    }
    const [stem, ext] = [cleanName(splitExt(base)[0]), splitExt(base)[1].toLowerCase()];
    let file = stem + ext;
    // Something new never gets the name of a drawing whose earlier versions are still here.
    for (let i = 2; p.files.has(file) || (!back && p.drawn?.has(file)); i++) file = `${stem} (${i})${ext}`;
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
  async copyFile(from: Ref, name: string, to: Ref, o: AddFileOptions = {}) { return this.addFile(to, new Blob([this.file(from, name) as BlobPart]), name, o); }
  async appendFile(page: Ref, name: string, data: Uint8Array, at: number) {
    const old = this.file(page, name);
    if (!['audio', 'video'].includes(kindOf(name)!)) throw new StoreError('badRef', 'Only a recording can grow.');
    if (old.length !== at) throw new StoreError('io', 'A piece of the recording arrived out of order.');
    return this.store(page, name, new Uint8Array([...old, ...data]), true);
  }
  async fillFile(page: Ref, name: string, data: Uint8Array, at: number) {
    const all = this.file(page, name).slice();
    if (at + data.length > all.length) throw new StoreError('badRef', 'That is not inside the recording.');
    all.set(data, at);
    return this.store(page, name, all, true);
  }
  async writeFile(page: Ref, name: string, data: Uint8Array | string, replace: boolean, keep = false) {
    return this.store(page, name, typeof data === 'string' ? new TextEncoder().encode(data) : data, replace, false, keep);
  }
}
