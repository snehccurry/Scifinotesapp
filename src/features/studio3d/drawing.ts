// A drawing and its two files on a page: `<Name>.scene.json`, which is the drawing, and `<Name>.scene.png`, which every
// other program can show. The drawing is always written first. Changes are saved while the studio is open.
import { signal } from '@preact/signals';
import { editorOf } from '../../app/PageView';
import type { App } from '../../core/app';
import { cleanName, follow } from '../../core/names';
import { isRich } from '../../editor/rich/rich';
import type { Embed } from '../../format/embed';
import { StoreError, type Ref, type Storage } from '../../storage/types';
import { refresh } from '../media/block';
import { putOn, tabFor } from '../media/add';
import { LIMITS, readScene, writeScene } from './file';
import { EMPTY, type Scene } from './model';
import { followPages, movers } from './open';

export const DRAWING = '.scene.json', PICTURE = '.scene.png';
/** The words of one of a page's files. Never from a store of old answers. */
export async function readText(storage: Storage, page: Ref, name: string): Promise<string> {
  if (!(await storage.files(page)).some((f) => f.name === name)) throw new StoreError('notFound', `“${name}” is missing.`);
  const url = storage.fileUrl(page, name), r = await fetch(url.startsWith('blob:') ? url : `${url}?v=${Date.now()}`, { cache: 'no-store' });
  if (!r.ok) throw new StoreError(r.status === 404 ? 'notFound' : 'io', `“${name}” could not be read.`);
  if (Number(r.headers.get('content-length') ?? 0) > LIMITS.letters) throw new Error('This drawing is too big to open.');
  return r.text();
}
export async function readBytes(storage: Storage, page: Ref, name: string): Promise<Uint8Array> {
  const url = storage.fileUrl(page, name), r = await fetch(url);
  if (!r.ok) throw new StoreError('notFound', `“${name}” is missing.`);
  return new Uint8Array(await r.arrayBuffer());
}

/** Where a drawing comes from: a block that is on a page, or nothing yet. */
export interface Source { page: Ref; file?: string; src?: string; name?: string; readOnly?: boolean; /** What a new drawing starts with. */ start?: Scene; /** Model files to begin with. */ models?: File[] }

/** Change the blocks that show this drawing on an open page, or take them away. One undo step in the page. */
async function blocks(page: Ref, file: string, change: Partial<Embed> | null) {
  const tab = tabFor(page), ed = editorOf(tab);
  if (!isRich(ed) || ed.editor.isDestroyed) return;
  const { state, view } = ed.editor, tr = state.tr, at: [number, Embed, number][] = [];
  state.doc.descendants((n, pos) => { if (n.type.name === 'embed' && n.attrs.type === 'scene' && (n.attrs as Embed).data.file === file) at.push([pos, n.attrs as Embed, n.nodeSize]); });
  if (!at.length) return;
  for (const [pos, e, size] of at.reverse()) if (change) tr.setNodeMarkup(pos, undefined, { ...e, ...change, data: { ...e.data, ...change.data } }); else tr.delete(pos, pos + size);
  view.dispatch(tr);
  await tab?.session.flush();
}

export class Drawing {
  page: Ref;
  readonly name = signal('3D drawing');
  readonly state = signal<'saved' | 'saving' | 'failed' | 'new'>('new');
  readonly why = signal('');
  scene: Scene = EMPTY;
  odd = 0;
  readOnly = false;
  /** Made in this session: nothing of it stays when it is left empty. */
  readonly fresh: boolean;
  private file: string | null;
  /** Its picture on the page. */
  src: string | null;
  /** The words as they are on the disk. */
  private disk = '';
  private now: Scene = EMPTY;
  private pictured: Scene | null = null;
  private soon: ReturnType<typeof setTimeout> | undefined;
  private later: ReturnType<typeof setTimeout> | undefined;
  private work: Promise<boolean> = Promise.resolve(true);
  private shut = false;
  /** Gives the picture of what is on the screen. */
  picture: () => Promise<Blob | null> = async () => null;
  quiet: () => boolean = () => true;
  private hear = (from: Ref, to: Ref) => { this.page = follow(this.page, from, to); };

  constructor(private app: App, private from: Source) {
    this.page = from.page;
    this.file = from.file ?? null;
    this.src = from.src ?? null;
    this.fresh = !this.file;
    if (from.name) this.name.value = from.name;
    this.readOnly = !!from.readOnly;
    followPages(app);
    movers.push(this.hear);
  }

  async open(): Promise<Scene> {
    if (!this.file) return (this.scene = this.now = this.from.start ?? EMPTY);
    this.disk = await readText(this.app.storage, this.page, this.file);
    const r = readScene(this.disk);
    this.odd = r.odd;
    if (r.newer) { this.readOnly = true; this.why.value = 'It was made with a newer version of this app, so it is only shown here.'; }
    this.state.value = 'saved';
    // When its picture is missing, closing makes a new one, also without a change.
    this.pictured = this.src && (await this.app.storage.files(this.page)).some((f) => f.name === this.src) ? r.scene : null;
    return (this.scene = this.now = r.scene);
  }
  /** Is there anything that is not on the disk? */
  get dirty() { return !this.readOnly && this.now !== this.scene; }

  /** The drawing changed: save it in a moment. */
  change(s: Scene) {
    if (this.readOnly) return;
    this.now = s;
    clearTimeout(this.soon);
    this.soon = setTimeout(() => void this.save(), 900);
  }
  rename(name: string) {
    const n = name.replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!n || n === this.name.value) return;
    this.name.value = n;
    if (this.file) void blocks(this.page, this.file, { alt: n });
  }

  /** Write what is new. One at a time, and never while nothing changed. False when it could not be done. */
  save(picture = false): Promise<boolean> {
    clearTimeout(this.soon);
    return (this.work = this.work.catch(() => false).then(() => this.write(picture)));
  }
  private async write(picture: boolean): Promise<boolean> {
    if (this.readOnly) return true;
    const s = this.now, first = !this.file;
    if (first && !s.things.length) return true;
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
  private async words(s: Scene) {
    const text = writeScene(s), store = this.app.storage;
    if (!this.file) {
      const base = await this.freeName(this.name.value);
      this.file = (await store.writeFile(this.page, base + DRAWING, text, false)).name;
      this.disk = text;
      return;
    }
    // Another window or program changed the file meanwhile: neither version is lost.
    const there = await readText(store, this.page, this.file).catch((e) => { if (e instanceof StoreError && e.code === 'notFound') return null; throw e; });
    if (there !== null && there !== this.disk && there !== text) {
      const base = await this.freeName(`${this.name.value} – my changes`), was = this.file;
      this.file = (await store.writeFile(this.page, base + DRAWING, text, false)).name;
      this.src = base + PICTURE;
      this.disk = text;
      this.pictured = null;
      const blob = await this.picture();
      if (blob) this.src = (await store.writeFile(this.page, this.src, new Uint8Array(await blob.arrayBuffer()), true)).name;
      await blocks(this.page, was, { src: this.src, data: { file: this.file } });
      this.app.tell('This drawing was changed in another place too. Yours is saved as a drawing of its own, and the other one is still with the page.');
      return;
    }
    if (there !== text) await store.writeFile(this.page, this.file, text, true);
    this.disk = text;
  }
  private async image(s: Scene, first: boolean): Promise<boolean> {
    try {
      const blob = await this.picture();
      if (!blob && !first) return true;
      const name = this.src ?? this.file!.replace(/\.json$/i, '.png'), bytes = blob ? new Uint8Array(await blob.arrayBuffer()) : BLANK;
      this.src = (await this.app.storage.writeFile(this.page, name, bytes, true)).name;
      this.pictured = s;
      refresh(this.src);
      if (first) await this.putDown(bytes);
      return true;
    } catch (e) {
      this.why.value = this.app.words(e);
      if (first) { this.state.value = 'failed'; return false; }
      return true; // the drawing itself is safe; its picture is made again next time
    }
  }
  private async putDown(png: Uint8Array) {
    // A tall drawing as wide as the page would fill the whole window. The size is in the first bytes of a PNG.
    const v = new DataView(png.buffer, png.byteOffset, png.byteLength), tall = v.getUint32(16) < v.getUint32(20) * 1.2;
    await putOn(this.page, [{ type: 'scene', src: this.src!, alt: this.name.value, data: { file: this.file!, width: tall ? 50 : 70 } }]);
  }

  private async freeName(want: string): Promise<string> {
    const base = cleanName(want).slice(0, 100) || '3D drawing', there = new Set((await this.app.storage.files(this.page)).map((f) => f.name.toLowerCase()));
    for (let i = 1; ; i++) { const n = i === 1 ? base : `${base} ${i}`; if (!there.has((n + DRAWING).toLowerCase()) && !there.has((n + PICTURE).toLowerCase())) return n; }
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
  async close(last: Scene): Promise<boolean> {
    clearTimeout(this.later);
    if (!this.readOnly) this.now = last;
    if (this.fresh && this.file && !last.things.length) { this.end(); await this.takeBack(); return true; }
    const ok = await this.save(true);
    if (ok) this.end();
    return ok;
  }
  /** The window over it is gone without asking. Save what there is, as far as it goes. */
  letGo() { if (!this.shut) void this.close(this.now); }
  /** Leave it, saved or not. */
  end() { this.shut = true; clearTimeout(this.soon); clearTimeout(this.later); const i = movers.indexOf(this.hear); if (i >= 0) movers.splice(i, 1); }
  /** A new drawing that was left empty again. */
  private async takeBack() {
    await blocks(this.page, this.file!, null);
    await this.work;
    for (const n of [this.src, this.file]) if (n) await this.app.storage.trashFile(this.page, n).catch(() => {});
  }
}
/** One clear dot, for a picture that could not be made. */
const BLANK = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
