// What pictures, videos and sounds have in common: how they are drawn in a page, their caption, and what they say
// when their file is missing or cannot be shown.
import { signal, type Signal } from '@preact/signals';
import { render, type ComponentChildren, type ComponentType } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { Icon, type IconName } from '../../app/Icon';
import type { App } from '../../core/app';
import { accept, kindOf } from '../../core/kinds';
import { splitExt } from '../../core/names';
import type { BlockContext, BlockSpec } from '../../editor/blocks';
import type { Embed } from '../../format/embed';
import { giveFile } from './add';

export interface Shown {
  app: App;
  ctx: BlockContext;
  dom: HTMLElement;
  embed: Signal<Embed>;
  /** It is the selected block. */
  on: Signal<boolean>;
  /** The caption is asked for, though there are no words in it yet. */
  naming: Signal<boolean>;
  /** Filled in by the view: Tab and Space on the selected block. */
  keys: { enter?(): void; open?(): void };
}
/** The state behind a block's element, for the bar over it. */
export const shown = new WeakMap<Node, Shown>();

export const drawBlock = (app: App, type: string, name: string, View: ComponentType<{ s: Shown }>): BlockSpec => ({
  type, name,
  create(ctx) {
    const dom = document.createElement('figure');
    dom.className = `media is-${type}`;
    const s: Shown = { app, ctx, dom, embed: signal(ctx.get()), on: signal(false), naming: signal(false), keys: {} };
    shown.set(dom, s);
    render(<View s={s} />, dom);
    return {
      dom,
      update: (e) => { s.embed.value = e; },
      selected: (on) => { s.on.value = on; },
      enter: () => s.keys.enter?.(),
      open: () => s.keys.open?.(),
      destroy: () => render(null, dom),
    };
  },
});

export const setData = (s: Shown, change: Record<string, unknown>) => {
  const data = Object.fromEntries(Object.entries({ ...s.embed.value.data, ...change }).filter(([, v]) => v !== undefined));
  s.ctx.set({ data });
};

const fresh = signal<Record<string, number>>({});
/** The file of this name was replaced: show the new one. */
export const refresh = (name: string) => { fresh.value = { ...fresh.value, [name]: (fresh.value[name] ?? 0) + 1 }; };
/** The address of one of the page's files. It is another one after the page was renamed or moved. */
export function address(s: Shown, name: string): string {
  void s.app.tabs.value; // a new list whenever a page got another place
  const n = fresh.value[name], url = s.ctx.page.fileUrl(name);
  return n && !url.startsWith('blob:') ? `${url}?v=${n}` : url;
}
export const isThere = (s: Shown, name = s.embed.value.src) => s.ctx.page.storage.files(s.ctx.page.ref()).then((l) => l.some((f) => f.name === name), () => false);

export function Caption({ s, label }: { s: Shown; label: string }) {
  const e = s.embed.value, box = useRef<HTMLTextAreaElement>(null), asked = s.naming.value;
  useLayoutEffect(() => { if (asked) { box.current?.focus(); box.current?.select(); } }, [asked]);
  useLayoutEffect(() => { if (box.current) box.current.value = e.alt; }, [e.alt]);
  if (!s.ctx.editable) return e.alt ? <figcaption>{e.alt}</figcaption> : null;
  if (!e.alt && !asked) return null;
  const keep = () => {
    const alt = box.current!.value.replace(/\s+/g, ' ').trim();
    s.naming.value = false;
    if (alt !== s.embed.value.alt) s.ctx.set({ alt });
  };
  return (
    <textarea ref={box} class="media-caption" rows={1} maxLength={500} placeholder="Caption" aria-label={label} defaultValue={e.alt} onBlur={keep}
      onKeyDown={(k) => {
        if (k.isComposing || (k.key !== 'Enter' && k.key !== 'Escape')) return;
        k.preventDefault();
        k.stopPropagation();
        if (k.key === 'Escape') box.current!.value = s.embed.value.alt;
        keep();
        s.ctx.select();
      }} />
  );
}

/** A card in the place of something that cannot be shown. It always says what is wrong and what can be done. */
export function Card({ icon, title, children, actions, fine }: { icon: IconName; title: string; children?: ComponentChildren; actions: { label: string; run(): void }[]; /** Nothing is wrong. */ fine?: boolean }) {
  return (
    <div class={`media-card${fine ? ' is-fine' : ''}`} role="group" aria-label={title}>
      <Icon name={icon} size={20} />
      <div><b>{title}</b>{children && <p>{children}</p>}{actions.length > 0 && <div class="media-card-do">{actions.map((a) => <button key={a.label} type="button" onClick={a.run}>{a.label}</button>)}</div>}</div>
    </div>
  );
}

/** Ask for files with Windows' own dialog. */
export function pick(want: string, many: boolean): Promise<File[]> {
  return new Promise((done) => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = want;
    i.multiple = many;
    i.hidden = true;
    i.className = 'media-pick';
    const end = (l: File[]) => { i.remove(); done(l); };
    i.onchange = () => end([...i.files!]);
    i.oncancel = () => end([]);
    document.body.append(i);
    i.click();
  });
}

export function Missing({ s, retry }: { s: Shown; retry(): void }) {
  const { src } = s.embed.value, kind = kindOf(src), picture = s.embed.value.type === 'image';
  const again = async () => {
    if (await isThere(s)) retry();
    else s.app.tell(`“${src}” is still missing.`, { tone: 'bad' });
  };
  // It may come back by itself: put back from the trash, or by the program that keeps the folders of two PCs the same.
  useEffect(() => {
    const look = () => void isThere(s).then((ok) => ok && retry());
    addEventListener('focus', look);
    return () => removeEventListener('focus', look);
  }, [src]);
  const give = async () => {
    const [f] = await pick(accept(picture ? 'image' : 'video', ...(picture ? [] : ['audio' as const])), false);
    const pos = s.ctx.pos();
    if (f) void giveFile(s.ctx.page.ref(), { file: f, name: f.name }, pos === undefined ? undefined : pos + 1, (now) => { s.ctx.set({ src: now.name }); if (now.name === src) { refresh(src); retry(); } });
  };
  return (
    <Card icon="alert" title={`“${src}” is missing`} actions={s.ctx.editable ? [{ label: 'Look again', run: () => void again() }, { label: 'Pick a file', run: () => void give() }, { label: 'Remove', run: () => s.ctx.remove() }] : []}>
      The {kind === 'image' ? 'picture' : kind === 'audio' ? 'sound' : 'file'} is not in this page’s folder any more.
    </Card>
  );
}

export const showFile = (s: Shown) => void s.app.host.revealFile(s.ctx.page.ref(), s.embed.value.src).catch((e) => s.app.tell(s.app.words(e), { tone: 'bad' }));
export const openElsewhere = (s: Shown) => void s.app.host.openFile(s.ctx.page.ref(), s.embed.value.src).catch((e) => s.app.tell(s.app.words(e), { tone: 'bad' }));

export function Odd({ s }: { s: Shown }) {
  const { src, type } = s.embed.value, ext = splitExt(src)[1];
  return (
    <Card icon={type === 'image' ? 'picture' : type === 'audio' ? 'sound' : 'video'} title={src} actions={[{ label: 'Open in another app', run: () => openElsewhere(s) }, { label: 'Show in File Explorer', run: () => showFile(s) }]}>
      This {ext} file can’t be {type === 'image' ? 'shown' : 'played'} here. It may be damaged, or of a kind this PC can’t read. It is safe with your page.
    </Card>
  );
}
