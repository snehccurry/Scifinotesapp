import { getSchema } from '@tiptap/core';
import { describe, expect, it } from 'vitest';
import { richExtensions } from '../../src/editor/rich/schema';
import { readEmbed, writeEmbed, type Embed } from '../../src/format/embed';
import { makeCodec, plainToMarkdown, splitFront } from '../../src/format/markdown';
import { markdownRules } from '../../src/editor/rich/schema';
import type { Mark, Node as PMNode } from '@tiptap/pm/model';

const schema = getSchema(richExtensions(null)), codec = makeCodec(schema, markdownRules());
const again = (md: string) => codec.serialize(codec.parse(md));

describe('Markdown', () => {
  it.each([
    'Hello\n',
    '# One\n\n## Two\n\nWords with **bold**, *italic*, ~~gone~~ and `code`.\n',
    '- a\n- b\n  - c\n    - d\n- e\n',
    '3. three\n4. four\n   - inside\n',
    '> quoted\n>\n> - list\n',
    '```python\ndef f(x):\n    return x\n```\n',
    '````\n```\nnested\n```\n````\n',
    'one\\\ntwo\n',
    '**Note:**&#116;his, *a **b** c*, **[link](x.txt) in bold**, **a**_b_ and `` ` ``\n',
    '## One<br>two \\#\n',
    'one\n\n<br>\n\ntwo\n',
    '---\n',
    '[page](../Wave%20equation/page.md) and [site](https://example.org "A title")\n',
    'Snake_case, 2 \\* 3, a\\[0\\], # not a heading\n',
    '- [ ] buy string\n- [x] tune it\n  - [ ] twice\n- not a task\n',
    '1. [x] first\n2. [ ] second\n',
    '- [ ] \n- [ ] after an empty one\n',
    '| Wave  | Speed |\n| ----- | ----: |\n| Sound |   343 |\n'.replace('|   343 |', '| 343   |'),
    'before\n\n| a     | b                  |\n| :---- | :----------------: |\n| x\\|y  | one<br>**two** `c` |\n|       | ![p](files/p.png)  |\n\nafter\n'.replace('| x\\|y  |', '| x\\|y |').replace('| a     |', '| a    |').replace('| :---- |', '| :--- |').replace('|       |', '|      |'),
    '> | a   |\n> | --- |\n> | 1   |\n',
    '- item\n\n  | a   |\n  | --- |\n  | 1   |\n',
    'see [[Wave equation]] and [[Optics|the other]] #exam\n',
    '[1]: https://example.org\n',
    '> <div>\n> hi\n> </div>\n',
    '- one\n\n  <!-- note -->\n',
    'a\\\n\\# b\\\n\\- c\\\n1\\. d\n',
    '\u00a0\u00a0\u00a0\u00a0four spaces first, \\<b> \\&amp; AT&T a < b\n',
    'for x in y:\n\n\u00a0\u00a0\u00a0\u00a0print(x)\\\n\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0# not a heading\n\n\u00a0\u00a0\u00a0\u00a0\n\nend\n',
    '- [ ] \u00a0\u00a0in\n- \u00a0\u00a0\u00a0\u00a0**deep**\n',
    '&#160;a space of its own\n',
    'Look at ![the sea](https://a.example/b.png "called \\"Blue\\"") and ![x](<a (b.png> \'y\') here\n',
    'see ![one][1] here\n\n[1]: https://a.example/b.png\n',
    '![Pendulum](files/pendulum.png)<!--scifi {"width":60,"align":"center"}-->\n\nafter\n',
    '[Lecture 4](files/lecture%204.mp4)<!--scifi {"type":"video","start":12.5}-->\n',
    '![Spring](files/Spring.scene.png)<!--scifi {"type":"scene","file":"Spring.scene.json"}-->\n',
    '![Unknown](files/x.png)<!--scifi {"type":"from-the-future","deep":{"a":[1,2]}}-->\n',
  ])('comes back the same: %j', (md) => expect(again(md)).toBe(md));

  it.each([
    ['HTML', '<div onclick="alert(1)">\n<b>hi</b>\n</div>\n\nafter\n'],
    ['HTML in a line', 'press <kbd>Ctrl</kbd> now\n'],
    ['a picture from elsewhere', 'see ![cat](https://example.org/cat.png) here\n'],
    ['a comment', '<!-- note to self -->\n\nafter\n'],
  ])('keeps %s exactly as written', (_what, md) => expect(again(md)).toBe(md));

  it('an indent is ordinary spaces in the page, however it was written', () => {
    const words = (md: string) => { const d = codec.parse(md); return d.textBetween(0, d.content.size, '|', (n) => (n.type.name === 'hardBreak' ? '/' : '')); };
    expect(words('a:\n\n\u00a0\u00a0\u00a0\u00a0b\\\n\u00a0\u00a0c \u00a0d')).toBe('a:|    b/  c \u00a0d');
    expect(words('&#32;   as before')).toBe('    as before');
    expect(words('&#160; kept')).toBe('\u00a0 kept');
    expect(again('&#32;   as before\n')).toBe('\u00a0\u00a0\u00a0\u00a0as before\n');
  });

  it('nothing is lost from lists inside lists, however deep', () => {
    for (const deep of [49, 50, 56, 120, 230]) {
      const md = Array.from({ length: deep }, (_, i) => `${'  '.repeat(i)}- level ${i + 1}`).join('\n') + '\n\nImportant last line\n', once = again(md);
      for (const w of ['level 1\n', `level ${deep}\n`, 'Important last line']) expect(once).toContain(w);
      expect(once.match(/level/g)).toHaveLength(deep);
      expect(again(once)).toBe(once);
    }
  });

  it('settles after one save', () => {
    for (const md of ['a\nb\n\n\n\nc', '* x\n* y', 'Title\n=====\n\ntext', '1) a\n2) b', '+ [ ] task\n+ [x] done', '**bold **text', 'a  \nb', '    code\n', '\t- odd\n', '<br>\n<br>\nx']) {
      const once = again(md);
      expect(again(once)).toBe(once);
    }
  });

  it('keeps every word of any page it can write', () => {
    // Pages made at random from every block and style, with letters that mean something to Markdown.
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    const pick = <T,>(l: T[]) => l[rnd(l.length)];
    const bits = ['a', 'b c', ' ', '  ', '    ', '*', '**', '_', '__x__', '`', '``', '~~', '#', '# ', '## x', '- ', '-', '---', '===', '+', '+ ', '1. ', '1.', '2) ', '3)', '> ', '>', '|', '| a |', '| - |', '\\', '\\*', '[', ']', '[x](y)', '[ ] ', '[x] ', '![i](j)', '\u00a0', '\u00a0\u00a0 ', '[[', ']]', '[[T]]', '<', '<b>', '</b>', '<!--', '-->', '<br>', '&', '&amp;', '&#32;', 'https://a.b/_c_', 'a_b_c', '~', '```', '~~~', '\t', 'é', '😀', '.', '!', '(', ')', '"', '[1]: x', ':', '{', '$', '^', 'word'];
    const n = schema.nodes, m = schema.marks;
    const words = () => Array.from({ length: 1 + rnd(4) }, () => pick(bits)).join('');
    const marks = (): Mark[] => { const l = [m.bold.create(), m.italic.create(), m.strike.create(), m.link.create({ href: '../a%20b.txt' })].filter(() => rnd(6) === 0); return rnd(9) === 0 ? [m.code.create()] : l; };
    const inline = (cell = false): PMNode[] => Array.from({ length: rnd(4) }, () => (rnd(6) === 0 ? n.hardBreak.create() : rnd(12) === 0 && !cell ? n.wiki.create({ source: '[[A page]]' }) : schema.text(words(), marks())));
    const para = () => n.paragraph.create(null, inline());
    const block = (deep: number): PMNode => {
      const k = rnd(deep > 2 ? 4 : 9);
      if (k === 1) return n.heading.create({ level: 1 + rnd(6) }, inline().filter((x) => x.isText));
      if (k === 2) { const c = Array.from({ length: rnd(4) }, () => pick(bits)).join(pick(['', '\n', '\n\n'])); return n.codeBlock.create({ language: pick([null, 'python']) }, c ? schema.text(c) : null); }
      if (k === 3) return n.horizontalRule.create();
      if (k === 4) return n.blockquote.create(null, blocks(deep + 1));
      if (k === 5 || k === 6) return (k === 5 ? n.bulletList : n.orderedList).create(k === 6 ? { start: 1 + rnd(12) } : null, Array.from({ length: 1 + rnd(3) }, () => n.listItem.create({ checked: pick([null, null, true, false]) }, [para(), ...(rnd(3) === 0 ? [block(deep + 1)] : [])])));
      if (k === 7) { const cols = 1 + rnd(3), side = Array.from({ length: cols }, () => pick([null, 'left', 'center', 'right'])); return n.table.create(null, Array.from({ length: 1 + rnd(3) }, (_, r) => n.tableRow.create(null, side.map((align) => (r ? n.tableCell : n.tableHeader).create({ align }, n.paragraph.create(null, inline(true))))))); }
      if (k === 8) return n.embed.create({ type: 'image', src: 'a b.png', alt: words().replace(/\s+/g, ' ').trim(), data: {} });
      return para();
    };
    const blocks = (deep: number) => Array.from({ length: 1 + rnd(4) }, () => block(deep));
    // Markdown has no place for spaces at the end of a line, and the editor joins what it cannot tell apart.
    const seen = (d: PMNode) => d.textBetween(0, d.content.size, '\n', (x) => (x.type.name === 'hardBreak' ? '\n' : (x.attrs.source ?? x.attrs.alt ?? ''))).split('\n').map((l) => l.trimEnd()).join('\n').replace(/\n{2,}/g, '\n').trim();
    for (let i = 0; i < 4000; i++) {
      const doc = n.doc.create(null, blocks(0));
      doc.check();
      const md = codec.serialize(doc), back = codec.parse(md);
      expect(seen(back), `page ${i}\n${md}`).toBe(seen(doc));
      expect(codec.serialize(codec.parse(codec.serialize(back))), `page ${i}, saved again\n${md}\n=====\n${codec.serialize(back)}`).toBe(codec.serialize(back));
    }
  });

  it('never makes a script or a javascript link', () => {
    const doc = codec.parse('[x](javascript:alert(1))\n\n<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>');
    const links: string[] = [];
    doc.descendants((n) => { n.marks.forEach((m) => links.push(m.attrs.href)); });
    expect(links).toEqual([]);
  });

  it('keeps the block at the top that other apps write', () => {
    expect(splitFront('---\ntitle: Hi\ntags: [a]\n---\n\nText')).toEqual(['---\ntitle: Hi\ntags: [a]\n---\n\n', 'Text']);
    expect(splitFront('---\n\nnot front matter\n\n---\n')[0]).toBe('');
  });

  it('turns a plain page into Markdown that reads the same', () => {
    expect(plainToMarkdown('SHM:\n    F = -kx\n')).toBe('```\nSHM:\n    F = -kx\n```\n');
    const text = (md: string) => codec.parse(md).textBetween(0, codec.parse(md).content.size, '\n\n', (n) => (n.type.name === 'hardBreak' ? '\n' : ''));
    for (const t of ['a_b * c\n# not heading\n1. not list', 'x <b> [y](z)', '5 > 3 ~ 2 | `q`']) expect(text(plainToMarkdown(t))).toBe(t);
  });
});

describe('embeds', () => {
  it('survives awkward names and captions', () => {
    const e: Embed = { type: 'video', src: "a (b) [c] 'd' -->.mp4".replace('>', ''), alt: 'x ] y \\ z --> end', data: { note: '--> <script>', at: [1.5] } };
    const line = writeEmbed(e);
    expect(line.match(/-->/g)).toHaveLength(2); // the caption's own text and the real end
    expect(readEmbed(line)).toEqual(e);
  });
  it('refuses anything outside the page', () => {
    // As other programs write a name with spaces.
    expect(readEmbed('![Sea](<files/the sea (1).png>)<!--scifi {"width":60}-->')).toEqual({ type: 'image', src: 'the sea (1).png', alt: 'Sea', data: { width: 60 } });
    for (const l of ['![x](<files/../page.md>)', '![x](<files/a\\b.png>)', '![x](<../files/a.png>)', '![x](files/..%2Fpage.md)', '![x](https://a.b/c.png)', '![x](files/a%5Cb.png)', '![x](../files/a.png)', '![x](files/a.png)<!--scifi [1]-->', '![x](files/%zz.png)']) expect(readEmbed(l)).toBeNull();
  });
});
