// @vitest-environment happy-dom
// Where blocks and notes about moments land in a page.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Slice } from '@tiptap/pm/model';
import { richEditor, type RichEditor } from '../../src/editor/rich/rich';
import type { PageContext } from '../../src/editor/types';
import { App } from '../../src/core/app';
import { WebHost } from '../../src/core/host';
import { addFiles, cancel, embedsIn, importing, jobs, placeAt, renameIn, spotFor } from '../../src/features/media/add';
import { momentsOf, noteMoment } from '../../src/features/media/moments';
import { MemoryStorage } from '../../src/storage/memory';
import { StoreError } from '../../src/storage/types';

const page: PageContext = { ref: () => 'N/S/P', storage: new MemoryStorage(), fileUrl: (n) => n, target: () => null, address: () => '' };
let ed: RichEditor;
const open = (text: string) => { ed = richEditor({ text, page, label: 'T', onEdit() {} }); document.body.append(ed.dom); return ed; };
afterEach(() => { if (ed && !ed.editor.isDestroyed) ed.destroy(); });
const at = (words: string) => ed.editor.state.doc.descendants((n, p) => { if (n.isText && n.text!.includes(words)) ed.editor.commands.setTextSelection(p + n.text!.indexOf(words) + words.length); });
const video = () => { let at = -1; ed.editor.state.doc.descendants((n, p) => { if (n.type.name === 'embed') at = p; }); return at; };
const type = (s: string) => ed.editor.commands.insertContent(s);
const PIC = [{ type: 'image', src: 'a.png', alt: '', data: {} }], V = '[Film](files/f.webm)<!--scifi {"type":"video"}-->';

describe('a block goes', () => {
  const put = (text: string, words: string) => { open(text); at(words); placeAt(ed, spotFor(ed.editor.state), PIC); return ed.text(); };
  it('below the line someone is on', () => expect(put('one\n\ntwo\n', 'one')).toBe('one\n\n![](files/a.png)\n\ntwo\n'));
  it('dropped on an empty line, one after another, without gaps between them', () => {
    for (const up of [1, 0]) { // on the line, and below it
      open('one\n\n<br>\n');
      for (const p of [PIC, [{ ...PIC[0], src: 'b.png' }]]) placeAt(ed, spotFor(ed.editor.state, ed.editor.state.doc.content.size - up), p);
      expect(ed.text()).toBe('one\n\n![](files/a.png)\n\n![](files/b.png)\n');
      expect(ed.editor.state.doc.lastChild!.type.name).toBe('paragraph');
      ed.destroy();
    }
  });
  it('in the place of an empty line', () => { open('one\n\n<br>\n\ntwo\n'); ed.editor.commands.setTextSelection(6); placeAt(ed, spotFor(ed.editor.state), PIC); expect(ed.text()).toMatch(/^one\n\n!\[\]\(files\/a\.png\)\n\n/); });
  it('below the table, never into a cell', () => expect(put('| a | b |\n| --- | --- |\n| c | d |\n\nend\n', 'c')).toMatch(/\| c +\| d +\|\n\n!\[\]\(files\/a\.png\)\n\nend\n$/));
  it('inside a list below its item', () => expect(put('- one\n- two\n', 'one')).toMatch(/^- one\n\n {2}!\[\]\(files\/a\.png\)\n\n?- two\n$/));
  it('and there is always a line below it to write on', () => { put('one\n', 'one'); expect(ed.editor.state.doc.lastChild!.type.name).toBe('paragraph'); });
});

describe('notes about a moment', () => {
  it('make a list below the video, in the order of time', () => {
    open(`${V}\n\nEnd\n`);
    for (const [t, w] of [[42.04, 'second'], [7, 'first'], [90, 'third']] as const) { noteMoment(ed, video(), 'f.webm', t); type(w); at('End'); }
    expect(ed.text()).toBe(`${V}\n\n- [0:07](files/f.webm#t=7) first\n- [0:42](files/f.webm#t=42) second\n- [1:30](files/f.webm#t=90) third\n\nEnd\n`);
    expect(momentsOf(ed.editor.state.doc, 'f.webm')).toEqual([{ at: 7, words: 'first' }, { at: 42, words: 'second' }, { at: 90, words: 'third' }]);
    expect(momentsOf(ed.editor.state.doc, 'other.webm')).toEqual([]);
  });
  it('leave another list alone', () => {
    open(`${V}\n\n- shopping\n`);
    noteMoment(ed, video(), 'f.webm', 3);
    type('x');
    expect(ed.text()).toMatch(/- \[0:03\]\(files\/f\.webm#t=3\) x\n[\s\S]*[-*] shopping\n$/);
  });
});

it('copied blocks and the notes about them follow a file that got another name', () => {
  open(`${V}\n\n- [0:03](files/f.webm#t=3) x\n- [web](https://x.org)\n`);
  const s = renameIn(new Slice(ed.editor.state.doc.content, 0, 0), new Map([['f.webm', 'f (2).webm']]));
  expect(embedsIn(s).map((e) => [e.src, e.alt])).toEqual([['f (2).webm', 'Film']]);
  const links: string[] = [];
  s.content.descendants((n) => { for (const m of n.marks) if (m.type.name === 'link') links.push(m.attrs.href); });
  expect(links).toEqual(['files/f%20%282%29.webm#t=3', 'https://x.org']);
});

describe('files on their way into a page that is not on the screen', () => {
  let s: MemoryStorage, app: App;
  const P = 'N/S/Lab', file = (name = 'a.png') => [{ file: new Blob(['abc']), name }];
  beforeEach(async () => {
    s = new MemoryStorage();
    const sec = await s.createSection(await s.createNotebook('N'), 'S');
    await s.createPage(sec, 'Lab', 'rich', 'Top\n');
    app = new App(s, new WebHost());
    await app.start();
    importing(app);
  });
  const text = async (r = P) => (await s.readPage(r)).text;
  it('get a line at the end', async () => {
    expect(await addFiles(app.active.value!, file())).toBe(P);
    expect(await text()).toBe('Top\n\n![](files/a.png)\n');
  });
  it('find the page again when it gets another name in the same moment', async () => {
    const real = s.addFile.bind(s);
    vi.spyOn(s, 'addFile').mockImplementationOnce(async () => {
      setTimeout(() => void app.rename(P, 'New name'), 50);
      throw new StoreError('notFound', 'That page is no longer there.');
    }).mockImplementation(real);
    await addFiles(app.active.value!, file());
    expect(await text('N/S/New name')).toBe('Top\n\n![](files/a.png)\n');
    expect(jobs.value).toEqual([]);
  });
  it('say what went wrong and wait for an answer', async () => {
    vi.spyOn(s, 'addFile').mockRejectedValue(new StoreError('io', 'The disk is full.'));
    const done = addFiles(app.active.value!, file());
    await vi.waitFor(() => expect(jobs.value[0]?.state.value).toBe('failed'));
    expect(jobs.value[0].message).toBe('The disk is full.');
    cancel(jobs.value[0]);
    await done;
    expect([jobs.value, await text(), await s.files(P)]).toEqual([[], 'Top\n', []]);
  });
  it('can be cancelled, and nothing stays behind', async () => {
    vi.spyOn(s, 'addFile').mockImplementation((_p, _f, _n, o) => new Promise((_, no) => o!.signal!.addEventListener('abort', () => no(new StoreError('cancelled', '')))));
    const done = addFiles(app.active.value!, [...file('a.png'), ...file('b.png')]);
    await vi.waitFor(() => expect(jobs.value.length).toBe(2));
    jobs.value.forEach(cancel);
    await done;
    expect([jobs.value, await text()]).toEqual([[], 'Top\n']);
  });
});
