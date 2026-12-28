// @vitest-environment happy-dom
// The whole window: a title, a caption or a name that is being typed is kept, whichever way its page goes away. And the
// newest wish decides which page is in front and who has the keyboard.
import { render } from 'preact';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { placeIn, placesOf, movePlaces } from '../../src/app/places';
import { editorOf } from '../../src/app/PageView';
import { Shell } from '../../src/app/Shell';
import { App } from '../../src/core/app';
import { registerAppCommands } from '../../src/core/app-commands';
import { handleKey } from '../../src/core/commands';
import { WebHost } from '../../src/core/host';
import type { RichEditor } from '../../src/editor/rich/rich';
import { media } from '../../src/features/media';
import { search } from '../../src/features/search';
import { closeFind, find } from '../../src/features/search/find';
import { writing } from '../../src/features/writing';
import { plainToMarkdown } from '../../src/format/markdown';
import { MemoryStorage } from '../../src/storage/memory';
import { StoreError } from '../../src/storage/types';

const at = (name: string) => `Lab/Waves/${name}`;
let s: MemoryStorage, host: WebHost, app: App, box: HTMLElement;
const $ = <T extends HTMLElement = HTMLElement>(css: string) => box.querySelector<T>(css)!;
const row = (name: string) => [...box.querySelectorAll<HTMLElement>('.row.is-page')].find((r) => r.querySelector('.row-title')?.textContent === name)!;
const tab = (name: string) => [...box.querySelectorAll<HTMLElement>('[role=tab]')].find((t) => t.textContent === name)!;
const title = () => $<HTMLTextAreaElement>('.page:not([hidden]) .page-title');
const front = () => app.active.value?.session.title.value;
const names = async (section = 'Waves') => (await s.tree())[0].sections.find((x) => x.title === section)!.pages.map((p) => p.title);
const text = async (ref: string) => (await s.readPage(ref)).text;
const wait = (ms = 60) => new Promise((r) => setTimeout(r, ms));
const key = (k: string, o: KeyboardEventInit = {}) => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }));
/** What the mouse does: the press puts the keyboard there, unless somebody stops that. */
function press(el: HTMLElement, button = 0) {
  const o = { button, bubbles: true, cancelable: true };
  el.dispatchEvent(new PointerEvent('pointerdown', o));
  if (el.dispatchEvent(new MouseEvent('mousedown', o))) {
    const to = el.closest<HTMLElement>('input, textarea, button, [tabindex], [contenteditable=true]');
    if (to) to.focus();
    else (document.activeElement as HTMLElement | null)?.blur();
  }
}
function click(el: HTMLElement, o: MouseEventInit = {}) {
  press(el, o.button);
  el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: o.button }));
  el.dispatchEvent(new MouseEvent(o.button ? 'auxclick' : 'click', { bubbles: true, cancelable: true, detail: 1, ...o }));
}
/** Type into the field that has the keyboard, as someone does who has not left it yet. */
function type(words: string) {
  const el = document.activeElement as HTMLTextAreaElement;
  expect(el.matches('input, textarea'), 'the keyboard is in a field').toBe(true);
  el.value = words;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
/** Which part of the window gets the next key. */
const typing = () => {
  const el = document.activeElement as HTMLElement | null;
  if (!el || el === document.body) return 'nowhere';
  if (el.closest('.find-bar')) return 'find bar';
  if (el.closest('[data-row]')) return `row ${el.closest<HTMLElement>('[data-row]')!.dataset.ref}`;
  const t = app.tabs.value.find((x) => editorOf(x)?.dom.contains(el));
  return t ? `words of ${t.session.title.value}` : el.matches('.page-title') ? 'title' : el.outerHTML.slice(0, 80);
};
const goesTo = (where: string) => vi.waitFor(() => expect(typing()).toBe(where));
/** These pages are open beside each other, the last one in front with the keyboard in its words. */
const open = async (...pages: string[]) => {
  for (const p of pages) await app.openPage(at(p), { newTab: true });
  await goesTo(`words of ${pages.at(-1)!.replace('.txt', '')}`);
};
/** Reading these pages takes so long. */
const slow = (ms: Record<string, number>) => {
  const read = s.readPage.bind(s);
  return vi.spyOn(s, 'readPage').mockImplementation(async (r) => { await wait(ms[r.split('/').pop()!] ?? 0); return read(r); });
};

const listener = (e: KeyboardEvent) => { if (!document.querySelector('dialog[open]')) handleKey(e); };
beforeAll(() => {
  s = new MemoryStorage();
  host = new WebHost();
  app = new App(s, host);
  registerAppCommands(app);
  [writing, search, media].forEach((f) => f(app));
  app.onMoved.push((from, to) => movePlaces(app, from, to));
  box = document.body.appendChild(document.createElement('div'));
  render(<Shell app={app} />, box);
  addEventListener('keydown', listener, true);
});
beforeEach(async () => {
  for (const t of [...app.tabs.value]) await app.closeTab(t.key);
  for (const n of await s.tree()) await s.trash(n.ref);
  const nb = await s.createNotebook('Lab'), waves = await s.createSection(nb, 'Waves'), light = await s.createSection(nb, 'Light');
  await s.createPage(waves, 'One', 'rich', 'first words\n');
  await s.createPage(waves, 'Two', 'rich', 'second words\n');
  await s.createPage(waves, 'Three', 'rich', 'third words\n');
  await s.createPage(waves, 'Four', 'rich', 'fourth\n\n![](files/a.png)\n');
  await s.writeFile(at('Four'), 'a.png', new Uint8Array([1]), false);
  await s.createPage(light, 'Lens', 'rich', 'glass\n');
  app.section.value = waves;
  await app.start();
  for (const t of [...app.tabs.value]) await app.closeTab(t.key);
  app.showSection(waves);
  app.renaming.value = null;
  closeFind(app);
  (document.activeElement as HTMLElement | null)?.blur();
  await wait(10);
});
afterEach(() => { vi.restoreAllMocks(); });
afterAll(() => { render(null, box); box.remove(); removeEventListener('keydown', listener, true); });

describe('a title that is being typed is kept', () => {
  /** Three pages are open, the one in the middle is in front, and its title has just been typed. */
  const typed = async (name = 'Sound') => {
    await open('One', 'Two', 'Three');
    app.activate(app.tabs.value[1].key);
    await goesTo('words of Two');
    title().focus();
    type(name);
  };
  const ways: Record<string, () => unknown> = {
    'Ctrl+W': () => key('w', { ctrlKey: true }),
    'Ctrl+Tab': () => key('Tab', { ctrlKey: true }),
    'Ctrl+Shift+Tab': () => key('Tab', { ctrlKey: true, shiftKey: true }),
    'a middle click on its tab': () => click(tab('Two'), { button: 1 }),
    'the cross of its tab': () => click(tab('Two').parentElement!.querySelector<HTMLElement>('.tab-close')!),
    'a click on another tab': () => click(tab('One')),
    'a middle click on another page in the list': () => click(row('Four'), { button: 1 }),
    'a click on another page in the list': () => click(row('Four')),
    'Ctrl+N': () => key('n', { ctrlKey: true }),
    'a page that is opened by something else': () => app.openPage(at('Four')),
    'a page that comes back': async () => { const { id } = await s.trash(at('Four')); await app.restore(id); },
    'closing the window': () => host.close(),
  };
  for (const [name, go] of Object.entries(ways)) it(`with ${name}`, async () => {
    await typed();
    await go();
    await vi.waitFor(async () => expect(await names()).toContain('Sound'));
    expect(await names()).not.toContain('Two');
    expect(app.toasts.value.filter((t) => t.tone)).toEqual([]);
    const still = app.tabs.value.find((t) => t.session.ref === at('Sound'));
    if (still) expect($<HTMLTextAreaElement>(`#page-${still.key} .page-title`).value).toBe('Sound');
  });
  it('and the words that were typed before it', async () => {
    await typed();
    editorOf(app.active.value)!.focus('end');
    (editorOf(app.active.value) as RichEditor).insert(' and more');
    title().focus();
    type('Sound');
    key('w', { ctrlKey: true });
    await vi.waitFor(async () => expect(await text(at('Sound'))).toBe('second words and more\n'));
    await vi.waitFor(() => expect(app.tabs.value.map((t) => t.session.title.value)).toEqual(['One', 'Three']));
  });
  it('when the page goes into its own window, which opens it under its new name', async () => {
    await typed();
    key('O', { ctrlKey: true, shiftKey: true });
    await vi.waitFor(() => expect(host.opened.at(-1)).toBe(at('Sound')));
    expect(app.tabs.value.map((t) => t.session.ref)).toEqual([at('One'), at('Three')]);
  });
  it('when the page is dragged to another section, also when its name is not on the disk yet', async () => {
    for (const ms of [0, 60]) {
      await typed(`Sound ${ms}`);
      const real = s.rename.bind(s);
      const spy = vi.spyOn(s, 'rename').mockImplementation(async (r, t) => { await wait(ms); return real(r, t); });
      const from = row('Two'), light = $('.row.is-section[data-ref="Lab/Light"]');
      press(from);
      await wait(20);
      vi.spyOn(document, 'elementFromPoint').mockReturnValue(light);
      dispatchEvent(new PointerEvent('pointermove', { clientX: 60, clientY: 60 }));
      dispatchEvent(new PointerEvent('pointerup', { clientX: 60, clientY: 60 }));
      await vi.waitFor(async () => expect(await names('Light')).toContain(`Sound ${ms}`));
      expect(app.toasts.value.filter((t) => t.tone)).toEqual([]);
      spy.mockRestore();
      await s.createPage('Lab/Waves', 'Two', 'rich', 'second words\n');
      await app.reload();
      for (const t of [...app.tabs.value]) await app.closeTab(t.key);
    }
  });
  it('also when the name is taken already: it gets a number, as when the field is left', async () => {
    await typed('One');
    const was = (await s.tree())[0].sections[0].pages.length;
    key('w', { ctrlKey: true });
    await vi.waitFor(async () => expect((await s.tree())[0].sections[0].pages.map((p) => p.ref)).toContain(at('One (2)')));
    expect((await s.tree())[0].sections[0].pages).toHaveLength(was);
    expect(await text(at('One (2)'))).toBe('second words\n');
    expect(await text(at('One'))).toBe('first words\n');
  });
  it('a name that is refused is said, and the page closes all the same', async () => {
    await typed();
    vi.spyOn(s, 'rename').mockRejectedValue(new StoreError('io', 'This name can’t be used.'));
    key('w', { ctrlKey: true });
    await vi.waitFor(() => expect(app.tabs.value).toHaveLength(2));
    expect(app.toasts.value.map((t) => t.text)).toContain('This name can’t be used.');
    expect(await names()).toContain('Two');
  });
  it('the title of a new page, when the window is closed at once', async () => {
    await open('One');
    key('n', { ctrlKey: true });
    await goesTo('title');
    type('Biology week 3');
    expect(await app.finish()).toBe(true);
    expect(await names()).toContain('Biology week 3');
  });
  it('closing the window waits for a slow disk, and never hangs', async () => {
    await typed();
    const real = s.rename.bind(s), spy = vi.spyOn(s, 'rename').mockImplementation(async (r, t) => { await wait(300); return real(r, t); });
    const saved = vi.spyOn(host, 'saveSettings');
    expect(await app.finish()).toBe(true);
    expect(await names()).toContain('Sound');
    expect(saved.mock.calls.at(-1)![0].tabs, 'the next start finds the page').toContain(at('Sound'));
    spy.mockImplementation(() => new Promise(() => {}));
    title().focus();
    type('Never');
    vi.useFakeTimers();
    try {
      const done = app.finish();
      await vi.advanceTimersByTimeAsync(8000);
      expect(await done).toBe(true);
    } finally { vi.useRealTimers(); }
    (app as unknown as { naming: null }).naming = null; // that disk will never answer
  });
  it('is not replaced while somebody types, and Escape still brings the old one back', async () => {
    await typed('Soun');
    await app.rename(at('Two'), 'From elsewhere');
    expect(title().value).toBe('Soun');
    key('Escape');
    await wait();
    expect(title().value).toBe('From elsewhere');
    expect(await names()).toContain('From elsewhere');
  });
});

describe('what else is being typed is kept', () => {
  const caption = async () => {
    await open('One', 'Four');
    const rich = editorOf(app.active.value) as RichEditor;
    let pos = -1;
    rich.editor.state.doc.descendants((n, p) => { if (n.type.name === 'embed') pos = p; });
    rich.editor.view.dispatch(rich.editor.state.tr.setNodeMarkup(pos, undefined, { ...rich.editor.state.doc.nodeAt(pos)!.attrs, alt: 'Old' }));
    await vi.waitFor(() => expect($('.page:not([hidden]) .media-caption')).toBeTruthy());
    $('.page:not([hidden]) .media-caption').focus();
    type('A wave');
  };
  const ways: Record<string, () => unknown> = { 'Ctrl+W': () => key('w', { ctrlKey: true }), 'a middle click on its tab': () => click(tab('Four'), { button: 1 }), 'closing the window': () => app.finish(), 'Ctrl+Tab': () => key('Tab', { ctrlKey: true }) };
  for (const [name, go] of Object.entries(ways)) it(`the caption of a picture, with ${name}`, async () => {
    await caption();
    await go();
    await vi.waitFor(async () => expect(await text(at('Four'))).toContain('![A wave](files/a.png)'), 2000);
  });
  it('a name in the list, when the window closes', async () => {
    app.renaming.value = at('Two');
    await vi.waitFor(() => expect($('.name-field')).toBe(document.activeElement));
    type('Sound');
    await app.finish();
    expect(await names()).toContain('Sound');
  });
  it('a name in the list, when a page of another section comes to the front', async () => {
    await app.openPage('Lab/Light/Lens', { newTab: true });
    await open('One');
    app.renaming.value = at('Two');
    await vi.waitFor(() => expect($('.name-field')).toBe(document.activeElement));
    type('Sound');
    key('Tab', { ctrlKey: true });
    await vi.waitFor(async () => expect(await names()).toContain('Sound'));
    expect(front()).toBe('Lens');
    expect(app.renaming.value).toBeNull();
  });
});

describe('a page that is on its way to the trash', () => {
  it('what is typed in it until it is there is put aside, not lost', async () => {
    await open('One', 'Two');
    const real = s.trash.bind(s);
    vi.spyOn(s, 'trash').mockImplementation(async (r) => { await wait(80); return real(r); });
    const gone = app.remove(at('Two'));
    await wait(20);
    (editorOf(app.active.value) as RichEditor).insert('late ');
    await gone;
    await vi.waitFor(async () => expect((await host.rescue.list()).map((x) => x.text)).toEqual(['late second words\n']));
    expect(app.tabs.value.map((t) => t.session.ref)).toEqual([at('One')]);
    for (const x of await host.rescue.list()) await host.rescue.drop(x.key);
  });
});

describe('the newest wish decides', () => {
  it('a click that waits to become a double-click ends when a new page was asked for', async () => {
    await open('One');
    click(row('Two'));
    await wait(60);
    key('n', { ctrlKey: true });
    await goesTo('title');
    type('My plan for today');
    await wait(320);
    expect(typing()).toBe('title');
    expect(title().value).toBe('My plan for today');
    expect(app.tabs.value.map((t) => t.session.ref)).toEqual([at('One'), at('Untitled page')]);
    expect(await text(at('Two'))).toBe('second words\n');
  });
  it('Ctrl+N right after a name was typed in the list: the page that is open does not get the first letters', async () => {
    await open('One');
    for (const f of ['createPage', 'readPage', 'rename', 'tree'] as const) {
      const real = (s[f] as (...a: unknown[]) => Promise<unknown>).bind(s);
      vi.spyOn(s, f).mockImplementation((async (...a: unknown[]) => { await wait(40); return real(...a); }) as never);
    }
    app.renaming.value = at('Two');
    await vi.waitFor(() => expect($('.name-field')).toBe(document.activeElement));
    type('Sound');
    key('n', { ctrlKey: true });
    const seen = new Set<string>();
    for (let i = 0; i < 60 && typing() !== 'title'; i++) { seen.add(typing()); await wait(10); }
    expect(typing()).toBe('title');
    expect([...seen]).not.toContain('words of One');
    expect(front()).toBe('Untitled page');
    vi.restoreAllMocks();
    expect(await names()).toEqual(expect.arrayContaining(['Sound', 'Untitled page']));
  });
  it('and when someone clicks into the title or the words of the page in front', async () => {
    await open('One');
    for (const el of [title(), editorOf(app.active.value)!.dom.querySelector<HTMLElement>('[contenteditable=true]')!]) {
      click(row('Two'));
      await wait(60);
      click(el);
      await wait(320);
      expect(front()).toBe('One');
      expect(typing()).toBe(el === title() ? 'title' : 'words of One');
    }
    click(row('Two'));
    await goesTo('words of Two');
  });
  it('a page that was slow to read does not take the place of a newer one', async () => {
    await open('One');
    slow({ Two: 150, Three: 20 });
    void app.openPage(at('Two'));
    void app.openPage(at('Three'));
    await goesTo('words of Three');
    await wait(220);
    expect(front()).toBe('Three');
    expect(app.tabs.value.map((t) => t.session.ref)).toEqual([at('Three')]);
    // Asked for in a tab of its own, it still gets that tab, behind the others.
    void app.openPage(at('Two'), { newTab: true });
    void app.openPage(at('Four'), { newTab: true });
    await goesTo('words of Four');
    await wait(220);
    expect(front()).toBe('Four');
    expect(app.tabs.value.map((t) => t.session.ref)).toEqual([at('Three'), at('Four'), at('Two')]);
  });
  it('a page takes the place of the one that was in front when it was asked for, not of another', async () => {
    await open('One', 'Two');
    slow({ Three: 100 });
    void app.openPage(at('Three'));
    await app.remove(at('Two'));
    expect(front()).toBe('One');
    await goesTo('words of Three');
    expect(app.tabs.value.map((t) => t.session.ref)).toEqual([at('One'), at('Three')]);
  });
  it('the word to look for stays in the find field when the page comes after it', async () => {
    for (const ms of [0, 200]) {
      for (const t of [...app.tabs.value]) await app.closeTab(t.key);
      closeFind(app);
      await open('One');
      const spy = slow({ Four: ms });
      click(row('Four'));
      await wait(80);
      key('Control', { ctrlKey: true });
      key('f', { ctrlKey: true });
      await goesTo('find bar');
      type('fou');
      await vi.waitFor(() => expect(front()).toBe('Four'));
      await wait(80);
      expect(typing()).toBe('find bar');
      expect(find.value.text).toBe('fou');
      spy.mockRestore();
    }
  });
  it('a place chosen in "Search all pages" is left alone when someone looks for something else before its page is there', async () => {
    await open('One');
    key('F', { ctrlKey: true, shiftKey: true });
    await vi.waitFor(() => expect($('dialog input')).toBeTruthy());
    $('dialog input').focus();
    type('second');
    await vi.waitFor(() => expect(box.querySelectorAll('.hit')).toHaveLength(1));
    slow({ Two: 200 });
    key('Enter');
    await vi.waitFor(() => expect($('dialog')).toBeNull());
    key('f', { ctrlKey: true });
    await goesTo('find bar');
    type('wo');
    await vi.waitFor(() => expect(front()).toBe('Two'));
    await wait(120);
    expect([typing(), find.value.text]).toEqual(['find bar', 'wo']);
  });
  it('the keyboard stays in the list for someone who went on there', async () => {
    await open('One');
    click(row('Two'));
    await wait(30);
    key('ArrowDown');
    await vi.waitFor(() => expect(front()).toBe('Two'));
    await wait();
    expect(typing()).toBe(`row ${at('Three')}`);
    // Without that, the page gets it as before.
    click(row('Four'));
    await goesTo('words of Four');
  });
  it('closing a tab does not take the keyboard from where it is by then', async () => {
    await open('One', 'Two');
    const real = s.savePage.bind(s);
    vi.spyOn(s, 'savePage').mockImplementation(async (...a) => { await wait(120); return real(...a); });
    (editorOf(app.active.value) as RichEditor).insert('x');
    key('w', { ctrlKey: true });
    press(row('Three'));
    await vi.waitFor(() => expect(front()).toBe('One'));
    await wait();
    expect(typing()).toBe(`row ${at('Three')}`);
  });
});

describe('a plain page that is turned into a page', () => {
  const plain = async (words: string, cursor: number) => {
    const p = await s.createPage('Lab/Waves', 'Flat', 'plain', words);
    await app.reload();
    const t = (await app.openPage(p.ref, { newTab: true }))!;
    await goesTo('words of Flat');
    const ed = editorOf(t)!;
    (document.activeElement as HTMLElement).blur(); // the double of the window cannot move a cursor that is seen
    ed.setCursor(cursor);
    dispatchEvent(new Event('blur')); // the place is noted then
    await app.makeRich(t, plainToMarkdown);
    await vi.waitFor(() => expect(editorOf(app.active.value)?.kind).toBe('rich'));
    return editorOf(app.active.value) as RichEditor;
  };
  const cases: [string, string, number | undefined][] = [
    ['Shopping\n\nmilk\nbread and butter', 'Shopping\n\nmilk\nbread and butterZZ', undefined],
    ['old one\n    kept\nfor x:\n    y * 2', 'old one\n    kept\nfor x:\n    y * 2ZZ', undefined],
    ['Shopping\n\nmilk\nbread and butter', 'Shopping\n\nmilk\nbread ZZand butter', 'Shopping\n\nmilk\nbread '.length],
    ['Shopping\n\nmilk\nbread and butter', 'Shopping\n\nmilk\nZZbread and butter', 'Shopping\n\nmilk\n'.length],
    ['Shopping\n\n• milk\n• bread and butter\n\nand more', 'Shopping\n\nmilk\nbreaZZd and butter\n\nand more', 'Shopping\n\n• milk\n• brea'.length],
  ];
  for (const [words, then, cursor] of cases) it(`the cursor stays where it was: ${JSON.stringify(then)}`, async () => {
    const ed = await plain(words, cursor ?? words.length);
    ed.editor.view.dispatch(ed.editor.state.tr.insertText('ZZ'));
    const letters = (t: string) => t.replace(/\s+/g, ' ').trim(); // there is an empty line below code
    expect(letters(ed.editor.state.doc.textBetween(0, ed.editor.state.doc.content.size, '\n', '\n'))).toBe(letters(then));
  });
  it('a kept place from before it was turned is not used either', () => {
    app.set({ more: { places: { [at('Flat.txt')]: [120, 33], [at('One')]: [5, 7] } } });
    movePlaces(app, at('Flat.txt'), at('Flat'));
    expect(placesOf(app)).toEqual({ [at('Flat')]: [120, 0], [at('One')]: [5, 7] });
    movePlaces(app, 'Lab/Waves', 'Lab/Sea');
    expect(placesOf(app)).toEqual({ 'Lab/Sea/Flat': [120, 0], 'Lab/Sea/One': [5, 7] });
    app.set({ more: { places: {} } });
  });
  it('words that cannot be found again put the cursor at the end', async () => {
    const ed = await plain('one', 1);
    expect(placeIn(ed.editor.state.doc, 'far more letters than there are')).toBe(ed.editor.state.doc.content.size);
  });
});
