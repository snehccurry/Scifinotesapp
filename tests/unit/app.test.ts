// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/core/app';
import { registerAppCommands } from '../../src/core/app-commands';
import { commands, handleKey, registerCommands } from '../../src/core/commands';
import { WebHost } from '../../src/core/host';
import { fill } from '../../src/dev/sample';
import { MemoryStorage } from '../../src/storage/memory';

let s: MemoryStorage, host: WebHost, app: App;
const SHM = 'Physics/Waves/Simple harmonic motion.txt', WAVE = 'Physics/Waves/Wave equation', DOP = 'Physics/Waves/Doppler effect.txt';
const open = () => app.tabs.value.map((t) => t.session.ref);

beforeEach(async () => {
  s = new MemoryStorage();
  await fill(s);
  host = new WebHost();
  app = new App(s, host);
  await app.start();
});

describe('opening pages', () => {
  it('starts on the first section that has pages', () => {
    expect(app.section.value).toBe('Physics/Waves');
    expect(open()).toEqual([SHM]);
  });
  it('leaves a page alone that is open in its own window', async () => {
    const b = new App(s, new WebHost({ tabs: [WAVE, SHM], active: WAVE, windows: [{ page: WAVE, bounds: null }] }));
    await b.start();
    expect(b.tabs.value.map((t) => t.session.ref)).toEqual([SHM]);
  });
  it('opens here, in a new tab, or goes to the tab that has it', async () => {
    await app.openPage(WAVE);
    expect(open()).toEqual([WAVE]);
    await app.openPage(DOP, { newTab: true });
    await app.openPage(WAVE);
    expect(open()).toEqual([WAVE, DOP]);
    expect(app.active.value?.session.ref).toBe(WAVE);
    app.cycle(-1);
    expect(app.active.value?.session.ref).toBe(DOP);
    app.closeTab();
    expect(app.active.value?.session.ref).toBe(WAVE);
  });
  it('saves what was typed when a tab is replaced', async () => {
    app.active.value!.session.edit(() => 'typed');
    await app.openPage(WAVE);
    await vi.waitFor(async () => expect((await s.readPage(SHM)).text).toBe('typed'));
  });
  it('keeps a page in one place: opening it elsewhere closes the tab here', async () => {
    await app.openWindow(SHM);
    expect(open()).toEqual([]);
    expect(host.opened).toEqual([SHM]);
    expect(await app.openPage(SHM)).toBeNull();
  });
});

describe('changing notebooks', () => {
  it('open tabs follow a renamed notebook', async () => {
    await app.openPage(WAVE, { newTab: true });
    await app.rename('Physics', 'Physics 2');
    expect(open()).toEqual([SHM, WAVE].map((r) => r.replace('Physics', 'Physics 2')));
    expect(app.section.value).toBe('Physics 2/Waves');
    app.active.value!.session.edit(() => 'after');
    await app.active.value!.session.flush();
    expect((await s.readPage('Physics 2/Waves/Wave equation')).text).toBe('after');
  });
  it('trash closes the tab, and Undo brings page and words back', async () => {
    app.active.value!.session.edit(() => 'not saved yet');
    await app.remove(SHM);
    expect(open()).toEqual([]);
    app.toasts.value[0].action!.run();
    await vi.waitFor(() => expect(open()).toEqual([SHM]));
    expect(app.active.value!.session.text).toBe('not saved yet');
  });
  it('asks before a section goes, and does nothing on Cancel', async () => {
    const gone = app.remove('Physics/Waves');
    expect(app.question.value?.text).toContain('4 pages');
    app.question.value!.answer(false);
    await gone;
    expect(app.sectionNode.value?.title).toBe('Waves');
  });
  it('a new page is ready to be named', async () => {
    const t = await app.newPage();
    expect(t?.session.kind).toBe('rich');
    expect(app.wantTitle.value).toBe(t!.key);
  });
  it('imports text files in any common encoding and skips others', async () => {
    await app.importText([new File([new Uint8Array([99, 97, 102, 0xe9])], 'Old.txt'), new File(['# Hi'], 'New.md'), new File(['x'], 'run.exe')]);
    const names = app.sectionNode.value!.pages.slice(-2);
    expect(names.map((p) => [p.title, p.kind])).toEqual([['Old', 'plain'], ['New', 'rich']]);
    expect((await s.readPage(names[0].ref)).text).toBe('café');
  });
});

describe('look', () => {
  it('each look goes back to the level it was last used at', () => {
    app.setOpacity(95);
    app.toggleLook();
    expect([app.settings.value.look, app.settings.value.opacity]).toEqual(['glass', 72]);
    app.setOpacity(3);
    expect(app.settings.value.opacity).toBe(15);
    app.toggleLook();
    expect(app.settings.value.opacity).toBe(95);
    app.toggleLook();
    expect(app.settings.value.opacity).toBe(15);
  });
  it('double-click flips between solid and the last see-through level', () => {
    app.setOpacity(60);
    app.flipOpacity();
    expect(app.settings.value.opacity).toBe(100);
    app.flipOpacity();
    expect(app.settings.value.opacity).toBe(60);
  });
});

describe('commands', () => {
  it('answer to their keys, and two can never share one', () => {
    const off = registerAppCommands(app);
    const press = (code: string, key: string, m: Partial<KeyboardEventInit>) => handleKey(new KeyboardEvent('keydown', { code, key, cancelable: true, ...m }));
    expect(press('Equal', '+', { ctrlKey: true, shiftKey: true })).toBe(true);
    expect(app.settings.value.opacity).toBe(93);
    expect(press('KeyQ', 'q', { ctrlKey: true })).toBe(false);
    expect(press('KeyZ', 'z', { ctrlKey: true })).toBe(false); // left to the editor
    expect(() => registerCommands({ id: 'x', title: 'X', group: 'App', keys: ['ctrl+shift+p'], run() {} })).toThrow('look.pin');
    off();
    expect(commands()).toEqual([]);
  });
});
