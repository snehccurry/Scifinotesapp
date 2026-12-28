// @vitest-environment happy-dom
// The lists of notebooks and pages with the keyboard: deleting, bringing back, naming, and where the keyboard goes next.
import { render } from 'preact';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Notebooks, Pages } from '../../src/app/Sidebar';
import { listenForUndo } from '../../src/app/undo';
import { App } from '../../src/core/app';
import { WebHost } from '../../src/core/host';
import { MemoryStorage } from '../../src/storage/memory';

let s: MemoryStorage, app: App, box: HTMLElement;
const pages = () => app.tree.value.flatMap((n) => n.sections).flatMap((x) => x.pages.map((p) => p.title));
const Side = () => <div class="side"><Notebooks app={app} /><Pages app={app} /></div>;
const row = (name: string) => [...box.querySelectorAll<HTMLElement>('[data-row]')].find((r) => r.querySelector('.row-title')?.textContent === name)!;
const here = () => document.activeElement?.closest('[data-row]')?.querySelector('.row-title')?.textContent ?? document.activeElement?.tagName;
const key = (k: string, o: KeyboardEventInit = {}) => { const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }); (document.activeElement ?? document.body).dispatchEvent(e); return e; };
const onRow = (name: string) => vi.waitFor(() => expect(here()).toBe(name));

beforeEach(async () => {
  s = new MemoryStorage();
  const nb = await s.createNotebook('Lab');
  for (const [sec, names] of [['Waves', ['One', 'Two', 'Three']], ['Light', ['Red']]] as const) {
    const r = await s.createSection(nb, sec);
    for (const n of names) await s.createPage(r, n, 'rich', `words of ${n}`);
  }
  app = new App(s, new WebHost());
  await app.start();
  box = document.body.appendChild(document.createElement('div'));
  render(<Side />, box);
  listenForUndo(app);
});
afterEach(() => { render(null, box); box.remove(); });

it('Delete stays in the list, and Ctrl+Z there brings the page back', async () => {
  await app.openPage('Lab/Light/Red');
  await app.openPage('Lab/Waves/Two', { newTab: true });
  await vi.waitFor(() => expect(row('Two')).toBeTruthy());
  row('Two').focus();
  key('Delete');
  key('Delete', { repeat: true });
  await onRow('Three');
  expect(app.section.value, 'the list does not jump to the page that came to the front').toBe('Lab/Waves');
  expect(app.active.value!.session.ref).toBe('Lab/Light/Red');
  expect(pages()).toEqual(['One', 'Three', 'Red']);
  key('Delete');
  await onRow('One');
  expect(key('z', { ctrlKey: true }).defaultPrevented).toBe(true);
  await onRow('Three');
  key('z', { ctrlKey: true });
  await onRow('Two');
  expect(pages().sort()).toEqual(['One', 'Red', 'Three', 'Two']);
  expect(app.toasts.value, 'nothing offers to undo it again').toEqual([]);
  expect((await s.readPage('Lab/Waves/Two')).text).toBe('words of Two');
});

it('right after deleting, Ctrl+Z anywhere brings it back; after a key or a click it belongs to the page again', async () => {
  const typing = box.appendChild(document.createElement('textarea'));
  typing.focus();
  await app.remove('Lab/Waves/One');
  expect(key('z', { ctrlKey: true }).defaultPrevented).toBe(true);
  await vi.waitFor(() => expect(pages()).toContain('One'));
  await app.remove('Lab/Waves/One');
  typing.focus();
  key('a');
  expect(key('z', { ctrlKey: true }).defaultPrevented).toBe(false);
  await app.remove('Lab/Waves/Two');
  dispatchEvent(new Event('pointerdown'));
  typing.focus();
  expect(key('z', { ctrlKey: true }).defaultPrevented).toBe(false);
  await new Promise((r) => setTimeout(r, 30));
  expect(pages()).toEqual(['Three', 'Red']);
});

it('what was already put back from the trash is passed over', async () => {
  await app.remove('Lab/Waves/One');
  await app.remove('Lab/Waves/Two');
  await s.trashRestore((await s.trashList()).find((x) => x.title === 'Two')!.id);
  expect(await app.undoRemove()).toBe(true);
  expect(pages().sort()).toEqual(['One', 'Red', 'Three', 'Two']);
  expect(await app.undoRemove()).toBe(false);
});

it('after a name the keyboard goes on from the row', async () => {
  await app.newNotebook();
  await vi.waitFor(() => expect(document.activeElement?.tagName).toBe('INPUT'));
  (document.activeElement as HTMLInputElement).value = 'Chemistry';
  key('Enter');
  await onRow('Chemistry');
  key('F2');
  await vi.waitFor(() => expect(document.activeElement?.tagName).toBe('INPUT'));
  key('Escape');
  await onRow('Chemistry');
  key('ArrowUp');
  expect(here()).not.toBe('Chemistry');
});
