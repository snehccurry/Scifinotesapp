// A picture in a page: its size, its side, its caption, and the part of it that is shown.
import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { address, Caption, isThere, Missing, Odd, setData, type Shown } from './block';
import { alignOf, clamp, cropOf, MIN_WIDTH, snapWidth, widthOf, type Crop } from './maths';
import { openView } from './view';

/** Things drawn over a picture, such as ink. They get the part that is shown, in percent, and fill the same box. */
export const pictureLayers: ((s: Shown, crop: Crop | null) => ComponentChildren)[] = [];

/** Shows only this part of the picture. The file is never cut. */
export const showing = (c: Crop | null) => (c ? `inset(${c[1]}% ${round(100 - c[0] - c[2])}% ${round(100 - c[1] - c[3])}% ${c[0]}%)` : '');
const round = (v: number) => Math.max(0, Math.round(v * 100) / 100);

/** How wide the block is now, in percent of the page. */
export function wideNow(dom: HTMLElement): number {
  const frame = dom.querySelector('.media-frame');
  return frame && dom.clientWidth ? (frame.getBoundingClientRect().width / dom.getBoundingClientRect().width) * 100 : 100;
}

/** The bars at the sides that change the width, for the mouse, a finger and the arrow keys. */
export function Widen({ s, live, setLive }: { s: Shown; live: number | null; setLive(v: number | null): void }) {
  const side = alignOf(s.embed.value.data), from = useRef<{ x: number; width: number } | null>(null);
  if (!s.ctx.editable || !s.on.value) return null;
  const now = Math.round(live ?? widthOf(s.embed.value.data) ?? wideNow(s.dom)), keep = (v: number) => { setLive(null); setData(s, { width: v }); };
  const handle = (at: 'left' | 'right') => (
    <span key={at} class={`widen is-${at}`} role="slider" tabIndex={0} aria-label="Width" aria-orientation="horizontal" aria-valuemin={MIN_WIDTH} aria-valuemax={100} aria-valuenow={now} aria-valuetext={`${now} percent of the page`}
      title="Drag to change the width. Double-click for its own size."
      onPointerDown={(e) => {
        if (e.button) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        from.current = { x: e.clientX, width: wideNow(s.dom) };
      }}
      onPointerMove={(e) => {
        if (!from.current) return;
        const moved = (e.clientX - from.current.x) * (at === 'right' ? 1 : -1) * (side === 'center' ? 2 : 1);
        setLive(snapWidth(clamp(from.current.width + (moved / s.dom.clientWidth) * 100, MIN_WIDTH, 100)));
      }}
      onPointerUp={() => { from.current = null; if (live !== null) keep(live); }}
      onPointerCancel={() => { from.current = null; setLive(null); }}
      onDblClick={() => setData(s, { width: undefined })}
      onKeyDown={(e) => {
        const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
        if (by) keep(clamp(now + by * (e.shiftKey ? 1 : 5), MIN_WIDTH, 100));
        else if (e.key === 'Home') keep(MIN_WIDTH);
        else if (e.key === 'End') keep(100);
        else if (e.key === 'Escape' || e.key === 'Enter') s.ctx.select();
        else return;
        e.preventDefault();
        e.stopPropagation();
      }} />
  );
  return <>{side !== 'left' && handle('left')}{side !== 'right' && handle('right')}{live !== null && <output class="widen-read">{live}%</output>}</>;
}

export function Picture({ s }: { s: Shown }) {
  const e = s.embed.value, url = address(s, e.src), crop = cropOf(e.data), img = useRef<HTMLImageElement>(null);
  const [live, setLive] = useState<number | null>(null), [wrong, setWrong] = useState<{ url: string; why: 'missing' | 'odd' } | null>(null), [seenAt, setSeen] = useState('');
  const width = live ?? widthOf(e.data), align = alignOf(e.data);
  // Both belong to one address, so nothing has to be reset when it changes: a file can fail before an effect runs.
  const bad = wrong?.url === url ? wrong.why : null, seen = seenAt === url;
  s.keys.open = bad ? undefined : () => openView(s);
  s.keys.enter = () => s.dom.querySelector<HTMLElement>('.widen, .media-card button')?.focus();
  s.dom.dataset.align = align;
  s.dom.toggleAttribute('data-sized', width !== null);
  s.dom.dataset.state = bad ?? '';
  if (bad === 'missing') return <Missing s={s} retry={() => setWrong(null)} />;
  if (bad) return <><Odd s={s} /><Caption s={s} label="Caption of the picture" /></>;
  return (
    <div class="media-frame" style={{ width: width === null ? '' : `${width}%` }}>
      <div class={`media-sheet${seen ? '' : ' is-loading'}`} onPointerDown={(p) => { if (!p.button && !(p.target as Element).closest('.widen')) s.ctx.select(); }} onDblClick={() => openView(s)}>
        <img ref={img} src={url} alt={e.alt || 'Picture without a caption'} draggable={false} decoding="async" crossOrigin="anonymous" style={{ objectViewBox: showing(crop) } as never}
          onLoad={() => setSeen(url)} onError={() => void isThere(s).then((ok) => setWrong({ url, why: ok ? 'odd' : 'missing' }))} />
        {pictureLayers.map((l) => l(s, crop))}
        <Widen s={s} live={live} setLive={setLive} />
      </div>
      <Caption s={s} label="Caption of the picture" />
    </div>
  );
}
