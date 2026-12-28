// Everything about windows and settings. `TauriHost` is the real app, `WebHost` is the double for tests and `npm run dev`.
import type { Ref } from '../storage/types';
import { DEFAULTS, type Settings } from './settings';
import { isWebLink } from './links';

export type TreeChange =
  | { kind: 'moved'; from: Ref; to: Ref }
  | { kind: 'trashed'; ref: Ref }
  | { kind: 'changed' };

/** Words that could not be saved to their page. */
export interface Rescued { key: string; page: Ref; title: string; text: string; format: 'txt' | 'md'; at: number }

/** One export, to a place the person picked in Windows' own dialog. */
/** A folder to put copies in, or one file of that kind. */
export type ExportKind = 'folder' | 'html' | 'pdf' | 'png' | 'svg' | 'glb' | 'stl';

export interface Export {
  /** The place, as a person reads it. */
  readonly place: string;
  /** Copy a page, section or notebook as it is, with its files. Gives the name it got. */
  copy(node: Ref): Promise<string>;
  /** Write a document piece by piece: text, and pictures as text a web page can hold. */
  text(t: string): Promise<void>;
  picture(page: Ref, name: string): Promise<void>;
  /** Copy a video or sound beside the document. Gives its address from there. */
  attach(page: Ref, name: string): Promise<string>;
  finish(): Promise<void>;
  /** Write these bytes as the whole file. */
  bytes(b: Uint8Array): Promise<void>;
  /** Print the window's print view (`#print`) into the file. */
  pdf(paper: 'a4' | 'letter'): Promise<void>;
  /** Stop. A half-written document is taken away. */
  cancel(): Promise<void>;
  /** Show what was made in File Explorer. */
  reveal(): Promise<void>;
}

export interface AppInfo { version: string; notesFolder: string; firstRun: boolean }

export interface Host {
  /** The page this window shows, when it is a page window and not the main one. */
  readonly page: Ref | null;
  info(): Promise<AppInfo>;
  loadSettings(): Promise<Settings>;
  /** Saved by the app; every window hears about it through `onSettings`. */
  saveSettings(patch: Partial<Settings>): Promise<void>;
  onSettings(cb: (s: Settings) => void): void;
  /** Tell other windows that something in the notebooks changed. */
  announce(c: TreeChange): void;
  onTree(cb: (c: TreeChange) => void): void;
  minimize(): void;
  toggleMaximize(): void;
  close(): void;
  /** Runs before the window closes and can take a moment to save. The window stays when it answers false. */
  onClose(cb: () => Promise<boolean>): void;
  setTitle(title: string): void;
  openPageWindow(page: Ref): Promise<void>;
  /** True when the page is open in its own window, which now has the focus. */
  focusPageWindow(page: Ref): Promise<boolean>;
  /** Show a notebook, section or page in File Explorer. */
  reveal(ref: Ref): Promise<void>;
  /** Show one of a page's files in File Explorer. */
  revealFile(page: Ref, name: string): Promise<void>;
  /** Open a picture, video or sound in the app Windows has for it. Only after a click. */
  openFile(page: Ref, name: string): Promise<void>;
  /** Someone pressed Record: the browser engine may now ask for the microphone, once. */
  allowMicrophone(): Promise<void>;
  /** Open a web or mail address in Windows' own browser or mail app. Only after a click. */
  openLink(url: string): Promise<void>;
  /** Ask where to export to. Null when the person changed their mind. */
  pickExport(what: ExportKind, name: string): Promise<Export | null>;
  /** Unsaved words in a safe place outside the notes folder. */
  rescue: {
    /** True when they are safely there. */
    put(words: Omit<Rescued, 'at'>): Promise<boolean>;
    drop(key: string): Promise<void>;
    list(): Promise<Rescued[]>;
  };
}

export class WebHost implements Host {
  readonly page: Ref | null;
  settings: Settings;
  opened: Ref[] = [];
  /** What was asked of Windows, for tests. */
  links: string[] = [];
  exports: { what: string; name: string; made: string[]; text: string; bytes?: Uint8Array; done: boolean }[] = [];
  closed = false;
  readonly saved = new Map<string, Rescued>();
  private onS: ((s: Settings) => void)[] = [];
  private closers: (() => Promise<boolean>)[] = [];
  constructor(settings: Partial<Settings> = {}, page: Ref | null = null) {
    this.settings = { ...DEFAULTS, ...settings };
    this.page = page;
  }
  async info() { return { version: 'dev', notesFolder: 'In memory', firstRun: false }; }
  async loadSettings() { return this.settings; }
  async saveSettings(patch: Partial<Settings>) {
    this.settings = { ...this.settings, ...patch };
    this.onS.forEach((f) => f(this.settings));
  }
  onSettings(cb: (s: Settings) => void) { this.onS.push(cb); }
  announce() {}
  onTree() {}
  minimize() {}
  toggleMaximize() {}
  close() { void Promise.all(this.closers.map((f) => f())).then((ok) => { this.closed = ok.every(Boolean); }); }
  onClose(cb: () => Promise<boolean>) { this.closers.push(cb); }
  setTitle(t: string) { document.title = t; }
  async openPageWindow(page: Ref) { this.opened.push(page); }
  async focusPageWindow(page: Ref) { return this.opened.includes(page); }
  async reveal() {}
  async revealFile(page: Ref, name: string) { this.links.push(`show ${page}/${name}`); }
  async openFile(page: Ref, name: string) { this.links.push(`open ${page}/${name}`); }
  async allowMicrophone() {}
  async openLink(url: string) {
    if (!isWebLink(url)) throw new Error('Only web and mail addresses can be opened.');
    this.links.push(url);
  }
  async pickExport(what: ExportKind, name: string): Promise<Export> {
    const e: WebHost['exports'][number] = { what, name, made: [], text: '', done: false };
    this.exports.push(e);
    return {
      place: what === 'folder' ? 'In memory' : `In memory/${name}.${what}`,
      copy: async (node) => { e.made.push(node); return node.split('/').pop()!; },
      text: async (t) => { e.text += t; },
      picture: async (page, file) => { e.text += `data:image/png;base64,${page}/${file}`; },
      attach: async (page, file) => { e.made.push(`${page}/${file}`); return `${name} files/${file}`; },
      finish: async () => { e.done = true; },
      bytes: async (b) => { e.bytes = b; e.done = true; },
      pdf: async () => { e.text = document.getElementById('print')?.textContent ?? ''; e.done = true; },
      cancel: async () => { this.exports = this.exports.filter((x) => x !== e); },
      reveal: async () => {},
    };
  }
  rescue = {
    put: async (w: Omit<Rescued, 'at'>) => { this.saved.set(w.key, { ...w, at: Date.now() }); return true; },
    drop: async (key: string) => { this.saved.delete(key); },
    list: async () => [...this.saved.values()],
  };
}
