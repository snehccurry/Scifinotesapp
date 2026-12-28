import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PageSession, SAVE_AFTER } from '../../src/core/session';
import { MemoryStorage } from '../../src/storage/memory';
import { StoreError } from '../../src/storage/types';

let s: MemoryStorage, ref: string, page: PageSession;
beforeEach(async () => {
  vi.useFakeTimers();
  s = new MemoryStorage();
  const sec = await s.createSection(await s.createNotebook('N'), 'S');
  ref = (await s.createPage(sec, 'P', 'plain', 'start')).ref;
  page = new PageSession(s, await s.readPage(ref));
});
afterEach(() => vi.useRealTimers());
const disk = async () => (await s.readPage(ref)).text;

describe('autosave', () => {
  it('saves a moment after the typing stops', async () => {
    page.edit(() => 'a');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER - 50);
    page.edit(() => 'ab');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER - 50);
    expect(await disk()).toBe('start');
    await vi.advanceTimersByTimeAsync(100);
    expect(await disk()).toBe('ab');
    expect(page.state.value.is).toBe('saved');
    expect(page.dirty).toBe(false);
  });

  it('keeps words typed while a save is running', async () => {
    page.edit(() => 'one');
    const first = page.flush();
    page.edit(() => 'two');
    await first;
    expect(page.dirty).toBe(true);
    await page.flush();
    expect(await disk()).toBe('two');
  });

  it('holds on to the words when saving fails, and tries again', async () => {
    s.failNextSave = new StoreError('io', 'The disk is full.');
    page.edit(() => 'precious');
    await page.flush();
    expect(page.state.value).toEqual({ is: 'failed', message: 'The disk is full.' });
    expect(page.dirty).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await disk()).toBe('precious');
  });

  it.each(['mine', 'theirs'] as const)('asks when the file changed elsewhere, and keeps both texts (%s)', async (choice) => {
    await s.savePage(ref, 'their words', null);
    page.edit(() => 'my words');
    await page.flush();
    expect(page.state.value.is).toBe('conflict');
    expect(await disk()).toBe('their words');
    page.edit(() => 'my words!');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await disk()).toBe('their words');
    const show = await page.resolve(choice);
    expect(show).toBe(choice === 'theirs' ? 'their words' : null);
    expect(await disk()).toBe(choice === 'theirs' ? 'their words' : 'my words!');
    const past = await Promise.all((await s.history(ref)).map(async (v) => (await s.historyRead(ref, v.id)).text));
    expect(past).toContain(choice === 'theirs' ? 'my words!' : 'their words');
    expect(page.dirty).toBe(false);
  });

  it.each(['mine', 'theirs'] as const)('has the words here somewhere when an answer could not be saved (%s after it)', async (then) => {
    const saves = async () => Promise.all((await s.history(ref)).map(async (v) => (await s.historyRead(ref, v.id)).text));
    for (const why of ['held', 'held the second time', 'changed again'] as const) {
      const now = await s.readPage(ref), p = new PageSession(s, now), mine = `${why}: my words, ${then}`;
      await s.savePage(ref, `${why}: theirs`, null);
      p.edit(() => mine);
      await p.flush();
      expect(p.state.value.is).toBe('conflict');
      if (why === 'held') s.failNextSave = new StoreError('io', 'Another program is using this file.');
      if (why === 'changed again') await s.savePage(ref, `${why}: theirs, later`, null);
      if (why === 'held the second time') {
        const real = s.savePage.bind(s);
        let n = 0;
        vi.spyOn(s, 'savePage').mockImplementation(async (...a) => { if (++n === 2) throw new StoreError('io', 'Another program is using this file.'); return real(...a); });
      }
      await expect(p.resolve('theirs')).rejects.toThrow();
      vi.restoreAllMocks();
      expect([p.state.value.is, p.words], why).toEqual(['conflict', mine]);
      const shown = await p.resolve(then), last = why === 'changed again' ? `${why}: theirs, later` : `${why}: theirs`;
      expect([shown, await disk()], why).toEqual(then === 'theirs' ? [last, last] : [null, mine]);
      expect([await disk(), ...(await saves())], why).toEqual(expect.arrayContaining([mine, last]));
      expect(p.dirty).toBe(false);
      p.dispose();
    }
  });

  it('keeps the full page when it is deleted letter by letter without a pause', async () => {
    let text = 'start';
    const put = async (t: string, ms: number) => { text = t; page.edit(() => text); await vi.advanceTimersByTimeAsync(ms); };
    for (let i = 0; i < 9; i++) await put(`${text}${'abcdefghi '.repeat(10)}`, 1000);
    const full = text;
    while (text) await put(text.slice(0, -1), 33);
    await vi.advanceTimersByTimeAsync(2000);
    await put('x', 2000);
    const past = await Promise.all((await s.history(ref)).map(async (v) => (await s.historyRead(ref, v.id)).text));
    expect(past).toContain(full);
    expect(past.length).toBeLessThan(8);
  });

  it('shows a change from outside only when nothing here is unsaved', async () => {
    await s.savePage(ref, 'new', null);
    page.edit(() => 'typing');
    expect(await page.refresh()).toBeNull();
    page.dispose();
    const clean = new PageSession(s, await s.readPage(ref));
    await s.savePage(ref, 'newer', null);
    expect(await clean.refresh()).toBe('newer');
    expect(await clean.refresh()).toBeNull();
  });

  it('notices a missing file, but not the moment it is on its way to another name', async () => {
    await s.trash(ref);
    expect(await page.refresh()).toBeNull();
    expect(page.state.value.is).toBe('saved');
    await page.refresh();
    expect(page.state.value.is).toBe('gone');
    page.edit(() => 'typed while it was gone');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(page.dirty).toBe(true);
    const back = await page.putBack();
    expect(back?.ref).toBe(ref);
    expect(await disk()).toBe('typed while it was gone');
    expect(page.dirty).toBe(false);
  });

  it('puts words that cannot be saved in a safe place, and takes them away once they are saved', async () => {
    const aside: (string | null)[] = [];
    page.onStuck = async (t) => { aside.push(t); return true; };
    s.failSaves = new StoreError('io', 'The disk is full.');
    page.edit(() => 'precious');
    expect(await page.settle()).toBe(false);
    page.edit(() => 'precious words');
    await vi.advanceTimersByTimeAsync(6000);
    expect(aside.at(-1)).toBe('precious words');
    s.failSaves = null;
    await vi.advanceTimersByTimeAsync(6000);
    expect(await disk()).toBe('precious words');
    expect(aside.at(-1)).toBeNull();
    expect(await page.settle()).toBe(true);
  });

  it('gives its unsaved words away only once', async () => {
    page.edit(() => 'for the new page');
    expect(page.take()).toBe('for the new page');
    expect(page.take()).toBeNull();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await disk()).toBe('start');
  });
});
