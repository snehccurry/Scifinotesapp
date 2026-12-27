// Everything about windows and settings. `TauriHost` is the real app, `WebHost` is the double for tests and `npm run dev`.
import type { Ref } from '../storage/types';
import { DEFAULTS, type Settings } from './settings';

export type TreeChange =
  | { kind: 'moved'; from: Ref; to: Ref }
  | { kind: 'trashed'; ref: Ref }
  | { kind: 'changed' };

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
  /** Runs before the window closes and can take a moment to save. */
  onClose(cb: () => Promise<void>): void;
  setTitle(title: string): void;
  openPageWindow(page: Ref): Promise<void>;
  /** True when the page is open in its own window, which now has the focus. */
  focusPageWindow(page: Ref): Promise<boolean>;
  /** Show a notebook, section or page in File Explorer. */
  reveal(ref: Ref): Promise<void>;
}

export class WebHost implements Host {
  readonly page: Ref | null;
  settings: Settings;
  opened: Ref[] = [];
  private onS: ((s: Settings) => void)[] = [];
  private closers: (() => Promise<void>)[] = [];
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
  close() { void Promise.all(this.closers.map((f) => f())); }
  onClose(cb: () => Promise<void>) { this.closers.push(cb); }
  setTitle(t: string) { document.title = t; }
  async openPageWindow(page: Ref) { this.opened.push(page); }
  async focusPageWindow(page: Ref) { return this.opened.includes(page); }
  async reveal() {}
}
