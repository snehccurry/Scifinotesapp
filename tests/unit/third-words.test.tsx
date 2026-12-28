// @vitest-environment happy-dom
// Code that becomes words, what other programs put on the clipboard, and the signs of other note apps: what the page
// shows is what it shows after opening it again.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { looksLikeMarkdown } from '../../src/editor/rich/paste';
import { richEditor, type RichEditor } from '../../src/editor/rich/rich';
import { tableDo } from '../../src/editor/rich/table';
import type { PageContext } from '../../src/editor/types';
import { BLOCKS } from '../../src/features/writing/styles';
import { MemoryStorage } from '../../src/storage/memory';

const page: PageContext = { ref: () => 'N/S/One', storage: new MemoryStorage(), fileUrl: (n) => n, target: () => null, address: () => '../Two/page.md#p=k2' };
let eds: RichEditor[] = [], edits = 0;
const rich = (text: string): RichEditor => { const e = richEditor({ text, page, label: 'T', onEdit: () => { edits++; } }); document.body.append(e.dom); eds.push(e); return e; };
afterEach(() => { eds.forEach((e) => e.destroy()); eds = []; edits = 0; });

const find = (e: RichEditor, words: string) => {
  let pos = -1;
  e.editor.state.doc.descendants((n, p) => { if (n.isText && n.text!.includes(words) && pos < 0) pos = p + n.text!.indexOf(words); });
  expect(pos, words).toBeGreaterThan(0);
  return pos;
};
const at = (e: RichEditor, words: string) => void e.editor.commands.setTextSelection(find(e, words) + words.length);
const mark = (e: RichEditor, words: string) => { const from = find(e, words); e.editor.commands.setTextSelection({ from, to: from + words.length }); };
const press = (e: RichEditor, key: string, more: object = {}) => {
  const { view } = e.editor, ev = new KeyboardEvent('keydown', { key, ...more });
  return view.someProp('handleKeyDown', (f) => f(view, ev)) ?? false;
};
/** Backspace, as the browser does it when no key handler takes it. */
const back = (e: RichEditor) => { const { view } = e.editor; if (!press(e, 'Backspace')) view.dispatch(view.state.selection.empty ? view.state.tr.delete(view.state.selection.from - 1, view.state.selection.from) : view.state.tr.deleteSelection()); };
const letter = (e: RichEditor, c: string) => { const { view } = e.editor, { from, to } = view.state.selection; view.dispatch(view.state.tr.insertText(c, from, to)); };
const paste = (e: RichEditor, text: string, html = '', more: Record<string, string> = {}) => void e.editor.view.dom.dispatchEvent(Object.assign(new Event('paste', { cancelable: true }), { clipboardData: { getData: (t: string) => ({ 'text/plain': text, 'text/html': html, ...more })[t] ?? '', files: [], items: [] } }));
const tree = (e: RichEditor) => e.editor.state.doc.toString();
/** What there is to see: every block, letter by letter with its looks. A space has none, and empty lines at an end do not count. */
const seen = (e: RichEditor) => {
  let out = '';
  e.editor.state.doc.descendants((n) => {
    if (n.isBlock) out = `${out.replace(/\/+$/, '')}\n${n.type.name}: `;
    else out += n.isText ? [...n.text!].map((c) => (c === ' ' ? c : c + n.marks.map((m) => m.type.name[0]).sort().join(''))).join('') : n.type.name === 'hardBreak' ? '/' : n.attrs.source;
  });
  return out.replace(/(?:\/|\nparagraph: )+$/, '');
};
/** The file, after making sure that it opens as the same page. */
const same = (e: RichEditor) => {
  const md = e.text(), again = rich(md);
  expect(seen(again), md).toBe(seen(e));
  expect(again.text()).toBe(md);
  return md;
};

const CODE = '```python\n# area\ndef f(x):\n    if x:\n        return 1\n\n    - 5\n1. a\n```\n';
describe('code that becomes words keeps its lines', () => {
  it('Backspace at its start', () => {
    const e = rich('```\nx = 1\n# add one\nx += 1\n- 5\n```\n');
    e.focus('start');
    back(e);
    expect(same(e)).toBe('x = 1\\\n\\# add one\\\nx += 1\\\n\\- 5\n');
    expect(tree(e)).toContain('paragraph("x = 1", hardBreak, "# add one", hardBreak, "x += 1", hardBreak, "- 5")');
    e.undo();
    expect(e.text()).toBe('```\nx = 1\n# add one\nx += 1\n- 5\n```\n');
  });
  it.each(['text', 'heading2', 'quote', 'bullets', 'code'])('the style %s', (id) => {
    for (const all of [false, true]) {
      const e = rich(CODE);
      if (all) e.editor.commands.selectAll(); else at(e, '# area');
      BLOCKS.find((b) => b.id === id)!.run(e);
      expect(same(e)).toContain('# area');
    }
  });
  it('a selection from words into code is deleted, or typed over', () => {
    for (const how of [back, (e: RichEditor) => letter(e, 'x')]) for (const above of ['Words here', '# Words here', '- Words here']) {
      const e = rich(`${above}\n\n${CODE}`);
      e.editor.commands.setTextSelection({ from: find(e, 'Words') + 5, to: find(e, '# area') + 4 });
      how(e);
      const md = same(e);
      expect(md).toContain('return 1');
      expect(tree(e)).not.toContain('\\n');
    }
  });
  it('code of a web page behind words, also in a list', () => {
    for (const start of ['Run this:', '- Run this:', '> Run this:']) {
      const e = rich(`${start}\n`);
      at(e, 'this:');
      paste(e, 'x', '<pre><code># install\nnpm ci\n# start\nnpm start\n</code></pre>');
      expect(same(e)).toMatch(/\\# start\\\n/);
    }
  });
  it('code in a cell of a table is lines in that cell', () => {
    const table = '<table><tr><th>Command</th><th>Output</th></tr><tr><td><pre>ls\npwd</pre></td><td>files</td></tr><tr><td>next</td><td>row</td></tr></table>';
    const e = rich('');
    paste(e, 'x', table);
    expect(same(e)).toMatch(/\| ls<br>pwd \| files +\|\n\| next +\| row +\|\n$/);
    for (const [text, html] of [['x', '<pre><code>x\ny</code></pre>'], ['```\nx\ny\n```', ''], ['x\ny', '']]) {
      const cell = rich('| a | b |\n|---|---|\n| one | two |\n| c | d |\n');
      at(cell, 'one');
      paste(cell, text, html);
      expect(same(cell)).toMatch(/\| onex<br>y \| two +\|\n\| c /);
    }
  });
  it('paragraphs in a cell take no other cell, and cells still do', () => {
    const table = '| a | b |\n|---|---|\n| one | two |\n| c | d |\n';
    for (const [text, html] of [['x\n\ny', ''], ['x', '<p>x</p><p>y</p>'], ['x', '<div>x</div><div>y</div>']]) {
      const e = rich(table);
      at(e, 'one');
      paste(e, text, html);
      expect(same(e)).toMatch(/\| onex<br>y \| two +\|\n\| c +\| d +\|\n$/);
    }
    const e = rich(table);
    at(e, 'one');
    paste(e, 'x', '<table><tr><td>1</td><td>2</td></tr><tr><td>3</td><td>4</td></tr></table>');
    expect(same(e)).toBe('| a   | b   |\n| --- | --- |\n| 1   | 2   |\n| 3   | 4   |\n');
  });
  it('a row that becomes the first one keeps the sides of its columns', () => {
    const e = rich('| a | b |\n|---|--:|\n| one | two |\n| c | d |\n');
    at(e, 'b');
    tableDo(e.editor, 'deleteRow');
    expect(same(e)).toBe('| one | two |\n| --- | --: |\n| c   | d   |\n');
  });
  it('the writer never leaves a bare line break in words, whoever put it there', () => {
    const e = rich(''), { schema } = e.editor, p = schema.nodes.paragraph.create(null, schema.text('a\n# b\n- c', [schema.marks.bold.create()]));
    expect(e.codec.serialize(schema.nodes.doc.create(null, [p, schema.nodes.heading.create({ level: 2 }, schema.text('d\ne'))]))).toBe('**a\\\n\\# b\\\n\\- c**\n\n## d<br>e\n');
  });
  it('opening a page is no edit', () => {
    const e = rich('a&#10;b\n');
    expect(tree(e)).toBe('doc(paragraph("a", hardBreak, "b"))');
    expect(edits).toBe(0);
  });
});

describe('what Markdown takes for something else', () => {
  it('italic in the middle of a word with bold in it', () => {
    const e = rich('xabcd\n');
    mark(e, 'abc');
    e.editor.commands.toggleItalic();
    mark(e, 'b');
    e.editor.commands.toggleBold();
    same(e);
    for (const [a, b] of [['bc', 'c'], ['abcd', 'bc'], ['ab', 'b']]) {
      const n = rich('xabcdy\n');
      mark(n, a);
      n.editor.commands.toggleBold();
      mark(n, b);
      n.editor.commands.toggleItalic();
      n.editor.commands.toggleStrike();
      same(n);
    }
  });
  it('a line that begins with HTML stays a line of words', () => {
    const e = rich('text <!-- note --> **more**\n');
    at(e, 'text ');
    press(e, 'Enter', { shiftKey: true });
    expect(same(e)).toBe('text \\\n&#8203;<!-- note --> **more**\n');
    for (const [md, gone] of [['see <!-- note --> **more** words', 'see '], ['see <span>\n**more**', 'see '], ['see <div>**x**</div>', 'see '], ['- see <!-- a --> *b*', 'see '], ['> see <br>', 'see ']]) {
      const n = rich(`${md}\n`);
      mark(n, gone);
      back(n);
      expect(same(n)).toContain('&#8203;<');
    }
  });
  it('and nothing is put there where it is not needed', () => {
    for (const md of ['<span>a</span> **b**\n', 'a <!-- b --> c\n', '# <!-- a --> b\n', '- [ ] <!-- a --> b\n', '<!-- a -->\n\nb\n', '| <br> a | <!-- b --> |\n| ------ | ---------- |\n', 'a\\\n<span>b</span>\n']) {
      const e = rich(`${md}\nx\n`);
      at(e, 'x');
      letter(e, 'y');
      expect(e.text()).toBe(`${md}\nxy\n`);
    }
  });
});

describe('signs of other note apps', () => {
  /** Type one letter at the end and take it away again. */
  const touched = (md: string) => { const e = rich(md); e.focus('end'); letter(e, 'x'); back(e); expect(edits).toBeGreaterThan(0); return e.text(); };
  it.each([
    ['boxes with a letter', '- [i] Info\n- [S] saved\n- [/] half\n- [ü] *so*\n'],
    ['numbers with such a box', '1. [d] one\n2. [D] two\n'],
    ['a list of the headings', '[TOC]\n\n[toc]\n'],
    ['sources', 'As in [@smith2020] and [see @doe_99, pp. 33-35; also -@x].\n'],
    ['a note with styles', 'Words^[a *note* here] and ^[**b** [c](https://a.b) `d]`] end.\n'],
    ['a note in bold words', '**a ^[b *c* d]** e\n'],
    ['a to-do', '- [ ] a\n- [x] b\n'],
    ['brackets that are only letters', 'See \\[x\\] and \\[i\\] here\n\n- \\[x\\] no to-do\n\n- a \\[i\\] b\n'],
    ['links with one letter', '- [a] one\n\n[a]: https://a.b\n'],
  ])('%s', (_name, md) => {
    const want = md.replace('- [a] one', '- [a](https://a.b) one').replace('\n\n- a \\[', '\n- a \\[');
    expect(touched(md)).toBe(want);
    expect(touched(want)).toBe(want);
    expect(tree(rich(want))).toBe(tree(rich(md)));
  });
  it('a note whose end is in a link, or that a link follows, is written with signs that are only letters', () => {
    for (const md of ['^\\[a *b* c\\](d) e\n', '^\\[a [b\\]](https://a.b) *c*\n']) expect(touched(md)).toBe(md);
  });
});

describe('pasted text', () => {
  it.each([
    ['shell', '# install\nsudo apt install git\n# run it\n./run.sh'],
    ['shell in two parts', '# install\nnpm ci\n\n# start\nnpm start'],
    ['Python', 'x = 1\n# add one\nx += 1\nprint(x)'],
    ['Python with a comment on top', '# area of a circle\nr = 5\narea = 3.14 * r ** 2'],
    ['settings', '# main config\nport: 80\nhost: a'],
    ['Docker', '# syntax\nFROM node\nRUN npm ci\n# all of it\nCOPY . .'],
  ])('%s with comments is no Markdown', (_name, t) => {
    expect(looksLikeMarkdown(t)).toBe(false);
    const e = rich('');
    paste(e, t);
    expect(e.editor.state.doc.firstChild!.type.name).toBe('paragraph');
    expect(same(e).replace(/\\(?=[#*\n])/g, '')).toContain(t.split('\n\n')[0]);
  });
  it.each(['# Title', '# Title\n\nwords', 'words\n\n# Title\n\nwords', '# My day\nIt was good.\n', '## Part\nwords', '# Title\n- a\n- b', '# Title\nsome **bold** words'])('%j is Markdown', (t) => expect(looksLikeMarkdown(t)).toBe(true));
});

const line = (html: string) => `<div>${html}</div>`;
const VSCODE = `<html>\r\n<body>\r\n<!--StartFragment--><div style="color: #d4d4d4;background-color: #1e1e1e;font-family: Consolas, 'Courier New', monospace;font-weight: normal;font-size: 14px;line-height: 19px;white-space: pre;">${line('<span style="color: #569cd6;">def</span><span style="color: #d4d4d4;"> area(r):</span>')}${line('<span style="color: #d4d4d4;"> &#160; &#160;</span><span style="color: #6a9955;font-style: italic;"># bigger</span>')}<br>${line('<span style="color: #d4d4d4;"> &#160; &#160;return</span><span style="font-weight: bold;"> r</span>')}</div><!--EndFragment-->\r\n</body>\r\n</html>`;
const DOCS = `<meta charset='utf-8'><b style="font-weight:normal;" id="docs-internal-guid-1"><p dir="ltr" style="line-height:1.38;margin-top:0pt;"><span style="font-size:11pt;font-weight:400;white-space:pre-wrap;">Plain  two </span><span style="font-size:11pt;font-weight:700;">bold</span><span style="font-size:11pt;font-weight:400;font-style:italic;"> ital</span><span style="font-weight:400;"> x</span><span style="font-weight:400;"><span style="font-size:0.6em;vertical-align:super;">2</span></span><span style="font-weight:400;"> e</span><span style="font-weight:400;"><span style="font-size:0.6em;vertical-align:super;">ax</span></span><span style="text-decoration:line-through;"> gone</span></p><h1 dir="ltr"><span style="font-weight:400;">Title</span></h1></b>`;

// The window's policy ignores a style in HTML until a script sets it. Here a stand-in for that: tests/e2e/third-words.spec.ts has the real one.
describe.each(['with', 'without'])('HTML of other programs, %s styles that count', (how) => {
  const own = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'style')!;
  beforeEach(() => {
    if (how === 'with') return;
    const set = new WeakMap<HTMLElement, CSSStyleDeclaration>();
    Object.defineProperty(HTMLElement.prototype, 'style', { ...own, get(this: HTMLElement) { let s = set.get(this); if (!s) set.set(this, s = own.get!.call(document.createElement('i')) as CSSStyleDeclaration); return s; } });
  });
  afterEach(() => { Object.defineProperty(HTMLElement.prototype, 'style', own); });
  const from = (html: string, md = '') => { const e = rich(md); e.focus('end'); paste(e, 'x', html); return same(e); };

  it('code of VS Code is code, with its indents and empty lines', () => {
    expect(from(VSCODE)).toBe('```\ndef area(r):\n    # bigger\n\n    return r\n```\n');
    expect(from(VSCODE, 'Here:\n')).toBe('Here:def area(r):\\\n\u00a0\u00a0\u00a0\u00a0# bigger\\\n\\\n\u00a0\u00a0\u00a0\u00a0return r\n');
  });
  it('code of a page with a box for each line is one piece of code', () => {
    const box = (html: string, tag = 'div') => `<${tag} style="font-family: monospace; white-space: pre;">${html}</${tag}>`;
    expect(from(box('def area(r):') + box('    return 3 * r'))).toBe('```\ndef area(r):\n    return 3 * r\n```\n');
    expect(from(box('npm ci', 'p') + box('npm start', 'p') + '<p>and words</p>')).toBe('```\nnpm ci\nnpm start\n```\n\nand words\n');
  });
  it('and what is more than letters stays what it is', () => {
    const own = 'font-family: monospace; white-space: pre;';
    expect(from(`<ul><li style="${own}">npm ci</li><li style="${own}">npm start</li></ul>`)).toBe('- npm ci\n- npm start\n');
    expect(from(`<h2 style="${own}">Install</h2><div style="${own}">npm ci</div>`)).toBe('## Install\n\nnpm ci\n');
    expect(from(`<p style="${own}">see <a href="https://a.example/x">docs</a> and <b>bold</b></p>`)).toContain('[docs](https://a.example/x)');
  });
  it('one line of it is words', () => {
    expect(from(`<div style="font-family: Consolas, monospace;white-space: pre;">${line('<span style="font-style: italic;">area</span>')}</div>`, 'Use\n')).toBe('Usearea\n');
  });
  it('Google Docs: only what is bold is bold, and powers stay', () => {
    expect(from(DOCS)).toBe('Plain  two **bold** *ital* x² e^(ax) ~~gone~~\n\n# Title\n');
  });
  it('spans of a web page, and tags that say they are not what they are', () => {
    expect(from('<p><span style="font-weight:bold">b</span> <span style="font-style:italic">i</span> <span style="text-decoration:line-through">s</span> <strong>t <span style="font-weight:400">n</span></strong> <i style="font-style:normal">o</i> <span style="font-weight:500;color:red">m</span></p>')).toBe('**b** *i* ~~s~~ **t** n o m\n');
    expect(from('<div style="font-weight:600"><p>one</p>\n<p>two <em>three</em></p></div>')).toBe('**one**\n\n**two *three***\n');
  });
  it('a heading and the top of a table are bold by themselves', () => {
    expect(from('<h2 style="font-weight:600">Title</h2><table style="font-weight:400"><tr><th style="font-weight:600">a</th><th style="text-align:right">b</th></tr><tr><td style="font-weight:700">1</td><td>2</td></tr></table>')).toMatch(/^## Title\n\n\| a +\| +b +\|\n\| -+ \| -+: \|\n\| \*\*1\*\* \| 2 +\|\n$/);
  });
  it('Word: tags count, its own names for things do not', () => {
    expect(from("<html><body><p class=MsoNormal><b style='mso-bidi-font-weight:normal'>Bold<o:p></o:p></b> and <i>it</i>, <s>s</s> H<sub>2</sub>O <span style='mso-spacerun:yes'> </span>end</p></body></html>")).toBe('**Bold** and *it*, ~~s~~ H₂O end\n');
  });
  it('lines and spaces of a page that keeps them', () => {
    expect(from('<div style="white-space: pre-wrap;">one\n  two   three</div>')).toBe('one\\\n\u00a0\u00a0two   three\n');
  });
});

it('code copied by VS Code itself, in a cell and in a list', () => {
  const more = { 'vscode-editor-data': '{"version":1,"mode":"python"}' }, text = 'if x:\r\n    return 1';
  const e = rich('');
  paste(e, text, VSCODE, more);
  expect(same(e)).toBe('```python\nif x:\n    return 1\n```\n');
  const cell = rich('| a | b |\n|---|---|\n| one | two |\n| c | d |\n');
  at(cell, 'one');
  paste(cell, text, VSCODE, more);
  expect(same(cell)).toMatch(/^\| a .*\n\| -+ \| -+ \|\n\| one.*<br>.* \| two +\|\n\| c +\| d +\|\n$/);
});
