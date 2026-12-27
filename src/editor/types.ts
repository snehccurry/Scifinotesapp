import type { Storage, Ref } from '../storage/types';

/** What an editor and the blocks inside it may know about the page they are on. */
export interface PageContext {
  /** Always current, also after the page is renamed or moved. */
  ref(): Ref;
  storage: Storage;
  /** Address of one of the page's files, for <img>, <video> or fetch. */
  fileUrl(name: string): string;
}

export interface EditorOptions {
  text: string;
  page: PageContext;
  label: string;
  /** Called on every edit. `read` gives the page's text; it is only called when saving. */
  onEdit(read: () => string): void;
}

/** Both editors look like this to the rest of the app. */
export interface PageEditor {
  readonly dom: HTMLElement;
  text(): string;
  /** Replace everything, as one step that can be undone. */
  setText(text: string): void;
  focus(where?: 'start' | 'end'): void;
  destroy(): void;
}
