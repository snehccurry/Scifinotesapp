// A drawing and its two files on a page: the drawing itself, which people can read, and a picture of it, which every
// other program can show. The drawing is always written first. Changes are saved while the studio is open. The 3D
// studio and the ink studio both work this way.
import { signal } from '@preact/signals';
import { editorOf } from '../../app/PageView';
import type { App } from '../../core/app';
import { cleanName, follow, MOST_NAME } from '../../core/names';
import { isRich } from '../../editor/rich/rich';
import type { Embed } from '../../format/embed';
import { StoreError, type Ref, type Storage } from '../../storage/types';
import { putOn, tabFor } from './add';
import { refresh } from './block';

/** More letters than this is not a drawing somebody made. */
export const MOST_LETTERS = 60_000_000;
/** The words of one of a page's files. Never from a store of old answers. */
export async function readText(storage: Storage, page: Ref, name: string): Promise<string> {
  if (!(await storage.files(page)).some((f) => f.name === name)) throw new StoreError('notFound', `“${name}” is missing.`);
  const url = storage.fileUrl(page, name), r = await fetch(url.startsWith('blob:') ? url : `${url}?v=${Date.now()}`, { cache: 'no-store' });
  if (!r.ok) throw new StoreError(r.status === 404 ? 'notFound' : 'io', `“${name}” could not be read.`);
  if (Number(r.headers.get('content-length') ?? 0) > MOST_LETTERS) throw new Error('This drawing is too big to open.');
  return r.text();
}
export async function readBytes(storage: Storage, page: Ref, name: string): Promise<Uint8Array> {
  const url = storage.fileUrl(page, name), r = await fetch(url);
  if (!r.ok) throw new StoreError('notFound', `“${name}” is missing.`);
  return new Uint8Array(await r.arrayBuffer());
}

/** Told about every page that gets another name or place. */
export const movers: ((from: Ref, to: Ref) => void)[] = [];
const listening = new WeakSet<App>();
/** A page can get its name while a studio is still loading: someone types a title, presses Enter and starts to draw. */
export function followPages(app: App) {
  if (listening.has(app)) return;
  listening.add(app);
  app.onMoved.push((from, to) => movers.forEach((f) => f(from, to)));
}

/** Where a drawing comes from: a block that is on a page, or nothing yet. */
export interface DrawingSource<T> { page: Ref; file?: string; src?: string; name?: string; readOnly?: boolean; /** What a new drawing starts with. */ start?: T }
/** What is different between one kind of drawing and another. */
export interface DrawingKind<T> {
  /** The block on the page. */
  type: string;
  /** The endings of its two files. */
  file: string;
  picture: string;
  called: string;
  empty: T;
  isEmpty(d: T): boolean;
  read(text: string): { drawing: T; odd: number; newer: boolean };
  write(d: T): string;
  /** There is nothing to see in it. The same as empty, unless it can also have things that do not show. */
  unseen?(d: T): boolean;
  /** Making the picture costs little, so it is saved every time together with the drawing. */
  eager?: boolean;
}

export abstract class PageDrawing<T> {
  page: Ref;
  readonly name;
  readonly state = signal<'saved' | 'saving' | 'failed' | 'new'>('new');
  readonly why = signal('');
  /** As it is on the disk. */
  scene: T;
  odd = 0;
  readOnly = false;
  /** Made in this session: nothing of it stays when it is left empty. */
  readonly fresh: boolean;
  protected file: string | null;
  /** Its picture on the page. */
  src: string | null;
  /** The words as they are on the disk. */
  private disk = '';
  private now: T;
  private pictured: T | null = null;
  private soon: ReturnType<typeof setTimeout> | undefined;
  private later: ReturnType<typeof setTimeout> | undefined;
  private work: Promise<boolean> = Promise.resolve(true);
  private shut = false;
  /** Gives the picture of the drawing as it is now. */
  picture: () => Promise<Blob | null> = async () => null;
  quiet: () => boolean = () => true;
  private hear = (from: Ref, to: Ref) => { this.page = follow(this.page, from, to); };

  constructor(protected app: App, private from: DrawingSource<T>, private kind: DrawingKind<T>) {
    this.page = from.page;
    this.file = from.file ?? null;
    this.src = from.src ?? null;
    this.fresh = !this.file;
    this.name = signal(from.name || kind.called);
    this.readOnly = !!from.readOnly;
    this.scene = this.now = kind.empty;
    followPages(app);
    movers.push(this.hear);
  }

  // How the page shows this drawing. The normal way is a block of its own.
  /** Does this block show the drawing in `file`? */
  protected shows(e: Embed, file: string): boolean { return e.type === this.kind.type && e.data.file === file; }
  /** The drawing has other files now. */
  protected facts(): Partial<Embed> { return { src: this.src!, data: { file: this.file! } }; }
  /** Put a new drawing on the page. */
  protected async putDown(picture: Uint8Array): Promise<void> { await putOn(this.page, [{ type: this.kind.type, src: this.src!, alt: this.name.value, data: { file: this.file!, ...this.width(picture) } }]); }
  protected width(_picture: Uint8Array): Record<string, unknown> { return {}; }
  /** What stays of the block when the drawing goes: null when nothing does. */
  protected without(_e: Embed): Partial<Embed> | null { return null; }
  /** A picture for a drawing with nothing to see in it, or for one that could not be made. */
  protected abstract blank(empty: boolean): Uint8Array;

  /** Change the blocks that show this drawing on an open page. One undo step in the page. True when there was one. */
  protected async blocks(shows: (e: Embed) => boolean, change: (e: Embed) => Partial<Embed> | null): Promise<boolean> {
    const tab = tabFor(this.page), ed = editorOf(tab);
    if (!isRich(ed) || ed.editor.isDestroyed) return false;
    const { state, view } = ed.editor, tr = state.tr, at: [number, Embed, number][] = [];
    state.doc.descendants((n, pos) => { if (n.type.name === 'embed' && shows(n.attrs as Embed)) at.push([pos, n.attrs as Embed, n.nodeSize]); });
    if (!at.length) return false;
    for (const [pos, e, size] of at.reverse()) {
      const c = change(e);
      if (c) tr.setNodeMarkup(pos, undefined, { ...e, ...c, data: Object.fromEntries(Object.entries({ ...e.data, ...c.data }).filter(([, v]) => v !== undefined)) }); else tr.delete(pos, pos + size);
    }
    view.dispatch(tr);
    await tab?.session.flush();
    return true;
  }

  async open(): Promise<T> {
    if (!this.file) return (this.scene = this.now = this.from.start ?? this.kind.empty);
    this.disk = await readText(this.app.storage, this.page, this.file);
    const r = this.kind.read(this.disk);
    this.odd = r.odd;
    if (r.newer) { this.readOnly = true; this.why.value = 'It was made with a newer version of this app, so it is only shown here.'; }
    this.state.value = 'saved';
    // When its picture is missing or could not be made, closing makes a new one, also without a change.
    const seen = this.src && (await this.app.storage.files(this.page)).find((f) => f.name === this.src);
    this.pictured = seen && seen.size > this.blank(false).length ? r.drawing : null;
    return (this.scene = this.now = r.drawing);
  }
  /** Its file on the page, once there is one. */
  get saved(): string | null { return this.file; }
  /** As it is on the screen, saved or not. */
  get latest(): T { return this.now; }
  /** Is there anything that is not on the disk? */
  get dirty() { return !this.readOnly && this.now !== this.scene; }

  /** The drawing changed: save it in a moment. */
  change(s: T) {
    if (this.readOnly) return;
    this.now = s;
    clearTimeout(this.soon);
    this.soon = setTimeout(() => void this.save(), 900);
  }
  rename(name: string) {
    const n = name.replace(/\s+/g, ' ').trim().slice(0, 120), file = this.file;
    if (!n || n === this.name.value) return;
    this.name.value = n;
    if (file) void this.blocks((e) => this.shows(e, file), () => ({ alt: n }));
  }

  /** Write what is new. One at a time, and never while nothing changed. False when it could not be done. */
  save(picture = false): Promise<boolean> {
    clearTimeout(this.soon);
    return (this.work = this.work.catch(() => false).then(() => this.write(picture || !!this.kind.eager)));
  }
  private async write(picture: boolean): Promise<boolean> {
    if (this.readOnly) return true;
    const s = this.now, first = !this.file;
    if (first && this.kind.isEmpty(s)) return true;
    if (s !== this.scene || first) {
      this.state.value = 'saving';
      try {
        await this.words(s);
        this.scene = s;
        this.state.value = 'saved';
        this.why.value = '';
      } catch (e) {
        if (e instanceof StoreError && e.code === 'notFound' && !this.app.page(this.page) && (await this.elsewhere())) return this.write(true);
        this.state.value = 'failed';
        this.why.value = this.app.words(e);
        if (!this.shut) this.soon = setTimeout(() => void this.save(), 5000);
        return false;
      }
    }
    if (first || (picture && this.pictured !== s)) return this.image(s, first);
    clearTimeout(this.later);
    if (this.pictured !== s && !this.shut) this.later = setTimeout(() => { if (this.quiet()) void this.save(true); }, 5000);
    return true;
  }
  private async words(s: T) {
    const text = this.kind.write(s), store = this.app.storage;
    if (!this.file) {
      const base = await this.freeName(this.name.value);
      this.file = (await store.writeFile(this.page, base + this.kind.file, text, false)).name;
      this.disk = text;
      return;
    }
    // Another window or program changed the file meanwhile: neither version is lost.
    const there = await readText(store, this.page, this.file).catch((e) => { if (e instanceof StoreError && e.code === 'notFound') return null; throw e; });
    if (there !== null && there !== this.disk && there !== text) {
      const base = await this.freeName(`${this.name.value} – my changes`), was = this.file;
      this.file = (await store.writeFile(this.page, base + this.kind.file, text, false)).name;
      this.src = this.pictureName();
      this.disk = text;
      this.pictured = null;
      const blob = await this.picture();
      if (blob) this.src = (await store.writeFile(this.page, this.src, new Uint8Array(await blob.arrayBuffer()), true)).name;
      await this.blocks((e) => this.shows(e, was), () => this.facts());
      this.app.tell('This drawing was changed in another place too. Yours is saved as a drawing of its own, and the other one is still with the page.');
      return;
    }
    if (there !== text) await store.writeFile(this.page, this.file, text, true);
    this.disk = text;
  }
  private async image(s: T, first: boolean): Promise<boolean> {
    try {
      // A drawing that was emptied must not go on showing what it was.
      const blob = await this.picture(), empty = !blob && (this.kind.unseen ?? this.kind.isEmpty)(s);
      if (!blob && !empty && !first) return true;
      const name = this.src ?? this.pictureName(), bytes = blob ? new Uint8Array(await blob.arrayBuffer()) : this.blank(empty);
      this.src = (await this.app.storage.writeFile(this.page, name, bytes, true)).name;
      this.pictured = blob || empty ? s : null;
      refresh(this.src);
      if (first) await this.putDown(bytes);
      return true;
    } catch (e) {
      this.why.value = this.app.words(e);
      if (first) { this.state.value = 'failed'; return false; }
      return true; // the drawing itself is safe; its picture is made again next time
    }
  }

  /** Its picture has the drawing's name, so the two are always found together. */
  private pictureName() { return this.file!.slice(0, -this.kind.file.length) + this.kind.picture; }
  /** A name both files can have. Never longer than names may be: a longer one is cut, and could become another drawing's. */
  private async freeName(want: string): Promise<string> {
    const k = this.kind, base = [...(cleanName(want) || k.called)], there = new Set((await this.app.storage.files(this.page)).map((f) => f.name.toLowerCase()));
    for (let i = 1; ; i++) {
      const tail = i === 1 ? '' : ` ${i}`, n = base.slice(0, MOST_NAME - tail.length).join('').trimEnd() + tail;
      if (!there.has((n + k.file).toLowerCase()) && !there.has((n + k.picture).toLowerCase())) return n;
    }
  }
  /** The page is gone. The drawing gets a page of its own. */
  private async elsewhere(): Promise<boolean> {
    const section = this.app.section.value;
    if (!section) return false;
    const p = await this.app.change(() => this.app.storage.createPage(section, this.name.value, 'rich', ''));
    if (!p) return false;
    this.page = p.ref;
    this.file = this.src = null;
    this.app.tell('The page of this drawing is gone, so it is on a new page now.', { action: { label: 'Open the page', run: () => void this.app.openPage(p.ref, { newTab: true }) } });
    return true;
  }

  /** Save the last changes and let go. False when they could not be saved: then nothing is closed. */
  async close(last: T): Promise<boolean> {
    clearTimeout(this.later);
    if (!this.readOnly) this.now = last;
    if (this.takesBack(last) && this.file) { this.end(); await this.takeBack(); return true; }
    const ok = await this.save(true);
    if (ok) this.end();
    return ok;
  }
  /** Nothing of it should stay. */
  protected takesBack(last: T) { return this.fresh && this.kind.isEmpty(last); }
  /** The window over it is gone without asking. Save what there is, as far as it goes. */
  letGo() { if (!this.shut) void this.close(this.now); }
  /** Leave it, saved or not. */
  end() { this.shut = true; clearTimeout(this.soon); clearTimeout(this.later); const i = movers.indexOf(this.hear); if (i >= 0) movers.splice(i, 1); }
  /** A drawing that was left empty. */
  private async takeBack() {
    const file = this.file!;
    await this.work;
    await this.blocks((e) => this.shows(e, file), (e) => this.without(e));
    for (const n of [this.src, this.file]) if (n) await this.app.storage.trashFile(this.page, n).catch(() => {});
  }
}
