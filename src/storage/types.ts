// The one way the interface reaches notes. `TauriStorage` talks to the real folder, `MemoryStorage` is the
// test double, and both must pass `storage/contract.ts`. See docs/DESIGN.md, "Storage".

/** Path under the notes folder with forward slashes: `Notebook`, `Notebook/Section`, `Notebook/Section/Page(.txt)`. */
export type Ref = string;

/** `plain` is one .txt file as in the first app; `rich` is a folder with `page.md` and its `files/`. */
export type PageKind = 'plain' | 'rich';

export interface PageMeta {
  ref: Ref;
  title: string;
  kind: PageKind;
  id: string | null;
  created: number;
  modified: number;
}
export interface SectionNode { ref: Ref; title: string; color: string | null; pages: PageMeta[] }
export interface NotebookNode { ref: Ref; title: string; color: string | null; sections: SectionNode[] }

export interface PageDoc extends PageMeta {
  text: string;
  /** Fingerprint of the file these words came from. Pass it back when saving. */
  rev: string;
  format: 'txt' | 'md';
}
export interface Saved { rev: string; at: number; changed: boolean }
export interface Moved { from: Ref; to: Ref }
/** A drawing that a page has no more. `trash` is its id in the trash, when it is there. */
export interface GoneDrawing { name: string; trash: string | null }
/** `file` is one picture, video or sound of a page; then `from` is `<page>/files/<name>`. */
export interface TrashItem { id: string; title: string; kind: 'notebook' | 'section' | 'page' | 'file'; from: string; at: number }
/** What is inside something in the trash. */
export interface TrashLook {
  /** The words of a page; null for everything else. */
  text: string | null;
  format: 'txt' | 'md' | '';
  /** The pages of a section, or `Section / Page` for a notebook: the first 200 of `pageCount`. */
  pages: string[];
  pageCount: number;
  files: number;
  size: number;
}
export interface Version { id: string; at: number; size: number }
export interface VersionText { text: string; format: 'txt' | 'md' }
export type FileKind = 'image' | 'video' | 'audio' | 'model' | 'drawing' | 'text';
export interface FileInfo { name: string; size: number; kind: FileKind; mime: string }

/** All words must be on the page or in its title; "words in quotes" stay together; `#exam` finds a tag. */
export interface SearchQuery {
  text: string;
  matchCase?: boolean;
  wholeWords?: boolean;
  /** Only inside this notebook or section. */
  inside?: Ref | null;
}
/** Words, and whether they are what was looked for. */
export type Part = [text: string, hit: boolean];
export interface SearchLine {
  parts: Part[];
  /** To jump there: the `n`th place, from 0, where the page says `word`. */
  word: string;
  n: number;
}
export interface PageHit { ref: Ref; title: Part[]; kind: PageKind; count: number; lines: SearchLine[] }
/** `total` counts every page that matches; `hits` has the first 100. */
export interface SearchResults { hits: PageHit[]; total: number }
export interface TagCount { tag: string; count: number }
export interface Backlink { ref: Ref; title: string; kind: PageKind }

export type StoreErrorCode = 'badRef' | 'notFound' | 'conflict' | 'plainPage' | 'cancelled' | 'io';

export class StoreError extends Error {
  code: StoreErrorCode;
  /** Only for `conflict`: what is on disk now. */
  text?: string;
  rev?: string;
  constructor(code: StoreErrorCode, message: string, more: { text?: string; rev?: string } = {}) {
    super(message);
    this.name = 'StoreError';
    this.code = code;
    Object.assign(this, more);
  }
}

export interface AddFileOptions {
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}

export interface Storage {
  tree(): Promise<NotebookNode[]>;
  /** First words of these pages, by ref. Ask only for the ones that can be seen. */
  peek(pages: Ref[]): Promise<Record<Ref, string>>;

  createNotebook(title: string): Promise<Ref>;
  createSection(notebook: Ref, title: string): Promise<Ref>;
  createPage(section: Ref, title: string, kind: PageKind, text?: string): Promise<PageMeta>;
  copyPage(page: Ref, section: Ref): Promise<PageMeta>;
  /** Give a plain page a folder so it can hold pictures and drawings. `md` is its text as Markdown. */
  makeRich(page: Ref, md: string): Promise<PageMeta>;

  readPage(page: Ref): Promise<PageDoc>;
  /** Throws `conflict` when the file is no longer at `base`. `keep` always puts the replaced version in history. */
  savePage(page: Ref, text: string, base: string | null, keep?: boolean): Promise<Saved>;
  /** Someone was writing on a page whose file is gone. Puts the words back in the same place and replaces nothing. */
  putBack(page: Ref, text: string): Promise<PageMeta>;
  /** A stable id for links to this page; made on first use. */
  ensureId(page: Ref): Promise<string>;

  rename(ref: Ref, title: string): Promise<Moved>;
  move(ref: Ref, parent: Ref, index?: number): Promise<Moved>;
  setOrder(parent: Ref, names: string[]): Promise<void>;
  setColor(ref: Ref, color: string | null): Promise<void>;

  trash(ref: Ref): Promise<TrashItem>;
  /** One of a page's files. The words of the page are not changed. The earlier versions of a drawing go along, and come back with it. */
  trashFile(page: Ref, name: string): Promise<TrashItem>;
  trashList(): Promise<TrashItem[]>;
  /** Look at something in the trash without bringing it back. */
  trashLook(id: string): Promise<TrashLook>;
  /** Gives the place it has now. For a file that is its page. */
  trashRestore(id: string): Promise<Ref>;
  /** Deletes for good. Always ask first. */
  trashDelete(id: string): Promise<void>;

  search(q: SearchQuery): Promise<SearchResults>;
  /** Every tag and how many pages have it, most used first. */
  tags(): Promise<TagCount[]>;
  /** Pages with a link to this one. */
  backlinks(page: Ref): Promise<Backlink[]>;

  history(page: Ref): Promise<Version[]>;
  historyRead(page: Ref, id: string): Promise<VersionText>;

  /** The drawings this page had and has no more: their earlier versions are still here, or they are in the trash. By name. */
  goneDrawings(page: Ref): Promise<GoneDrawing[]>;
  /** The earlier versions of a drawing of this page, newest first. The drawing may be gone from the page, or in the trash. */
  fileHistory(page: Ref, name: string): Promise<Version[]>;
  /** One of them, as the text of the drawing. */
  fileHistoryRead(page: Ref, name: string, id: string): Promise<string>;
  /**
   * Bring one back, and the other versions with it. What is there now is kept as a version first: gives its id, or null
   * when there was nothing. When the drawing itself is in the trash, it stays there.
   */
  fileRestore(page: Ref, name: string, id: string): Promise<string | null>;

  files(page: Ref): Promise<FileInfo[]>;
  /** Address of a page's file for <img>, <video> and fetch. Only works inside the app. */
  fileUrl(page: Ref, name: string): string;
  /** The same for a page in the trash, or without `name` for a file that is there by itself. */
  trashUrl(id: string, name?: string): string;
  /** Copy a dropped, pasted or picked file into the page, in pieces, with progress. Aborting leaves nothing behind. */
  addFile(page: Ref, file: Blob & { name?: string }, name: string, o?: AddFileOptions): Promise<FileInfo>;
  /** The same for a file that another page has, for blocks that are pasted on this one. */
  copyFile(from: Ref, name: string, to: Ref, o?: AddFileOptions): Promise<FileInfo>;
  /** Add to the end of a recording. `at` is its length now; anything else is refused. */
  appendFile(page: Ref, name: string, data: Uint8Array, at: number): Promise<FileInfo>;
  /** Write over a few bytes inside a recording: its length, which is only known when it ends. */
  fillFile(page: Ref, name: string, data: Uint8Array, at: number): Promise<FileInfo>;
  /**
   * Write a small file whole. `replace` overwrites the file of that very name; drawings keep the old one in history.
   * Without it the name is tidied and made free: use the one that comes back. `keep`: the old one of a drawing becomes
   * an earlier version no matter what.
   */
  writeFile(page: Ref, name: string, data: Uint8Array | string, replace: boolean, keep?: boolean): Promise<FileInfo>;
}
