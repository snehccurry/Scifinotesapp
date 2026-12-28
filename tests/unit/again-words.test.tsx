// @vitest-environment happy-dom
// The words on a page: whatever another program wrote comes back as it was, and typing, pasting and the menus never
// take anything away that nobody asked to lose.
import { render } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { insertGroups, insertInto, useApp } from '../../src/app/insert';
import { editorOf, PageView } from '../../src/app/PageView';
import { App } from '../../src/core/app';
import { commands } from '../../src/core/commands';
import { WebHost } from '../../src/core/host';
import { fill } from '../../src/dev/sample';
import { richEditor, type RichEditor } from '../../src/editor/rich/rich';
import type { PageContext } from '../../src/editor/types';
import { writing } from '../../src/features/writing';
import { MemoryStorage } from '../../src/storage/memory';

const page: PageContext = { ref: () => 'N/S/One', storage: new MemoryStorage(), fileUrl: (n) => n, target: () => null, address: () => '../Two/page.md#p=k2' };
const two = { ref: 'N/S/Two', title: 'Two', kind: 'rich' as const, id: 'k2', created: 0, modified: 0 };
let eds: RichEditor[] = [];
const rich = (text: string): RichEditor => { const e = richEditor({ text, page, label: 'T', onEdit: () => {} }); document.body.append(e.dom); eds.push(e); return e; };
afterEach(() => { eds.forEach((e) => e.destroy()); eds = []; });

/** Put the cursor after these words. */
const at = (e: RichEditor, words: string) => {
  let pos = -1;
  e.editor.state.doc.descendants((n, p) => { if (n.isText && n.text!.includes(words) && pos < 0) pos = p + n.text!.indexOf(words) + words.length; });
  expect(pos, words).toBeGreaterThan(0);
  e.editor.commands.setTextSelection(pos);
};
const press = (e: RichEditor, keys: string) => {
  const p = keys.split('-'), { view } = e.editor, key = p.at(-1)!;
  const ev = new KeyboardEvent('keydown', { key, keyCode: /^\d$/.test(key) ? key.charCodeAt(0) : 0, ctrlKey: p.includes('Mod'), shiftKey: p.includes('Shift'), altKey: p.includes('Alt') } as KeyboardEventInit);
  return view.someProp('handleKeyDown', (f) => f(view, ev)) ?? false;
};
/** Type like a person. ⏎ is Enter, ↵ Shift+Enter, ⇥ Tab and ⇤ Shift+Tab. */
const write = (e: RichEditor, text: string) => {
  const keys: Record<string, string> = { '⏎': 'Enter', '↵': 'Shift-Enter', '⇥': 'Tab', '⇤': 'Shift-Tab' };
  for (const c of text) {
    if (keys[c]) { press(e, keys[c]); continue; }
    const { view } = e.editor, { from, to } = view.state.selection, plain = () => view.state.tr.insertText(c, from, to);
    if (!view.someProp('handleTextInput', (f) => f(view, from, to, c, plain))) view.dispatch(plain());
  }
};
/** Ctrl+V of plain text. */
const paste = (e: RichEditor, text: string, html = '') => void e.editor.view.dom.dispatchEvent(Object.assign(new Event('paste', { cancelable: true }), { clipboardData: { getData: (t: string) => ({ 'text/plain': text, 'text/html': html })[t] ?? '', files: [], items: [] } }));
/** Open a page, type one letter, take it away again: what is in the file then. */
const touched = (md: string) => {
  const e = rich(md);
  e.focus('end');
  write(e, 'x');
  e.editor.commands.undo();
  return e.text();
};
const shown = (e: RichEditor) => e.editor.state.doc.textBetween(0, e.editor.state.doc.content.size, '|', (n) => (n.type.name === 'hardBreak' ? '/' : ''));
const dots = (t: string) => t.replace(/\u00a0/g, '·');

describe('a page from another program', () => {
  it.each([
    ['a link on code', 'See [`print()`](https://docs.example/print) now.\n'],
    ['a link on code and words', 'It is [the `map` type](https://docs.example/map) here, and [**bold** `x` ](u) too\n'],
    ['bold code', 'Use **`x`** and **a `b` c**\n'],
    ['formulas', '$v = \\frac{ds}{dt}$ and $a_1 * b_2$, also $x_1$, $[a](b)$ and $\\{x\\}$.\n'],
    ['a formula on lines of its own', '$$\n\\begin{aligned}\na &= b_1 * c_2 \\\\\n  + d\n- e\n=\n\\end{aligned}\n$$\n\nafter\n'],
    ['a formula with empty lines', '$$\na_1\n\n* b_1\n$$\n'],
    ['formulas in other places', '# About $a_1*b_1$\n\n> $$x_1 * y_1$$\n\n- so $\\alpha$\n- $$\n  \\beta\n  $$\n'],
    ['footnotes', 'Known[^1] and [^long-note].\n\n[^1]: The first, with *words*.\n\n[^long-note]: The second.\n\n    With more under it.\n'],
    ['call-outs', '> [!note] Remember\n> this\n\n> [!warning]- Shut\n> that\n'],
    ['a footnote and a call-out in the words of a link', '[see [^1] there](u) and [a [!b] c](v)\n'],
    ['a page link in the words of a link', '[see [[Wave]] now](https://a.example) too\n'],
    ['a picture with more than a name', '![x](files/my%20sea.png#left)\n\n![x](files/a.png?big)\n'],
    ['boxes with other signs', '- [-] dropped\n- [/] half\n- [?] what\n'],
    ['a link to a file here', '[the plan](file:///C:/My%20Files/plan.pdf)\n'],
    ['a link without words', 'x [](https://a.example) y\n'],
    ['breaks inside a paragraph', 'one\ntwo  \nthree\\\nfour\n  five  \n  b\n    c\n'],
    ['two lists of the same kind', '- a\n- b\n\n* c\n* d\n\n1. a\n2. b\n\n1) c\n2) d\n'],
    ['a code block with a sign in its name', '~~~a`b\nx\n~~~\n'],
    ['prices', 'It costs $5 and $10, or 7$ and 8$. US$3 to US$4.\n'],
  ])('%s: one letter typed and taken away changes nothing', (_what, md) => {
    expect(touched(md)).toBe(md);
  });
  it.each([[1, ' $$'], [3, ' $$'], [5, ' $$'], [1, '\u00a0$$']])('spaces that are typed before a formula on lines of its own leave it whole (%i of “%s”)', (n, sign) => {
    for (const above of ['', 'words\n']) {
      const e = rich(`${above}$$\na_1 &= b \\\\\n + c\n- d\n$$\n`);
      e.focus('start');
      if (above) { at(e, 'words'); e.editor.commands.setTextSelection(e.editor.state.selection.from + 1); }
      write(e, sign[0].repeat(n));
      const again = rich(e.text());
      expect(dots(shown(again)).replace(/·/g, ' ')).toBe(dots(shown(e)).replace(/·/g, ' '));
      expect(shown(e)).toContain('b \\\\/ + c/- d/$$');
      expect(rich(again.text()).text()).toBe(e.text());
    }
  });
  it('prices are ordinary words, and signs between them still count', () => {
    const e = rich('costs $5 and **not** $10, *or* $20\n'), marks: string[] = [];
    e.editor.state.doc.descendants((n) => { if (n.isText) marks.push(...n.marks.map((m) => `${m.type.name} ${n.text}`)); });
    expect(marks).toEqual(['bold not', 'italic or']);
  });
  it('a row with more cells than the head makes the table wider', () => {
    expect(touched('| Name | Phone |\n|---|---|\n| Bob | 123 | call after 5 |\n')).toBe('| Name | Phone |              |\n| ---- | ----- | ------------ |\n| Bob  | 123   | call after 5 |\n');
    expect(touched('| a |\n| - |\n| 1 | | 3 | |\n')).toContain('| 1   |     | 3   |');
    expect(touched('> | a |\n> | - |\n> | 1 | 2 |\n')).toContain('| 1   | 2   |');
  });
  it('a pipe inside code in a cell stays there, and every cell after it too', () => {
    const e = rich('| Code | Means |\n|---|---|\n| `a|b` | a or b |\n| `c\\|d` | c or d |\n'), cells: string[] = [];
    e.editor.state.doc.descendants((n) => { if (n.type.name === 'tableCell') cells.push(n.textContent); });
    expect(cells).toEqual(['a|b', 'a or b', 'c|d', 'c or d']);
    const once = touched(e.text());
    expect(once).toBe(e.text());
    expect(rich(once).editor.getJSON()).toEqual(e.editor.getJSON());
  });
  it('__bold__ in a file is still bold, and a name typed here is written so that it stays a name', () => {
    expect(rich('__bold__ words\n').text()).toBe('**bold** words\n');
    const e = rich('');
    write(e, 'def __init__(self):');
    expect(shown(rich(e.text()))).toBe('def __init__(self):');
  });
  it('bold inside bold is bold to its end', () => {
    expect(rich('**Note:**text and text**Note:** and *a *b* c* d\n').text()).toBe('**Note:text and textNote:** and *a b c* d\n');
  });
  it('pages of odd pieces, made at random, say the same after two savings', () => {
    let seed = 20;
    const rnd = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    const pick = (l: string[]) => l[rnd(l.length)];
    const words = ['a', 'b c', 'x_1', '$', '$$', '$x$', '$a * b$', '$\\frac{a}{b}$', '$$x^2$$', '$5', '6$', '[^1]', '[!note]', '**b**', '*i*', '~~s~~', '`c`', '`a|b`', '`', '**', '*', '_', '[', ']', '[l](u)', '[`c`](u)', '[](u)', '[a [^1] b](u)', '[f](file:///C:/x)', '\\', '\\*', '|', ':', '=', '+', '-', '#', '>', '1.', '<b>', '&amp;', '!', '![i](u)', '[[W]]', '(', ')', '.'];
    const starts = ['', '', '', '', '- ', '* ', '1. ', '1) ', '> ', '# ', '    ', '  ', '$$', '```', '- [ ] ', '| ', '---', '[^1]: ', '> [!note] ', '  - ', '<div>', '= b'], ends = ['', '', '', ' ', '  ', '\\', ' |'];
    const { codec } = rich('');
    for (let i = 0; i < 4000; i++) {
      const from = `${Array.from({ length: 1 + rnd(6) }, () => (rnd(4) ? pick(starts) + Array.from({ length: rnd(5) }, () => pick(words)).join(pick(['', ' '])) + pick(ends) : '')).join('\n')}\n`;
      const once = codec.serialize(codec.parse(from));
      expect(codec.serialize(codec.parse(once)), `page ${i}\n${from}`).toBe(once);
    }
  });
});

describe('lists that stand under each other', () => {
  const kinds = (e: RichEditor) => { const l: string[] = []; e.editor.state.doc.forEach((n) => { l.push(`${n.type.name} ${n.childCount}`); }); return l; };
  it('stay two lists after the words between them are gone', () => {
    const e = rich('1. a\n2. b\n\nmid\n\n1. c\n2. d\n\nend\n');
    let from = 0;
    e.editor.state.doc.forEach((n, pos) => { if (n.textContent === 'mid') from = pos; });
    e.editor.view.dispatch(e.editor.state.tr.delete(from, from + 5));
    expect(kinds(e)).toEqual(['orderedList 2', 'orderedList 2', 'paragraph 1']);
    const again = rich(e.text());
    expect(kinds(again)).toEqual(['orderedList 2', 'orderedList 2', 'paragraph 1']);
    expect(again.text()).toBe(e.text());
  });
  it('and so do three with dots, also inside an item', () => {
    const md = '- a\n\n* b\n\n- c\n  1. d\n\n  1) e\n\nend\n', e = rich(md);
    expect(kinds(e)).toEqual(['bulletList 1', 'bulletList 1', 'bulletList 1', 'paragraph 1']);
    expect(rich(e.text()).editor.getJSON()).toEqual(e.editor.getJSON());
  });
});

describe('pasting', () => {
  const CODE = '# area of a circle\nclass Circle:\n    def __init__(self, r):\n        self.r = r\n    def area(self):\n        return 3.14 * self.r ** 2';
  it('a program keeps its indents and its signs, also with a comment at the start of a line', () => {
    const e = rich('');
    paste(e, CODE);
    expect(shown(e)).toBe(CODE.replace(/\n/g, '/'));
    expect(dots(e.text()).split('\n').slice(0, 3)).toEqual(['\\# area of a circle\\', 'class Circle:\\', '····def \\_\\_init\\_\\_(self, r):\\']);
    expect(shown(rich(e.text()))).toBe(CODE.replace(/\n/g, '/'));
    for (const t of ['# go\nfor x in y:\n    run[i](x)', 'import os\n# where\nprint(os.getcwd())', 'server:\n  # which port\n  port: 80', '# sizes\nif (a) {\n  b();\n}']) {
      const p = rich('');
      paste(p, t);
      expect(shown(p)).toBe(t.replace(/\n/g, '/'));
    }
  });
  it('Markdown is still read, and the spaces before its ordinary lines stay', () => {
    const e = rich('');
    paste(e, '# Title\n\nfirst\n  second\n\n- a\n- b\n\nTo do:\n- c');
    expect(e.text()).toBe('# Title\n\nfirst\n  second\n\n- a\n- b\n\nTo do:\n- c\n'.replace('To do:\n- c', 'To do:\n\n- c'));
    const code = rich('');
    paste(code, 'Look:\n\n```python\n# a\nif x:\n    y()\n```');
    expect(code.text()).toBe('Look:\n\n```python\n# a\nif x:\n    y()\n```\n');
  });
  it('the plain way reads no signs at all', () => {
    const e = rich('');
    e.editor.view.pasteText('# a **b** *c* `d` ~~e~~ def __init__(self)\n- x\n- y');
    expect(e.editor.state.doc.childCount).toBe(1);
    e.editor.state.doc.descendants((n) => { expect(n.marks).toHaveLength(0); });
    expect(shown(e)).toBe('# a **b** *c* `d` ~~e~~ def __init__(self)/- x/- y');
    expect(shown(rich(e.text()))).toBe(shown(e));
  });
  it('code gets a link, and a link code, without losing the other', () => {
    const e = rich('see `print()` and [a map](https://docs.example/map) now\n');
    e.editor.chain().setTextSelection({ from: 5, to: 12 }).setMark('link', { href: 'https://docs.example/print' }).run();
    at(e, 'a map');
    e.editor.chain().extendMarkRange('link').toggleCode().run();
    expect(e.text()).toBe('see [`print()`](https://docs.example/print) and [`a map`](https://docs.example/map) now\n');
  });
  it('a link on code from a web page stays a link', () => {
    const e = rich('');
    paste(e, 'print', '<p>See <a href="https://docs.example/print"><code>print()</code></a> now</p>');
    expect(e.text()).toBe('See [`print()`](https://docs.example/print) now\n');
  });
});

describe('typing', () => {
  it('two low lines are part of a name, two stars are bold', () => {
    const e = rich('');
    write(e, 'def __init__(self, r): and **big**');
    expect(e.text()).toBe('def \\_\\_init\\_\\_(self, r): and **big**\n');
  });
  it('Shift+Enter keeps the indent, and goes one deeper after a colon', () => {
    const e = rich('');
    write(e, 'for x in y:⏎if x:↵go()↵on()');
    expect(dots(e.text())).toBe('for x in y:\n\n····if x:\\\n········go()\\\n········on()\n');
    const plain = rich('');
    write(plain, 'a↵b');
    expect(plain.text()).toBe('a\\\nb\n');
  });
  it('a list, a heading or a quote begins at its own edge, whichever way it is made', () => {
    for (const [keys, sign] of [['Mod-Shift-9', '- [ ] '], ['Mod-Shift-8', '- '], ['Mod-Shift-7', '1. '], ['Mod-Alt-1', '# ']]) {
      const empty = rich('');
      write(empty, 'Homework:⏎');
      expect(press(empty, keys), keys).toBe(true);
      write(empty, 'read');
      expect(empty.text(), keys).toBe(`Homework:\n\n${sign}read\n`);
      const words = rich('');
      write(words, 'Homework:⏎read');
      press(words, keys);
      expect(words.text(), keys).toBe(`Homework:\n\n${sign}read\n`);
    }
    for (const typed of ['- ', '1. ', '# ', '> ', '[] ']) {
      const e = rich('');
      write(e, `Homework:⏎${typed}read`);
      expect(e.text(), typed).toBe(`Homework:\n\n${typed === '[] ' ? '- [ ] ' : typed}read\n`);
    }
    const quote = rich('for x in y:\n\n\u00a0\u00a0\u00a0\u00a0if x:\n\n\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0go()\n');
    quote.editor.commands.setTextSelection({ from: 14, to: quote.editor.state.doc.content.size - 1 });
    quote.editor.commands.toggleBlockquote();
    expect(dots(quote.text())).toBe('for x in y:\n\n> if x:\n>\n> ····go()\n');
  });
  it('code that becomes a list keeps its lines and their signs', () => {
    for (const keys of ['Mod-Shift-8', 'Mod-Shift-7', 'Mod-Shift-9']) {
      const e = rich('```python\nif x:\n    y()\n- z\n1. w\n```\n');
      at(e, 'if');
      press(e, keys);
      expect(e.editor.isActive('listItem'), keys).toBe(true);
      expect(dots(shown(e)).replace(/·/g, ' ')).toMatch(/^if x:\/ {4}y\(\)\/- z\/1\. w/);
      expect(dots(shown(rich(e.text()))).replace(/·/g, ' ')).toMatch(/^if x:\/ {4}y\(\)\/- z\/1\. w/);
    }
    // In a list it is the list that goes, and the code stays code.
    const e = rich('- a\n\n  ```\n  x\n  y\n  ```\n');
    at(e, 'x');
    press(e, 'Mod-Shift-8');
    expect(e.text()).toContain('```\n');
  });
  it('Ctrl+Shift+8 on a to-do item takes the box, then the bullet', () => {
    const e = rich('- [x] a\n');
    at(e, 'a');
    press(e, 'Mod-Shift-8');
    expect(e.text()).toBe('- a\n');
    press(e, 'Mod-Shift-8');
    expect(e.text()).toBe('a\n');
  });
  it('Tab over several lines only moves the ordinary ones', () => {
    const md = 'intro\n\n## Head\n\n| c1 | c2 |\n| -- | -- |\n|    | d  |\n\n- item\n\n```\ncode\n```\n\nend\n', e = rich(md), was = e.text();
    e.editor.commands.setTextSelection({ from: 1, to: e.editor.state.doc.content.size - 1 });
    write(e, '⇥');
    expect(dots(e.text())).toBe(was.replace('intro', '····intro').replace('end', '····end'));
    write(e, '⇤');
    expect(e.text()).toBe(was);
    // The same when all of the page is selected.
    e.editor.commands.selectAll();
    write(e, '⇥');
    expect(dots(e.text())).toBe(was.replace('intro', '····intro').replace('end', '····end'));
    e.editor.commands.selectAll();
    write(e, '⇤');
    expect(e.text()).toBe(was);
  });
  it.each(['- a\n- b\n', '1. a\n2. b\n', '| c1  | c2  |\n| --- | --- |\n| x   | y   |\n', '# Head\n', '```\nx\n```\n', '> - a\n> - b\n'])('and leaves a page without ordinary lines as it is: %j', (md) => {
    // Within one line, Tab takes the place of the words that are selected, as on a plain page.
    for (const all of /^[#`]/.test(md) ? [true] : [true, false]) {
      const e = rich(md), size = e.editor.state.doc.content.size, was = e.text(), words = shown(e).replace(/\W/g, '');
      if (all) e.editor.commands.selectAll();
      else e.editor.commands.setTextSelection({ from: 1, to: size - 3 });
      write(e, '⇥');
      expect(shown(e).replace(/\W/g, ''), `${all}`).toBe(words);
      if (all) expect(e.text()).toBe(was);
      write(e, '⇤');
      expect(shown(e).replace(/\W/g, ''), `${all}`).toBe(words);
      expect(rich(e.text()).text()).toBe(e.text());
    }
  });
  it('Ctrl+A, then Tab and Shift+Tab', () => {
    const e = rich('one\n\ntwo\n');
    e.editor.commands.selectAll();
    write(e, '⇥');
    expect(dots(e.text())).toBe('····one\n\n····two\n');
    e.editor.commands.selectAll();
    write(e, '⇤');
    expect(e.text()).toBe('one\n\ntwo\n');
  });
});

describe('something whole that was clicked', () => {
  const HTML = '<details>\n<summary>More</summary>\n</details>';
  const click = (e: RichEditor, type: string) => {
    let pos = -1;
    e.editor.state.doc.descendants((n, p) => { if (n.type.name === type) pos = p; });
    e.editor.commands.setNodeSelection(pos);
  };
  it('typing goes to a new line below it', () => {
    const e = rich(`one\n\n${HTML}\n\ntwo\n`);
    click(e, 'rawBlock');
    write(e, 'Text');
    expect(e.text()).toBe(`one\n\n${HTML}\n\nText\n\ntwo\n`);
    const line = rich('one\n\n---\n\ntwo\n');
    click(line, 'horizontalRule');
    write(line, 'T');
    expect(line.text()).toBe('one\n\n---\n\nT\n\ntwo\n');
    const key = rich('press <kbd>Ctrl</kbd> now\n');
    click(key, 'rawInline');
    write(key, 'x');
    expect(key.text().replace('x', '')).toBe('press <kbd>Ctrl</kbd> now\n');
  });
  it('and so does typing on a page that is kept as one piece', () => {
    const deep = Array.from({ length: 260 }, (_, i) => `${'  '.repeat(i)}- level ${i + 1}`).join('\n'), e = rich(`${deep}\n`);
    expect(e.editor.state.doc.firstChild!.type.name).toBe('rawBlock');
    click(e, 'rawBlock');
    write(e, 'T');
    expect(e.text()).toContain(deep);
    expect(e.text().trimEnd().endsWith('T')).toBe(true);
  });
  it('and pasting, a link, the date and a table', () => {
    const things: [string, (e: RichEditor) => void, string][] = [
      ['paste', (e) => paste(e, 'pasted'), 'pasted'],
      ['link', (e) => e.insertLink(two), '[Two]'],
      ['date', (e) => void press(e, 'Mod-d'), ' 20'],
      ['line', (e) => e.insertBlocks([e.editor.schema.nodes.horizontalRule.create()]), '---'],
      ['words', (e) => e.insert('some words'), 'some words'],
    ];
    for (const [what, run, words] of things) {
      const e = rich(`one\n\n${HTML}\n\ntwo\n`);
      click(e, 'rawBlock');
      run(e);
      expect(e.text(), what).toContain(HTML);
      expect(e.text().split(HTML)[1], what).toContain(words);
    }
  });
  it('Delete still takes it away, and undo brings it back', () => {
    const md = `one\n\n${HTML}\n\ntwo\n`, e = rich(md);
    click(e, 'rawBlock');
    press(e, 'Delete');
    expect(e.text()).toBe('one\n\ntwo\n');
    e.editor.commands.undo();
    expect(e.text()).toBe(md);
  });
});

describe('a whole new text for the page', () => {
  it('goes in complete, also where the old one had another table', () => {
    const e = rich('| **c** |\n| - |\n');
    const next = '| a b   |\n| ----- |\n| **c** |\n';
    e.setText(next);
    expect(e.text()).toBe(next);
  });
});

describe('the insert menu', () => {
  let app: App, box: HTMLElement;
  const draw = () => render(<>{app.tabs.value.map((t) => <PageView key={t.key} app={app} tab={t} />)}</>, box);
  const PLACES: Record<string, string> = {
    'an empty page': 'X\n', 'words': 'before\n\nX\n\nafter\n', 'a list': '- a\n- X\n- c\n', 'a list with words': '- some words X\n', 'a list in a list': '- a\n  - X\n', 'numbers': '1. X\n2. b\n',
    'a to-do': '- [ ] a\n- [x] X\n', 'a quote': '> a\n>\n> X\n', 'a list in a quote': '> - X\n', 'a cell': '| a | b |\n| - | - |\n| X | c |\n', 'code': '```\nline\nX\n```\n', 'a heading': '## X\n', 'an indent': 'a:\n\n\u00a0\u00a0\u00a0\u00a0X\n',
  };
  const RESULT: Record<string, RegExp> = {
    'write.heading1': /^(> )?# (.*<br>|some words )?ZZ$/m, 'write.heading2': /^(> )?## (.*<br>|some words )?ZZ$/m, 'write.heading3': /^(> )?### (.*<br>|some words )?ZZ$/m,
    'write.bullets': /^[> ]*- (line\\?\n {2})?ZZ$/m, 'write.numbers': /^[> ]*\d\. (\[[ x]\] )?(some words |line\\?\n {3})?ZZ$/m, 'write.tasks': /^[> ]*(-|\d\.) \[ \] (some words |line\\?\n {2})?ZZ$/m,
    'write.quote': /^> (## |some words )?ZZ$/m, 'write.code': /^[> ]*```\n[> ]*(some words )?ZZ\n[> ]*```$/m,
    'write.table': /^[> \d.-]*\| ZZ {2}\|/m, 'write.line': /^[> ]*---\n[>\n ]*ZZ/m, 'write.date': /— \d+ \w+ \d{4}, \d\d:\d\d —ZZ/,
  };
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
  });
  afterEach(() => { render(null, box); box.remove(); });

  it('everything in it works where it is offered, and keeps the words that were there', async () => {
    const ed = editorOf(app.active.value) as RichEditor;
    for (const [place, md] of Object.entries(PLACES)) {
      const put = () => { ed.setText(md.replace('X', '/x')); at(ed, '/x'); };
      put();
      const offered = insertGroups(ed).flatMap((g) => g.items);
      expect(offered.length, place).toBeGreaterThan(3);
      for (const item of offered) {
        if (item.id === 'write.link') continue; // opens a panel, and takes nothing away but what was typed to find it
        put();
        await insertInto(app.active.value!, item, 2);
        write(ed, 'ZZ');
        expect(ed.text(), `${item.title} in ${place}`).toMatch(RESULT[item.id]);
        for (const w of md.match(/\b(before|after|some words|line|[abc])\b/g) ?? []) expect(ed.text().replace('ZZ', ' '), `${item.title} in ${place}`).toMatch(new RegExp(`\\b${w}\\b`));
      }
    }
  });
  it('does not offer what a line already is', () => {
    const ed = editorOf(app.active.value) as RichEditor;
    const offered = (place: string) => { ed.setText(PLACES[place].replace('X', '/x')); at(ed, '/x'); return insertGroups(ed).flatMap((g) => g.items.map((i) => i.title)); };
    expect(offered('words')).toHaveLength(12);
    expect(offered('a list')).not.toContain('Bullet list');
    expect(offered('a list')).toContain('Quote');
    expect(offered('numbers')).not.toContain('Numbered list');
    expect(offered('a to-do')).not.toContain('To-do list');
    expect(offered('a to-do')).toContain('Bullet list');
    expect(offered('a quote')).not.toContain('Quote');
    expect(offered('a heading')).not.toContain('Heading 2');
    for (const t of ['Code', 'Link to a page']) expect(offered('code')).not.toContain(t);
    for (const t of ['Quote', 'Code', 'Heading 1', 'Bullet list']) expect(offered('a cell')).not.toContain(t);
  });
});
