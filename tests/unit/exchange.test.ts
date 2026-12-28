// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../src/core/app';
import { WebHost } from '../../src/core/host';
import { fill } from '../../src/dev/sample';
import { exportTo } from '../../src/features/exchange/export';
import { importPlan } from '../../src/features/exchange/import';
import { addresses, decode, planImport, resolve, type Incoming } from '../../src/features/exchange/plan';
import { renderPage, SHEET } from '../../src/features/exchange/render';
import { MemoryStorage } from '../../src/storage/memory';

const PNG = new Uint8Array([137, 80, 78, 71]);
const inc = (path: string, body: string | Uint8Array = 'x'): Incoming => ({ path, file: new File([body as BlobPart], path.split('/').pop()!) });
let s: MemoryStorage, host: WebHost, app: App;
beforeEach(async () => {
  s = new MemoryStorage();
  await fill(s);
  host = new WebHost();
  app = new App(s, host);
  await app.start();
});

describe('what files become', () => {
  const shape = (...paths: string[]) => planImport(paths.map((p) => inc(p))).sections.map((x) => `${x.notebook}/${x.section}: ${x.pages.map((p) => p.title).join(', ')}`);
  it('single files go where you are, a folder of pages is a section, a folder of folders a notebook', () => {
    expect(shape('b.txt', 'a.md')).toEqual(['null/null: a, b']);
    expect(shape('Waves/1.txt', 'Waves/10.txt', 'Waves/2.txt')).toEqual(['null/Waves: 1, 2, 10']);
    expect(shape('Physics/Waves/a.txt', 'Physics/Optics/b.txt', 'Physics/loose.txt')).toEqual(['Physics/Notes: loose', 'Physics/Optics: b', 'Physics/Waves: a']);
    expect(shape('Physics/Waves/Old/Older/a.txt', 'Physics/Waves/b.txt')).toEqual(['Physics/Waves: b', 'Physics/Waves – Old – Older: a']);
  });
  it('a whole notes folder keeps its notebooks', () => {
    expect(shape('SciFiNotes/Physics/Waves/a.txt', 'SciFiNotes/Maths/Sets/b.txt')).toEqual(['Maths/Sets: b', 'Physics/Waves: a']);
    expect(shape('Backup/SciFiNotes/Physics/Waves/a.txt')).toEqual(['Physics/Waves: a']);
  });
  it('a folder with page.md is one page, and hidden files stay out', () => {
    const p = planImport([inc('N/S/Pendulum/page.md'), inc('N/S/Pendulum/files/a.png'), inc('N/S/Pendulum/files/notes.txt'), inc('N/S/.history/x.txt/1.txt'), inc('N/S/.scifi.json'), inc('N/S/alone.png')]);
    expect(p.sections).toHaveLength(1);
    expect(p.sections[0].pages.map((x) => [x.title, x.own.map((o) => o.path)])).toEqual([['Pendulum', ['N/S/Pendulum/files/a.png', 'N/S/Pendulum/files/notes.txt']]]);
    expect(p.left).toEqual(['N/S/alone.png']);
  });
  it('reads old and new kinds of text', () => {
    expect(decode(new Uint8Array([99, 97, 102, 0xe9]))).toBe('café');
    expect(decode(new Uint8Array([0xff, 0xfe, 0x68, 0, 0x69, 0]))).toBe('hi');
    expect(decode(new Uint8Array([0xef, 0xbb, 0xbf, 104, 13, 10, 105]))).toBe('h\ni');
  });
  it('finds every address outside code, and never leaves the folder', () => {
    const md = 'a [b](c%20d.png) `[x](y)` ![k](<e f.png> "t")\n```\n[no](no)\n```\n\\[n](n) ![[pic.png|200]] [a](x_(1).png)';
    expect(addresses(md).map((a) => md.slice(a.from, a.to))).toEqual(['c%20d.png', '<e f.png>', '![[pic.png|200]]', 'x_(1).png']);
    expect(resolve('N/S/a.md', '../../x.png')).toBe('x.png');
    for (const h of ['../../../../x', 'https://a.b/c.png', '/etc/x', 'C:/x', '#top', 'data:image/png;base64,AA']) expect(resolve('N/S/a.md', h)).toBeNull();
  });
});

describe('bringing notes in', () => {
  it('pictures come along, links between the pages work, and the words stay', async () => {
    const plan = planImport([
      inc('Trip/Days/One.md', '# One\n\n![Sea](../pics/sea.png "x")\n\n![[boat.png]]\n\nThen [Two](Two.md), [old](./Plain.txt), [web](https://example.org) and `![no](../pics/sea.png)`\n'),
      inc('Trip/Days/Two.md', 'Back to [One](One.md)'), inc('Trip/Days/Plain.txt', 'just words'),
      inc('Trip/pics/sea.png', PNG), inc('Trip/pics/boat.png', PNG), inc('Trip/pics/run.exe'),
    ]);
    const r = await importPlan(app, plan, app.section.value);
    await app.reload();
    expect(r).toMatchObject({ pages: 3, files: 2, bad: [], stopped: false, first: 'Trip/Days/One' });
    expect(r.left).toEqual(['Trip/pics/run.exe']);
    const text = (await s.readPage('Trip/Days/One')).text;
    expect(text).toContain('![Sea](files/sea.png "x")');
    expect(text).toContain('![boat](files/boat.png)');
    expect(text).toContain('`![no](../pics/sea.png)`');
    expect(text).toMatch(/\[Two\]\(\.\.\/Two\/page\.md#p=\w+\)/);
    expect((await s.files('Trip/Days/One')).map((f) => f.name)).toEqual(['boat.png', 'sea.png']);
    expect((await s.backlinks('Trip/Days/One')).map((b) => b.title)).toEqual(['Two']);
    expect((await s.backlinks('Trip/Days/Plain.txt')).map((b) => b.title)).toEqual(['One']);
  });
  it('stops between pages, and says what could not come', async () => {
    const stop = new AbortController();
    const r = await importPlan(app, planImport([inc('S/a.txt'), inc('S/b.txt'), inc('S/c.txt')]), app.section.value, { signal: stop.signal, onStep: (n) => { if (n === 1) stop.abort(); } });
    expect(r).toMatchObject({ pages: 2, stopped: true });
    s.addFile = async () => { throw new Error('The disk is full.'); };
    const bad = await importPlan(app, planImport([inc('T/a.md', '![x](p.png)'), inc('T/p.png', PNG), inc('T/z.txt')]), app.section.value);
    expect(bad.bad).toEqual(['T/a.md: The disk is full.']);
    expect(bad.pages).toBe(1);
    await app.reload();
    expect(app.tree.value.flatMap((n) => n.sections).find((x) => x.title === 'T')!.pages.map((p) => p.title)).toEqual(['z']); // never half a page
  });
});

describe('taking notes out', () => {
  const draw = (text: string, kind: 'rich' | 'plain' = 'rich') => {
    const doc = document.implementation.createHTMLDocument('');
    return renderPage({ ref: 'N/S/P', title: 'A <b>title</b>', kind, id: null, created: 0, modified: 0 }, text, { picture: (_p, n) => `pic:${n}`, file: (_p, n) => `file:${n}`, inside: (_f, h) => (h.includes('Two') ? 'N/S/Two' : null) }, doc);
  };
  it('words can never turn into code', () => {
    const e = draw('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[a](javascript:alert(1)) <b onclick=x>b</b>\n\n`<i>`');
    expect(e.querySelectorAll('script, img, b, i, [onclick], a')).toHaveLength(0);
    expect(e.querySelector('h1')!.textContent).toBe('A <b>title</b>');
    expect(e.textContent).toContain('<script>alert(1)</script>');
    expect(draw('<b>x</b>\n  y', 'plain').querySelector('pre')!.textContent).toBe('<b>x</b>\n  y');
  });
  it('keeps the indent of a line', () => {
    const a = draw('for x in y:\n\n\u00a0\u00a0\u00a0\u00a0print(x)\n');
    expect([...a.querySelectorAll('p')].map((p) => p.textContent)).toEqual(['for x in y:', '    print(x)']);
    expect(SHEET).toMatch(/\.doc p\{white-space:pre-wrap\}/);
  });
  it('keeps headings, lists, boxes, tables, pictures and links', () => {
    const e = draw('---\nx: 1\n---\n## H\n\n3. three\n   - [x] done\n   - [ ] open\n\n| a | b |\n| :-: | -: |\n| 1 | **2** |\n\n![Cap](files/p%20q.png)<!--scifi {"width":40}-->\n\n[See](files/v.mp4)<!--scifi {"type":"video"}-->\n\n[Two](../Two/page.md) [gone](../Gone/page.md) [web](https://example.org) [[Two]]\n');
    expect(e.querySelector('h3')!.textContent).toBe('H');
    expect(e.querySelector('ol')!.getAttribute('start')).toBe('3');
    expect([...e.querySelectorAll('.box')].map((b) => b.getAttribute('aria-label'))).toEqual(['Done', 'Not done']);
    expect([...e.querySelectorAll('td')].map((c) => [c.textContent, c.dataset.align])).toEqual([['1', 'center'], ['2', 'right']]);
    expect(e.querySelector('img')).toMatchObject({ alt: 'Cap' });
    expect(e.querySelector('img')!.getAttribute('src')).toBe('pic:p q.png');
    expect(e.querySelector('video')!.getAttribute('src')).toBe('file:v.mp4');
    expect([...e.querySelectorAll('a')].map((a) => a.textContent)).toEqual(['Two', 'web', 'Two']);
    expect(e.textContent).not.toContain('x: 1');
  });
  it('a section as one web page: pictures inside, words safe, everything in order', async () => {
    const page = await s.createPage('Physics/Waves', 'With picture', 'rich', '');
    await s.addFile(page.ref, new File([PNG as BlobPart], 'dot.png'), 'dot.png');
    await s.savePage(page.ref, '![Dot](files/dot.png)\n\n![Gone](files/gone.png)\n', null);
    await app.reload();
    const steps: string[] = [];
    await exportTo(app, 'Physics/Waves', 'html', { onStep: (_d, _o, t) => steps.push(t) });
    const e = host.exports[0], doc = new DOMParser().parseFromString(e.text, 'text/html');
    expect(e).toMatchObject({ what: 'html', name: 'Waves', done: true });
    expect(steps).toHaveLength(6);
    expect([...doc.querySelectorAll('article > h1')].map((h) => h.textContent)).toEqual(['Simple harmonic motion', 'Wave equation', 'Doppler effect', 'What is 5/7 of a wavelength?', 'Pendulum lab', 'With picture']);
    expect(e.text).toContain('<img src="data:image/png;base64,Physics/Waves/With picture/dot.png" alt="Dot">');
    expect(doc.querySelector('meta[http-equiv]')!.getAttribute('content')).toContain("default-src 'none'");
    const link = [...doc.querySelectorAll('a')].find((a) => a.textContent === 'Doppler effect' && !a.closest('nav'))!;
    expect(doc.querySelector(link.getAttribute('href')!)!.querySelector('h1')!.textContent).toBe('Doppler effect');
  });
  it('stopping takes a half-written document away', async () => {
    const stop = new AbortController();
    await expect(exportTo(app, 'Physics/Waves', 'html', { signal: stop.signal, onStep: (n) => { if (n === 1) stop.abort(); } })).rejects.toThrow('Stopped');
    expect(host.exports).toEqual([]);
  });
});
