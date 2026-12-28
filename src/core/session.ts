import { signal } from '@preact/signals';
import type { PageDoc, PageKind, PageMeta, Ref, Saved, Storage } from '../storage/types';
import { StoreError } from '../storage/types';
import { isPlainName } from './names';

export type SaveState =
  | { is: 'saved'; at: number }
  | { is: 'editing' }
  | { is: 'saving' }
  | { is: 'failed'; message: string }
  | { is: 'conflict'; theirs: string; rev: string }
  /** The file is not there any more: moved, renamed or deleted by something else. */
  | { is: 'gone' };

export const SAVE_AFTER = 700;
/** Somebody who goes on without a pause has it on the disk after this time at the latest. */
export const SAVE_BY = 3000;
/**
 * The same for a page that takes long to put into words, because nobody can type in that moment. `cost` is what it took
 * the last time: less than 10 ms for 100 KB, 65 to 100 ms for 1 MB. About a hundredth of the time goes into saving.
 */
export const saveBy = (cost: number) => Math.min(10_000, Math.max(SAVE_BY, cost * 100));
const RETRY_AFTER = 4000;
/** How soon words that wait for an answer are put aside. */
const ASIDE_AFTER = 1500;

/**
 * One open page: what is on disk, what has been typed since, and the saving in between.
 * Saves run one at a time. Words that could not be saved stay here and are tried again.
 */
export class PageSession {
  private place: Ref;
  kind: PageKind;
  format: 'txt' | 'md';
  created: number;
  /** The last text known to be on disk. */
  text: string;
  readonly title = signal('');
  readonly state = signal<SaveState>({ is: 'saved', at: 0 });
  private rev: string;
  private storage: Storage;
  private pending: (() => string) | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** When the first change was made that is not saved yet. */
  private since: number | null = null;
  /** How long it took the last time to put the page into words, in milliseconds. */
  private cost = 0;
  private running: Promise<void> | null = null;
  private missed = 0;
  private asideDone = false;
  /** Words are being taken away, save after save. What was there before the first of them is a version of its own. */
  private cutting = false;
  /** Words that cannot be saved are given to this, so that not even a crash loses them. `null`: all is well again. */
  onStuck: ((text: string | null) => Promise<boolean>) | null = null;

  /** The words are on disk now. */
  onSaved: (() => void) | null = null;

  constructor(storage: Storage, doc: PageDoc) {
    this.storage = storage;
    this.place = doc.ref;
    this.kind = doc.kind;
    this.format = doc.format;
    this.created = doc.created;
    this.text = doc.text;
    this.rev = doc.rev;
    this.title.value = doc.title;
    this.state.value = { is: 'saved', at: doc.modified };
  }

  get ref() { return this.place; }
  /** The page has another name or place now. When it looked gone, it was only on its way: its words are saved there. */
  set ref(to: Ref) {
    const from = this.place;
    this.place = to;
    if (this.state.value.is !== 'gone' || !this.pending || !this.went(from)) return;
    this.state.value = { is: 'editing' };
    this.later(0);
  }
  /** Is the page somewhere else than `from`? A plain page that became a folder is another page, with a session of its own. */
  private went(from: Ref) { return this.place !== from && isPlainName(this.place) === isPlainName(from); }

  get dirty() { return this.pending !== null || this.running !== null; }
  /** Someone has to say what should happen before anything can be saved. */
  get waits() { return this.state.value.is === 'conflict' || this.state.value.is === 'gone'; }
  /** The words as they are on the page now, saved or not. */
  get words() { return this.pending?.() ?? this.text; }

  /** Put the unsaved words in a safe place outside the notes folder. False when even that failed. */
  async aside(): Promise<boolean> {
    if (!this.pending) return true;
    this.since = null;
    this.asideDone = true;
    return (await this.onStuck?.(this.pending()).catch(() => false)) ?? false;
  }
  private well() {
    this.missed = 0;
    if (this.asideDone) void this.onStuck?.(null).catch(() => {});
    this.asideDone = false;
  }

  /** Save until nothing is left to save. False when some words could not be saved. */
  async settle(): Promise<boolean> {
    for (let i = 0; i < 5 && this.dirty && !this.waits; i++) {
      await this.flush();
      if (this.state.value.is === 'failed') break;
    }
    return !this.dirty;
  }
  /** Take the unsaved words away, to be saved by someone else. */
  take(): string | null {
    clearTimeout(this.timer);
    const t = this.pending?.() ?? null;
    this.pending = this.since = null;
    this.well();
    return t;
  }

  /** Call on every edit. `read` is only called when it is time to save, so big pages stay quick to type in. */
  edit(read: () => string) {
    this.pending = read;
    const now = performance.now(), left = Math.max(0, (this.since ??= now) + saveBy(this.cost) - now);
    if (this.waits) { // for an answer
      clearTimeout(this.timer);
      this.timer = setTimeout(() => void this.aside(), Math.min(ASIDE_AFTER, left));
      return;
    }
    // What went wrong stays on the screen until a save goes well, also while somebody types on.
    const { is } = this.state.value;
    if (is !== 'editing' && is !== 'failed') this.state.value = { is: 'editing' };
    this.later(this.running ? SAVE_AFTER : Math.min(SAVE_AFTER, left));
  }

  private later(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), ms);
  }

  /** Save now. Resolves when everything typed so far is on disk, or could not be. */
  async flush(keep = false): Promise<void> {
    clearTimeout(this.timer);
    while (this.running) await this.running;
    if (!this.pending || this.waits) return;
    const read = this.pending;
    this.pending = this.since = null;
    this.running = this.save(read, keep);
    await this.running;
  }

  private async save(read: () => string, keep: boolean) {
    const start = performance.now(), text = read();
    this.cost = performance.now() - start;
    this.state.value = { is: 'saving' };
    try {
      const cut = text.length < this.text.length - 20;
      const s = await this.write(text, keep || (cut && !this.cutting));
      this.cutting = cut || (this.cutting && text.length < this.text.length);
      this.text = text;
      this.rev = s.rev;
      this.state.value = this.pending ? { is: 'editing' } : { is: 'saved', at: s.at };
      this.well();
      this.onSaved?.();
    } catch (e) {
      this.pending ??= () => text;
      if (e instanceof StoreError && e.code === 'conflict') {
        this.state.value = { is: 'conflict', theirs: e.text!, rev: e.rev! };
        void this.aside();
      } else if (e instanceof StoreError && e.code === 'notFound') {
        this.state.value = { is: 'gone' };
        void this.aside();
      } else {
        void this.aside();
        this.state.value = { is: 'failed', message: e instanceof Error ? e.message : String(e) };
        this.later(RETRY_AFTER);
      }
    } finally {
      this.running = null;
    }
  }

  private async write(text: string, keep: boolean): Promise<Saved> {
    const at = this.ref;
    try {
      return await this.storage.savePage(at, text, this.rev, keep);
    } catch (e) {
      // It got another name while this was on its way.
      if (e instanceof StoreError && e.code === 'notFound' && this.went(at)) return this.write(text, keep);
      throw e;
    }
  }

  /** Answer a conflict. Whichever text is not chosen goes to the page's history. */
  async resolve(choice: 'mine' | 'theirs'): Promise<string | null> {
    const s = this.state.value;
    if (s.is !== 'conflict') return null;
    this.rev = s.rev;
    if (choice === 'mine') {
      this.state.value = { is: 'editing' };
      this.pending ??= () => this.text;
      await this.flush(true);
      return null;
    }
    const mine = this.pending?.();
    if (mine !== undefined && mine !== s.theirs) {
      try {
        const a = await this.storage.savePage(this.ref, mine, s.rev, true);
        this.state.value = { ...s, rev: a.rev }; // when the second one fails, the question is still the same
        const b = await this.storage.savePage(this.ref, s.theirs, a.rev, true);
        this.rev = b.rev;
      } catch (e) {
        // The words here stay until both are safe. Changed once more meanwhile: the question is about what is there now.
        if (e instanceof StoreError && e.code === 'conflict') this.state.value = { is: 'conflict', theirs: e.text!, rev: e.rev! };
        throw e;
      }
    }
    this.pending = this.since = null;
    this.text = s.theirs;
    this.state.value = { is: 'saved', at: Date.now() };
    this.well();
    return s.theirs;
  }

  /** The file is gone: put the page back, with the words that are here. It may get another name when the old one is taken. */
  async putBack(): Promise<PageMeta | null> {
    if (this.state.value.is !== 'gone') return null;
    const read = this.pending ?? (() => this.text), text = read();
    const meta = await this.storage.putBack(this.ref, text);
    const doc = await this.storage.readPage(meta.ref);
    this.place = doc.ref;
    this.text = doc.text;
    this.rev = doc.rev;
    this.title.value = doc.title;
    const more = this.pending !== null && this.pending !== read;
    if (!more) this.pending = this.since = null;
    this.state.value = more ? { is: 'editing' } : { is: 'saved', at: doc.modified };
    if (more) this.later(SAVE_AFTER);
    this.well();
    return meta;
  }

  /** Read the file again. Returns the new text when it changed on disk and nothing here is unsaved. */
  async refresh(): Promise<string | null> {
    if (this.dirty || this.state.value.is === 'conflict') return null;
    const { ref, rev } = this;
    let d: PageDoc;
    try {
      d = await this.storage.readPage(ref);
    } catch (e) {
      // Twice in a row: the first time it may just be on its way to another name.
      const missing = e instanceof StoreError && e.code === 'notFound' && ref === this.ref && rev === this.rev;
      this.missed = missing ? this.missed + 1 : 0;
      if (this.missed >= 2 && !this.dirty && this.state.value.is === 'saved') this.state.value = { is: 'gone' };
      return null;
    }
    this.missed = 0;
    // Saved meanwhile: what was read is older than what is on the screen.
    if (this.dirty || ref !== this.ref || rev !== this.rev) return null;
    if (d.rev === this.rev) {
      if (this.state.value.is === 'gone') this.state.value = { is: 'saved', at: d.modified };
      return null;
    }
    this.rev = d.rev;
    this.text = d.text;
    this.state.value = { is: 'saved', at: d.modified };
    return d.text;
  }

  dispose() { clearTimeout(this.timer); }
}
