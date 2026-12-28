// @vitest-environment happy-dom
// Trash, backup, first minute, places, and what happens when a part of the window breaks. The tests share one app and
// follow each other, as in a real evening of use.
import { render } from 'preact';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppGuard, PageGuard, PanelGuard } from '../../src/app/Guard';
import { PageView } from '../../src/app/PageView';
import { Palette, Shortcuts } from '../../src/app/panels';
import { lit } from '../../src/app/Picker';
import { goBackTo, keepPlace, movePlaces, placesOf } from '../../src/app/places';
import { slots } from '../../src/app/slots';
import { App } from '../../src/core/app';
import { registerAppCommands } from '../../src/core/app-commands';
import { WebHost } from '../../src/core/host';
import { bytes, count, dayOf, list } from '../../src/core/say';
import { changed, DEFAULTS } from '../../src/core/settings';
import { fill } from '../../src/dev/sample';
import { backup, backupName, markFor } from '../../src/features/backup';
import { trash, when } from '../../src/features/trash';
import { welcome } from '../../src/features/welcome';
import { MemoryStorage } from '../../src/storage/memory';
import { StoreError } from '../../src/storage/types';

const DOP = 'Physics/Waves/Doppler effect.txt', WAVE = 'Physics/Waves/Wave equation';
let s: MemoryStorage, host: WebHost, app: App, box: HTMLElement;
const draw = () => {
  const Panel = app.panel.value ? slots.panels.get(app.panel.value) : undefined;
  render(<>{Panel && <Panel key={app.panel.value} app={app} />}{slots.overlays.map((V, i) => <V key={i} app={app} />)}</>, box);
};
const see = (text: string | RegExp) => vi.waitFor(() => { draw(); expect(box.textContent).toMatch(text); });
const button = (name: string | RegExp) => [...box.querySelectorAll('button')].find((b) => (typeof name === 'string' ? b.textContent === name : name.test(b.textContent!)))!;
const answer = async (yes: boolean) => {
  await vi.waitFor(() => expect(app.question.value).not.toBeNull());
  const q = app.question.value!;
  q.answer(yes);
  return q;
};
const close = () => { app.panel.value = null; draw(); };

beforeAll(async () => {
  s = new MemoryStorage();
  await fill(s);
  host = new WebHost();
  app = new App(s, host);
  registerAppCommands(app);
  [trash, backup, welcome].forEach((f) => f(app));
  await app.start();
  box = document.body.appendChild(document.createElement('div'));
});
afterEach(() => { app.panel.value = null; render(null, box); });
afterAll(() => box.remove());

describe('words for numbers and days', () => {
  it('sizes, counts, lists', () => {
    expect([bytes(999), bytes(1500), bytes(2.5e9)]).toEqual(['999 B', '1.5 KB', '2.5 GB']);
    expect([count(1, 'page'), count(0, 'page'), count(1234, 'file')]).toEqual(['1 page', '0 pages', '1,234 files']);
    expect([list([]), list(['A']), list(['A', 'B']), list(['A', 'B', 'C', 'D', 'E'])]).toEqual(['', 'A', 'A and B', 'A, B, C and 2 more']);
  });
  it('today and yesterday are days, not 24 hours', () => {
    const now = new Date(2026, 11, 28, 0, 30).getTime();
    expect([dayOf(now - 60e3, now), dayOf(now - 40 * 60e3, now)]).toEqual(['Today', 'Yesterday']);
    expect(dayOf(new Date(2026, 11, 20, 12).getTime(), now)).toBe('Sun, 20 Dec 2026');
  });
  it('what was typed is lit, also when it comes twice', () => {
    expect(lit('New page in a page', 'page ne')).toEqual([['Ne', true], ['w ', false], ['page', true], [' in a ', false], ['page', true]]);
    expect(lit('İstanbul', 'ist')).toEqual([['İstanbul', false]]);
  });
});

describe('the trash', () => {
  const open = () => { app.panel.value = 'trash'; draw(); };
  it('knows when the first app deleted something', () => {
    expect(when({ id: '20250304-101530 Old', at: 0 })).toBe(new Date(2025, 2, 4, 10, 15, 30).getTime());
    expect([when({ id: 'x', at: 5 }), when({ id: 'odd', at: 0 })]).toEqual([5, 0]);
  });
  it('is empty in plain words', async () => {
    open();
    await see('The trash is empty.');
  });
  it('shows the words of a page and puts it back', async () => {
    await s.trash(DOP);
    await app.reload();
    open();
    await see('Doppler effect');
    await see(/Pitch rises/);
    expect(box.querySelector('[role=option]')!.textContent).toContain('Physics / Waves');
    button('Put back').click();
    await see('“Doppler effect” is back in Waves.');
    expect(app.page(DOP)).toBeTruthy();
    button('Open it').click();
    await vi.waitFor(() => expect(app.active.value?.session.ref).toBe(DOP));
    expect(app.panel.value).toBeNull();
  });
  it('deletes for good only after a yes, and says what goes with it', async () => {
    const nb = await s.createNotebook('Old'), sec = await s.createSection(nb, 'S');
    await s.createPage(sec, 'One', 'plain', 'a');
    await s.createPage(sec, 'Two', 'plain', 'b');
    await s.trash(nb);
    await s.trash(WAVE);
    open();
    await see(/Wave equation/);
    [...box.querySelectorAll<HTMLElement>('[role=option]')].find((o) => o.textContent!.includes('Notebook'))!.click();
    await see('These pages are in it:S / OneS / Two');
    button('Delete for good').click();
    const q = await answer(false);
    expect([q.title, q.text]).toEqual(['Delete “Old” for good?', 'With it go 2 pages. This can’t be undone.']);
    await vi.waitFor(async () => expect((await s.trashList()).length).toBe(2));
    draw();
    await vi.waitFor(() => { draw(); expect(button('Delete for good').disabled).toBe(false); });
    button('Delete for good').click();
    await answer(true);
    await see('“Old” is deleted.');
    expect((await s.trashList()).map((i) => i.title)).toEqual(['Wave equation']);
  });
  it('a file goes back to its page only when the page is there', async () => {
    const page = await s.createPage('Physics/Waves', 'With a file', 'rich', '');
    await s.writeFile(page.ref, 'a.png', new Uint8Array(4), false);
    await s.trashFile(page.ref, 'a.png');
    await s.trash(page.ref);
    open();
    await see('a.png');
    [...box.querySelectorAll<HTMLElement>('[role=option]')].find((o) => o.textContent!.includes('File'))!.click();
    await see('It goes back to the files of its page.');
    button('Put back').click();
    await see('Put back “With a file” first.');
  });
  it('can be emptied', async () => {
    open();
    await see('Wave equation');
    button('Empty the trash').click();
    expect((await answer(true)).text).toMatch(/^All 3 things/);
    await see('The trash is empty.');
    expect(await s.trashList()).toEqual([]);
  });
});

describe('backup', () => {
  const open = () => { app.panel.value = 'backup'; draw(); };
  it('has names that sort by date', () => {
    expect(backupName(new Date(2026, 0, 5))).toBe('Sci-fi Notes 2026-01-05');
    expect(markFor(new Date(2026, 11, 20).getTime())).toBe('backup 20 Dec 2026');
  });
  it('saves the last words first, says what is in it, and remembers when', async () => {
    const tab = (await app.openPage(DOP, { newTab: true }))!;
    tab.session.edit(() => 'typed a moment ago');
    open();
    button(/Back up now/).click();
    await see('It was read back and is complete.');
    expect((await s.readPage(DOP)).text).toBe('typed a moment ago');
    expect(host.used.at(-1)).toMatch(/^In memory\/Sci-fi Notes \d{4}-\d\d-\d\d\.zip$/);
    button('Done').click();
    draw();
    open();
    await see('Last time:');
  });
  it('goes on while the panel is closed, and the window asks before it leaves', async () => {
    let go = () => {};
    host.hold = new Promise((r) => { go = r; });
    open();
    button(/Back up now/).click();
    await see('You can close this and go on writing.');
    close();
    await see('Backing up your notes');
    await see('43%');
    const leaving = app.beforeClose.at(-1)!();
    await answer(false);
    expect(await leaving).toBe(false);
    go();
    host.hold = null;
    await vi.waitFor(() => expect(app.toasts.value.at(-1)?.text).toMatch(/^Backed up to/));
  });
  it('can be stopped', async () => {
    let go = () => {};
    host.hold = new Promise((r) => { go = r; });
    open();
    button(/Back up now/).click();
    await see('You can close this');
    button('Stop').click();
    go();
    host.hold = null;
    await see('Stopped. Nothing was changed.');
  });
  it('brings back only what is picked, and never says it replaces something', async () => {
    host.damaged = ['Workshop/Tools/Saw/files/photo.png'];
    open();
    button(/Bring notes back/).click();
    await see('Nothing that is here now is replaced.');
    const boxes = [...box.querySelectorAll<HTMLInputElement>('.picks input')];
    expect(boxes.map((b) => b.checked)).toEqual([false, true, true]);
    expect(box.querySelector('.picks li')!.textContent).toContain('Comes in as “Physics (backup 20 Dec 2026)”');
    boxes[1].click();
    await vi.waitFor(() => { draw(); expect(button('Bring back')).toBeTruthy(); });
    button('Bring back').click();
    await see('“Workshop” is back.');
    await see('Workshop / Tools / Saw / files / photo.png');
    expect(host.used.at(-1)).toBe('Workshop');
  });
  it('a file that is no backup is told in the panel', async () => {
    const real = host.openBackup;
    host.openBackup = async () => { throw new StoreError('badRef', 'This is not a backup made by this app.'); };
    open();
    button(/Bring notes back/).click();
    await see('This is not a backup made by this app.');
    host.openBackup = real;
  });
});

describe('the first minute', () => {
  it('opens once, for new people and for old notes', async () => {
    expect(app.panel.value).toBeNull();
    app.info.value = { ...app.info.value, first: 'upgrade' };
    expect(app.panel.value).toBe('welcome');
    draw();
    await see('Not one file was changed');
    const glass = box.querySelectorAll<HTMLInputElement>('.first-looks input')[1];
    glass.click();
    expect(app.settings.value.look).toBe('glass');
    button('Go to my notes').click();
    expect(app.panel.value).toBeNull();
    app.info.value = { ...app.info.value, version: '2' };
    expect(app.panel.value).toBeNull();
  });
});

describe('places on pages', () => {
  it('are kept per page, follow a new name, and the oldest go', () => {
    app.note('places', {});
    keepPlace(app, WAVE, [120, 40]);
    keepPlace(app, DOP, [0, 0]); // the top is where every page starts
    expect(placesOf(app)).toEqual({ [WAVE]: [120, 40] });
    movePlaces(app, 'Physics/Waves', 'Physics/Water');
    expect(placesOf(app)).toEqual({ 'Physics/Water/Wave equation': [120, 40] });
    for (let i = 0; i < 230; i++) keepPlace(app, `N/S/${i}`, [i + 1, 0]);
    expect(Object.keys(placesOf(app))).toHaveLength(200);
    expect(placesOf(app)['N/S/229']).toEqual([230, 0]);
  });
  it('a page is held at its place while pictures load, until something moves it', () => {
    let grew = () => {}, watching = true;
    vi.stubGlobal('ResizeObserver', class { constructor(f: () => void) { grew = () => watching && f(); } observe() {} disconnect() { watching = false; } });
    let top = 0, high = 300;
    const el = document.createElement('div');
    Object.defineProperty(el, 'scrollTop', { get: () => top, set: (v) => { top = Math.min(v, high); } });
    const setCursor = vi.fn();
    goBackTo(el, el, { setCursor } as never, [800, 12]);
    expect([setCursor.mock.calls, top]).toEqual([[[12]], 300]);
    high = 900;
    grew();
    expect(top).toBe(800);
    top = 500; // a search jumped somewhere else
    el.dispatchEvent(new Event('scroll'));
    grew();
    expect(top).toBe(500);
    vi.unstubAllGlobals();
  });
});

describe('settings of two windows', () => {
  it('each name in “more” stands for itself', () => {
    const a = { ...DEFAULTS, more: { ink: 1, places: 2 } };
    expect(changed(a, { opacity: 40, more: { places: 3 } })).toMatchObject({ opacity: 40, more: { ink: 1, places: 3 } });
    expect(changed({}, { look: 'glass' })).toEqual({ look: 'glass' });
  });
  it('an answer from Rust never takes back what is being changed right now', async () => {
    app.setOpacity(60);
    await host.saveSettings({ textSize: 20 }); // from another window
    expect([app.settings.value.opacity, app.settings.value.textSize]).toEqual([60, 20]);
  });
});

describe('search box and shortcuts', () => {
  const type = (text: string) => { const i = box.querySelector('input')!; i.value = text; i.dispatchEvent(new Event('input', { bubbles: true })); };
  const first = () => box.querySelector('[role=option] > span:not(.keys)')?.textContent;
  it('what is named so comes before what is in a group of that name', async () => {
    render(<Palette app={app} />, box);
    type('tras');
    await vi.waitFor(() => expect(first()).toBe('Trash'));
    type('page');
    await vi.waitFor(() => expect(first()).toMatch(/page/i));
  });
  it('shows what was used lately, but never something that deletes', async () => {
    app.note('recent', ['page.trash', 'look.bigger']);
    render(<Palette app={app} />, box);
    const group = [...box.querySelectorAll('[role=group]')].find((g) => g.getAttribute('aria-label') === 'Used lately')!;
    expect([...group.querySelectorAll('[role=option] > span:not(.keys)')].map((x) => x.textContent)).toEqual(['Bigger text']);
  });
  it('finds a shortcut by its name and by its keys', async () => {
    render(<Shortcuts app={app} />, box);
    const names = () => [...box.querySelectorAll('dt')].map((x) => x.textContent);
    type('pin');
    await vi.waitFor(() => expect(names()).toEqual(['Pin on top']));
    type('ctrl shift o');
    await vi.waitFor(() => expect(names()).toEqual(['Open this page in its own window']));
    type('zzz');
    await vi.waitFor(() => expect(box.textContent).toContain('No shortcut matches “zzz”.'));
  });
});

describe('when a part of the window breaks', () => {
  const Bomb = ({ on }: { on: { value: boolean } }) => { if (on.value) throw new Error('boom'); return <p>fine</p>; };
  const quiet = () => vi.spyOn(console, 'warn').mockImplementation(() => {});
  it('a page says so, and comes back with the words that were typed', async () => {
    quiet();
    const tab = (await app.openPage(DOP, { newTab: true }))!, on = { value: true };
    render(<PageGuard app={app} tab={tab}><Bomb on={on} /></PageGuard>, box);
    await vi.waitFor(() => expect(box.textContent).toContain('Your words are safe.'));
    expect(host.problems.at(-1)).toContain('boom');
    tab.session.edit(() => 'typed before it broke');
    on.value = false;
    button('Try again').click();
    await vi.waitFor(() => expect(box.textContent).toBe('fine'));
    expect((await s.readPage(DOP)).text).toBe('typed before it broke');
  });
  it('a page that is drawn again shows words that are not on the disk yet', () => {
    const tab = app.active.value!;
    tab.session.edit(() => 'only here so far');
    render(<PageView app={app} tab={tab} />, box);
    expect(box.querySelector('.cm-content')!.textContent).toBe('only here so far');
  });
  it('a panel closes, and the next one works', async () => {
    quiet();
    app.panel.value = 'x';
    render(<PanelGuard app={app} name="x"><Bomb on={{ value: true }} /></PanelGuard>, box);
    await vi.waitFor(() => expect(app.panel.value).toBeNull());
    expect(app.toasts.value.at(-1)?.text).toMatch(/mistake in the app/);
    render(<PanelGuard app={app} name="y"><Bomb on={{ value: false }} /></PanelGuard>, box);
    await vi.waitFor(() => expect(box.textContent).toBe('fine'));
  });
  it('and when nothing is left there is still a way on, and a way out', async () => {
    quiet();
    render(<AppGuard app={app}><Bomb on={{ value: true }} /></AppGuard>, box);
    await vi.waitFor(() => expect(box.textContent).toContain('Your notes are safe.'));
    box.querySelector<HTMLElement>('[aria-label=Close]')!.click();
    await vi.waitFor(() => expect(host.closed).toBe(true));
  });
});
