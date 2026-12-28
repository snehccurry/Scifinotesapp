// Find and replace in the page in front. The bar stays between the tabs and the page.
import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { Icon } from '../../app/Icon';
import { editorOf, editorsChanged } from '../../app/PageView';
import type { App, Tab } from '../../core/app';
import type { EditorHooks } from '../../editor/hooks';
import type { FindState, PageEditor } from '../../editor/types';

export const find = signal({ open: false, replace: false, text: '', by: '', matchCase: false, wholeWords: false });
const stand = signal<FindState>({ count: 0, at: 0 });
/** The field that should get the focus, also when the bar is open already, and which letters in it are selected then. */
const asked = signal<{ by: boolean; from: number; to: number } | null>(null);
/** The page that was looked through last. On another one that comes to the front nobody asked to go anywhere yet. */
let sought: PageEditor | null = null;

export function openFind(app: App, o: { replace?: boolean } = {}) {
  const ed = editorOf(app.active.value);
  if (!ed) return;
  const words = ed.selection(), take = words && !words.includes('\n') && words.length < 200;
  find.value = { ...find.value, open: true, replace: o.replace || (find.value.open && find.value.replace), ...(take ? { text: words } : {}) };
  asked.value = { by: false, from: 0, to: 1e6 };
}
export function closeFind(app: App) {
  if (!find.value.open) return;
  find.value = { ...find.value, open: false };
  editorOf(app.active.value)?.focus();
}
/** Light up this word on the page in front, at the `n`th place it is found, from 1. */
export function findAt(app: App, text: string, n: number) {
  find.value = { ...find.value, open: true, replace: false, text, matchCase: false, wholeWords: false };
  const ed = editorOf(app.active.value);
  ed?.find({ text, matchCase: false, wholeWords: false });
  if (ed) stand.value = ed.findGo(n);
}
export function go(app: App, to: 'next' | 'previous') {
  const ed = editorOf(app.active.value);
  if (ed) stand.value = ed.findGo(to);
}
export const findHooks = (app: App): EditorHooks => ({
  change(ed, why) {
    if (!find.value.open || why !== 'typed') return;
    const now = ed.findNow();
    if (now.count !== stand.value.count || now.at !== stand.value.at) stand.value = now;
  },
  /** From the words too, where the keyboard is after replacing. */
  key(_ed, e) {
    if (e.key !== 'Escape' || !find.value.open) return false;
    closeFind(app);
    return true;
  },
});

export function FindBar({ app, tab }: { app: App; tab: Tab }) {
  const f = find.value, field = useRef<HTMLInputElement>(null), other = useRef<HTMLInputElement>(null), ed = (editorsChanged.value, editorOf(tab));
  const { open, text, matchCase, wholeWords } = f;
  useEffect(() => { if (open && ed) return () => { if (ed.dom.isConnected) ed.find(null); }; }, [open, ed]);
  useEffect(() => {
    if (!open) sought = null;
    if (!open || !ed) return;
    stand.value = ed.find({ text, matchCase, wholeWords }, sought !== null && sought !== ed);
    sought = ed;
  }, [open, ed, text, matchCase, wholeWords]);
  // Asked for once: the bar stays open when another page comes to the front, but the keyboard is for that page then.
  const want = asked.value;
  useLayoutEffect(() => {
    const to = want && ((want.by && other.current) || field.current);
    if (!open || !to) return;
    asked.value = null;
    to.focus();
    to.setSelectionRange(want.from, want.to);
  }, [open, want]);
  // Unless someone is typing in this bar at that moment: the bar of the new page goes on with it, or the next letters would
  // go into the page. A page that asks for the keyboard itself takes it after this.
  useLayoutEffect(() => () => {
    const el = document.activeElement, by = el !== null && el === other.current;
    if (app.active.peek() && (by || (el !== null && el === field.current))) asked.value = { by, from: (el as HTMLInputElement).selectionStart ?? 0, to: (el as HTMLInputElement).selectionEnd ?? 0 };
  }, []);
  if (!open) return null;

  const { count, at } = stand.value;
  const set = (patch: Partial<typeof f>) => { find.value = { ...find.value, ...patch }; };
  const keys = (e: KeyboardEvent) => {
    if (e.isComposing) return;
    if (e.key === 'Enter' && (e.currentTarget as HTMLElement).dataset.by === undefined) go(app, e.shiftKey ? 'previous' : 'next');
    else if (e.key === 'Enter') one();
    else return;
    e.preventDefault();
  };
  const one = () => { if (ed && count) stand.value = ed.replace(find.value.by); };
  const all = () => {
    if (!ed) return;
    const n = ed.replaceAll(find.value.by);
    stand.value = ed.findNow();
    ed.focus(); // the button may turn itself off now, and Ctrl+Z is for the words
    if (!n) return;
    void tab.session.flush(true); // what was there before is in the page's history, whatever happens next
    app.tell(n === 1 ? 'Replaced in 1 place.' : `Replaced in ${n} places.`, {
      action: {
        label: 'Undo',
        run: () => {
          // The page may be behind another one by now, or closed, and then nothing can be undone in it.
          if (editorOf(tab) !== ed) return app.tell('That page is closed. Open it and look in its history for the words from before.');
          app.activate(tab.key);
          ed.undo();
          ed.focus();
        },
      },
    });
  };
  const flip = (key: 'matchCase' | 'wholeWords', label: string, sign: string) => (
    <button type="button" class={`tool sign${f[key] ? ' is-on' : ''}`} aria-pressed={f[key]} aria-label={label} title={label} onClick={() => set({ [key]: !f[key] })}>{sign}</button>
  );
  return (
    <div class="find-bar" role="search" aria-label="Find in this page" onKeyDown={(e) => { if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); closeFind(app); } }}>
      <div>
        <label class="field"><Icon name="search" />
          <input ref={field} type="text" aria-label="Find in this page" placeholder="Find in this page" autocomplete="off" spellcheck={false} value={text} onInput={(e) => set({ text: e.currentTarget.value })} onKeyDown={keys} />
          {flip('matchCase', 'Match capital letters', 'Aa')}{flip('wholeWords', 'Whole words only', 'ab|')}
        </label>
        <output class={text && !count ? 'is-none' : ''}>{!text ? '' : count ? `${at || '–'} of ${count >= 5000 ? '5000+' : count}` : 'Not found'}</output>
        <button type="button" class="tool" disabled={!count} aria-label="Previous" title="Previous  (Shift+F3)" onClick={() => go(app, 'previous')}><Icon name="up" /></button>
        <button type="button" class="tool" disabled={!count} aria-label="Next" title="Next  (F3)" onClick={() => go(app, 'next')}><Icon name="down" /></button>
        <button type="button" class={`tool${f.replace ? ' is-on' : ''}`} aria-expanded={f.replace} aria-label="Replace" title="Replace  (Ctrl+H)" onClick={() => set({ replace: !f.replace })}><Icon name="replace" /></button>
        <button type="button" class="tool" aria-label="Close" title="Close  (Escape)" onClick={() => closeFind(app)}><Icon name="close" /></button>
      </div>
      {f.replace && (
        <div>
          <label class="field"><Icon name="replace" />
            <input ref={other} type="text" data-by="" aria-label="Replace with" placeholder="Replace with" autocomplete="off" spellcheck={false} value={f.by} onInput={(e) => set({ by: e.currentTarget.value })} onKeyDown={keys} />
          </label>
          <button type="button" class="quiet" disabled={!count} onClick={one}>Replace</button>
          <button type="button" class="quiet" disabled={!count} onClick={all}>Replace all</button>
        </div>
      )}
    </div>
  );
}
