import { invoke } from '@tauri-apps/api/core';
import { emit, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { Ref } from '../storage/types';
import type { AppInfo, Export, ExportKind, Host, Rescued, TreeChange } from './host';
import type { Settings } from './settings';

export class TauriHost implements Host {
  readonly page: Ref | null = new URLSearchParams(location.search).get('page');
  private win = getCurrentWindow();
  info() { return invoke<AppInfo>('app_info'); }
  loadSettings() { return invoke<Settings>('settings_get'); }
  async saveSettings(patch: Partial<Settings>) { await invoke('settings_set', { patch }); }
  onSettings(cb: (s: Settings) => void) { void listen<Settings>('settings', (e) => cb(e.payload)); }
  announce(c: TreeChange) { void emit('tree', { ...c, by: this.win.label }); }
  onTree(cb: (c: TreeChange) => void) {
    void listen<TreeChange & { by: string }>('tree', (e) => e.payload.by !== this.win.label && cb(e.payload));
  }
  minimize() { void this.win.minimize(); }
  toggleMaximize() { void this.win.toggleMaximize(); }
  close() { void this.win.close(); }
  onClose(cb: () => Promise<boolean>) {
    void this.win.onCloseRequested(async (e) => {
      if (!(await cb().catch(() => true))) e.preventDefault();
    });
  }
  setTitle(t: string) { void this.win.setTitle(t); }
  openPageWindow(page: Ref) { return invoke<void>('open_page_window', { page }); }
  focusPageWindow(page: Ref) { return invoke<boolean>('focus_page_window', { page }); }
  reveal(node: Ref) { return invoke<void>('reveal', { node }); }
  revealFile(page: Ref, name: string) { return invoke<void>('reveal_file', { page, name }); }
  openFile(page: Ref, name: string) { return invoke<void>('open_file', { page, name }); }
  allowMicrophone() { return invoke<void>('allow_microphone'); }
  openLink(url: string) { return invoke<void>('open_link', { url }); }
  async pickExport(what: ExportKind, name: string): Promise<Export | null> {
    const p = await invoke<{ token: string; place: string } | null>('export_pick', { what, name });
    if (!p) return null;
    const { token } = p;
    return {
      place: p.place,
      copy: (node) => invoke('export_copy', { token, node }),
      text: (text) => invoke('export_text', { token, text }),
      picture: (page, name) => invoke('export_picture', { token, page, name }),
      attach: (page, name) => invoke('export_attach', { token, page, name }),
      finish: () => invoke('export_finish', { token }),
      bytes: (b) => invoke('export_bytes', b, { headers: { 'x-token': token } }),
      pdf: (paper) => invoke('export_pdf', { token, paper }),
      cancel: () => invoke('export_cancel', { token }),
      reveal: () => invoke('export_reveal', { token }),
    };
  }
  rescue = {
    put: (words: Omit<Rescued, 'at'>) => invoke<boolean>('rescue_put', { words }),
    drop: (key: string) => invoke<void>('rescue_drop', { key }),
    list: () => invoke<Rescued[]>('rescue_list'),
  };
}
