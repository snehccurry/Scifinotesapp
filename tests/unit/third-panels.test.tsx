// @vitest-environment happy-dom
// Panels and the find bar: the keyboard and the cursor come back to where they were, and no found word is typed over.
import { TextSelection } from '@tiptap/pm/state';
import { render } from 'preact';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Dialog } from '../../src/app/Dialog';
import { showMenu } from '../../src/app/Menu';
import { editorOf } from '../../src/app/PageView';
import { Shell } from '../../src/app/Shell';
import { App } from '../../src/core/app';
import { registerAppCommands } from '../../src/core/app-commands';
import { handleKey } from '../../src/core/commands';
import { toMatch } from '../../src/core/find';
import { WebHost } from '../../src/core/host';
import { plainEditor, type PlainEditor } from '../../src/editor/plain/plain';
import { richEditor, type RichEditor } from '../../src/editor/rich/rich';
import type { EditorOptions, PageEditor } from '../../src/editor/types';
import { search } from '../../src/features/search';
import { closeFind, find } from '../../src/features/search/find';
import { writing } from '../../src/features/writing';
import { MemoryStorage } from '../../src/storage/memory';

const LAST = 'last line\n';
const PAGES: Record<string, string> = {
  Words: `first\n\n${LAST}`, 'To do': `- [ ] first\n\n${LAST}`, Code: `\`\`\`\nfirst\n\`\`\`\n\n${LAST}`, Html: `<div>x</div>\n\n${LAST}`,
  Table: `| a | b |\n| --- | --- |\n| c | d |\n\n${LAST}`, Line: `---\n\n${LAST}`, Empty: '',
  Alpha: 'a glass here\n\nend\n', Bravo: 'my important glass of water\n\nand a glass more\n', Plain: 'my glass\nand a glass more\n',
};
const at = (name: string) => `Lab/Waves/${name}${name === 'Plain' ? '.txt' : ''}`;
let s: MemoryStorage, app: App, box: HTMLElement;
const $ = <T extends HTMLElement = HTMLElement>(css: string) => box.querySelector<T>(css)!;
const key = (k: string, o: KeyboardEventInit = {}) => { const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }); (document.activeElement ?? document.body).dispatchEvent(e); return e; };
const wait = (ms = 60) => new Promise((r) => setTimeout(r, ms));
const here = () => editorOf(app.active.value)!;
const rich = () => here() as RichEditor;
const inPage = () => here().dom.contains(document.activeElement);
const inFind = () => document.activeElement?.closest('.find-bar') !== null;
const open = async (...names: string[]) => {
  for (const n of names) {
    await app.openPage(at(n), { newTab: true });
    await vi.waitFor(() => expect(inPage()).toBe(true));
    here().focus('start'); // not where an earlier test left it
  }
};
/** What a key does: the letters come in at the cursor, in place of what is selected. */
const type = (ed: PageEditor, text: string) => {
  if (ed.kind === 'rich') { const { view } = (ed as RichEditor).editor; view.dispatch(view.state.tr.insertText(text)); } else { const { view } = ed as PlainEditor; view.dispatch(view.state.replaceSelection(text)); }
};
const count = () => $('.page:not([hidden]) .find-bar output').textContent;
/** Ctrl+F, and these words in the field. */
const look = async (text: string, places: string) => {
  key('f', { ctrlKey: true });
  await vi.waitFor(() => expect(inFind()).toBe(true));
  const field = document.activeElement as HTMLInputElement;
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await vi.waitFor(() => expect(count()).toBe(places));
};

beforeAll(async () => {
  const show = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function () { show.call(this); (this.querySelector<HTMLElement>('[autofocus]') ?? this.querySelector<HTMLElement>('input, button'))?.focus(); };
  s = new MemoryStorage();
  const waves = await s.createSection(await s.createNotebook('Lab'), 'Waves');
  for (const [n, text] of Object.entries(PAGES)) await s.createPage(waves, n, n === 'Plain' ? 'plain' : 'rich', text);
  app = new App(s, new WebHost());
  registerAppCommands(app);
  [writing, search].forEach((f) => f(app));
  await app.start();
  box = document.body.appendChild(document.createElement('div'));
  render(<Shell app={app} />, box);
  addEventListener('keydown', (e) => { if (!document.querySelector('dialog[open]')) handleKey(e); }, true);
});
beforeEach(async () => {
  closeFind(app);
  find.value = { ...find.value, replace: false, text: '', by: '' };
  app.panel.value = null;
  for (const t of [...app.tabs.value]) await app.closeTab(t.key);
  for (const [n, text] of Object.entries(PAGES)) await s.savePage(at(n), text, null);
  (document.activeElement as HTMLElement | null)?.blur();
  await wait(10);
});
afterAll(() => { render(null, box); box.remove(); });

const ctx = { ref: () => 'N/S/P', storage: new MemoryStorage(), fileUrl: (n: string) => n, target: () => null, address: () => '' };

describe('the way back into a page', () => {
  /** What the browser does: the words have no cursor while a field in a panel has the keyboard. Later it finds one at the
   * beginning of the page, or none at all. */
  const noCursor = () => getSelection()!.removeAllRanges(), wrongCursor = () => getSelection()!.collapse(rich().editor.view.dom, 0);
  const cursor = () => { const g = getSelection()!; return g.rangeCount ? `${g.anchorNode!.textContent}|${g.anchorOffset}` : 'none'; };
  for (const name of ['Words', 'To do', 'Code', 'Html', 'Table', 'Line']) {
    const lose = ['To do', 'Code', 'Html'].includes(name) ? noCursor : wrongCursor;
    it(`from a panel and from a menu, on a page that begins with: ${name}`, async () => {
      await open(name);
      rich().focus('end');
      const was = cursor(), own = document.body.appendChild(document.createElement('div'));
      expect(was).toBe('last line|9');
      render(<Dialog title="Test" onClose={() => {}}><input /></Dialog>, own);
      expect(inPage()).toBe(false);
      lose();
      render(null, own);
      own.remove();
      expect([inPage(), cursor()]).toEqual([true, was]); // at once, before the next key
      showMenu($('.page:not([hidden]) .page-title'), 'Test', [{ label: 'Do it', run() {} }]);
      await vi.waitFor(() => expect(document.activeElement?.textContent).toBe('Do it'));
      lose();
      key('Escape');
      expect([inPage(), cursor()]).toEqual([true, was]);
    });
  }
  it('when the page itself is given the keyboard, by whatever it may be', async () => {
    for (const name of ['To do', 'Empty']) {
      await open(name);
      const { dom } = rich().editor.view;
      dom.blur();
      noCursor();
      dom.focus();
      expect(getSelection()!.rangeCount, name).toBe(1);
      expect(dom.contains(getSelection()!.anchorNode)).toBe(true);
    }
  });
  it('to a field, such as the title, as before', async () => {
    await open('To do');
    const title = $('.page:not([hidden]) .page-title');
    title.focus();
    app.panel.value = 'shortcuts';
    await vi.waitFor(() => expect($('dialog')).toBeTruthy());
    app.panel.value = null;
    await vi.waitFor(() => expect($('dialog')).toBeNull());
    expect(document.activeElement).toBe(title);
  });
});

describe('Ctrl+Home', () => {
  // The browser stays where it is on such a page, so there is nothing to see of that here: the editor has to do it.
  it.each([['a box to tick', '- [ ] milk\n- [ ] bread\n', 3], ['code', '```\nx = 1\n```\n\nmore\n', 1], ['words', 'one\n\ntwo\n', 1]])('goes to the first word of a page that begins with %s', (_name, text, top) => {
    const e = richEditor({ text, label: 'Page text', page: ctx, onEdit() {} }), { view } = e.editor;
    const press = (o: KeyboardEventInit) => view.someProp('handleKeyDown', (f) => f(view, new KeyboardEvent('keydown', { key: 'Home', ctrlKey: true, ...o })));
    e.focus('end');
    const { from } = view.state.selection;
    expect(press({ shiftKey: true })).toBe(true);
    expect([view.state.selection.anchor, view.state.selection.head]).toEqual([from, top]);
    expect(press({})).toBe(true);
    expect([view.state.selection.from, view.state.selection.to]).toEqual([top, top]);
    e.destroy();
  });
});

describe('a click beside a panel', () => {
  const press = (on: Element) => on.dispatchEvent(new Event('pointerdown', { bubbles: true })), up = (on: Element) => on.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  it('closes it when the button is up again, so that nothing of the click reaches what lies behind', async () => {
    await open('Words');
    app.panel.value = 'palette';
    await vi.waitFor(() => expect($('dialog')).toBeTruthy());
    press($('dialog'));
    await wait(20);
    expect($('dialog'), 'still there while the button is down').toBeTruthy();
    up($('dialog'));
    await vi.waitFor(() => expect($('dialog')).toBeNull());
    expect(inPage()).toBe(true);
  });
  it('is not one when it began inside, as when words in the field are selected with the mouse', async () => {
    await open('Words');
    app.panel.value = 'palette';
    await vi.waitFor(() => expect($('dialog input')).toBeTruthy());
    press($('dialog input'));
    up($('dialog'));
    up($('dialog input'));
    await wait(20);
    expect($('dialog')).toBeTruthy();
  });
});

describe('finding in both kinds of page', () => {
  const text = 'one glass\n\ntwo glass\n\nthree glass\n', o = (): EditorOptions => ({ text, label: 'Page text', page: ctx, onEdit() {} });
  const q = (t: string) => ({ text: t, matchCase: false, wholeWords: false });
  const put = (ed: PageEditor, word: string) => {
    if (ed.kind === 'plain') return ed.setCursor(ed.text().indexOf(word));
    (ed as RichEditor).editor.state.doc.descendants((n, pos) => { const i = n.isText ? n.text!.indexOf(word) : -1; if (i >= 0) ed.setCursor(pos + i); });
  };
  for (const [kind, make] of [['rich', richEditor], ['plain', plainEditor]] as const) {
    const ed = () => { const e: PageEditor = make(o()); document.body.append(e.dom); return e; };
    it(`${kind}: looking leaves the cursor alone, going puts it behind the word`, () => {
      const e = ed();
      put(e, 'two');
      const was = e.cursor();
      expect(e.find(q('gl'))).toEqual({ count: 3, at: 2 });
      expect(e.find(q('glass'))).toEqual({ count: 3, at: 2 });
      expect([e.cursor(), e.selection()]).toEqual([was, '']);
      expect(e.findGo('next')).toEqual({ count: 3, at: 3 });
      type(e, 'es');
      expect(e.text()).toBe(text.replace('three glass', 'three glasses'));
      expect(e.findGo(1)).toEqual({ count: 3, at: 1 });
      type(e, 'es');
      expect(e.text()).toContain('one glasses\n');
      // More letters of the word the cursor stands behind: it is still that one.
      e.findGo(2);
      expect(e.find(q('glas'))).toEqual({ count: 3, at: 2 });
    });
    it(`${kind}: another page only shows its matches; the next step goes on from the cursor`, () => {
      for (const [to, n] of [['next', 2], ['previous', 1]] as const) {
        const e = ed();
        put(e, 'two');
        const was = e.cursor();
        expect(e.find(q('glass'), true)).toEqual({ count: 3, at: 0 });
        expect(e.cursor()).toBe(was);
        expect(e.findGo(to)).toEqual({ count: 3, at: n });
      }
    });
    it(`${kind}: Replace changes the lit word, wherever the cursor is, and never one that was not shown`, () => {
      const e = ed();
      e.find(q('glass'));
      e.findGo(2);
      expect(e.find(q('glass')), 'asked again, it stays').toEqual({ count: 3, at: 2 });
      put(e, 'one');
      expect(e.replace('cup')).toEqual({ count: 2, at: 2 });
      expect(e.text()).toBe(text.replace('two glass', 'two cup'));
      expect(e.replace('mug')).toEqual({ count: 1, at: 1 });
      expect(e.text()).toBe('one glass\n\ntwo cup\n\nthree mug\n');
      e.find(null);
      expect(e.find(q('glass'), true)).toEqual({ count: 1, at: 0 });
      expect(e.replace('jar'), 'first it shows which one').toEqual({ count: 1, at: 1 });
      expect(e.text()).toContain('one glass');
      e.replace('jar');
      expect(e.text()).toContain('one jar');
    });
  }
  it('goes round at both ends, and to a number that is there', () => {
    const list = [{ from: 2, to: 4 }, { from: 6, to: 8 }];
    expect([toMatch(list, 1, 'next', 0), toMatch(list, 0, 'previous', 0), toMatch(list, -1, 'next', 9), toMatch(list, -1, 'previous', 1), toMatch(list, -1, 'previous', 6), toMatch(list, 0, 9, 0), toMatch(list, 0, 0, 0)]).toEqual([0, 1, 0, 1, 0, 1, 0]);
  });
});

describe('the find bar when another page comes', () => {
  for (const name of ['Bravo', 'Plain']) {
    it(`leaves the cursor where it was on ${name}, so the next letters replace nothing`, async () => {
      await open(name, 'Alpha');
      await look('glass', '1 of 1');
      key('Tab', { ctrlKey: true });
      await vi.waitFor(() => expect(inPage()).toBe(true));
      await vi.waitFor(() => expect(count()).toBe('– of 2'));
      expect($('.page:not([hidden]) .page-body').querySelectorAll('.found')).toHaveLength(2);
      // happy-dom tells a plain page of its own selection in the middle of a change, which no browser does.
      if (name === 'Plain') (document.activeElement as HTMLElement).blur();
      type(here(), 'New ');
      expect(here().text()).toBe(`New ${PAGES[name]}`);
      key('F3');
      await vi.waitFor(() => expect(count()).toBe('1 of 2'));
      type(here(), 'es');
      expect(here().text()).toBe(`New ${PAGES[name].replace('glass', 'glasses')}`);
    });
  }
  it('goes to no match there either when the last letter was typed right before', async () => {
    await open('Bravo', 'Alpha');
    await look('glas', '1 of 1');
    find.value = { ...find.value, text: 'glass' };
    key('Tab', { ctrlKey: true });
    await vi.waitFor(() => expect(count()).toBe('– of 2'));
    await wait();
    expect(count()).toBe('– of 2');
  });
  it('stays at its place when some other tab is closed', async () => {
    await open('Alpha', 'Bravo');
    await look('glass', '1 of 2');
    key('Enter');
    await vi.waitFor(() => expect(count()).toBe('2 of 2'));
    await app.closeTab(app.tabs.value[0].key);
    await wait();
    expect(count()).toBe('2 of 2');
    expect($('.page:not([hidden]) .page-body').querySelectorAll('.is-now')).toHaveLength(1);
  });
  it('keeps the keyboard of someone who is typing in it, with the letters so far', async () => {
    for (const label of ['Find in this page', 'Replace with']) {
      await open('Bravo', 'Alpha');
      await look('glass', '1 of 1');
      find.value = { ...find.value, replace: true, by: 'mug' };
      await vi.waitFor(() => expect($('[aria-label="Replace with"]')).toBeTruthy());
      const field = $<HTMLInputElement>(`input[aria-label="${label}"]`);
      field.focus();
      field.setSelectionRange(2, 2);
      await app.openPage(at('Bravo'), { stay: true }); // the page does not ask for the keyboard
      await vi.waitFor(() => expect(count()).toBe('– of 2'));
      const now = document.activeElement as HTMLInputElement;
      expect(now).not.toBe(field);
      expect([now.getAttribute('aria-label'), now.value, now.selectionStart, now.selectionEnd]).toEqual([label, label === 'Replace with' ? 'mug' : 'glass', 2, 2]);
      closeFind(app);
      for (const t of [...app.tabs.value]) await app.closeTab(t.key);
    }
  });
  it('a place chosen in "Search all pages" is lit, with the cursor behind it, and Replace changes that one', async () => {
    await open('Alpha');
    key('F', { ctrlKey: true, shiftKey: true });
    await vi.waitFor(() => expect($('dialog input')).toBeTruthy());
    const field = $<HTMLInputElement>('dialog input');
    field.value = 'glass';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    const lines = () => [...box.querySelectorAll<HTMLElement>('.found-page')].find((p) => p.querySelector('b')!.textContent === 'Bravo')?.querySelectorAll<HTMLElement>('.hit');
    await vi.waitFor(() => expect(lines()).toHaveLength(2));
    lines()![1].click();
    await vi.waitFor(() => expect(count()).toBe('2 of 2'));
    await wait();
    expect([count(), inPage(), here().selection()]).toEqual(['2 of 2', true, '']);
    type(here(), 'es');
    expect(here().text()).toBe(PAGES.Bravo.replace('a glass', 'a glasses'));
    expect($('.page:not([hidden]) .is-now').textContent).toBe('glass');
    expect(here().replace('mug')).toEqual({ count: 1, at: 1 });
    expect(here().text()).toBe(PAGES.Bravo.replace('a glass', 'a muges'));
  });
});

describe('the bar over selected words', () => {
  const bar = () => box.querySelector('[role=toolbar][aria-label="Style of the selected words"]'), line = () => bar()?.querySelector('[title="Style of the line"]');
  const find = (word: string) => { let p = 0; rich().editor.state.doc.descendants((n, pos) => { if (n.isText && n.text === word) p = pos; }); return p; };
  const select = async (from: number, to: number) => {
    const { view } = rich().editor;
    rich().focus();
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)));
    await vi.waitFor(() => expect(bar()).toBeTruthy());
  };
  it('offers no heading, list, quote or code inside a table, where they do nothing', async () => {
    await open('Table');
    await select(find('c'), find('c') + 1);
    expect(line()).toBeNull();
    expect([...bar()!.querySelectorAll('button')].map((b) => b.getAttribute('aria-label'))).toEqual(['Bold', 'Italic', 'Crossed out', 'Code words', 'Link']);
    await select(find('last line'), find('last line') + 4);
    expect(line()).toBeTruthy();
  });
});
