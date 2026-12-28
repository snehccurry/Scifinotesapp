import type { App } from './app';
import { registerCommands } from './commands';

/** The app's own commands. Features register theirs the same way. Keys follow the first app wherever it had one. */
export function registerAppCommands(app: App): () => void {
  const main = () => !app.host.page;
  const open = () => app.active.value !== null;
  const here = () => app.active.value!.session.ref;
  return registerCommands(
    { id: 'app.palette', title: 'Search pages and actions', group: 'App', keys: ['Ctrl+K', 'Ctrl+P'], run: () => void (app.panel.value = app.panel.value === 'palette' ? null : 'palette') },
    { id: 'page.new', title: 'New page', group: 'Pages', keys: ['Ctrl+N'], when: main, run: () => void app.newPage() },
    { id: 'page.newPlain', title: 'New plain page', group: 'Pages', keys: ['Ctrl+Alt+N'], when: main, run: () => void app.newPage('plain') },
    { id: 'page.rename', title: 'Rename this page', group: 'Pages', keys: ['F2'], when: open, run: () => void (app.wantTitle.value = app.activeKey.value) },
    { id: 'page.duplicate', title: 'Duplicate this page', group: 'Pages', when: () => main() && open(), run: () => app.duplicate(here()) },
    { id: 'page.trash', title: 'Move this page to the trash', group: 'Pages', danger: true, when: () => main() && open(), run: () => app.remove(here()) },
    { id: 'page.save', title: 'Save now', group: 'Pages', keys: ['Ctrl+S'], when: open, run: () => app.active.value!.session.flush() },
    { id: 'page.reveal', title: 'Show in File Explorer', group: 'Pages', when: open, run: () => app.host.reveal(here()).catch((e) => app.tell(app.words(e), { tone: 'bad' })) },
    { id: 'section.new', title: 'New section', group: 'Pages', when: main, run: () => void app.newSection() },
    { id: 'notebook.new', title: 'New notebook', group: 'Pages', when: main, run: () => void app.newNotebook() },

    { id: 'tab.close', title: 'Close tab', group: 'Tabs and windows', keys: ['Ctrl+W'], when: () => open() || !main(), run: () => app.closeTab() },
    { id: 'tab.next', title: 'Next tab', group: 'Tabs and windows', keys: ['Ctrl+Tab'], when: main, run: () => app.cycle(1) },
    { id: 'tab.previous', title: 'Previous tab', group: 'Tabs and windows', keys: ['Ctrl+Shift+Tab'], when: main, run: () => app.cycle(-1) },
    { id: 'window.open', title: 'Open this page in its own window', group: 'Tabs and windows', keys: ['Ctrl+Shift+O'], when: () => main() && open(), run: () => app.openWindow(here()) },
    { id: 'window.sidebar', title: 'Show or hide notebooks', group: 'Tabs and windows', keys: ['Ctrl+\\'], when: main, run: () => app.toggleSidebar() },

    { id: 'look.pin', title: 'Pin on top', group: 'Look', keys: ['Ctrl+Shift+P'], run: () => app.togglePin() },
    { id: 'look.toggle', title: 'Switch between Dark and Glass', group: 'Look', keys: ['Ctrl+Shift+G'], run: () => app.toggleLook() },
    { id: 'look.more', title: 'More solid', group: 'Look', keys: ['Ctrl+Shift+='], run: () => app.setOpacity(app.settings.value.opacity + 5) },
    { id: 'look.less', title: 'More see-through', group: 'Look', keys: ['Ctrl+Shift+-'], run: () => app.setOpacity(app.settings.value.opacity - 5) },
    { id: 'look.flip', title: 'Flip between solid and see-through', group: 'Look', run: () => app.flipOpacity() },
    { id: 'look.bigger', title: 'Bigger text', group: 'Look', keys: ['Ctrl+='], run: () => app.zoom(1) },
    { id: 'look.smaller', title: 'Smaller text', group: 'Look', keys: ['Ctrl+-'], run: () => app.zoom(-1) },

    { id: 'app.settings', title: 'Settings', group: 'App', keys: ['Ctrl+,'], run: () => void (app.panel.value = 'settings') },
    { id: 'app.shortcuts', title: 'Keyboard shortcuts', group: 'App', keys: ['F1', 'Ctrl+/'], run: () => void (app.panel.value = 'shortcuts') },

    // Handled inside the editors; listed so the shortcuts sheet is complete.
    { id: 'write.indent', title: 'Indent, or take one level back', group: 'Writing', keys: ['Tab', 'Shift+Tab'], shown: true, run() {} },
    { id: 'write.moveUp', title: 'Move the line, or a row in the lists', group: 'Writing', keys: ['Alt+Up', 'Alt+Down'], shown: true, run() {} },
    { id: 'write.stamp', title: 'Date and time', group: 'Writing', keys: ['Ctrl+D'], shown: true, run() {} },
    { id: 'write.bullet', title: 'Bullet on or off (plain pages)', group: 'Writing', keys: ['Ctrl+.'], shown: true, run() {} },
    { id: 'write.undo', title: 'Undo', group: 'Writing', keys: ['Ctrl+Z'], shown: true, run() {} },
    { id: 'write.redo', title: 'Redo', group: 'Writing', keys: ['Ctrl+Y', 'Ctrl+Shift+Z'], shown: true, run() {} },
  );
}
