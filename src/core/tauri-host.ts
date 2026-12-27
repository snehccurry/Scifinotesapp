import { invoke } from '@tauri-apps/api/core';
import { emit, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { Ref } from '../storage/types';
import type { AppInfo, Host, TreeChange } from './host';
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
  onClose(cb: () => Promise<void>) {
    void this.win.onCloseRequested(async () => {
      // A stuck save must never trap someone in the window.
      await Promise.race([cb(), new Promise((r) => setTimeout(r, 4000))]).catch(() => {});
    });
  }
  setTitle(t: string) { void this.win.setTitle(t); }
  openPageWindow(page: Ref) { return invoke<void>('open_page_window', { page }); }
  focusPageWindow(page: Ref) { return invoke<boolean>('focus_page_window', { page }); }
  reveal(node: Ref) { return invoke<void>('reveal', { node }); }
}
