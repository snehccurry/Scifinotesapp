// Links: putting one in, and what a click on one does.
import { signal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { Float } from '../../app/Float';
import { editorOf, front } from '../../app/PageView';
import { best, Picker, type HitGroup } from '../../app/Picker';
import type { App } from '../../core/app';
import { isPageLink, isWebLink, momentIn, pagesOf } from '../../core/links';
import { parentOf } from '../../core/names';
import { unescapeUrl } from '../../core/words';
import type { EditorHooks } from '../../editor/hooks';
import { linkAt, readdress } from '../../editor/rich/links';
import { isRich } from '../../editor/rich/rich';
import type { PageEditor } from '../../editor/types';
import type { PageMeta } from '../../storage/types';

/** Put a link to a page where the cursor is. At once, so the next letters land after it; the page's id follows. */
export function putLink(app: App, ed: PageEditor, to: PageMeta, back = 0) {
  ed.insertLink(to, back);
  void giveId(app, ed, ed.page.address(to), to);
}
async function giveId(app: App, ed: PageEditor, was: string, to: PageMeta) {
  if (!isRich(ed) || (to.id && !was.startsWith('[['))) return;
  const p = await app.withId(to);
  if (p.id && !ed.editor.isDestroyed) readdress(ed.editor.view, was, ed.page.address(p), p.title);
}
/** Make the page that `[[Title]]` or a broken link names, beside the page it is on. */
export async function makePage(app: App, ed: PageEditor, title: string, was = `[[${title}]]`) {
  const p = await app.change(() => app.storage.createPage(parentOf(ed.page.ref()), title, 'rich'));
  if (p) await giveId(app, ed, was, p);
  return p;
}

/** What someone typed as an address, made whole: `example.org` becomes `https://example.org`. */
export function asAddress(typed: string): string | null {
  const t = typed.trim();
  if (isWebLink(t)) return encodeURI(decode(t));
  if (/\s/.test(t) || !t) return null;
  if (/^[^@/:]+@[^@/:]+\.[^@/:.]+$/.test(t)) return `mailto:${t}`;
  return /^[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)*\.\p{L}{2,}(:\d+)?([/?#]\S*)?$/u.test(t) ? `https://${t}` : null;
}
const decode = (t: string) => { try { return decodeURI(t); } catch { return t; } };

/** Ctrl+L: a page from the list, or a web address. */
export function LinkPanel({ app }: { app: App }) {
  const ed = editorOf(app.active.value);
  const close = () => { app.panel.value = null; };
  if (!ed) return null;
  const at = isRich(ed) ? ed.editor.state.selection : null, words = ed.selection();
  const here = (at?.empty ? linkAt(at.$from)?.attrs : isRich(ed) ? ed.editor.getAttributes('link') : null)?.href as string | undefined;
  const web = (href: string) => {
    if (!isRich(ed)) return ed.insert(href);
    if (!here && !words) ed.insert(''); // a picture that was clicked stays, and the link comes below it
    const c = ed.editor.chain();
    if (here) c.extendMarkRange('link').setMark('link', { href }).run();
    else if (words) c.setMark('link', { href }).run();
    else c.insertContent({ type: 'text', text: href.replace(/^mailto:/, ''), marks: [{ type: 'link', attrs: { href } }] }).run();
  };
  const groups = (typed: string): HitGroup[] => {
    const address = asAddress(typed), pages = pagesOf(app.tree.value).filter((p) => p.ref !== ed.page.ref());
    return [
      { name: 'Address', hits: address ? [{ key: 'web', icon: 'outside', title: address, run: () => { web(address); ed.focus(); } }] : [] },
      { name: 'Pages', hits: best(pages, address ? '' : typed, (p) => p.title, address ? 0 : 12, (p) => p.modified / 1e16).map((p) => ({ key: p.ref, icon: p.kind === 'plain' ? 'plain' : 'page', title: p.title, side: parentOf(p.ref).replace('/', ' / '), run: () => { putLink(app, ed, p); ed.focus(); } })) },
      { name: 'This link', hits: here ? [{ key: 'off', icon: 'close', title: 'Remove the link, keep the words', run: () => { if (isRich(ed)) ed.editor.chain().extendMarkRange('link').unsetMark('link').run(); ed.focus(); } }] : [] },
    ];
  };
  return <Picker title="Link to a page or an address" placeholder="Page title or web address" icon="link" start={here && isWebLink(here) ? here : ''} groups={groups} onClose={close} />;
}

interface Bubble { ed: PageEditor; href: string; at: DOMRect; title: string | null }
const bubble = signal<Bubble | null>(null);

export function linkClicks(app: App): EditorHooks {
  return {
    follow(ed, href, at, straight) {
      if (href.startsWith('#') && !href.startsWith('#p=')) return; // a tag: the search has its own answer
      if (momentIn(href)) return; // a moment in a video: the media has its own answer
      const here = ed.page.ref();
      if (ed.page.target(href)) return void app.goTo(here, href, straight && !app.host.page);
      const wiki = /^\[\[([^|\]]+)/.exec(href)?.[1], page = wiki !== undefined || isPageLink(href);
      if (straight && !page) return void app.goTo(here, href);
      const last = wiki ?? unescapeUrl(href.split('#')[0]).split('/').filter((p) => p && p.toLowerCase() !== 'page.md').at(-1)?.replace(/\.(txt|md)$/i, '') ?? '';
      bubble.value = { ed, href, at, title: page ? last.trim() : null };
    },
    change(_ed, why) { if (why !== 'left') bubble.value = null; },
  };
}

export function LinkBubble({ app }: { app: App }) {
  const b = bubble.value?.ed === front(app) ? bubble.value : null; // it goes away with its page
  useEffect(() => {
    if (!b) return;
    const shut = (e: Event) => { if (!(e.target as Element).closest?.('.link-bubble')) bubble.value = null; };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { bubble.value = null; b.ed.focus(); } };
    addEventListener('pointerdown', shut, true);
    addEventListener('scroll', shut, true);
    addEventListener('keydown', esc);
    return () => { removeEventListener('pointerdown', shut, true); removeEventListener('scroll', shut, true); removeEventListener('keydown', esc); };
  }, [b]);
  if (!b) return null;
  const act = (f: () => void) => () => { bubble.value = null; f(); };
  return (
    <Float at={() => b.at} side="below" class="link-bubble" role="group" label="Link">
      {b.title !== null
        ? <><span>“{b.title}” is not in your notes.</span>{b.title && <button type="button" onClick={act(() => void makePage(app, b.ed, b.title!, b.href).then((p) => p && app.openPage(p.ref, { newTab: true })))}>Make the page</button>}</>
        : isWebLink(b.href)
          ? <><span class="address" title={b.href}>{b.href}</span><button type="button" onClick={act(() => void app.goTo(b.ed.page.ref(), b.href))}>Open in browser</button></>
          : <span>This kind of address cannot be opened from a page.</span>}
      {isRich(b.ed) && <button type="button" onClick={act(() => { b.ed.focus(); app.panel.value = 'link'; })}>Change</button>}
    </Float>
  );
}
