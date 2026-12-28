import { batch, computed, signal } from '@preact/signals';
import type { NotebookNode, PageDoc, PageKind, PageMeta, Ref, SectionNode, Storage } from '../storage/types';
import { depthOf, follow, isInside, lastOf, parentOf } from './names';
import type { AppInfo, Host, Rescued, TreeChange } from './host';
import { isPageLink, linkTo, pageAt } from './links';
import { PageSession } from './session';
import { changed, clampOpacity, clampText, DEFAULTS, switchLook, type Settings } from './settings';

export interface Tab { key: number; session: PageSession }
/** Something that was asked for and may take a moment, such as a page from a slow disk. Only the newest wish decides what is in front. */
export interface Wish { /** The press of a key or a button it came with. */ at: number; /** The tab that was in front, whose place a page takes. */ front: number | null }
export interface Toast { id: number; text: string; tone?: 'bad'; /** The thing in the trash it is about. */ about?: string; action?: { label: string; run(): void } }
/** The panel over the page. A feature may add its own name and draw it in a slot (app/slots.ts). */
export type Panel = 'palette' | 'shortcuts' | 'settings' | (string & {});
export interface Question { title: string; text: string; yes: string; danger?: boolean; answer(ok: boolean): void }

/** Everything the interface shows, and everything it can do. One per window. */
export class App {
  readonly storage: Storage;
  readonly host: Host;

  readonly tree = signal<NotebookNode[]>([]);
  readonly settings = signal<Settings>(DEFAULTS);
  readonly info = signal<AppInfo>({ version: '', notesFolder: '', first: '', usualFolder: true });
  readonly section = signal<Ref | null>(null);
  readonly peeks = signal<Record<Ref, string>>({});
  readonly tabs = signal<Tab[]>([]);
  readonly activeKey = signal<number | null>(null);
  readonly panel = signal<Panel | null>(null);
  /** The item whose name is being typed right now. */
  readonly renaming = signal<Ref | null>(null);
  /** The row in the lists that gets the keyboard as soon as it is drawn. */
  readonly wantRow = signal<Ref | null>(null);
  /** The tab that came to the front, until its words have the keyboard. */
  readonly wantPage = signal<number | null>(null);
  /** Counts what the person presses: keys and mouse buttons. Kept by `keepKeyboard`, like the next one. */
  presses = 0;
  /** The last press that put the keyboard somewhere else. */
  movedAt = 0;
  readonly toasts = signal<Toast[]>([]);
  readonly question = signal<Question | null>(null);
  /** Words from another time that never reached their page. */
  readonly rescued = signal<Rescued[]>([]);
  /** Goes up when a page was saved or the notebooks changed: tags, links from other pages and counts may be old. */
  readonly changes = signal(0);
  /** The whole app is closing: ask nothing any more. */
  quitting = false;
  /** Asked before the window goes away, such as while a video is still being copied. Answer false to stay. */
  readonly beforeClose: (() => Promise<boolean>)[] = [];
  /** Called when the window is about to go, to note small things such as how far down a page is. */
  readonly leaving = new Set<() => void>();
  /** Told when a page, section or notebook has a new place, for work that goes on after its tab was closed. */
  readonly onMoved: ((from: Ref, to: Ref) => void)[] = [];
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
    this.host.onSettings((s) => (this.settings.value = changed(s, this.waiting))); // what was just changed here is on its way
    this.host.onTree((c) => void this.hear(c));
    this.host.onClose(() => this.finish());
    void this.host.rescue.list().then((l) => { this.rescued.value = l; }, () => {});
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

  /** Save everything before the window goes away. False when someone wants to stay with words that could not be saved. */
  async finish(): Promise<boolean> {
    this.letGo('body');
    for (const ask of this.beforeClose) if (!(await ask().catch(() => true))) return false;
    // A stuck disk must never trap someone in the window. Names come first: the words are saved under them.
    const all = async () => { await this.naming; await Promise.all(this.tabs.value.map((t) => t.session.settle())); };
    await Promise.race([all(), new Promise((r) => setTimeout(r, 4000))]);
    for (const t of this.tabs.value) if (t.session.dirty && !(await this.leaveUnsaved(t))) return false;
    this.leaving.forEach((f) => f());
    clearTimeout(this.remembering);
    clearTimeout(this.saving);
    const last = { ...this.waiting, ...(this.host.page ? {} : this.place()) }; // also what was changed a moment ago
    this.waiting = {};
    if (Object.keys(last).length) await Promise.race([this.host.saveSettings(last), new Promise((r) => setTimeout(r, 2000))]).catch(() => {});
    return true;
  }
  /** Words that cannot be saved are put aside first, and then someone may leave. */
  private async leaveUnsaved(t: Tab): Promise<boolean> {
    const safe = await t.session.aside();
    if (this.quitting) return true;
    this.activate(t.key);
    return this.ask({
      title: `Close “${t.session.title.value}” without saving?`,
      text: safe ? 'Its last words could not be saved to the page. A copy is kept, and the app will ask about it next time.' : 'Its last words could not be saved, and there is no room to keep a copy. Copy them to another app first.',
      yes: 'Close', danger: true,
    });
  }

  /** A page's session, which keeps words safe that cannot be saved. */
  private hold(doc: PageDoc): PageSession {
    const s = new PageSession(this.storage, doc), key = `${doc.ref} ${Date.now()}-${++this.keys}`;
    s.onStuck = async (text) => {
      if (text === null) await this.host.rescue.drop(key);
      return text === null || this.host.rescue.put({ key, page: s.ref, title: s.title.value, text, format: s.format });
    };
    s.onSaved = () => batch(() => {
      this.peeks.value = { ...this.peeks.value, [s.ref]: s.text.slice(0, 600) };
      this.changes.value++;
    });
    return s;
  }

  private place(): Partial<Settings> {
    return { section: this.section.value, tabs: this.tabs.value.map((t) => t.session.ref), active: this.active.value?.session.ref ?? null };
  }
  private remember() {
    if (this.host.page) return;
    clearTimeout(this.remembering);
    this.remembering = setTimeout(() => void this.host.saveSettings(this.place()), 400);
  }

  /** The notebooks can't be read at the moment: said once, and what was on the screen stays there. */
  private lost = false;
  async reload() {
    let tree: NotebookNode[];
    try {
      tree = await this.storage.tree();
    } catch (e) {
      if (!this.info.value.version) throw e; // still starting: the window says why
      if (!this.lost) this.tell(this.words(e), { tone: 'bad' });
      this.lost = true;
      return;
    }
    this.lost = false;
    batch(() => {
      this.tree.value = tree;
      this.changes.value++;
      for (const t of this.tabs.value) {
        const p = this.page(t.session.ref);
        if (p) t.session.title.value = p.title;
      }
    });
  }

  /** The window has the focus again: other apps may have changed files meanwhile. */
  async wake() {
    this.peeked.clear();
    await this.reload();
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
    this.remember();
  }
  private peeked = new Set<Ref>();
  /** The first words of the pages that can be seen, asked for once until something may have changed. */
  async peekAt(refs: Ref[]) {
    const ask = refs.filter((r) => !this.peeked.has(r));
    if (!ask.length) return;
    ask.forEach((r) => this.peeked.add(r));
    const got = await this.storage.peek(ask).catch(() => ({}));
    this.peeks.value = { ...this.peeks.value, ...got };
  }

  /** The page a link leads to, from the page it is on. */
  follow(from: Ref, href: string): PageMeta | null { return pageAt(this.tree.value, from, href); }
  /** The address of a page, as written on another. */
  address(from: Ref, to: Pick<PageMeta, 'ref' | 'kind' | 'id'>) { return linkTo(from, to); }
  /** Give a page its lasting id before the first link to it is written. */
  async withId(p: PageMeta): Promise<PageMeta> {
    if (p.id) return p;
    const id = await this.storage.ensureId(p.ref).catch(() => null);
    await this.reload();
    return this.page(p.ref) ?? { ...p, id };
  }
  /** Open the page behind a link, a website, or nothing with a plain word about it. */
  async goTo(from: Ref, href: string, newTab = false) {
    const to = this.follow(from, href);
    if (to) return void (await this.openPage(to.ref, { newTab }));
    if (href.startsWith('[[') || isPageLink(href)) return this.tell('The page this link leads to is gone.', { tone: 'bad' });
    await this.host.openLink(href).catch((e) => this.tell(this.words(e), { tone: 'bad' }));
  }

  /** After pages went away, never leave a section selected that no longer exists. */
  private settle() {
    if (this.section.value && !this.sectionNode.value) {
      this.section.value = null;
      this.showSection(this.tree.value.flatMap((n) => n.sections)[0]?.ref ?? null);
    }
  }

  // ------------------------------------------------------------------ tabs ---

  private latest: Wish = { at: 0, front: null };
  /** Note what was asked for now. A page that was asked for before does not come to the front any more. */
  wish(): Wish { return (this.latest = { at: this.presses, front: this.activeKey.value }); }
  /** The person goes on in the page in front, and did not get there by what was asked for last. */
  goesOn() { if (this.presses > this.latest.at) this.wish(); }
  /** The keyboard was put somewhere else since then, and stays there. */
  private moved(w: Wish) { return this.movedAt > w.at; }

  /**
   * What is typed into the title of a page or the caption of a picture is kept when its field is left. So it is left here,
   * before the page goes to the back, closes or gets another place, whatever way that happens. `inside` says which fields.
   * Gives the names that are on their way to the disk, when there are any.
   */
  private letGo(inside = '.page-column'): Promise<unknown> | null {
    const el = globalThis.document?.activeElement as HTMLElement | null | undefined;
    if (el?.matches('input, textarea') && el.closest(inside)) el.blur();
    return this.naming;
  }
  /** Where something is after this wait: its name may be on its way to the disk. */
  private async after(wait: Promise<unknown> | null, r: Ref): Promise<Ref> {
    if (!wait) return r;
    const hear = (from: Ref, to: Ref) => { r = follow(r, from, to); };
    this.onMoved.push(hear);
    await wait;
    this.onMoved.splice(this.onMoved.indexOf(hear), 1);
    return r;
  }

  /**
   * `stay`: the keyboard stays in the lists. Otherwise the next key goes into the page, unless the person has put the
   * keyboard somewhere else since the `wish`. Null when the page did not come to the front.
   */
  async openPage(r: Ref, o: { newTab?: boolean; quiet?: boolean; stay?: boolean; title?: boolean; wish?: Wish } = {}): Promise<Tab | null> {
    const w = o.wish ?? this.wish(), late = () => w !== this.latest;
    if (late() && !o.newTab) return null; // a click that waited, and something else was asked for meanwhile
    const show = (t: Tab) => { if (late()) return null; const stay = o.stay || this.moved(w); batch(() => { this.show(t.key, stay); if (o.title && !stay) this.wantTitle.value = t.key; }); return t; };
    const there = this.tabs.value.find((t) => t.session.ref === r);
    if (there) return show(there);
    r = await this.after(this.naming, r);
    if (!this.host.page && !o.quiet && (await this.host.focusPageWindow(r))) return null; // a page is open in one place at a time
    let session: PageSession;
    try {
      session = this.hold(await this.storage.readPage(r));
    } catch (e) {
      if (!o.quiet) this.tell(this.words(e), { tone: 'bad' });
      return null;
    }
    const tab: Tab = { key: ++this.keys, session };
    // A page whose words could not be saved stays open; the new one goes beside it.
    let old = o.newTab || late() ? undefined : this.tabs.value.find((t) => t.key === w.front);
    if (old) {
      const names = this.letGo();
      if (names) await names;
      if (!(await old.session.settle())) old = undefined;
    }
    const again = this.tabs.value.find((t) => t.session.ref === r); // clicked twice while the file was read
    if (again) return show(again);
    if (late() && !o.newTab) return null;
    return batch(() => {
      if (old && this.tabs.value.includes(old)) {
        this.tabs.value = this.tabs.value.map((t) => (t === old ? tab : t));
        this.leave(old);
      } else this.tabs.value = [...this.tabs.value, tab];
      this.remember();
      return show(tab);
    });
  }

  activate(key: number, stay = false) {
    this.wish();
    this.show(key, stay);
  }
  private show(key: number, stay = false) {
    const t = this.tabs.value.find((x) => x.key === key);
    if (!t) return;
    if (key !== this.activeKey.value) this.letGo();
    this.activeKey.value = key;
    this.showSection(parentOf(t.session.ref));
    this.host.setTitle(this.host.page ? t.session.title.value : `${t.session.title.value} – Sci-fi Notes`);
    if (!stay) {
      this.wantPage.value = key;
      this.drawer.value = false;
    }
    this.remember();
  }

  private leave(t: Tab) {
    void t.session.settle().then(async (ok) => { if (!ok) await t.session.aside(); }).finally(() => t.session.dispose());
  }
  private dropTab(key: number, stay = false) {
    const i = this.tabs.value.findIndex((t) => t.key === key);
    if (i < 0) return;
    const rest = this.tabs.value.filter((t) => t.key !== key);
    batch(() => {
      this.tabs.value = rest;
      if (this.activeKey.value === key) {
        this.activeKey.value = null;
        const next = rest[Math.min(i, rest.length - 1)];
        if (next) this.show(next.key, stay);
        else this.host.setTitle('Sci-fi Notes');
      }
    });
    this.remember();
  }
  async closeTab(key = this.activeKey.value) {
    if (this.host.page) return this.host.close();
    const front = key === this.activeKey.value ? this.wish() : null, names = front ? this.letGo() : this.naming;
    if (names) await names;
    const t = this.tabs.value.find((x) => x.key === key);
    if (!t) return;
    if (t.session.dirty && !(await t.session.settle()) && !(await this.leaveUnsaved(t))) return;
    this.leave(t);
    this.dropTab(t.key, front !== null && (this.moved(front) || this.making > 0));
  }
  moveTab(key: number, to: number) {
    const list = [...this.tabs.value], i = list.findIndex((t) => t.key === key);
    if (i < 0) return;
    list.splice(Math.max(0, Math.min(to, list.length - 1)), 0, ...list.splice(i, 1));
    this.tabs.value = list;
    this.remember();
  }
  cycle(by: 1 | -1, stay = false) {
    const list = this.tabs.value, i = list.findIndex((t) => t.key === this.activeKey.value);
    if (list.length > 1) this.activate(list[(i + by + list.length) % list.length].key, stay);
  }

  async openWindow(r: Ref) {
    r = await this.after(this.active.value?.session.ref === r ? this.letGo() : this.naming, r);
    const t = this.tabs.value.find((x) => x.session.ref === r);
    if (t) {
      if (!(await t.session.settle())) return; // it could not be saved: keep it here, where the words are
      this.dropTab(t.key);
    }
    await this.host.openPageWindow(r).catch((e) => this.tell(this.words(e), { tone: 'bad' }));
  }

  // ------------------------------------------------------ making and moving ---

  /** Do something to the notebooks, tell the other windows, and show a plain message if it fails. */
  async change<T>(work: () => Promise<T>, tellOthers: (r: T) => TreeChange = () => ({ kind: 'changed' })): Promise<T | null> {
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
  /** A new page is on its way, and the keyboard was let go of on purpose until it is there. */
  making = 0;
  async newPage(kind: PageKind = this.settings.value.newPage, text = '', title = 'Untitled page') {
    this.making++;
    const tab = await this.makePage(kind, text, title).finally(() => { this.making--; });
    // It could not be made, or something else was asked for: the keyboard goes back into the page in front.
    if (!tab && !this.making && globalThis.document?.activeElement === document.body) this.wantPage.value = this.activeKey.value;
    return tab;
  }
  private async makePage(kind: PageKind, text: string, title: string) {
    const w = this.wish();
    // Making the file takes a moment. Keys typed until then must not end up in the page that was open.
    (globalThis.document?.activeElement as HTMLElement | null)?.blur?.();
    if (this.naming) await this.naming;
    let sec = this.section.value;
    if (!sec) {
      sec = await this.change(async () => {
        const nb = this.tree.value[0]?.ref ?? (await this.storage.createNotebook('My notebook'));
        return this.storage.createSection(nb, 'Notes');
      });
      if (!sec) return null;
    }
    const p = await this.change(() => this.storage.createPage(sec!, title, kind, text));
    if (!p) return null;
    return this.openPage(p.ref, { newTab: true, title: true, wish: w });
  }
  /** The tab whose title should be selected, ready to type a name. */
  readonly wantTitle = signal<number | null>(null);

  private showSidebar() {
    if (this.narrow.value) this.drawer.value = true;
    else if (!this.settings.value.sidebar) void this.set({ sidebar: true });
  }

  /** The names that are on their way to the disk, one after the other. */
  private naming: Promise<unknown> | null = null;
  rename(r: Ref, title: string): Promise<boolean> {
    const done = this.name(this.naming, r, title), over = () => { if (this.naming === mine) this.naming = null; }, mine: Promise<unknown> = done.then(over, over);
    this.naming = mine;
    return done;
  }
  private async name(before: Promise<unknown> | null, r: Ref, title: string): Promise<boolean> {
    r = await this.after(before, r);
    if (!title.trim() || title.trim() === this.titleOf(r)) return true;
    await this.flushInside(r);
    const m = await this.change(() => this.storage.rename(r, title), (x) => ({ kind: 'moved', from: x.from, to: x.to }));
    return m !== null;
  }
  async move(r: Ref, parent: Ref, index?: number) {
    [r, parent] = await Promise.all([this.after(this.naming, r), this.after(this.naming, parent)]);
    await this.flushInside(r);
    return this.change(() => this.storage.move(r, parent, index), (x) => ({ kind: 'moved', from: x.from, to: x.to }));
  }
  async duplicate(r: Ref) {
    const wish = this.wish();
    r = await this.after(this.naming, r);
    await this.flushInside(r);
    const p = await this.change(() => this.storage.copyPage(r, parentOf(r)));
    if (p) await this.openPage(p.ref, { newTab: true, wish });
  }

  /** The page's file is gone: put the page back with the words that are still here. */
  async putBack(t: Tab) {
    const from = t.session.ref;
    await this.change(() => t.session.putBack(), (p) => (p ? { kind: 'moved', from, to: p.ref } : { kind: 'changed' }));
  }

  /**
   * Turn a plain page into one that can hold pictures and drawings, in the same tab. The .txt goes to the trash and is
   * the first entry in the page's history. Gives the page's new place, or null when it could not be done.
   */
  async makeRich(t: Tab, markdown: (plain: string) => string): Promise<Ref | null> {
    const old = t.session;
    if (old.kind === 'rich') return old.ref;
    (globalThis.document?.activeElement as HTMLElement | null)?.blur?.();
    if (this.naming) await this.naming;
    if (!(await old.settle())) {
      this.tell('This page has to be saved first.', { tone: 'bad' });
      return null;
    }
    const p = await this.change(() => this.storage.makeRich(old.ref, markdown(old.text)), (x) => ({ kind: 'moved', from: old.ref, to: x.ref }));
    if (!p) return null;
    let session: PageSession;
    try {
      session = this.hold(await this.storage.readPage(p.ref));
    } catch (e) {
      this.tell(this.words(e), { tone: 'bad' });
      return null;
    }
    // Keys that were typed while the page was being made.
    const late = old.take();
    if (late !== null) {
      const md = markdown(late);
      session.text = md;
      session.edit(() => md);
    }
    this.tabs.value = this.tabs.value.map((x) => (x.key === t.key ? { key: t.key, session } : x));
    return p.ref;
  }

  /** Give the keyboard to a row of the lists, unless it does not come up soon. */
  focusRow(r: Ref | null) {
    this.wantRow.value = r;
    if (r) setTimeout(() => { if (this.wantRow.value === r) this.wantRow.value = null; }, 1500);
  }
  /** The row that takes the place of one that goes away: the next, the one before, or what they are all in. */
  private beside(r: Ref): Ref | null {
    const nb = this.tree.value.find((n) => isInside(r, n.ref)), all = depthOf(r) === 1 ? this.tree.value : depthOf(r) === 2 ? nb?.sections : nb?.sections.find((s) => isInside(r, s.ref))?.pages;
    const i = all?.findIndex((x) => x.ref === r) ?? -1;
    return all?.[i + 1]?.ref ?? all?.[i - 1]?.ref ?? (parentOf(r) || null);
  }

  /** Move to the trash, with a way back. Whole notebooks and sections ask first. `inList`: the keyboard stays in the lists. */
  async remove(r: Ref, inList = false) {
    const kind = (['notebook', 'section', 'page'] as const)[depthOf(r) - 1];
    if (kind !== 'page') {
      const pages = this.tree.value.flatMap((n) => n.sections).filter((s) => isInside(s.ref, r)).reduce((n, s) => n + s.pages.length, 0);
      const what = pages === 0 ? 'It has no pages.' : pages === 1 ? 'Its page goes with it.' : `Its ${pages} pages go with it.`;
      if (!(await this.ask({ title: `Move “${this.titleOf(r)}” to the trash?`, text: `${what} You can put it back from the trash.`, yes: 'Move to trash', danger: true }))) return;
    }
    const w: Wish = { at: this.presses, front: null };
    r = await this.after(this.naming, r);
    await this.flushInside(r);
    const title = this.titleOf(r), next = inList ? this.beside(r) : null, seen = { section: this.section.value, drawer: this.drawer.value };
    const item = await this.change(() => this.storage.trash(r), () => ({ kind: 'trashed', ref: r }));
    if (!item) return;
    if (!this.moved(w)) this.focusRow(next);
    for (const t of this.tabs.value.filter((x) => isInside(x.session.ref, r))) {
      this.leave(t); // letters that were typed while it was on its way are put aside
      this.dropTab(t.key, inList);
    }
    // Another page may have come to the front. Someone who is tidying up the list stays where they are.
    if (inList) batch(() => { if (seen.section) this.showSection(seen.section); this.drawer.value = seen.drawer; });
    this.settle();
    this.thrown.push(item.id);
    this.justThrown = true;
    this.tell(`“${title}” is in the trash.`, { about: item.id, action: { label: 'Undo', run: () => void this.restore(item.id) } });
  }
  /** What went to the trash since the app started, the last one at the end. */
  private thrown: string[] = [];
  /** Nothing was typed or clicked since: Ctrl+Z means the thing that was just deleted, wherever the keyboard is. */
  justThrown = false;
  /** Put back what was deleted last. False when there is nothing. */
  async undoRemove(inList = false): Promise<boolean> {
    this.justThrown = false;
    const there = new Set((await this.storage.trashList().catch(() => [])).map((x) => x.id));
    for (let id = this.thrown.pop(); id; id = this.thrown.pop()) if (there.has(id)) { await this.restore(id, inList); return true; }
    return false;
  }
  async restore(id: string, inList = false) {
    this.thrown = this.thrown.filter((x) => x !== id);
    const wish = this.wish(), toast = this.toasts.value.find((t) => t.about === id), r = await this.change(() => this.storage.trashRestore(id));
    if (toast) this.hush(toast.id);
    if (!r) return;
    if (inList && !this.moved(wish)) this.focusRow(r);
    if (depthOf(r) === 3) await this.openPage(r, { newTab: true, stay: inList, wish });
    else this.showSection(depthOf(r) === 2 ? r : (this.tree.value.find((n) => n.ref === r)?.sections[0]?.ref ?? null));
  }

  private followAll(from: Ref, to: Ref) {
    if (from === to) return;
    this.onMoved.forEach((f) => f(from, to));
    // The row that has the keyboard, or is about to, keeps it under its new name.
    const row = this.wantRow.value ?? (globalThis.document?.activeElement as HTMLElement | null)?.dataset?.ref;
    if (row && follow(row, from, to) !== row) this.focusRow(follow(row, from, to));
    batch(() => {
      for (const t of this.tabs.value) t.session.ref = follow(t.session.ref, from, to);
      if (this.section.value) this.section.value = follow(this.section.value, from, to);
      this.tabs.value = [...this.tabs.value];
    });
    this.remember();
  }
  private async flushInside(r: Ref) {
    await Promise.all(this.tabs.value.filter((t) => isInside(t.session.ref, r)).map((t) => t.session.settle()));
  }

  // -------------------------------------------------------------- settings ---

  /** Shows at once, then saves. */
  set(patch: Partial<Settings>) {
    this.settings.value = changed(this.settings.value, patch);
    this.waiting = changed(this.waiting, patch);
    clearTimeout(this.saving);
    this.saving = setTimeout(() => {
      const p = this.waiting;
      this.waiting = {};
      void this.host.saveSettings(p);
    }, 120);
  }
  /** Something small a feature wants to find again next time, under a name of its own. */
  note(name: string, value: unknown) {
    this.set({ more: { [name]: value } });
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
  /** One question at a time; the next one waits for its turn. */
  ask(q: Omit<Question, 'answer'>): Promise<boolean> {
    return new Promise((done) => {
      const show = () => {
        this.question.value = { ...q, answer: (ok) => { this.question.value = null; done(ok); this.questions.shift()?.(); } };
      };
      if (this.question.value) this.questions.push(show);
      else show();
    });
  }
  private questions: (() => void)[] = [];
  words(e: unknown) {
    const said = e && typeof e === 'object' && 'message' in e ? e.message : e;
    return String(said);
  }
}
