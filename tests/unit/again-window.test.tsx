// @vitest-environment happy-dom
// The whole window: where the next key goes. Also what goes away together with a page, and the middle mouse button.
import { batch } from '@preact/signals';
import { render } from 'preact';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { showMenu } from '../../src/app/Menu';
import { editorOf } from '../../src/app/PageView';
import { Shell } from '../../src/app/Shell';
import { App } from '../../src/core/app';
import { registerAppCommands } from '../../src/core/app-commands';
import { handleKey } from '../../src/core/commands';
import { WebHost } from '../../src/core/host';
import { tellFollow } from '../../src/editor/hooks';
import type { RichEditor } from '../../src/editor/rich/rich';
import { media } from '../../src/features/media';
import { search } from '../../src/features/search';
import { closeFind, find } from '../../src/features/search/find';
import { trash } from '../../src/features/trash';
import { writing } from '../../src/features/writing';
import { MemoryStorage } from '../../src/storage/memory';

const at = (name: string) => `Lab/Waves/${name}${name === 'Three' ? '.txt' : ''}`;
let s: MemoryStorage, app: App, box: HTMLElement;
const $ = <T extends HTMLElement = HTMLElement>(css: string) => box.querySelector<T>(css)!;
const row = (name: string) => [...box.querySelectorAll<HTMLElement>('.row.is-page')].find((r) => r.querySelector('.row-title')?.textContent === name)!;
const tab = (name: string) => [...box.querySelectorAll<HTMLElement>('[role=tab]')].find((t) => t.textContent!.includes(name))!;
const button = (name: string) => [...box.querySelectorAll('button')].find((b) => b.textContent === name || b.getAttribute('aria-label') === name)!;
const key = (k: string, o: KeyboardEventInit = {}) => { const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }); (document.activeElement ?? document.body).dispatchEvent(e); return e; };
const wait = (ms = 60) => new Promise((r) => setTimeout(r, ms));
/** Which page, and which part of the window, gets the next key. */
const typing = () => {
  const el = document.activeElement as HTMLElement | null;
  if (!el || el === document.body) return 'nowhere';
  if (el.closest('dialog')) return 'panel';
  if (el.closest('[data-row]')) return `row ${el.closest<HTMLElement>('[data-row]')!.dataset.ref}`;
  if (el.closest('.find-bar')) return 'find bar';
  const t = app.tabs.value.find((x) => editorOf(x)?.dom.contains(el));
  return t ? t.session.title.value : el.matches('.page-title') ? 'title' : el.getAttribute('role') === 'tab' ? 'tab' : el.outerHTML.slice(0, 80);
};
const goesTo = (where: string) => vi.waitFor(() => expect(typing()).toBe(where));
const front = () => app.active.value?.session.ref;
/** These pages are open, the last one in front with the keyboard in it. */
const open = async (...names: string[]) => {
  for (const n of names) await app.openPage(at(n), { newTab: true });
  await goesTo(names.at(-1)!);
};
const rich = () => editorOf(app.active.value) as RichEditor;

beforeAll(async () => {
  // The window's own dialog gives the keyboard to the first thing that asks for it.
  const show = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function () { show.call(this); (this.querySelector<HTMLElement>('[autofocus]') ?? this.querySelector<HTMLElement>('input, button'))?.focus(); };
  s = new MemoryStorage();
  const nb = await s.createNotebook('Lab'), waves = await s.createSection(nb, 'Waves');
  await s.createPage(waves, 'One', 'rich', 'first words, see [[Two]]\n');
  await s.createPage(waves, 'Two', 'rich', 'second words and words again\n\n| a | b |\n| - | - |\n| c | d |\n');
  await s.createPage(waves, 'Three', 'plain', 'third words #lab\n');
  const four = await s.createPage(waves, 'Four', 'rich', 'fourth\n\n![](files/a.png)\n');
  await s.writeFile(four.ref, 'a.png', new Uint8Array([1]), false);
  app = new App(s, new WebHost());
  registerAppCommands(app);
  [writing, search, media, trash].forEach((f) => f(app));
  await app.start();
  box = document.body.appendChild(document.createElement('div'));
  render(<Shell app={app} />, box);
  addEventListener('keydown', (e) => { if (!document.querySelector('dialog[open]')) handleKey(e); }, true);
});
beforeEach(async () => {
  closeFind(app);
  app.panel.value = null;
  for (const t of app.toasts.value) app.hush(t.id);
  for (const t of [...app.tabs.value]) await app.closeTab(t.key);
  (document.activeElement as HTMLElement | null)?.blur();
  await wait(10);
});
afterAll(() => { render(null, box); box.remove(); });

describe('a page that comes to the front gets the next key', () => {
  it('Ctrl+Tab and Ctrl+Shift+Tab', async () => {
    await open('One', 'Two', 'Three');
    key('Tab', { ctrlKey: true, shiftKey: true });
    await goesTo('Two');
    key('Tab', { ctrlKey: true });
    await goesTo('Three');
    key('Tab', { ctrlKey: true });
    await goesTo('One');
  });
  it('a click on a tab, also on the one in front', async () => {
    await open('One', 'Two');
    tab('One').focus();
    tab('One').click();
    await goesTo('One');
    tab('One').focus();
    tab('One').click();
    await goesTo('One');
  });
  it('closing the tab in front, or another one with its button', async () => {
    await open('One', 'Two', 'Three');
    key('w', { ctrlKey: true });
    await goesTo('Two');
    const close = tab('One').closest('.tab')!.querySelector<HTMLElement>('.tab-close')!;
    close.focus();
    close.click();
    await vi.waitFor(() => expect(app.tabs.value).toHaveLength(1));
    await goesTo('Two');
  });
  it('a page opened from the list, for the first time and again', async () => {
    await open('One');
    row('Two').focus();
    row('Two').click();
    await goesTo('Two');
    row('One').focus();
    row('One').dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    await goesTo('One');
  });
  it('a page opened by something else while the keyboard is in another page', async () => {
    await open('One');
    await app.openPage(at('Three'));
    await goesTo('Three');
    expect(app.wantPage.value).toBeNull();
  });
  it('a page opened behind a panel has to wait until the panel is gone', async () => {
    await open('One', 'Two');
    app.panel.value = 'trash';
    await goesTo('panel');
    await app.openPage(at('One'));
    await wait();
    expect(typing()).toBe('panel');
    app.panel.value = null;
    await goesTo('One');
  });
});

describe('places that ask for the keyboard on purpose keep it', () => {
  it('the title of a new page', async () => {
    await open('One');
    await app.newPage('rich');
    await goesTo('title');
    await wait();
    expect(typing()).toBe('title');
    // Asked for at the same moment, the title wins and keeps it.
    editorOf(app.active.value)!.focus();
    batch(() => { app.wantTitle.value = app.wantPage.value = app.activeKey.value; });
    await goesTo('title');
    await wait();
    expect(typing()).toBe('title');
    await app.remove(front()!);
  });
  it('the list, when a page is only looked at with Space, and the tabs with the arrow keys', async () => {
    await open('One');
    row('Two').focus();
    key(' ');
    await vi.waitFor(() => expect(front()).toBe(at('Two')));
    await wait();
    expect(typing()).toBe(`row ${at('Two')}`);
    key('Enter');
    await goesTo('Two');
    await open('One', 'Two');
    tab('Two').focus();
    const been: string[] = [], note = () => been.push(typing());
    document.addEventListener('focusin', note);
    key('ArrowLeft');
    await vi.waitFor(() => expect(front()).toBe(at('One')));
    await wait();
    document.removeEventListener('focusin', note);
    expect(document.activeElement).toBe(tab('One'));
    expect(been, 'not by way of the page').toEqual(['tab']);
  });
  it('the list, after Delete there and after Ctrl+Z', async () => {
    await open('One', 'Two');
    row('Two').focus();
    key('Delete');
    await vi.waitFor(() => expect(front()).toBe(at('One')));
    await wait();
    expect(typing()).toMatch(/^row /);
    await app.undoRemove(true);
    await goesTo(`row ${at('Two')}`);
    await wait();
    expect(typing()).toBe(`row ${at('Two')}`);
  });
  it('a name that is being typed', async () => {
    await open('One');
    app.renaming.value = at('Three');
    await vi.waitFor(() => expect($('.name-field')).toBeTruthy());
    void app.openPage(at('Two'));
    await vi.waitFor(() => expect(front()).toBe(at('Two')));
    await wait();
    expect(document.activeElement).toBe($('.name-field'));
    app.renaming.value = null;
    await goesTo('Two');
  });
  it('the find field when it is asked for, not when another page comes', async () => {
    await open('One', 'Two');
    key('f', { ctrlKey: true });
    await goesTo('find bar');
    editorOf(app.active.value)!.focus();
    key('Tab', { ctrlKey: true });
    await goesTo('One');
    await wait();
    expect(typing()).toBe('One');
    key('f', { ctrlKey: true });
    await goesTo('find bar');
  });
});

describe('the middle mouse button', () => {
  const down = (el: Element, b = 1) => { const e = new MouseEvent('mousedown', { button: b, bubbles: true, cancelable: true }); el.dispatchEvent(e); return e.defaultPrevented; };
  it('does not start to scroll where it opens or closes something', async () => {
    await open('One');
    await vi.waitFor(() => expect($('.page:not([hidden]) .wiki')).toBeTruthy());
    expect([down(tab('One')), down($('.tab-close')), down(row('Two')), down(row('Two').querySelector('.row-title')!), down($('.page:not([hidden]) .wiki'))]).toEqual([true, true, true, true, true]);
  });
  it('scrolls everywhere else, and the other buttons do what they always did', async () => {
    await open('One');
    expect([down(rich().dom), down($('.notebooks')), down(row('Two'), 0), down(tab('One'), 2)]).toEqual([false, false, false, false]);
  });
  it('closes a tab and opens a row beside the others', async () => {
    await open('One', 'Two');
    tab('One').dispatchEvent(new MouseEvent('auxclick', { button: 1, bubbles: true }));
    await vi.waitFor(() => expect(app.tabs.value.map((t) => t.session.ref)).toEqual([at('Two')]));
    row('Three').dispatchEvent(new MouseEvent('auxclick', { button: 1, bubbles: true }));
    await goesTo('Three');
    expect(app.tabs.value).toHaveLength(2);
  });
});

describe('bars belong to the page in front', () => {
  const wordBar = () => box.querySelector('[role=toolbar][aria-label="Style of the selected words"]'), tableBar = () => box.querySelector('[role=toolbar][aria-label="Table"]');
  /** Some words are selected, or the cursor is in the table. */
  const select = (from: number, to: number) => { rich().focus(); rich().editor.commands.setTextSelection({ from, to }); };
  const cell = () => { let p = 0; rich().editor.state.doc.descendants((n, i) => { if (n.type.name === 'tableCell') p ||= i + 2; }); return p; };
  for (const [how, leave] of Object.entries({
    'closing the page': () => app.closeTab(app.activeKey.value!),
    'the page goes to the trash': () => app.remove(at('Two')),
    'another page': () => app.activate(app.tabs.value[0].key),
  })) {
    it(`${how} takes them away`, async () => {
      await open('One', 'Two');
      select(1, 7);
      await vi.waitFor(() => expect(wordBar()).toBeTruthy());
      await leave();
      await vi.waitFor(() => expect(wordBar()).toBeNull());
      await wait();
      expect(wordBar()).toBeNull();
      if (how.includes('trash')) await app.undoRemove();
      await open('Two');
      select(cell(), cell());
      await vi.waitFor(() => expect(tableBar()).toBeTruthy());
      await leave();
      await vi.waitFor(() => expect(tableBar()).toBeNull());
      await wait();
      expect(tableBar()).toBeNull();
      if (how.includes('trash')) await app.undoRemove();
    });
  }
  it('the one over a picture too', async () => {
    const pictureBar = () => box.querySelector('[role=toolbar][aria-label="Picture"]');
    await open('One', 'Four');
    const ed = rich().editor;
    let p = 0;
    ed.state.doc.descendants((n, i) => { if (n.type.name === 'embed') p = i; });
    // With the keyboard in it, happy-dom's own selection would take the place of this one.
    (document.activeElement as HTMLElement).blur();
    await wait(10);
    ed.commands.setNodeSelection(p);
    await vi.waitFor(() => expect(pictureBar()).toBeTruthy());
    app.activate(app.tabs.value[0].key);
    await vi.waitFor(() => expect(pictureBar()).toBeNull());
  });
  it('the one of a link', async () => {
    await open('Two', 'One');
    await vi.waitFor(() => expect($('.page:not([hidden]) .wiki')).toBeTruthy());
    tellFollow(rich(), 'https://example.com/', new DOMRect(10, 10, 20, 10), false);
    await vi.waitFor(() => expect(button('Change')).toBeTruthy());
    await app.closeTab(app.activeKey.value!);
    await vi.waitFor(() => expect(button('Change')).toBeFalsy());
  });
});

describe('a button that turns itself off or goes away gives the keyboard back', () => {
  const press = (b: HTMLElement) => { b.focus(); expect(document.activeElement).toBe(b); b.click(); };
  const replace = async (text: string, by: string, places: number) => {
    key('h', { ctrlKey: true });
    await goesTo('find bar');
    find.value = { ...find.value, text, by };
    await vi.waitFor(() => expect($('.find-bar output').textContent).toMatch(new RegExp(`of ${places}$`)));
  };
  it('Replace all, then Ctrl+Z takes it back and Escape closes the bar', async () => {
    await open('One', 'Two');
    await replace('words', 'waves', 2);
    press(button('Replace all'));
    await goesTo('Two');
    expect(rich().dom.textContent).toContain('second waves and waves again');
    key('z', { ctrlKey: true });
    await vi.waitFor(() => expect(rich().dom.textContent).toContain('second words and words again'));
    expect(key('Escape').defaultPrevented).toBe(true);
    await vi.waitFor(() => expect($('.find-bar')).toBeNull());
    expect(typing()).toBe('Two');
  });
  it('Replace all when the word is still there afterwards', async () => {
    await open('Two');
    await replace('words', 'my words', 2);
    press(button('Replace all'));
    await goesTo('Two');
    key('z', { ctrlKey: true });
    await vi.waitFor(() => expect(rich().dom.textContent).toContain('second words and words again'));
  });
  it('Undo in its message goes to the page it was in, and says so when that is closed', async () => {
    await open('One', 'Two');
    await replace('words', 'waves', 2);
    button('Replace all').click();
    await vi.waitFor(() => expect(button('Undo')).toBeTruthy());
    app.activate(app.tabs.value[0].key);
    await goesTo('One');
    press(button('Undo'));
    await goesTo('Two');
    expect(rich().dom.textContent).toContain('second words and words again');
    await vi.waitFor(() => expect($('.find-bar output').textContent).toMatch(/of 2$/));
    button('Replace all').click();
    await vi.waitFor(() => expect(button('Undo')).toBeTruthy());
    const undo = app.toasts.value.at(-1)!.action!.run;
    rich().undo();
    await app.closeTab(app.activeKey.value!);
    expect(undo).not.toThrow();
    expect(app.toasts.value.at(-1)!.text).toMatch(/closed/);
  });
  it('Replace on the last place that is left', async () => {
    await open('Two');
    await replace('second', 'last', 1);
    press([...box.querySelectorAll('button')].find((b) => b.textContent === 'Replace')!);
    await vi.waitFor(() => expect(button('Replace all').disabled).toBe(true));
    await goesTo('Two');
    rich().undo();
  });
  it('Escape closes the bar from its buttons as well', async () => {
    await open('Two');
    await replace('words', '', 2);
    button('Next').focus();
    key('Escape');
    await vi.waitFor(() => expect($('.find-bar')).toBeNull());
    expect(typing()).toBe('Two');
  });
  it('a message that is read', async () => {
    await open('Two');
    let done = 0;
    app.tell('Something was done.', { action: { label: 'Take it back', run: () => { done++; } } });
    await vi.waitFor(() => expect(button('Take it back')).toBeTruthy());
    press(button('Take it back'));
    await goesTo('Two');
    expect(done).toBe(1);
  });
  it('a menu that a click elsewhere closes', async () => {
    await open('Two');
    showMenu(tab('Two'), 'Test', [{ label: 'Do it', run() {} }]);
    await vi.waitFor(() => expect(document.activeElement?.textContent).toBe('Do it'));
    dispatchEvent(new Event('pointerdown'));
    await goesTo('Two');
  });
  it('in a panel the keyboard stays in the panel', async () => {
    await open('One', 'Two');
    await app.remove(at('One'));
    app.panel.value = 'trash';
    await vi.waitFor(() => expect(button('Put back')).toBeTruthy());
    press(button('Put back'));
    await vi.waitFor(() => expect(box.querySelector('dialog')?.textContent).toContain('is back in'));
    await wait();
    expect(typing()).toBe('panel');
  });
  it('what was put down on purpose stays down, so keys do not go to the page behind', async () => {
    await open('Two');
    (document.activeElement as HTMLElement).blur();
    app.tell('Something changes in the window.');
    await wait();
    expect(typing()).toBe('nowhere');
  });
});
