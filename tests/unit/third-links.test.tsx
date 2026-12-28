// @vitest-environment happy-dom
// Links and signs: nothing becomes a link by itself unless someone types or pastes an address, and a link or a style
// ends where it ends.
import { render } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useApp } from '../../src/app/insert';
import { editorOf, PageView } from '../../src/app/PageView';
import { App } from '../../src/core/app';
import { commands } from '../../src/core/commands';
import { WebHost } from '../../src/core/host';
import { fill } from '../../src/dev/sample';
import { addEditorHooks } from '../../src/editor/hooks';
import { readdress } from '../../src/editor/rich/links';
import { richEditor, type RichEditor } from '../../src/editor/rich/rich';
import type { PageContext } from '../../src/editor/types';
import { writing } from '../../src/features/writing';
import { LinkPanel, putLink } from '../../src/features/writing/link';
import { MemoryStorage } from '../../src/storage/memory';

const two = { ref: 'N/S/Two', title: 'Two', kind: 'rich' as const, id: 'k2', created: 0, modified: 0 };
const page: PageContext = { ref: () => 'N/S/One', storage: new MemoryStorage(), fileUrl: (n) => n, target: () => null, address: (p) => `../Two/page.md${p.id ? `#p=${p.id}` : ''}` };
let eds: RichEditor[] = [];
const rich = (text: string): RichEditor => { const e = richEditor({ text, page, label: 'T', onEdit: () => {} }); document.body.append(e.dom); eds.push(e); return e; };
afterEach(() => { eds.forEach((e) => e.destroy()); eds = []; });

/** Where these words end. */
const after = (e: RichEditor, words: string) => {
  let pos = -1;
  e.editor.state.doc.descendants((n, p) => { if (n.isTextblock && pos < 0 && n.textContent.includes(words)) pos = p + 1 + n.textContent.indexOf(words) + words.length; });
  expect(pos, words).toBeGreaterThan(0);
  return pos;
};
const at = (e: RichEditor, words: string) => void e.editor.commands.setTextSelection(after(e, words));
const pick = (e: RichEditor, words: string) => { const to = after(e, words); e.editor.commands.setTextSelection({ from: to - words.length, to }); };
const press = (e: RichEditor, keys: string) => {
  const p = keys.split('-'), { view } = e.editor;
  const ev = new KeyboardEvent('keydown', { key: p.at(-1)!, ctrlKey: p.includes('Mod'), shiftKey: p.includes('Shift') } as KeyboardEventInit);
  return view.someProp('handleKeyDown', (f) => f(view, ev)) ?? false;
};
/** Type like a person. ⏎ is Enter, ↵ Shift+Enter and ⌫ Backspace. */
const write = (e: RichEditor, text: string) => {
  for (const c of text) {
    const { view } = e.editor, { from, to } = view.state.selection, plain = () => view.state.tr.insertText(c, from, to);
    if (c === '⏎') press(e, 'Enter');
    else if (c === '↵') press(e, 'Shift-Enter');
    else if (c === '⌫') { if (!press(e, 'Backspace')) view.dispatch(view.state.tr.delete(from - 1, from)); }
    else if (!view.someProp('handleTextInput', (f) => f(view, from, to, c, plain))) view.dispatch(plain());
  }
};
const paste = (e: RichEditor, text: string, html = '') => void e.editor.view.dom.dispatchEvent(Object.assign(new Event('paste', { cancelable: true }), { clipboardData: { getData: (t: string) => ({ 'text/plain': text, 'text/html': html })[t] ?? '', files: [], items: [] } }));
const typed = (text: string, on = '') => { const e = rich(on); e.focus('end'); write(e, text); return e.text(); };
const pasted = (text: string, html = '') => { const e = rich(''); e.focus('end'); paste(e, text, html); return e.text(); };

const NAMES = ['# main.py\n\nWhat it does.\n', '# ASP.NET\n\nx\n', 'See main.py\n\nmore\n', '- run main.py\n- then b\n', '> README.md\n\nmore\n', 'a@b.com\n\nmore\n', 'See https://a.example/x\n\nmore\n', '# Notes about booking.com\n\n## b\n', 'See www.example.org\n\nmore\n'];

describe('nobody makes a link but the one who writes', () => {
  it.each(NAMES)('opening a page leaves it as it is: %j', (md) => {
    const e = rich(md);
    expect(e.text()).toBe(md);
    e.focus('end');
    write(e, 'x⌫');
    expect(e.text()).toBe(md);
  });
  it('a change from outside, Undo and Redo do not', () => {
    const now = 'a\n\nSee https://a.example/x\n\nand main.py\n\nb and more\n';
    const e = rich('a\n\nb\n');
    e.setText(now);
    expect(e.text()).toBe(now);
    // The words after an address go, and come back with the space.
    const u = rich('See https://a.example/x and www.example.net now\n\nx\n');
    pick(u, ' and www.example.net ');
    u.editor.commands.deleteSelection();
    const cut = u.text();
    u.undo();
    expect(u.text()).toBe('See https://a.example/x and www.example.net now\n\nx\n');
    u.editor.commands.redo();
    expect(u.text()).toBe(cut);
  });
  it('moving a paragraph and replacing words do not', () => {
    const e = rich('one\n\nSee https://a.example/x\n\ntwo\n');
    at(e, 'one');
    const { state, view } = e.editor, { doc } = state;
    view.dispatch(state.tr.replaceWith(0, doc.content.size, [doc.child(1), doc.child(0), doc.child(2)]));
    expect(e.text()).toBe('See https://a.example/x\n\none\n\ntwo\n');
    const r = rich('see https://a.example/x now\n\nx\n');
    r.find({ text: ' now', matchCase: false, wholeWords: false });
    r.replaceAll(' ');
    expect(r.text()).not.toContain('](');
  });
});

describe('typing and pasting', () => {
  it('names with a dot are not websites', () => {
    for (const t of ['self.name = name', 'open main.py and README.md now', 'ASP.NET or Socket.io,', 'booking.com ', '192.168.0.1 is it']) expect(typed(t)).not.toContain('](');
    const py = 'class A:\n    def __init__(self, name, id):\n        self.name = name\n        self.id = id\n        if os.name == "nt": pass';
    expect(pasted(py)).not.toContain('](');
    expect(pasted('this.name = event.target.id; el.style.top = doc.page')).not.toContain('](');
    expect(typed('main.py⏎x')).toBe('main.py\n\nx\n');
    expect(typed(' ', 'see main.py')).not.toContain('](');
  });
  it('addresses are', () => {
    for (const [t, href] of [['https://a.example/x', ''], ['http://a.example', ''], ['www.example.org', 'https://www.example.org'], ['me@example.org', 'mailto:me@example.org'], ['mailto:me@example.org', '']]) {
      const link = `[${t}](${href || t})`;
      expect(typed(`see ${t} now`)).toBe(`see ${link} now\n`);
      expect(typed(`see ${t}⏎now`)).toBe(`see ${link}\n\nnow\n`);
      expect(typed(`(${t}) now`)).toBe(`(${link}) now\n`);
      expect(typed(`see ${t}↵now`)).toContain(link);
      expect(pasted(t)).toBe(`${link}\n`);
      expect(pasted(`see ${t} and main.py`)).toBe(`see ${link} and main.py\n`);
    }
  });
  it('an address that is typed on after a space or a slip is one whole link', () => {
    expect(typed('https://a.example/pa ⌫th now')).toBe('[https://a.example/path](https://a.example/path) now\n');
    expect(typed('https://a.example/pahts ⌫⌫⌫⌫ths now')).toBe('[https://a.example/paths](https://a.example/paths) now\n');
    expect(typed('(https://a.example/pa ⌫th), now')).toBe('([https://a.example/path](https://a.example/path)), now\n');
    expect(typed('see https://a.example/x. Or www.example.org⏎', '')).toBe('see [https://a.example/x](https://a.example/x). Or [www.example.org](https://www.example.org)\n');
    expect(typed('www.example.com1 and git@example.org:me/x.git and <https://a.example> now')).not.toContain('](');
    const e = rich('');
    e.focus('end');
    paste(e, 'https://a.example');
    write(e, '/docs now');
    expect(e.text()).toBe('[https://a.example/docs](https://a.example/docs) now\n');
  });
  it('Undo takes the link off, then the words', () => {
    const e = rich('');
    e.focus('end');
    write(e, 'https://a.example/x ');
    expect(e.text()).toContain('](');
    e.undo();
    expect(e.text()).toMatch(/^https:\/\/a\.example\/x/);
    e.undo();
    expect(e.text().trim()).toBe('');
  });
  it('code, and links that came with it, stay as they came', () => {
    expect(pasted('', '<p>Run <code>curl https://a.example/x</code> now</p>')).toBe('Run `curl https://a.example/x` now\n');
    expect(pasted('run `curl https://a.example/x` and **see**')).toBe('run `curl https://a.example/x` and **see**\n');
    expect(pasted('', '<p><a href="https://b.example/1">https://a.example/x</a> and https://c.example too</p>')).toBe('[https://a.example/x](https://b.example/1) and [https://c.example](https://c.example) too\n');
    expect(typed('x', '```\nhttps://a.example \n```')).not.toContain('](');
  });
  it('over a selected word: a name replaces it, an address becomes its link', () => {
    for (const [what, now] of [['main.py', 'see main.py now\n'], ['new words', 'see new words now\n'], ['https://a.example/x', 'see [old.txt](https://a.example/x) now\n'], ['www.example.org', 'see [old.txt](https://www.example.org) now\n']]) {
      const e = rich('see old.txt now\n');
      pick(e, 'old.txt');
      paste(e, what);
      expect(e.text()).toBe(now);
    }
  });
});

describe('a link ends where it ends', () => {
  it.each([
    ['a page', '[Goal](../Goal/page.md#p=k2)'], ['a website', '[site](https://a.example/x)'], ['a bare address', '[https://a.example/x](https://a.example/x)'], ['a tag', '[ideas](#idea)'],
    ['one with bold in it', '[the **big** goal](u)'], ['one that ends in bold', '[the **goal**](u)'], ['one that is bold', '**[goal](u)**'], ['one that is code', '[`x`](u)'], ['one that ends in code', '[the `map`](u)'],
  ])('%s, opened again', (_what, link) => {
    const e = rich(`see ${link}\n`);
    e.focus('end');
    write(e, 's, and more');
    const plain = (rich(e.text()).editor.getJSON().content![0].content as { text: string; marks?: { type: string }[] }[]).filter((n) => !n.marks?.some((m) => m.type === 'link')).map((n) => n.text);
    expect(plain).toEqual(['see ', 's, and more']);
    expect(e.editor.state.doc.textContent).toMatch(/s, and more$/);
  });
  it('typing inside one still changes its words, also between bold and plain ones and over a part', () => {
    const e = rich('see [the **big** goal](u) now\n');
    at(e, 'the b');
    write(e, 'x');
    at(e, 'bxig');
    write(e, 'y');
    at(e, 'go');
    write(e, 'z');
    expect(e.text()).toBe('see [the **bxigy** gozal](u) now\n');
    pick(e, 'oza');
    write(e, 'oa');
    expect(e.text()).toBe('see [the **bxigy** goal](u) now\n');
  });
  it('words typed over the words of a link are its new words, and what comes behind it is not', () => {
    for (const [md, over, out] of [
      ['see [Two](../Two/page.md#p=k2) now\n', 'Two', 'see [Second one](../Two/page.md#p=k2) now\n'],
      ['see [docs](https://b.example/y) now\n', 'docs', 'see [Second one](https://b.example/y) now\n'],
      ['see [the big docs](https://b.example/y) now\n', 'docs', 'see [the big Second one](https://b.example/y) now\n'],
      ['see [docs](https://b.example/y) now\n', 'see docs', 'Second one now\n'], // more than the link
    ] as const) {
      const e = rich(md);
      pick(e, over);
      write(e, 'Second one');
      expect(e.text()).toBe(out);
      e.editor.commands.setTextSelection(1);
      at(e, 'Second one');
      write(e, 'Z');
      expect(e.text()).toBe(out.replace(/Second one(\]\([^)]*\))?/, (t) => `${t}Z`));
    }
  });
  it('the first link to a page, whose id comes a moment later', async () => {
    const bare = { ...two, id: null }, app = { withId: async () => two } as unknown as App;
    for (const next of [', then more', ') x', 's']) {
      const e = rich('see\n');
      e.focus('end');
      write(e, ' ');
      putLink(app, e, bare);
      await Promise.resolve();
      await Promise.resolve();
      write(e, next);
      expect(e.text()).toBe(`see [Two](../Two/page.md#p=k2)${next}\n`);
    }
  });
  it('and the id changes nothing for the one who is typing', () => {
    const e = rich('see [Two](../Two/page.md) and [Two](../Two/page.md "so") now\n');
    at(e, 'see T');
    e.editor.commands.toggleBold();
    readdress(e.editor.view, '../Two/page.md', '../Two/page.md#p=k2', 'Two');
    write(e, 'x');
    expect(e.text()).toBe('see [T**x**wo](../Two/page.md#p=k2) and [Two](../Two/page.md#p=k2 "so") now\n');
  });
  it('the cursor right behind it still finds it', () => {
    const e = rich('see [goal](https://a.example/x) now\n');
    for (const w of ['see ', 'see go', 'see goal']) { at(e, w); expect(e.linkHere()).toBe('https://a.example/x'); }
    at(e, 'goal n');
    expect(e.linkHere()).toBeNull();
  });
});

describe('Ctrl+click', () => {
  const click = (el: Element, type: string, more: MouseEventInit = {}) => { const ev = new MouseEvent(type, { bubbles: true, cancelable: true, ...more }); el.dispatchEvent(ev); return ev; };
  const went: string[] = [];
  addEditorHooks({ follow: (_e, href, _at, straight) => { went.push(`${href} ${straight}`); } });
  afterEach(() => { went.length = 0; });
  it('opens the link and leaves the cursor and what is selected alone', () => {
    const e = rich('First #idea line\n\nGo to [B](https://b.example) or [[C]] now\n');
    const before = e.editor.state.selection, dom = e.editor.view.dom;
    for (const el of [dom.querySelector('a')!, dom.querySelector('.wiki')!, dom.querySelector('.tag-word')!]) {
      expect(click(el, 'mousedown', { ctrlKey: true }).defaultPrevented).toBe(true); // or the editor would select the paragraph
      click(el, 'mouseup', { ctrlKey: true });
      click(el, 'click', { ctrlKey: true });
      expect(e.editor.state.selection.eq(before)).toBe(true);
    }
    expect(went).toEqual(['https://b.example true', '[[C]] true', '#idea true']);
    pick(e, 'First');
    click(dom.querySelector('a')!, 'click', { ctrlKey: true });
    expect(went).toHaveLength(4);
    click(dom.querySelector('a')!, 'click'); // someone is selecting words
    expect(went).toHaveLength(4);
  });
});

describe('after signs became a style', () => {
  it.each([
    ['see **bold** and more', 'see **bold** and more'], ['see *it* and more', 'see *it* and more'], ['see ~~no~~ and more', 'see ~~no~~ and more'], ['see `x_1` and more', 'see `x_1` and more'],
    ['see **`x_1`** and more', 'see **`x_1`** and more'], ['see ~~`x_1`~~ and more', 'see ~~`x_1`~~ and more'], ['see **use `x_1`** and more', 'see **use `x_1`** and more'],
    ['see *a **b*** and more', 'see *a **b*** and more'], ['see **a *b*** and more', null], ['see `a **b**` and more', null],
  ])('%s: the rest is ordinary', (what, md) => {
    const e = rich('');
    e.focus('end');
    write(e, what);
    const last = e.editor.state.doc.firstChild!.lastChild!;
    expect([last.text, last.marks.map((m) => m.type.name)]).toEqual([' and more', []]);
    if (md) expect(e.text()).toBe(`${md}\n`);
  });
  it('Ctrl+Z right after gives the signs back as they were typed', () => {
    for (const [what, md] of [['see **`x`**', 'see \\*\\*`x`\\*\\*'], ['see *a **b***', 'see \\*a **b**\\*'], ['see ~~a~~', null], ['see `a`', null]] as const) {
      const e = rich('');
      e.focus('end');
      write(e, what);
      press(e, 'Mod-z');
      if (md) expect(e.text()).toBe(`${md}\n`);
      else expect(e.editor.state.doc.textContent).toBe(what);
      write(e, ' x');
      expect(e.editor.state.doc.firstChild!.lastChild!.marks).toEqual([]);
    }
  });
  it('a style that was turned on with its keys goes on', () => {
    const e = rich('');
    e.focus('end');
    e.editor.commands.toggleBold();
    write(e, 'see *it* and');
    expect(e.text()).toBe('**see *it* and**\n');
  });
});

describe('in the app', () => {
  let box: HTMLElement, app: App, ed: RichEditor;
  const draw = () => render(<>{app.tabs.value.map((t) => <PageView key={t.key} app={app} tab={t} />)}{app.panel.value === 'link' && <LinkPanel app={app} />}</>, box);
  beforeEach(async () => {
    const s = new MemoryStorage();
    await fill(s);
    app = new App(s, new WebHost());
    await app.start();
    useApp(app);
    if (!commands().some((c) => c.id === 'write.follow')) writing(app);
    box = document.body.appendChild(document.createElement('div'));
    await app.openPage('Physics/Waves/Wave equation');
    await vi.waitFor(() => { draw(); expect(editorOf(app.active.value)?.kind).toBe('rich'); });
    ed = editorOf(app.active.value) as RichEditor;
  });
  afterEach(() => { app.panel.value = null; render(null, box); box.remove(); });
  it('a page chosen after [[: what comes next is ordinary, for one that is there and for a new one', async () => {
    for (const title of ['Doppler effect', 'Not there yet']) {
      ed.setText('see\n');
      ed.focus('end');
      write(ed, ` [[${title}⏎`);
      write(ed, 'and words');
      await vi.waitFor(() => expect(ed.text()).toMatch(new RegExp(`^see \\[${title}\\]\\([^)]+#p=[\\w-]+\\)and words\\n$`)));
      write(ed, ' too');
      expect(ed.text()).toMatch(/\)and words too\n$/);
    }
  });
  it('Ctrl+L right behind a link is about that link', () => {
    ed.setText('see [goal](https://a.example/x) now\n');
    const offered = () => { app.panel.value = 'link'; draw(); const t = document.body.textContent; app.panel.value = null; draw(); return t; };
    for (const w of ['see go', 'see goal']) { at(ed, w); expect(offered()).toContain('Remove the link'); }
    at(ed, 'goal n');
    expect(offered()).not.toContain('Remove the link');
  });
});
