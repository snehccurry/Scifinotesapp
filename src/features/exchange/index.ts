import { addNewMenu, addNodeMenu, addPanel, slots } from '../../app/slots';
import type { App } from '../../core/app';
import { registerCommands } from '../../core/commands';
import { dropped } from './import';
import { bringIn, ExportPanel, ImportPanel, openExport } from './panels';

/** Notes from other places, and notes for other places. */
export function exchange(app: App) {
  const main = () => !app.host.page, openImport = () => { app.panel.value = 'import'; };
  addPanel('import', ImportPanel);
  addPanel('export', ExportPanel);
  addNewMenu(20, () => [{ label: 'Import…', icon: 'import', run: openImport }]);
  addNodeMenu(50, (a, r) => [{ label: 'Export…', icon: 'export', run: () => openExport(a, r) }]);
  registerCommands(
    { id: 'notes.import', title: 'Import files or a folder', group: 'Pages', when: main, run: openImport },
    { id: 'notes.export', title: 'Export this page, section or notebook', group: 'Pages', when: () => app.active.value !== null, run: () => openExport(app, app.active.value!.session.ref) },
  );
  slots.appMenu.push({ command: 'notes.import', order: 10 }, { command: 'notes.export', order: 11 });

  if (!main()) return;
  // Text files and folders, dropped anywhere nothing else takes them.
  const files = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;
  const over = (e: DragEvent) => document.documentElement.toggleAttribute('data-dropping', files(e) && !!(e.target as Element).closest?.('.side'));
  addEventListener('dragover', over);
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.documentElement.removeAttribute('data-dropping'); });
  addEventListener('drop', (e) => {
    document.documentElement.removeAttribute('data-dropping');
    if (e.defaultPrevented || !files(e) || app.panel.value) return;
    const all = dropped(e.dataTransfer!); // before anything waits: the browser empties the list after this
    e.preventDefault();
    void all.then((l) => bringIn(app, l));
  });
}
