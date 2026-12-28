import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { render } from 'preact';
import { AppGuard, Broken, report } from './app/Guard';
import { registerParts } from './app/parts';
import { Shell } from './app/Shell';
import { movePlaces } from './app/places';
import { listenForUndo } from './app/undo';
import { slots } from './app/slots';
import { App } from './core/app';
import { registerAppCommands } from './core/app-commands';
import { handleKey, pressed } from './core/commands';
import { WebHost, type Host } from './core/host';
import { TauriHost } from './core/tauri-host';
import { features } from './features';
import { MemoryStorage } from './storage/memory';
import { TauriStorage, type Invoke } from './storage/tauri';
import type { Storage } from './storage/types';
import './styles/tokens.css';
import './styles/base.css';
import './styles/shell.css';
import './styles/editor.css';
import './styles/media.css';
import './styles/studio.css';

const root = document.getElementById('app')!, real = isTauri();
let host: Host = real ? new TauriHost() : new WebHost();
// Mistakes that no part of the window caught.
addEventListener('error', (e) => { if (e.error) report(host, e.error); });
addEventListener('unhandledrejection', (e) => report(host, e.reason));

async function boot() {
  let storage: Storage;
  if (real) storage = new TauriStorage(invoke as Invoke);
  else {
    // `npm run dev` in a browser: the whole interface over notes kept in memory.
    const memory = new MemoryStorage();
    await (await import('./dev/sample')).fill(memory, (window as { sampleFiles?: Record<string, string> }).sampleFiles);
    const q = new URLSearchParams(location.search);
    const look = q.get('look') === 'glass' ? 'glass' : 'dark';
    const web = new WebHost({ look, opacity: Number(q.get('opacity')) || 88 });
    web.first = (q.get('first') ?? '') as typeof web.first;
    if (q.has('broken')) web.info = async () => { throw new Error('Asked for by the address.'); };
    [storage, host] = [memory, web];
  }
  const app = new App(storage, host);
  registerAppCommands(app);
  registerParts(app);
  app.onMoved.push((from, to) => movePlaces(app, from, to));
  features.forEach((install) => install(app));
  await app.start();
  render(<AppGuard app={app}><Shell app={app} /></AppGuard>, root);

  listenForUndo(app);
  addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]') && !['ctrl+k', 'ctrl+p'].includes(pressed(e))) return;
    // F2 on a row of the lists is for that row, which may not be the page that is open.
    if (e.key === 'F2' && (e.target as Element).closest?.('[data-row]')) return;
    // Over a studio only the window itself listens, and a video that plays on behind it.
    const whole = app.panel.value !== null && slots.whole.has(app.panel.value);
    handleKey(e, whole ? (c) => c.group === 'Look' || c.id === 'media.play' : undefined);
  }, true);
  // Browser keys that would reload, print, search or open tools instead of doing something with notes.
  const blocked = /^(f3|f5|f7|ctrl\+(r|f5|p|g|j|u|h|o|f|shift\+(r|i|c|j|s)))$/;
  if (real && !import.meta.env.DEV) {
    addEventListener('keydown', (e) => { if (blocked.test(pressed(e))) e.preventDefault(); });
    addEventListener('contextmenu', (e) => { if (!(e.target as Element).closest?.('input, textarea, [contenteditable=true]')) e.preventDefault(); });
  }
  // A file dropped where nothing takes it must never replace the app.
  for (const t of ['dragover', 'drop'] as const) addEventListener(t, (e) => { if (!e.defaultPrevented) e.preventDefault(); });
  addEventListener('focus', () => void app.wake());
  addEventListener('blur', () => app.tabs.value.forEach((t) => void t.session.flush()));
  if (real && host.page) void listen('quit', () => { app.quitting = true; host.close(); });
}

void boot().catch((e) => {
  report(host, e);
  host.onClose(async () => true);
  render(<Broken host={host} title="The app could not start" text={`${e instanceof Error ? e.message : (e?.message ?? e)} Nothing was changed. Your notes are ordinary files in their folder.`} />, root);
});
