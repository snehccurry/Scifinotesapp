// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryStorage } from '../../src/storage/memory';
import type { PageMeta } from '../../src/storage/types';
import { plainEditor } from '../../src/editor/plain/plain';
import { richEditor, type RichEditor } from '../../src/editor/rich/rich';
import { tableDo } from '../../src/editor/rich/table';
import { toggleTask, toggleTaskList } from '../../src/editor/rich/list';
import { readdress } from '../../src/editor/rich/links';
import { moveBlock } from '../../src/editor/rich/moves';
import type { PageContext, PageEditor } from '../../src/editor/types';
import { trigger } from '../../src/features/writing/suggest';
import { asAddress } from '../../src/features/writing/link';
import { matching, registerInsert } from '../../src/app/insert';

const two: PageMeta = { ref: 'N/S/Two', title: 'Two', kind: 'rich', id: 'k2', created: 0, modified: 0 };
let pages: PageMeta[], eds: PageEditor[] = [], edits = 0;
const page: PageContext = {
  ref: () => 'N/S/One', storage: new MemoryStorage(), fileUrl: (n) => n,
  target: (h) => pages.find((p) => h === `[[${p.title}]]` || h.includes(`#p=${p.id}`)) ?? null,
  address: (to) => `../${to.ref.split('/').pop()}/page.md${to.id ? `#p=${to.id}` : ''}`,
};
const rich = (text: string, readOnly = false): RichEditor => { const e = richEditor({ text, page, label: 'T', readOnly, onEdit: () => { edits++; } }); document.body.append(e.dom); eds.push(e); return e; };
const plain = (text: string) => { const e = plainEditor({ text, page, label: 'T', onEdit: () => { edits++; } }); document.body.append(e.dom); eds.push(e); return e; };
/** Put the cursor after these words. */
const at = (e: RichEditor, words: string) => {
  let pos = -1;
  e.editor.state.doc.descendants((n, p) => { if (n.isText && n.text!.includes(words) && pos < 0) pos = p + n.text!.indexOf(words) + words.length; });
  e.editor.commands.setTextSelection(pos);
};
beforeEach(() => { pages = [two]; edits = 0; });
afterEach(() => { eds.forEach((e) => e.destroy()); eds = []; });

describe('pages', () => {
  it('opening one changes nothing and saves nothing', () => {
    const md = '# T\n\n- [ ] a\n\n[Two](../Old/page.md#p=k2)\n';
    const e = rich(md);
    expect(edits).toBe(0);
    expect(e.text()).toContain('../Two/page.md#p=k2');
  });
  it('to-do items are ticked, made and taken away', () => {
    const e = rich('one\n\n- two\n');
    at(e, 'one');
    toggleTaskList(e.editor);
    expect(e.text()).toMatch(/^- \[ \] one/);
    toggleTask(e.editor);
    expect(e.text()).toMatch(/^- \[x\] one/);
    toggleTaskList(e.editor);
    expect(e.text()).toMatch(/^- one/);
  });
  it('tables grow, shrink and line up', () => {
    const e = rich('| a | b |\n| - | - |\n| 1 | 2 |\n');
    at(e, '2');
    tableDo(e.editor, 'right');
    tableDo(e.editor, 'rowBelow');
    tableDo(e.editor, 'columnRight');
    expect(e.text()).toBe('| a   | b   |     |\n| --- | --: | --- |\n| 1   | 2   |     |\n|     |     |     |\n');
    tableDo(e.editor, 'deleteRow');
    at(e, 'a');
    tableDo(e.editor, 'deleteColumn');
    expect(e.text().split('\n')[0]).toBe('| b   |     |');
    tableDo(e.editor, 'deleteTable');
    expect(e.text().trim()).toBe('');
  });
  it('blocks and list items move past each other', () => {
    const e = rich('one\n\n- a\n- b\n\nend\n');
    at(e, 'b');
    moveBlock(-1)(e.editor.state, e.editor.view.dispatch);
    expect(e.text()).toBe('one\n\n- b\n- a\n\nend\n');
    at(e, 'one');
    moveBlock(1)(e.editor.state, e.editor.view.dispatch);
    expect(e.text()).toBe('- b\n- a\n\none\n\nend\n');
  });
  it('finds words that are half bold, replaces them, and one step takes it back', () => {
    const e = rich('a c**at** Cat\n\n```\ncat\n```\n');
    expect(e.find({ text: 'cat', matchCase: false, wholeWords: false })).toEqual({ count: 3, at: 1 });
    expect(e.find({ text: 'cat', matchCase: true, wholeWords: false }).count).toBe(2);
    expect(e.replaceAll('dog $&')).toBe(2);
    expect(e.text()).toContain('a dog $&');
    expect(e.text()).toContain('```\ndog $&\n```');
    e.undo();
    expect(e.text()).toBe('a c**at** Cat\n\n```\ncat\n```\n');
    expect(e.find(null)).toEqual({ count: 0, at: 0 });
  });
  it('puts links in, gives them their id later, and follows a new title', () => {
    const e = rich('See\n');
    e.focus('end');
    const bare = { ...two, id: null };
    e.insert(' [[Tw');
    expect(e.before()).toBe('See [[Tw');
    e.insertLink(bare, 4);
    readdress(e.editor.view, '../Two/page.md', '../Two/page.md#p=k2', 'Two');
    expect(e.text()).toBe('See [Two](../Two/page.md#p=k2)\n');
    pages = [{ ...two, ref: 'N/S/Second', title: 'Second' }];
    edits = 0;
    e.freshLinks();
    expect(e.text()).toBe('See [Second](../Second/page.md#p=k2)\n');
    expect(edits).toBe(0);
  });
  it('a title in double brackets becomes a link once there is such a page', () => {
    const e = rich('');
    e.insert('[[Later]]');
    expect(e.text()).toBe('[[Later]]\n');
    readdress(e.editor.view, '[[Later]]', '../Later/page.md#p=k9', 'Later');
    expect(e.text()).toBe('[Later](../Later/page.md#p=k9)\n');
  });
  it('a link typed the Markdown way becomes one, and what follows it does not', () => {
    const e = rich('see [site](https://example.org/a\n');
    e.focus('end');
    const { view } = e.editor, end = view.state.selection.from;
    expect(view.someProp('handleTextInput', (f) => f(view, end, end, ')', () => view.state.tr.insertText(')')))).toBe(true);
    view.dispatch(view.state.tr.insertText(' now'));
    expect(e.text()).toBe('see [site](https://example.org/a) now\n');
  });
  it('pasted web pages leave everything behind but their words', () => {
    const e = rich('');
    e.editor.view.pasteHTML('<h2 onclick="x()">Hi</h2><script>bad()</script><img src="https://a.b/c.png"><p style="color:red">ok <a href="javascript:x()">j</a> <a href="https://a.b">w</a></p><object data="https://a.b"></object><table><tr><th>a<th>b<tr><td>1<td>2</table>');
    const t = e.text();
    expect(t).toContain('## Hi');
    expect(t).toContain('[w](https://a.b)');
    expect(t).toContain('| 1 ');
    expect(t).not.toMatch(/script|onclick|object|c\.png|bad\(|style/);
    expect(e.dom.querySelector('script, object, img[src^=http], [onclick]')).toBeNull();
  });
  it('only to read: nothing can change', () => {
    const e = rich('- [ ] a\n', true);
    expect(e.editor.isEditable).toBe(false);
    expect(e.dom.querySelector('input')!.disabled).toBe(true);
  });
  it('another text comes in as one step, and the cursor stays', () => {
    const e = rich('one\n\ntwo\n\nthree\n');
    at(e, 'two');
    const before = e.editor.state.selection.head;
    e.setText('one\n\ntwo\n\nthree more\n');
    expect(e.editor.state.selection.head).toBe(before);
    expect(edits).toBe(0);
    e.undo();
    expect(e.text()).toBe('one\n\ntwo\n\nthree\n');
  });
});

describe('plain pages', () => {
  it('find, replace and links work the same way', () => {
    const e = plain('cat [[Two]] cat\n  Cat');
    expect(e.find({ text: 'cat', matchCase: false, wholeWords: true })).toEqual({ count: 3, at: 1 });
    expect(e.findGo('previous')).toEqual({ count: 3, at: 3 });
    e.findGo(1);
    expect(e.replace('dog')).toEqual({ count: 2, at: 1 });
    expect(e.text()).toBe('dog [[Two]] cat\n  Cat');
    e.view.dispatch({ selection: { anchor: 6 } });
    expect(e.linkHere()).toBe('[[Two]]');
    e.view.dispatch({ selection: { anchor: e.view.state.doc.length } });
    e.insert(' [[Tw');
    e.insertLink(two, 4);
    expect(e.text()).toBe('dog [[Two]] cat\n  Cat [[Two]]');
    e.undo();
  });
});

describe('what opens while typing', () => {
  it('a slash, brackets or a tag, but not in ordinary writing', () => {
    expect(trigger('/', 'rich')).toEqual({ mark: '/', typed: '', back: 1 });
    expect(trigger('see /head', 'rich')).toEqual({ mark: '/', typed: 'head', back: 5 });
    expect(trigger('x [[Wave e', 'plain')).toEqual({ mark: '[[', typed: 'Wave e', back: 8 });
    expect(trigger('(#exam/20', 'plain')).toEqual({ mark: '#', typed: 'exam/20', back: 8 });
    expect(trigger('/3d', 'rich')).toEqual({ mark: '/', typed: '3d', back: 3 });
    for (const t of ['and/or', '5 / 2', '1 /2', '1 /250', 'a#b', '#1', '# ', '[x', 'a]] [b', 'https://a']) expect(trigger(t, 'rich')).toBeNull();
    expect(trigger('/', 'plain')).toBeNull();
  });
  it('the best match is first', () => {
    registerInsert({ id: 't.table', title: 'Table', words: 'grid', icon: 'table', run: vi.fn() }, { id: 't.code', title: 'Code', words: 'program table-ish', icon: 'code', order: 1, run: vi.fn() });
    expect(matching('tab').map((i) => i.id)).toEqual(['t.table', 't.code']);
    expect(matching('GRID').map((i) => i.id)).toEqual(['t.table']);
    expect(matching('zzz')).toEqual([]);
    expect(() => registerInsert({ id: 't.table', title: 'x', icon: 'code', run() {} })).toThrow('t.table');
  });
  it('knows an address when it sees one', () => {
    expect(asAddress('example.org/a b')).toBeNull();
    expect(asAddress('example.org/a?b=1')).toBe('https://example.org/a?b=1');
    expect(asAddress('https://a.b/ü')).toBe('https://a.b/%C3%BC');
    expect(asAddress('me@example.org')).toBe('mailto:me@example.org');
    for (const t of ['javascript:alert(1)', 'file:///c:/x', 'Wave equation', 'wave', '']) expect(asAddress(t)).toBeNull();
  });
});
