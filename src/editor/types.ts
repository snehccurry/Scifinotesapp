import type { FindQuery } from '../core/find';
import type { PageMeta, Ref, Storage } from '../storage/types';

/** What an editor and the blocks inside it may know about the page they are on. */
export interface PageContext {
  /** Always current, also after the page is renamed or moved. */
  ref(): Ref;
  storage: Storage;
  /** Address of one of the page's files, for <img>, <video> or fetch. */
  fileUrl(name: string): string;
  /** The page a link on this page leads to, if there is one. */
  target(href: string): PageMeta | null;
  /** The address to write on this page for a link to that one. */
  address(to: Pick<PageMeta, 'ref' | 'kind' | 'id'>): string;
}

export interface EditorOptions {
  text: string;
  page: PageContext;
  label: string;
  /** Called on every edit. `read` gives the page's text; it is only called when saving. */
  onEdit(read: () => string): void;
  /** Only to look at: nothing can be changed. */
  readOnly?: boolean;
}

/** How many places match, and which one is lit, from 1. 0 when none is. */
export interface FindState { count: number; at: number }

/** Both editors look like this to the rest of the app. */
export interface PageEditor {
  readonly kind: 'plain' | 'rich';
  readonly page: PageContext;
  readonly dom: HTMLElement;
  text(): string;
  /**
   * Show another text, as one step that can be undone. Only what differs is touched, so the cursor stays. It does not
   * count as an edit: when the words still have to be saved, tell the session yourself.
   */
  setText(text: string): void;
  focus(where?: 'start' | 'end'): void;
  destroy(): void;
  /** Take the last step back. */
  undo(): void;

  /** Where the cursor is, as a number that only this editor understands. */
  cursor(): number;
  /** Put the cursor there without scrolling and without taking the focus. A number that no longer fits is moved to the nearest place. */
  setCursor(at: number): void;

  /** What is selected, as text. */
  selection(): string;
  /** Text from the start of the line to the cursor. Null when something is selected or the cursor is in code. */
  before(): string | null;
  /** Where the cursor is on the screen. */
  caret(): DOMRect | null;
  /** Put text where the cursor is, after taking away `back` letters before it. On a page it is read as Markdown. */
  insert(text: string, back?: number): void;
  /** Put a link to a page there. */
  insertLink(to: PageMeta, back?: number): void;
  /** The link or #tag the cursor is in, or null. */
  linkHere(): string | null;
  /** Pages were renamed or moved: links look right again. Nothing is saved for it. */
  freshLinks(): void;

  /**
   * Light up every match. The first one after the cursor is brought into view and becomes the one that `replace` changes;
   * with `stay` none does, and the page stays as it is. The cursor never moves, so nothing found is typed over.
   */
  find(q: FindQuery | null, stay?: boolean): FindState;
  /** Go to the next or previous match, or to the one with this number, from 1. The cursor is behind it then. */
  findGo(to: 'next' | 'previous' | number): FindState;
  /** How it stands now, without moving. */
  findNow(): FindState;
  replace(by: string): FindState;
  /** One step that can be undone. Gives how many were replaced. */
  replaceAll(by: string): number;
}
