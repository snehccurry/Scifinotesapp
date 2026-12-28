import type { AddFileOptions, FileInfo, PageKind, Ref, SearchQuery, Storage } from './types';
import { StoreError } from './types';

/** `invoke` is passed in so the end-to-end tests can run the contract against the real window. */
export type Invoke = (cmd: string, args?: Record<string, unknown> | Uint8Array, options?: { headers: Record<string, string> }) => Promise<any>;

/** Handing a piece over blocks the window for a moment (4 MB: 80 ms). This size is too short to be felt, and as fast. */
export const CHUNK = 512 * 1024;

/** The person may have moved or deleted the file they picked while it is being copied. */
const bytes = async (b: Blob) => {
  try {
    return new Uint8Array(await b.arrayBuffer());
  } catch {
    throw new StoreError('io', 'The file could not be read any more. It may have been moved or deleted.');
  }
};

export class TauriStorage implements Storage {
  private invoke: Invoke;
  constructor(invoke: Invoke) {
    this.invoke = invoke;
  }

  private async call(cmd: string, args?: Record<string, unknown> | Uint8Array, headers?: Record<string, string>): Promise<any> {
    try {
      return await this.invoke(cmd, args, headers && { headers });
    } catch (e) {
      const x = e as { code?: any; message?: string; text?: string; rev?: string };
      throw new StoreError(x?.code ?? 'io', x?.message ?? String(e), { text: x?.text, rev: x?.rev });
    }
  }

  tree() { return this.call('tree'); }
  peek(pages: Ref[]) { return this.call('peek', { pages }); }
  createNotebook(title: string) { return this.call('create_notebook', { title }); }
  createSection(notebook: Ref, title: string) { return this.call('create_section', { notebook, title }); }
  createPage(section: Ref, title: string, kind: PageKind, text = '') { return this.call('create_page', { section, title, kind, text }); }
  copyPage(page: Ref, section: Ref) { return this.call('copy_page', { page, section }); }
  makeRich(page: Ref, md: string) { return this.call('make_rich', { page, md }); }
  readPage(page: Ref) { return this.call('read_page', { page }); }
  savePage(page: Ref, text: string, base: string | null, keep = false) { return this.call('save_page', { page, text, base, keep }); }
  putBack(page: Ref, text: string) { return this.call('put_back', { page, text }); }
  ensureId(page: Ref) { return this.call('ensure_id', { page }); }
  rename(node: Ref, title: string) { return this.call('rename', { node, title }); }
  move(node: Ref, parent: Ref, index?: number) { return this.call('move_to', { node, parent, index: index ?? null }); }
  setOrder(parent: Ref, names: string[]) { return this.call('set_order', { parent, names }); }
  setColor(node: Ref, color: string | null) { return this.call('set_color', { node, color }); }
  trash(node: Ref) { return this.call('trash', { node }); }
  trashFile(page: Ref, name: string) { return this.call('trash_file', { page, name }); }
  trashList() { return this.call('trash_list'); }
  trashLook(id: string) { return this.call('trash_look', { id }); }
  trashRestore(id: string) { return this.call('trash_restore', { id }); }
  trashDelete(id: string) { return this.call('trash_delete', { id }); }
  search(q: SearchQuery) { return this.call('search', { q }); }
  tags() { return this.call('tags'); }
  backlinks(page: Ref) { return this.call('backlinks', { page }); }
  history(page: Ref) { return this.call('history', { page }); }
  historyRead(page: Ref, id: string) { return this.call('history_read', { page, id }); }
  goneDrawings(page: Ref) { return this.call('gone_drawings', { page }); }
  fileHistory(page: Ref, name: string) { return this.call('file_history', { page, name }); }
  fileHistoryRead(page: Ref, name: string, id: string) { return this.call('file_history_read', { page, name, id }); }
  fileRestore(page: Ref, name: string, id: string) { return this.call('file_restore', { page, name, id }); }
  files(page: Ref) { return this.call('files', { page }); }

  fileUrl(page: Ref, name: string) {
    return `http://media.localhost/${page.split('/').map(encodeURIComponent).join('/')}/files/${encodeURIComponent(name)}`;
  }

  trashUrl(id: string, name?: string) {
    return `http://media.localhost/.trash/${encodeURIComponent(id)}${name ? `/files/${encodeURIComponent(name)}` : ''}`;
  }

  /** A file that arrives in pieces. `next` brings one, and says how much is there and how much there will be. */
  private async bring(page: Ref, name: string, o: AddFileOptions, next: (id: string, at: number) => Promise<[done: number, all: number]>): Promise<FileInfo> {
    const go = () => { if (o.signal?.aborted) throw new StoreError('cancelled', 'The copy was cancelled.'); };
    go();
    const id: string = await this.call('import_begin', { page, name });
    try {
      for (let at = 0, all = Infinity; at < all; ) {
        go();
        [at, all] = await next(id, at);
        o.onProgress?.(at, all);
      }
      go();
      return await this.call('import_finish', { id });
    } catch (e) {
      await this.call('import_cancel', { id }).catch(() => {});
      throw e;
    }
  }
  addFile(page: Ref, file: Blob, name: string, o: AddFileOptions = {}) {
    return this.bring(page, name, o, async (id, at) => {
      if (at < file.size) await this.call('import_chunk', await bytes(file.slice(at, at + CHUNK)), { 'x-import': id, 'x-offset': String(at) });
      return [Math.min(at + CHUNK, file.size), file.size];
    });
  }
  copyFile(from: Ref, name: string, to: Ref, o: AddFileOptions = {}) {
    return this.bring(to, name, o, (id) => this.call('import_from', { id, page: from, name }));
  }
  appendFile(page: Ref, name: string, data: Uint8Array, at: number) {
    return this.call('append_file', data, { 'x-page': encodeURIComponent(page), 'x-name': encodeURIComponent(name), 'x-offset': String(at) });
  }
  fillFile(page: Ref, name: string, data: Uint8Array, at: number) {
    return this.call('append_file', data, { 'x-page': encodeURIComponent(page), 'x-name': encodeURIComponent(name), 'x-offset': String(at), 'x-fill': '1' });
  }

  writeFile(page: Ref, name: string, data: Uint8Array | string, replace: boolean, keep = false) {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    return this.call('write_file', bytes, { 'x-page': encodeURIComponent(page), 'x-name': encodeURIComponent(name), 'x-replace': replace ? '1' : '0', 'x-keep': keep ? '1' : '0' });
  }
}
