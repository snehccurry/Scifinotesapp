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
export interface TrashItem { id: string; title: string; kind: 'notebook' | 'section' | 'page'; from: Ref; at: number }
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
  trashList(): Promise<TrashItem[]>;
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

  files(page: Ref): Promise<FileInfo[]>;
  /** Address of a page's file for <img>, <video> and fetch. Only works inside the app. */
  fileUrl(page: Ref, name: string): string;
  /** Copy a dropped, pasted or picked file into the page, in pieces, with progress. Aborting leaves nothing behind. */
  addFile(page: Ref, file: Blob & { name?: string }, name: string, o?: AddFileOptions): Promise<FileInfo>;
  /** Write a small file whole. `replace` overwrites the file of that name; drawings keep the old one in history. */
  writeFile(page: Ref, name: string, data: Uint8Array | string, replace: boolean): Promise<FileInfo>;
}
