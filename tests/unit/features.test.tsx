// @vitest-environment happy-dom
import { render } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureRich, insertGroups, insertInto, insertItems, matching, useApp } from '../../src/app/insert';
import { best } from '../../src/app/Picker';
import { editorOf, PageView } from '../../src/app/PageView';
import { nudge, placeFor, target } from '../../src/app/drag';
import { App } from '../../src/core/app';
import { WebHost } from '../../src/core/host';
import { fill } from '../../src/dev/sample';
import { restore } from '../../src/features/history';
import { ink } from '../../src/features/ink';
import { media } from '../../src/features/media';
import { keep, stillMissing } from '../../src/features/rescue';
import { fromPage, saveAsTemplate } from '../../src/features/templates';
import { BUILT_IN, fillIn } from '../../src/features/templates/built-in';
import { studio3d } from '../../src/features/studio3d';
import { writing } from '../../src/features/writing';
import { inTable } from '../../src/editor/rich/table';
import type { RichEditor } from '../../src/editor/rich/rich';
import { MemoryStorage } from '../../src/storage/memory';
import { StoreError } from '../../src/storage/types';

let s: MemoryStorage, host: WebHost, app: App, box: HTMLElement;
const SHM = 'Physics/Waves/Simple harmonic motion.txt', WAVE = 'Physics/Waves/Wave equation', DOP = 'Physics/Waves/Doppler effect.txt';
const titles = (section = 'Physics/Waves') => app.tree.value.flatMap((n) => n.sections).find((x) => x.ref === section)!.pages.map((p) => p.title);
const draw = () => render(<>{app.tabs.value.map((t) => <PageView key={t.key} app={app} tab={t} />)}</>, box);

beforeEach(async () => {
  s = new MemoryStorage();
  await fill(s);
  host = new WebHost();
  app = new App(s, host);
  await app.start();
  useApp(app);
  box = document.body.appendChild(document.createElement('div'));
  draw();
});
afterEach(() => { render(null, box); box.remove(); });

describe('things to insert', () => {
  it('the menu shows everything, finds a to-do by any of its names, and leaves out what a table cell cannot hold', async () => {
    [writing, ink, studio3d, media].forEach((f) => f(app));
    await app.openPage(WAVE);
    await vi.waitFor(() => { draw(); expect(editorOf(app.active.value)?.kind).toBe('rich'); });
    const ed = editorOf(app.active.value) as RichEditor, titles = () => insertGroups(ed).flatMap((g) => g.items.map((i) => i.title));
    ed.editor.commands.setTextSelection(20); // ordinary words: a line that is a heading is not offered to become the same heading
    const all = titles();
    expect(all).toHaveLength(insertItems().length);
    for (const t of ['3D drawing', 'Ink drawing', 'Voice note', 'Heading 1', 'Table']) expect(all).toContain(t);
    expect(matching('', ed).map((i) => i.title).sort()).toEqual([...all].sort());
    for (const t of ['todo', 'to-do', 'to do', 'task']) expect(matching(t, ed)[0]?.title, t).toBe('To-do list');
    ed.editor.commands.setContent('<table><tr><th>a</th></tr><tr><td>b</td></tr></table>');
    ed.editor.commands.setTextSelection(4);
    expect(inTable(ed.editor)).toBe(true);
    const cell = titles();
    for (const t of ['Heading 1', 'Bullet list', 'Numbered list', 'To-do list', 'Quote', 'Code']) { expect(all).toContain(t); expect(cell).not.toContain(t); }
    for (const t of ['3D drawing', 'Table', 'Date and time']) expect(cell).toContain(t);
    expect(matching('code', ed).map((i) => i.title)).not.toContain('Code');
  });
  it('a plain page is only turned after a yes, and the thing then goes into the new page', async () => {
    const tab = app.active.value!;
    const no = ensureRich(tab);
    await vi.waitFor(() => expect(app.question.value?.yes).toBe('Turn into a page'));
    app.question.value!.answer(false);
    expect(await no).toBeNull();
    expect((await s.readPage(SHM)).kind).toBe('plain');

    const run = vi.fn();
    const yes = insertInto(tab, { id: 'x.y', title: 'X', icon: 'code', run });
    await vi.waitFor(() => expect(app.question.value).not.toBeNull());
    app.question.value!.answer(true);
    await vi.waitFor(() => { draw(); expect(editorOf(app.active.value)?.kind).toBe('rich'); });
    await yes;
    expect(run).toHaveBeenCalledOnce();
    const ctx = run.mock.calls[0][0];
    expect(ctx.page.ref()).toBe('Physics/Waves/Simple harmonic motion');
    ctx.embed({ type: 'image', src: 'a.png', alt: 'A', data: { width: 40 } });
    expect(await app.active.value!.session.settle()).toBe(true);
    const doc = await s.readPage('Physics/Waves/Simple harmonic motion');
    expect(doc.text).toContain('![A](files/a.png)<!--scifi {"width":40}-->');
    expect(doc.text).toContain('F = -kx');
  });
});

describe('history', () => {
  it('brings an earlier text back in the editor and on the disk, and Undo takes that back', async () => {
    const tab = app.active.value!, was = tab.session.text;
    await restore(app, tab, { text: 'long ago', format: 'txt' });
    expect((await s.readPage(SHM)).text).toBe('long ago');
    expect(editorOf(tab)!.text()).toBe('long ago');
    app.toasts.value.at(-1)!.action!.run();
    await vi.waitFor(async () => expect((await s.readPage(SHM)).text).toBe(was));
    const past = await Promise.all((await s.history(SHM)).map(async (v) => (await s.historyRead(SHM, v.id)).text));
    expect(past).toContain('long ago');
  });
  it('changes nothing while the page cannot be saved', async () => {
    const tab = app.active.value!;
    s.failSaves = new StoreError('io', 'The disk is full.');
    tab.session.edit(() => 'typed');
    await restore(app, tab, { text: 'long ago', format: 'txt' });
    expect(tab.session.words).toBe('typed');
    s.failSaves = null;
    await tab.session.settle();
  });
});

describe('words that were not saved', () => {
  const one = (page: string, text: string) => ({ key: `k-${page}-${text.length}`, page, title: page.split('/').pop()!.replace('.txt', ''), text, format: 'txt' as const, at: 1 });
  it('are only shown when they are not on their page after all', async () => {
    const list = [one(DOP, (await s.readPage(DOP)).text), one(DOP, 'other words'), one('Physics/Waves/Gone.txt', 'alone'), one(SHM, '  ')];
    for (const r of list) await host.rescue.put(r);
    expect((await stillMissing(app, list)).map((r) => r.text)).toEqual(['other words', 'alone']);
    expect([...host.saved.values()].map((r) => r.text)).toEqual(['other words', 'alone']);
  });
  it('become a page of their own, and the copy stays until that worked', async () => {
    const r = one(DOP, 'other words');
    await host.rescue.put(r);
    vi.spyOn(s, 'createPage').mockRejectedValueOnce(new StoreError('io', 'The disk is full.'));
    expect(await keep(app, r)).toBe(false);
    expect(host.saved.size).toBe(1);
    expect(await keep(app, r)).toBe(true);
    expect(host.saved.size).toBe(0);
    expect((await s.readPage('Physics/Waves/Doppler effect (not saved before).txt')).text).toBe('other words');
    expect(await keep(app, one('Old/Place/Page.txt', 'from a section that is gone'))).toBe(true);
  });
});

describe('templates', () => {
  it('today’s date goes in, and nothing else changes', () => {
    const at = new Date(2026, 11, 8, 9, 5);
    expect(fillIn('{{date}} at {{time}} {{other}} {x}', at)).toBe('8 December 2026 at 09:05 {{other}} {x}');
    for (const t of BUILT_IN) expect(fillIn(t.text, at)).not.toContain('{{');
  });
  it('a page is saved as one, with its files, and used again', async () => {
    await s.addFile(WAVE, new Blob([new Uint8Array(3)]), 'a.png');
    await saveAsTemplate(app, WAVE);
    const mine = app.tree.value.find((n) => n.title === 'Templates')!.sections[0].pages[0];
    expect(mine.title).toBe('Wave equation');
    await fromPage(app, mine);
    const now = app.active.value!.session;
    expect(now.ref).toBe('Physics/Waves/Wave equation (2)');
    expect((await s.files(now.ref)).map((f) => f.name)).toEqual(['a.png']);
    expect(app.wantTitle.value).toBe(app.active.value!.key);
  });
});

describe('dragging', () => {
  it('pages go beside pages and into other sections, and nowhere else', () => {
    expect(target(SHM, DOP, 'top')).toEqual({ ref: DOP, where: 'before' });
    expect(target(SHM, 'Physics/Optics', 'top')).toEqual({ ref: 'Physics/Optics', where: 'into' });
    for (const over of [null, SHM, 'Physics/Waves', 'Physics', WAVE.split('/')[0]]) expect(target(SHM, over, 'top')).toBeNull();
    expect(target('Physics/Waves', 'Ideas', 'bottom')).toEqual({ ref: 'Ideas', where: 'into' });
    expect(target('Physics', 'Ideas', 'bottom')).toEqual({ ref: 'Ideas', where: 'after' });
  });
  it('lands where the line was shown', async () => {
    const before = titles();
    const to = placeFor(app, SHM, { ref: DOP, where: 'after' });
    expect(to).toEqual({ parent: 'Physics/Waves', index: 2 });
    await app.move(SHM, to.parent, to.index);
    expect(titles()).toEqual([before[1], before[2], before[0], ...before.slice(3)]);
    await nudge(app, SHM, -1);
    await nudge(app, SHM, -1);
    await nudge(app, SHM, -1); // it is the first already
    expect(titles()).toEqual(before);
  });
});

it('an action that takes something away is never the first answer', () => {
  const list = [{ t: 'Move this page to the trash', danger: true }, { t: 'Move this page to another section', danger: false }];
  expect(best(list, 'move this page', (c) => c.t, 10, (c) => (c.danger ? -100 : 0))[0].danger).toBe(false);
});
