import { NodeSelection } from '@tiptap/pm/state';
import { insertInto, insertItems, registerInsert, useApp } from '../../app/insert';
import { editorOf } from '../../app/PageView';
import { addOverlay, addPageFoot, addPageTool, addPanel } from '../../app/slots';
import type { App } from '../../core/app';
import { registerCommands } from '../../core/commands';
import { addEditorHooks, tellFollow } from '../../editor/hooks';
import { stampText } from '../../editor/plain/keys';
import { clearIndent } from '../../editor/rich/indent';
import { isRich, type RichEditor } from '../../editor/rich/rich';
import { inTable, newTable } from '../../editor/rich/table';
import type { PageEditor } from '../../editor/types';
import { barHooks, TableBar, WordBar } from './bars';
import { LinkBubble, linkClicks, LinkPanel } from './link';
import { BLOCKS, type Style } from './styles';
import { Suggest, suggestions } from './suggest';
import { Backlinks, InsertTool, MoreTool, OutlineTool } from './tools';

/** Everything for words: styles, lists, tables, code, links and the menus that go with them. */
export function writing(app: App) {
  useApp(app);
  const here = () => editorOf(app.active.value);
  // A cell of a table holds one run of words, and nothing with lines of its own. What a line already is, it need not become.
  const fits = (s: Style) => (ed: RichEditor) => !inTable(ed.editor) && !s.on(ed);
  const make = (s: Style) => ({ editor }: { editor: RichEditor }) => {
    const { schema, state } = editor.editor;
    if (state.selection instanceof NodeSelection) editor.insertBlocks([schema.nodes.paragraph.create()]); // a line below the picture
    clearIndent(editor.editor.state, editor.editor.view.dispatch);
    s.run(editor);
    editor.focus();
  };
  const notCode = (ed: PageEditor | null | undefined) => !!ed && !(isRich(ed) && ed.editor.isActive('codeBlock'));

  registerInsert(
    ...BLOCKS.filter((s) => s.id !== 'text').map((s, i) => ({ id: `write.${s.id}`, title: s.title, words: s.words, icon: s.icon, keys: s.keys, order: 10 + i, fits: fits(s), run: make(s) })),
    { id: 'write.table', title: 'Table', words: 'grid rows columns cells', icon: 'table', order: 30, run: ({ editor }) => { editor.insertBlocks([newTable(editor.editor.schema)]); editor.focus(); } },
    { id: 'write.line', title: 'Line across', words: 'divider separator rule', icon: 'line', order: 31, run: ({ editor }) => { editor.insertBlocks([editor.editor.schema.nodes.horizontalRule.create()]); editor.focus(); } },
    { id: 'write.link', title: 'Link to a page', words: 'address web website url', icon: 'link', keys: 'Ctrl+L', order: 32, fits: notCode, run: () => { app.panel.value = 'link'; } },
    { id: 'write.date', title: 'Date and time', words: 'now today stamp', icon: 'clock', keys: 'Ctrl+D', order: 33, run: ({ editor }) => { editor.insert(stampText()); editor.focus(); } },
  );

  addEditorHooks(suggestions(app));
  addEditorHooks(barHooks());
  addEditorHooks(linkClicks(app));
  addOverlay(WordBar);
  addOverlay(TableBar);
  addOverlay(Suggest);
  addOverlay(LinkBubble);
  addPanel('link', LinkPanel);
  addPageTool('write.insert', 10, InsertTool);
  addPageTool('write.outline', 20, OutlineTool);
  addPageTool('write.more', 90, MoreTool);
  addPageFoot('write.backlinks', 10, Backlinks);

  const shown = (id: string, title: string, ...keys: string[]) => ({ id, title, group: 'Writing' as const, keys, shown: true, run() {} });
  registerCommands(
    { id: 'write.linkTo', title: 'Link to a page or an address', group: 'Writing', keys: ['Ctrl+L'], when: () => notCode(here()), run: () => { app.panel.value = 'link'; } },
    { id: 'write.follow', title: 'Open the link or tag at the cursor', group: 'Writing', keys: ['Alt+Enter'], when: () => !!here()?.linkHere(), run: () => { const ed = here()!; tellFollow(ed, ed.linkHere()!, ed.caret() ?? new DOMRect(), true); } },
    { id: 'write.addTable', title: 'Insert a table', group: 'Writing', when: () => !!here(), run: () => insertInto(app.active.value!, insertItems().find((i) => i.id === 'write.table')!) },
    shown('write.insertMenu', 'Insert menu, link to a page, tag', '/', '[[', '#'),
    shown('write.bold', 'Bold, italic, code', 'Ctrl+B', 'Ctrl+I', 'Ctrl+E'),
    shown('write.strike', 'Crossed out', 'Ctrl+Shift+S'),
    shown('write.headings', 'Heading 1, 2, 3', 'Ctrl+Alt+1', 'Ctrl+Alt+2', 'Ctrl+Alt+3'),
    shown('write.text', 'Back to normal text', 'Ctrl+Alt+0'),
    shown('write.lists', 'Numbers, bullets, to-do list', 'Ctrl+Shift+7', 'Ctrl+Shift+8', 'Ctrl+Shift+9'),
    shown('write.tick', 'Tick a box, or leave a table or code', 'Ctrl+Enter'),
  );
}
