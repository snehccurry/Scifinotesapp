import { getSchema } from '@tiptap/core';
import { describe, expect, it } from 'vitest';
import { richExtensions } from '../../src/editor/rich/schema';
import { readEmbed, writeEmbed, type Embed } from '../../src/format/embed';
import { makeCodec, plainToMarkdown, splitFront } from '../../src/format/markdown';

const codec = makeCodec(getSchema(richExtensions(null)));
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
    'one\n\n<br>\n\ntwo\n',
    '---\n',
    '[page](../Wave%20equation/page.md) and [site](https://example.org "A title")\n',
    'Snake_case, 2 \\* 3, a\\[0\\], # not a heading\n',
    '![Pendulum](files/pendulum.png)<!--scifi {"width":60,"align":"center"}-->\n\nafter\n',
    '[Lecture 4](files/lecture%204.mp4)<!--scifi {"type":"video","start":12.5}-->\n',
    '![Spring](files/Spring.scene.png)<!--scifi {"type":"scene","file":"Spring.scene.json"}-->\n',
    '![Unknown](files/x.png)<!--scifi {"type":"from-the-future","deep":{"a":[1,2]}}-->\n',
  ])('comes back the same: %j', (md) => expect(again(md)).toBe(md));

  it.each([
    ['a table the editor has no node for', 'before\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\nafter\n'],
    ['HTML', '<div onclick="alert(1)">\n<b>hi</b>\n</div>\n\nafter\n'],
    ['HTML in a line', 'press <kbd>Ctrl</kbd> now\n'],
    ['a picture from elsewhere', 'see ![cat](https://example.org/cat.png) here\n'],
    ['a comment', '<!-- note to self -->\n\nafter\n'],
  ])('keeps %s exactly as written', (_what, md) => expect(again(md)).toBe(md));

  it('settles after one save', () => {
    for (const md of ['a\nb\n\n\n\nc', '* x\n* y', 'Title\n=====\n\ntext', '1) a\n2) b', '+ [ ] task\n+ [x] done', '**bold **text', 'a  \nb', '    code\n', '\t- odd\n', '<br>\n<br>\nx']) {
      const once = again(md);
      expect(again(once)).toBe(once);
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
    for (const l of ['![x](files/..%2Fpage.md)', '![x](https://a.b/c.png)', '![x](files/a%5Cb.png)', '![x](../files/a.png)', '![x](files/a.png)<!--scifi [1]-->', '![x](files/%zz.png)']) expect(readEmbed(l)).toBeNull();
  });
});
