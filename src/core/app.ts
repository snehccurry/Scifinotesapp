import { batch, computed, signal } from '@preact/signals';
import type { NotebookNode, PageKind, PageMeta, Ref, SectionNode, Storage } from '../storage/types';
import { depthOf, follow, isInside, lastOf, parentOf } from './names';
import type { AppInfo, Host, TreeChange } from './host';
import { PageSession } from './session';
import { clampOpacity, clampText, DEFAULTS, switchLook, type Settings } from './settings';

export interface Tab { key: number; session: PageSession }
export interface Toast { id: number; text: string; tone?: 'bad'; action?: { label: string; run(): void } }
/** The panel over the page. A feature may add its own name and draw it in a slot (app/slots.ts). */
export type Panel = 'palette' | 'shortcuts' | 'settings' | (string & {});
export interface Question { title: string; text: string; yes: string; danger?: boolean; answer(ok: boolean): void }

/** Everything the interface shows, and everything it can do. One per window. */
export class App {
  readonly storage: Storage;
  readonly host: Host;

  readonly tree = signal<NotebookNode[]>([]);
  readonly settings = signal<Settings>(DEFAULTS);
  readonly info = signal<AppInfo>({ version: '', notesFolder: '', firstRun: false });
  readonly section = signal<Ref | null>(null);
  readonly peeks = signal<Record<Ref, string>>({});
  readonly tabs = signal<Tab[]>([]);
  readonly activeKey = signal<number | null>(null);
  readonly panel = signal<Panel | null>(null);
  /** The item whose name is being typed right now. */
  readonly renaming = signal<Ref | null>(null);
  readonly toasts = signal<Toast[]>([]);
  readonly question = signal<Question | null>(null);
  /** On a narrow window the notebooks slide over the page instead of sitting beside it. */
  readonly drawer = signal(false);
  readonly narrow = signal(false);

  readonly active = computed(() => this.tabs.value.find((t) => t.key === this.activeKey.value) ?? null);
  readonly sectionNode = computed<SectionNode | null>(() => this.tree.value.flatMap((n) => n.sections).find((s) => s.ref === this.section.value) ?? null);

  private keys = 0;
  private remembering: ReturnType<typeof setTimeout> | undefined;

  constructor(storage: Storage, host: Host) {
    this.storage = storage;
    this.host = host;
  }

  // -------------------------------------------------------------- starting ---

  async start() {
    const [settings, info] = await Promise.all([this.host.loadSettings(), this.host.info(), this.reload()]);
    this.settings.value = settings;
    this.info.value = info;
    this.host.onSettings((s) => (this.settings.value = s));
    this.host.onTree((c) => void this.hear(c));
    this.host.onClose(() => this.finish());
    if (this.host.page) {
      await this.openPage(this.host.page, { newTab: true });
      return;
    }
    // A page is open in one place at a time, and its own window comes first.
    const apart = new Set(settings.windows.map((w) => w.page));
    for (const r of settings.tabs) if (this.page(r) && !apart.has(r)) await this.openPage(r, { newTab: true, quiet: true });
    const front = this.tabs.value.find((t) => t.session.ref === settings.active) ?? this.tabs.value[0];
    if (front) this.activate(front.key);
    else {
      const all = this.tree.value.flatMap((n) => n.sections);
      const at = all.find((s) => s.ref === settings.section) ?? all.find((s) => s.pages.length) ?? all[0];
      this.showSection(at?.ref ?? null);
      const first = at?.pages.find((p) => !apart.has(p.ref));
      if (first) await this.openPage(first.ref, { quiet: true });
    }
  }

  /** Save everything before the window goes away. */
  async finish() {
    await Promise.all(this.tabs.value.map((t) => t.session.flush()));
    if (!this.host.page) {
      clearTimeout(this.remembering);
      await this.host.saveSettings(this.place());
    }
  }

  private place(): Partial<Settings> {
    return { section: this.section.value, tabs: this.tabs.value.map((t) => t.session.ref), active: this.active.value?.session.ref ?? null };
  }
  private remember() {
    if (this.host.page) return;
    clearTimeout(this.remembering);
    this.remembering = setTimeout(() => void this.host.saveSettings(this.place()), 400);
  }

  async reload() {
    const tree = await this.storage.tree();
    batch(() => {
      this.tree.value = tree;
      for (const t of this.tabs.value) {
        const p = this.page(t.session.ref);
        if (p) t.session.title.value = p.title;
      }
    });
  }

  /** The window has the focus again: other apps may have changed files meanwhile. */
  async wake() {
    await this.reload();
    if (this.section.value) this.loadPeeks(this.section.value);
  }

  private async hear(c: TreeChange) {
    if (c.kind === 'moved') this.followAll(c.from, c.to);
    if (c.kind === 'trashed') {
      for (const t of this.tabs.value.filter((x) => isInside(x.session.ref, c.ref))) this.dropTab(t.key);
      if (this.host.page && !this.tabs.value.length) return this.host.close();
    }
    await this.reload();
    this.settle();
  }

  // --------------------------------------------------------------- looking ---

  page(r: Ref): PageMeta | undefined {
    for (const n of this.tree.value) for (const s of n.sections) for (const p of s.pages) if (p.ref === r) return p;
  }
  titleOf(r: Ref): string {
    if (depthOf(r) === 3) return this.page(r)?.title ?? lastOf(r);
    for (const n of this.tree.value) {
      if (n.ref === r) return n.title;
      for (const s of n.sections) if (s.ref === r) return s.title;
    }
    return lastOf(r);
  }

  showSection(r: Ref | null) {
    if (this.section.value === r) return;
    this.section.value = r;
    if (r) this.loadPeeks(r);
    this.remember();
  }
  private loadPeeks(section: Ref) {
    this.storage.peek(section).then((p) => { if (this.section.value === section) this.peeks.value = p; }, () => {});
  }

  /** After pages went away, never leave a section selected that no longer exists. */
  private settle() {
    if (this.section.value && !this.sectionNode.value) {
      this.section.value = null;
      this.showSection(this.tree.value.flatMap((n) => n.sections)[0]?.ref ?? null);
    }
  }

  // ------------------------------------------------------------------ tabs ---

  async openPage(r: Ref, o: { newTab?: boolean; quiet?: boolean } = {}): Promise<Tab | null> {
    const there = this.tabs.value.find((t) => t.session.ref === r);
    if (there) {
      this.activate(there.key);
      return there;
    }
    if (!this.host.page && !o.quiet && (await this.host.focusPageWindow(r))) return null; // a page is open in one place at a time
    let session: PageSession;
    try {
      session = new PageSession(this.storage, await this.storage.readPage(r));
    } catch (e) {
      if (!o.quiet) this.tell(this.words(e), { tone: 'bad' });
      return null;
    }
    const tab: Tab = { key: ++this.keys, session };
    const old = this.active.value;
    batch(() => {
      if (old && !o.newTab) {
        this.tabs.value = this.tabs.value.map((t) => (t === old ? tab : t));
        this.leave(old);
      } else this.tabs.value = [...this.tabs.value, tab];
      this.activate(tab.key);
    });
    return tab;
  }

  activate(key: number) {
    const t = this.tabs.value.find((x) => x.key === key);
    if (!t) return;
    this.activeKey.value = key;
    this.showSection(parentOf(t.session.ref));
    this.host.setTitle(this.host.page ? t.session.title.value : `${t.session.title.value} – Sci-fi Notes`);
    this.drawer.value = false;
    this.remember();
  }

  private leave(t: Tab) {
    void t.session.flush().then(() => t.session.dispose());
  }
  private dropTab(key: number) {
    const i = this.tabs.value.findIndex((t) => t.key === key);
    if (i < 0) return;
    const rest = this.tabs.value.filter((t) => t.key !== key);
    batch(() => {
      this.tabs.value = rest;
      if (this.activeKey.value === key) {
        this.activeKey.value = null;
        const next = rest[Math.min(i, rest.length - 1)];
        if (next) this.activate(next.key);
        else this.host.setTitle('Sci-fi Notes');
      }
    });
    this.remember();
  }
  closeTab(key = this.activeKey.value) {
    if (this.host.page) return this.host.close();
    const t = this.tabs.value.find((x) => x.key === key);
    if (!t) return;
    this.leave(t);
    this.dropTab(t.key);
  }
  moveTab(key: number, to: number) {
    const list = [...this.tabs.value], i = list.findIndex((t) => t.key === key);
    if (i < 0) return;
    list.splice(Math.max(0, Math.min(to, list.length - 1)), 0, ...list.splice(i, 1));
    this.tabs.value = list;
    this.remember();
  }
  cycle(by: 1 | -1) {
    const list = this.tabs.value, i = list.findIndex((t) => t.key === this.activeKey.value);
    if (list.length > 1) this.activate(list[(i + by + list.length) % list.length].key);
  }

  async openWindow(r: Ref) {
    const t = this.tabs.value.find((x) => x.session.ref === r);
    if (t) {
      await t.session.flush();
      if (t.session.dirty) return; // it could not be saved: keep it here, where the words are
      this.dropTab(t.key);
    }
    await this.host.openPageWindow(r).catch((e) => this.tell(this.words(e), { tone: 'bad' }));
  }

  // ------------------------------------------------------ making and moving ---

  /** Do something to the notebooks, tell the other windows, and show a plain message if it fails. */
  private async change<T>(work: () => Promise<T>, tellOthers: (r: T) => TreeChange = () => ({ kind: 'changed' })): Promise<T | null> {
    try {
      const r = await work();
      const c = tellOthers(r);
      if (c.kind === 'moved') this.followAll(c.from, c.to);
      await this.reload();
      this.host.announce(c);
      return r;
    } catch (e) {
      this.tell(this.words(e), { tone: 'bad' });
      await this.reload();
      return null;
    }
  }

  async newNotebook() {
    const nb = await this.change(async () => {
      const n = await this.storage.createNotebook('New notebook');
      return { n, s: await this.storage.createSection(n, 'Notes') };
    });
    if (!nb) return;
    this.showSection(nb.s);
    this.showSidebar();
    this.renaming.value = nb.n;
  }
  async newSection(notebook?: Ref) {
    const nb = notebook ?? (this.section.value ? parentOf(this.section.value) : this.tree.value[0]?.ref);
    if (!nb) return this.newNotebook();
    const s = await this.change(() => this.storage.createSection(nb, 'New section'));
    if (!s) return;
    this.showSection(s);
    this.showSidebar();
    this.renaming.value = s;
  }
  async newPage(kind: PageKind = this.settings.value.newPage, text = '') {
    // Making the file takes a moment. Keys typed until then must not end up in the page that was open.
    (globalThis.document?.activeElement as HTMLElement | null)?.blur?.();
    let sec = this.section.value;
    if (!sec) {
      sec = await this.change(async () => {
        const nb = this.tree.value[0]?.ref ?? (await this.storage.createNotebook('My notebook'));
        return this.storage.createSection(nb, 'Notes');
      });
      if (!sec) return null;
    }
    const p = await this.change(() => this.storage.createPage(sec!, 'Untitled page', kind, text));
    if (!p) return null;
    const tab = await this.openPage(p.ref, { newTab: true });
    if (tab) this.wantTitle.value = tab.key;
    return tab;
  }
  /** The tab whose title should be selected, ready to type a name. */
  readonly wantTitle = signal<number | null>(null);

  private showSidebar() {
    if (this.narrow.value) this.drawer.value = true;
    else if (!this.settings.value.sidebar) void this.set({ sidebar: true });
  }

  async rename(r: Ref, title: string): Promise<boolean> {
    if (!title.trim() || title.trim() === this.titleOf(r)) return true;
    await this.flushInside(r);
    const m = await this.change(() => this.storage.rename(r, title), (x) => ({ kind: 'moved', from: x.from, to: x.to }));
    return m !== null;
  }
  async move(r: Ref, parent: Ref, index?: number) {
    await this.flushInside(r);
    return this.change(() => this.storage.move(r, parent, index), (x) => ({ kind: 'moved', from: x.from, to: x.to }));
  }
  async duplicate(r: Ref) {
    await this.flushInside(r);
    const p = await this.change(() => this.storage.copyPage(r, parentOf(r)));
    if (p) await this.openPage(p.ref, { newTab: true });
  }

  /** Move to the trash, with a way back. Whole notebooks and sections ask first. */
  async remove(r: Ref) {
    const kind = (['notebook', 'section', 'page'] as const)[depthOf(r) - 1];
    if (kind !== 'page') {
      const pages = this.tree.value.flatMap((n) => n.sections).filter((s) => isInside(s.ref, r)).reduce((n, s) => n + s.pages.length, 0);
      const what = pages === 0 ? 'It has no pages.' : pages === 1 ? 'Its page goes with it.' : `Its ${pages} pages go with it.`;
      if (!(await this.ask({ title: `Move “${this.titleOf(r)}” to the trash?`, text: `${what} You can put it back from the trash.`, yes: 'Move to trash', danger: true }))) return;
    }
    await this.flushInside(r);
    const title = this.titleOf(r);
    const item = await this.change(() => this.storage.trash(r), () => ({ kind: 'trashed', ref: r }));
    if (!item) return;
    for (const t of this.tabs.value.filter((x) => isInside(x.session.ref, r))) {
      t.session.dispose();
      this.dropTab(t.key);
    }
    this.settle();
    this.tell(`“${title}” is in the trash.`, { action: { label: 'Undo', run: () => void this.restore(item.id) } });
  }
  async restore(id: string) {
    const r = await this.change(() => this.storage.trashRestore(id));
    if (!r) return;
    if (depthOf(r) === 3) await this.openPage(r, { newTab: true });
    else this.showSection(depthOf(r) === 2 ? r : (this.tree.value.find((n) => n.ref === r)?.sections[0]?.ref ?? null));
  }

  /** Bring .txt and .md files in as pages. The originals are not touched. */
  async importText(files: File[]) {
    const sec = this.section.value;
    if (!sec || !files.length) return;
    let last: PageMeta | null = null, n = 0;
    for (const f of files) {
      const md = /\.(md|markdown)$/i.test(f.name);
      if (!md && !/\.txt$/i.test(f.name)) continue;
      const bytes = new Uint8Array(await f.arrayBuffer());
      let text: string;
      try {
        text = new TextDecoder(bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : 'utf-8', { fatal: true }).decode(bytes);
      } catch {
        text = new TextDecoder('windows-1252').decode(bytes);
      }
      last = await this.change(() => this.storage.createPage(sec, f.name.replace(/\.[^.]+$/, ''), md ? 'rich' : 'plain', text));
      if (last) n++;
    }
    if (last) await this.openPage(last.ref, { newTab: true });
    this.tell(n === 0 ? 'Only .txt and .md files can be brought in as pages.' : n === 1 ? 'Added 1 page.' : `Added ${n} pages.`, n ? {} : { tone: 'bad' });
  }

  private followAll(from: Ref, to: Ref) {
    if (from === to) return;
    batch(() => {
      for (const t of this.tabs.value) t.session.ref = follow(t.session.ref, from, to);
      if (this.section.value) this.section.value = follow(this.section.value, from, to);
      this.tabs.value = [...this.tabs.value];
    });
    this.remember();
  }
  private async flushInside(r: Ref) {
    await Promise.all(this.tabs.value.filter((t) => isInside(t.session.ref, r)).map((t) => t.session.flush()));
  }

  // -------------------------------------------------------------- settings ---

  /** Shows at once, then saves. */
  set(patch: Partial<Settings>) {
    this.settings.value = { ...this.settings.value, ...patch };
    this.waiting = { ...this.waiting, ...patch };
    clearTimeout(this.saving);
    this.saving = setTimeout(() => {
      const p = this.waiting;
      this.waiting = {};
      void this.host.saveSettings(p);
    }, 120);
  }
  private waiting: Partial<Settings> = {};
  private saving: ReturnType<typeof setTimeout> | undefined;

  setOpacity(v: number) {
    const s = this.settings.value, opacity = clampOpacity(v);
    this.set(s.look === 'dark' ? { opacity, opacityDark: opacity } : { opacity, opacityGlass: opacity });
    if (opacity < 100) this.lastClear = opacity;
  }
  private lastClear = 70;
  flipOpacity() {
    this.setOpacity(this.settings.value.opacity >= 100 ? this.lastClear : 100);
  }
  toggleLook() {
    this.set(switchLook(this.settings.value));
  }
  togglePin() {
    this.set({ pinned: !this.settings.value.pinned });
  }
  zoom(by: number) {
    this.set({ textSize: clampText(this.settings.value.textSize + by) });
  }
  toggleSidebar() {
    if (this.narrow.value) this.drawer.value = !this.drawer.value;
    else this.set({ sidebar: !this.settings.value.sidebar });
  }

  // -------------------------------------------------------------- messages ---

  tell(text: string, o: Omit<Toast, 'id' | 'text'> = {}) {
    const id = ++this.keys;
    this.toasts.value = [...this.toasts.value.slice(-2), { id, text, ...o }];
    setTimeout(() => this.hush(id), o.action || o.tone ? 9000 : 4000);
  }
  hush(id: number) {
    this.toasts.value = this.toasts.value.filter((t) => t.id !== id);
  }
  ask(q: Omit<Question, 'answer'>): Promise<boolean> {
    return new Promise((done) => {
      this.question.value = { ...q, answer: (ok) => { this.question.value = null; done(ok); } };
    });
  }
  words(e: unknown) {
    return e instanceof Error ? e.message : String(e);
  }
}
