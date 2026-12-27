import { signal } from '@preact/signals';
import type { PageDoc, PageKind, Ref, Storage } from '../storage/types';
import { StoreError } from '../storage/types';

export type SaveState =
  | { is: 'saved'; at: number }
  | { is: 'editing' }
  | { is: 'saving' }
  | { is: 'failed'; message: string }
  | { is: 'conflict'; theirs: string; rev: string };

export const SAVE_AFTER = 700;
const RETRY_AFTER = 4000;

/**
 * One open page: what is on disk, what has been typed since, and the saving in between.
 * Saves run one at a time. Words that could not be saved stay here and are tried again.
 */
export class PageSession {
  ref: Ref;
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
  private running: Promise<void> | null = null;

  constructor(storage: Storage, doc: PageDoc) {
    this.storage = storage;
    this.ref = doc.ref;
    this.kind = doc.kind;
    this.format = doc.format;
    this.created = doc.created;
    this.text = doc.text;
    this.rev = doc.rev;
    this.title.value = doc.title;
    this.state.value = { is: 'saved', at: doc.modified };
  }

  get dirty() { return this.pending !== null || this.running !== null; }

  /** Call on every edit. `read` is only called when it is time to save, so big pages stay quick to type in. */
  edit(read: () => string) {
    this.pending = read;
    if (this.state.value.is === 'conflict') return; // wait for an answer; nothing is lost meanwhile
    if (this.state.value.is !== 'editing') this.state.value = { is: 'editing' };
    this.later(SAVE_AFTER);
  }

  private later(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), ms);
  }

  /** Save now. Resolves when everything typed so far is on disk, or could not be. */
  async flush(keep = false): Promise<void> {
    clearTimeout(this.timer);
    while (this.running) await this.running;
    if (!this.pending || this.state.value.is === 'conflict') return;
    const read = this.pending;
    this.pending = null;
    this.running = this.save(read, keep);
    await this.running;
  }

  private async save(read: () => string, keep: boolean) {
    const text = read();
    this.state.value = { is: 'saving' };
    try {
      const s = await this.storage.savePage(this.ref, text, this.rev, keep);
      this.text = text;
      this.rev = s.rev;
      this.state.value = this.pending ? { is: 'editing' } : { is: 'saved', at: s.at };
    } catch (e) {
      this.pending ??= () => text;
      if (e instanceof StoreError && e.code === 'conflict') {
        this.state.value = { is: 'conflict', theirs: e.text!, rev: e.rev! };
      } else {
        this.state.value = { is: 'failed', message: e instanceof Error ? e.message : String(e) };
        this.later(RETRY_AFTER);
      }
    } finally {
      this.running = null;
    }
  }

  /** Answer a conflict. Whichever text is not chosen goes to the page's history. */
  async resolve(choice: 'mine' | 'theirs'): Promise<string | null> {
    const s = this.state.value;
    if (s.is !== 'conflict') return null;
    this.rev = s.rev;
    if (choice === 'mine') {
      this.state.value = { is: 'editing' };
      await this.flush(true);
      return null;
    }
    const mine = this.pending?.();
    this.pending = null;
    if (mine !== undefined && mine !== s.theirs) {
      const a = await this.storage.savePage(this.ref, mine, s.rev, true);
      const b = await this.storage.savePage(this.ref, s.theirs, a.rev, true);
      this.rev = b.rev;
    }
    this.text = s.theirs;
    this.state.value = { is: 'saved', at: Date.now() };
    return s.theirs;
  }

  /** Read the file again. Returns the new text when it changed on disk and nothing here is unsaved. */
  async refresh(): Promise<string | null> {
    if (this.dirty || this.state.value.is === 'conflict') return null;
    const d = await this.storage.readPage(this.ref).catch(() => null);
    if (!d || this.dirty || d.rev === this.rev) return null;
    this.rev = d.rev;
    this.text = d.text;
    this.state.value = { is: 'saved', at: d.modified };
    return d.text;
  }

  dispose() { clearTimeout(this.timer); }
}
