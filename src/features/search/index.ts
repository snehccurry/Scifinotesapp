import { addPageBar, addPanel, slots } from '../../app/slots';
import type { App } from '../../core/app';
import { registerCommands } from '../../core/commands';
import { addEditorHooks } from '../../editor/hooks';
import { find, FindBar, findHooks, go, openFind } from './find';
import { openSearch, SearchPanel } from './panel';

export function search(app: App) {
  const open = () => app.active.value !== null;
  addPanel('search', SearchPanel);
  addPageBar('find', 10, FindBar);
  addEditorHooks(findHooks(app));
  addEditorHooks({ follow: (_ed, href) => { if (/^#(?!p=)/.test(href)) openSearch(app, href); } });
  slots.palette.push((_app, typed) => (typed.trim() ? { name: 'Inside pages', hits: [{ key: 'search.all', icon: 'search', title: `Search every page for “${typed.trim()}”`, keys: 'Ctrl+Shift+F', run: () => openSearch(app, typed.trim()) }] } : { name: '', hits: [] }));
  registerCommands(
    { id: 'find.open', title: 'Find in this page', group: 'Pages', keys: ['Ctrl+F'], when: open, run: () => openFind(app) },
    { id: 'find.replace', title: 'Find and replace', group: 'Pages', keys: ['Ctrl+H'], when: open, run: () => openFind(app, { replace: true }) },
    { id: 'find.next', title: 'Next place', group: 'Pages', keys: ['F3'], when: () => open() && find.value.open, run: () => go(app, 'next') },
    { id: 'find.previous', title: 'Previous place', group: 'Pages', keys: ['Shift+F3'], when: () => open() && find.value.open, run: () => go(app, 'previous') },
    { id: 'search.open', title: 'Search all pages', group: 'Pages', keys: ['Ctrl+Shift+F'], run: () => openSearch(app) },
  );
}
