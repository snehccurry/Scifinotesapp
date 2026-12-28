// A picture as big as the window or the whole screen, with the other pictures of the page one key away.
import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon, type IconName } from '../../app/Icon';
import type { App } from '../../core/app';
import type { PageContext } from '../../editor/types';
import type { Embed } from '../../format/embed';
import { shown, type Shown } from './block';
import { cropOf, FIT, keepIn, zoomAt, type View } from './maths';
import { layersOf } from './over';
import { showing } from './picture';

const looking = signal<{ page: PageContext; list: Embed[]; at: number } | null>(null);

export function openView(s: Shown) {
  const list: Embed[] = [], pos = s.ctx.pos();
  let at = 0;
  s.ctx.editor.state.doc.descendants((n, p) => {
    if (n.type.name !== 'embed' || n.attrs.type !== 'image') return;
    if (p === pos) at = list.length;
    list.push(n.attrs as Embed);
  });
  looking.value = { page: s.ctx.page, list, at };
  s.app.panel.value = 'media.view';
}
/** The state behind the block at a place in the page. */
export const shownAt = (view: { nodeDOM(pos: number): Node | null }, pos: number) => { const d = view.nodeDOM(pos)?.firstChild; return (d && shown.get(d)) || null; };

const Do = ({ icon, label, run, off }: { icon: IconName; label: string; run(): void; off?: boolean }) => <button type="button" class="tool" aria-label={label} title={label} disabled={off} onClick={run}><Icon name={icon} /></button>;

export function Viewer({ app }: { app: App }) {
  const w = looking.value, box = useRef<HTMLDialogElement>(null), img = useRef<HTMLImageElement>(null), stage = useRef<HTMLDivElement>(null);
  const [v, setV] = useState<View>(FIT), [bad, setBad] = useState(false), [quiet, setQuiet] = useState(false), [whole, setWhole] = useState(false), [wide, setWide] = useState(false);
  const from = useRef<{ x: number; y: number; v: View } | null>(null), idle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const close = () => { app.panel.value = null; };
  useLayoutEffect(() => {
    const d = box.current!, back = document.activeElement as HTMLElement | null;
    d.showModal();
    stage.current!.focus();
    return () => { if (document.fullscreenElement) void document.exitFullscreen(); d.close(); back?.focus?.(); };
  }, []);
  const stir = () => { setQuiet(false); clearTimeout(idle.current); idle.current = setTimeout(() => setQuiet(true), 2500); };
  useEffect(() => { stir(); return () => clearTimeout(idle.current); }, []);
  useEffect(() => {
    const f = () => { setWide(!!document.fullscreenElement); setV(FIT); };
    addEventListener('resize', f);
    document.addEventListener('fullscreenchange', f);
    return () => { removeEventListener('resize', f); document.removeEventListener('fullscreenchange', f); };
  }, []);
  if (!w) return null;
  const e = w.list[w.at], crop = cropOf(e.data), many = w.list.length > 1;
  const room = () => ({ w: box.current!.clientWidth, h: box.current!.clientHeight }), size = () => ({ w: img.current?.offsetWidth ?? 0, h: img.current?.offsetHeight ?? 0 });
  const zoom = (by: number, x = 0, y = 0) => setV((o) => zoomAt(o, by, x, y, size(), room()));
  const go = (by: number) => { setV(FIT); setBad(false); looking.value = { ...w, at: (w.at + by + w.list.length) % w.list.length }; };
  const full = () => void (document.fullscreenElement ? document.exitFullscreen() : box.current!.requestFullscreen()).catch(() => {});
  const push = (x: number, y: number) => setV((o) => keepIn({ ...o, x: o.x + x, y: o.y + y }, size(), room()));
  const keys: Record<string, () => void> = {
    '+': () => zoom(1.4), '=': () => zoom(1.4), '-': () => zoom(1 / 1.4), 0: () => setV(FIT), f: full, Home: () => many && go(-w.at), End: () => many && go(-1 - w.at),
    ArrowRight: () => (v.zoom > 1 ? push(-80, 0) : many && go(1)), ArrowLeft: () => (v.zoom > 1 ? push(80, 0) : many && go(-1)), ArrowUp: () => push(0, 80), ArrowDown: () => push(0, -80), PageDown: () => many && go(1), PageUp: () => many && go(-1),
  };
  return (
    <dialog ref={box} class={`viewer${quiet ? ' is-quiet' : ''}`} aria-label="Picture" onCancel={(x) => { x.preventDefault(); if (document.fullscreenElement) void document.exitFullscreen(); else close(); }} onPointerMove={stir}
      onKeyDown={(k) => { stir(); const f = !k.ctrlKey && !k.altKey && keys[k.key]; if (f) { k.preventDefault(); k.stopPropagation(); f(); } }}
      onWheel={(k) => { k.preventDefault(); const b = room(); zoom(k.deltaY < 0 ? 1.18 : 1 / 1.18, k.clientX - b.w / 2, k.clientY - b.h / 2); }}>
      <div ref={stage} tabIndex={-1} class={`viewer-room${v.zoom > 1 ? ' is-big' : ''}`}
        onPointerDown={(p) => { if (p.button) return; if (p.target !== img.current && v.zoom === 1) return close(); p.currentTarget.setPointerCapture(p.pointerId); from.current = { x: p.clientX, y: p.clientY, v }; }}
        onPointerMove={(p) => { const f = from.current; if (f) setV(keepIn({ ...f.v, x: f.v.x + p.clientX - f.x, y: f.v.y + p.clientY - f.y }, size(), room())); }}
        onPointerUp={() => { from.current = null; }}
        onDblClick={(p) => { const b = room(); if (v.zoom > 1) setV(FIT); else zoom(2.5, p.clientX - b.w / 2, p.clientY - b.h / 2); }}>
        {bad ? <p class="viewer-bad">“{e.src}” can’t be shown.</p>
          : (
            <div key={`${w.at}-${whole}`} class="viewer-sheet" style={{ transform: `translate(${v.x}px, ${v.y}px) scale(${v.zoom})` }}>
              <img ref={img} src={w.page.fileUrl(e.src)} alt={e.alt || 'Picture without a caption'} draggable={false} onError={() => setBad(true)} style={{ objectViewBox: whole ? '' : showing(crop) } as never} />
              {layersOf(e).map((n) => <img key={n} class="ink-over" src={w.page.fileUrl(n)} alt="" draggable={false} style={{ objectViewBox: whole ? '' : showing(crop) } as never} onError={(x) => { x.currentTarget.hidden = true; }} />)}
            </div>
          )}
      </div>
      <div class="viewer-top float bar" role="toolbar" aria-label="View">
        <Do icon="minus" label="Smaller  (-)" off={v.zoom <= 1} run={() => zoom(1 / 1.4)} /><output>{Math.round(v.zoom * 100)}%</output><Do icon="plus" label="Bigger  (+)" run={() => zoom(1.4)} />
        {crop && <button type="button" class={`tool${whole ? ' is-on' : ''}`} aria-pressed={whole} onClick={() => setWhole(!whole)}>Whole picture</button>}
        <Do icon="full" label={wide ? 'Back to the window  (F)' : 'Fill the screen  (F)'} run={full} />
        <Do icon="close" label="Close  (Esc)" run={close} />
      </div>
      {many && <><button type="button" class="viewer-go is-back float tool" aria-label="Picture before" onClick={() => go(-1)}><Icon name="back" size={20} /></button><button type="button" class="viewer-go is-on float tool" aria-label="Next picture" onClick={() => go(1)}><Icon name="chevron" size={20} /></button></>}
      {(e.alt || many) && <p class="viewer-words float">{many && <small>{w.at + 1} of {w.list.length}</small>}{e.alt}</p>}
    </dialog>
  );
}
