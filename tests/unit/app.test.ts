// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/core/app';
import { registerAppCommands } from '../../src/core/app-commands';
import { commands, handleKey, registerCommands } from '../../src/core/commands';
import { WebHost } from '../../src/core/host';
import { fill } from '../../src/dev/sample';
import { MemoryStorage } from '../../src/storage/memory';
import { StoreError } from '../../src/storage/types';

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

it('a setting changed right before closing is saved', async () => {
  const saved = vi.spyOn(host, 'saveSettings');
  app.set({ opacity: 41 });
  await app.finish();
  expect(saved).toHaveBeenCalledTimes(1);
  expect(saved.mock.calls[0][0]).toMatchObject({ opacity: 41, active: SHM });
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
    expect(app.question.value?.text).toContain('5 pages');
    app.question.value!.answer(false);
    await gone;
    expect(app.sectionNode.value?.title).toBe('Waves');
  });
  it('a new page is ready to be named', async () => {
    const t = await app.newPage();
    expect(t?.session.kind).toBe('rich');
    expect(app.wantTitle.value).toBe(t!.key);
  });
  it('a page nobody can find any more keeps its words, and can be put back', async () => {
    const t = app.active.value!;
    await s.trash(SHM);
    t.session.edit(() => 'typed after it was gone');
    await t.session.flush();
    expect(t.session.state.value.is).toBe('gone');
    expect([...host.saved.values()][0]).toMatchObject({ page: SHM, text: 'typed after it was gone' });
    await app.putBack(t);
    expect(t.session.state.value.is).toBe('saved');
    expect((await s.readPage(t.session.ref)).text).toBe('typed after it was gone');
    await vi.waitFor(() => expect(host.saved.size).toBe(0));
  });
  it('a page that cannot be saved stays open when another one is opened', async () => {
    s.failSaves = new StoreError('io', 'The disk is full.');
    app.active.value!.session.edit(() => 'precious');
    await app.openPage(WAVE);
    expect(open()).toEqual([SHM, WAVE]);
    const closing = app.closeTab(app.tabs.value[0].key);
    await vi.waitFor(() => expect(app.question.value?.title).toContain('without saving'));
    app.question.value!.answer(false);
    await closing;
    expect(open()).toEqual([SHM, WAVE]);
    s.failSaves = null;
    await app.closeTab(app.tabs.value[0].key);
    expect(open()).toEqual([WAVE]);
    expect((await s.readPage(SHM)).text).toBe('precious');
  });
  it('the window asks before it closes on words that cannot be saved, and keeps a copy', async () => {
    s.failSaves = new StoreError('io', 'The disk is full.');
    app.active.value!.session.edit(() => 'precious');
    const first = app.finish();
    await vi.waitFor(() => expect(app.question.value?.text).toContain('A copy is kept'));
    app.question.value!.answer(false);
    expect(await first).toBe(false);
    const second = app.finish();
    await vi.waitFor(() => expect(app.question.value).not.toBeNull());
    app.question.value!.answer(true);
    expect(await second).toBe(true);
    expect([...host.saved.values()].map((r) => r.text)).toEqual(['precious']);
  });
  it('a plain page becomes one with room for pictures, and words typed meanwhile come along', async () => {
    const t = app.active.value!, old = t.session;
    const really = s.makeRich.bind(s);
    s.makeRich = async (...a) => { old.edit(() => 'late'); return really(...a); };
    const ref = await app.makeRich(t, (x) => `md:${x}`);
    expect(ref).toBe('Physics/Waves/Simple harmonic motion');
    expect(app.active.value).toMatchObject({ key: t.key });
    await app.active.value!.session.flush();
    expect((await s.readPage(ref!)).text).toBe('md:late');
    expect((await s.trashList()).map((x) => x.from)).toEqual([SHM]);
  });
  it('follows links by id after both pages moved', async () => {
    const dop = await app.withId(app.page(DOP)!), href = app.address(WAVE, dop);
    await app.rename(DOP, 'Doppler shift');
    await app.move('Physics/Waves/Doppler shift.txt', 'Ideas/Projects');
    await app.goTo(WAVE, href);
    expect(app.active.value!.session.ref).toBe('Ideas/Projects/Doppler shift.txt');
    await app.goTo(WAVE, 'https://example.org/');
    expect(host.links).toEqual(['https://example.org/']);
    await app.goTo(WAVE, 'javascript:alert(1)');
    expect(host.links).toHaveLength(1);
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

  it('the keys of a studio may be used by the page too, but not twice in the studio', () => {
    const off = registerCommands({ id: 's1', title: 'S', group: '3D', keys: ['Ctrl+Shift+P'], scope: 'there', shown: true, run() {} });
    expect(() => registerCommands({ id: 's2', title: 'S', group: '3D', keys: ['Ctrl+Shift+P'], scope: 'there', shown: true, run() {} })).toThrow('s1');
    off();
  });
});
