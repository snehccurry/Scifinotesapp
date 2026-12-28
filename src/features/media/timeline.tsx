// The timeline of a video or sound, drawn with the segments of the opacity meter. A sound that is not too long shows
// how loud it is in the height of its segments.
import type { ReadonlySignal } from '@preact/signals';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { clamp, clock, spoken } from './maths';
import type { Moment } from './moments';

interface Props {
  time: ReadonlySignal<number>;
  from: number;
  to: number;
  marks: Moment[];
  peaks: number[] | null;
  label: string;
  onSeek(t: number, done: boolean): void;
  /** While trimming: the whole file is shown, with two handles. */
  trim?: { start: number; end: number; onTrim(which: 'start' | 'end', t: number, done: boolean): void };
}

/** Segments of 5 pixels with 2 between them, as high as the sound is loud there. */
function mask(peaks: number[], width: number): string {
  const n = Math.max(8, Math.floor((width + 2) / 7)), bars = Array.from({ length: n }, (_, i) => {
    const part = peaks.slice(Math.floor((i / n) * peaks.length), Math.max(Math.floor(((i + 1) / n) * peaks.length), Math.floor((i / n) * peaks.length) + 1));
    const h = 12 + 88 * Math.max(0, ...part);
    return `M${i * 7} ${50 - h / 2}h5v${h}h-5z`;
  }).join('');
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n * 7 - 2} 100" preserveAspectRatio="none"><path d="${bars}"/></svg>`)}")`;
}

export function Timeline({ time, from, to, marks, peaks, label, onSeek, trim }: Props) {
  const box = useRef<HTMLDivElement>(null), [over, setOver] = useState<number | null>(null), [width, setWidth] = useState(0), long = Math.max(to - from, 0.001);
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const o = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    o.observe(box.current!);
    return () => o.disconnect();
  }, []);
  const shape = useMemo(() => (peaks && width ? mask(peaks, width) : ''), [peaks, width]);
  const at = (x: number) => { const r = box.current!.getBoundingClientRect(); return from + clamp((x - r.left) / r.width, 0, 1) * long; };
  const part = (t: number) => `${clamp(((t - from) / long) * 100, 0, 100)}%`, ready = Number.isFinite(to) && to > 0;
  const now = clamp(time.value, from, to), near = over === null ? undefined : marks.find((m) => Math.abs(m.at - over) < (long / Math.max(width, 1)) * 6);
  const step = (e: KeyboardEvent, t: number) => ({ ArrowRight: t + (e.shiftKey ? 1 : 5), ArrowLeft: t - (e.shiftKey ? 1 : 5), ArrowUp: t + 5, ArrowDown: t - 5, PageUp: t + long / 10, PageDown: t - long / 10, Home: from, End: to })[e.key];
  const handle = (which: 'start' | 'end') => (
    <span key={which} class={`track-cut is-${which}`} role="slider" tabIndex={0} aria-label={which === 'start' ? 'Start' : 'End'} aria-valuemin={0} aria-valuemax={Math.round(to)} aria-valuenow={Math.round(trim![which])} aria-valuetext={spoken(trim![which])} style={{ left: part(trim![which]) }}
      onPointerDown={(e) => { if (e.button) return; e.preventDefault(); e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) trim!.onTrim(which, at(e.clientX), false); }}
      onPointerUp={(e) => trim!.onTrim(which, at(e.clientX), true)}
      onKeyDown={(e) => {
        const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
        if (!by) return;
        e.preventDefault();
        e.stopPropagation();
        trim!.onTrim(which, trim![which] + by * (e.shiftKey ? 0.1 : 1), true);
      }} />
  );
  return (
    <div ref={box} class={`track${peaks ? ' has-peaks' : ''}${ready ? '' : ' is-waiting'}`} role="slider" tabIndex={0} aria-label={label} aria-valuemin={Math.round(from)} aria-valuemax={ready ? Math.round(to) : 0} aria-valuenow={Math.round(now)} aria-valuetext={ready ? `${spoken(now)} of ${spoken(to)}` : 'Not loaded yet'}
      onPointerDown={(e) => { if (e.button || !ready) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); onSeek(near && !trim ? near.at : at(e.clientX), false); }}
      onPointerMove={(e) => { if (!ready) return; const t = at(e.clientX); setOver(t); if (e.currentTarget.hasPointerCapture(e.pointerId)) onSeek(t, false); }}
      onPointerUp={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) onSeek(near && !trim ? near.at : at(e.clientX), true); }}
      onPointerLeave={() => setOver(null)}
      onKeyDown={(e) => { const t = !e.ctrlKey && !e.altKey && ready ? step(e, now) : undefined; if (t === undefined) return; e.preventDefault(); e.stopPropagation(); onSeek(clamp(t, from, to), true); }}>
      <div class="track-bars" style={{ '--fill': part(now), maskImage: shape }} />
      {trim && <><i class="track-off" style={{ left: 0, width: part(trim.start) }} /><i class="track-off" style={{ left: part(trim.end), right: 0 }} /></>}
      {!trim && marks.filter((m) => m.at >= from && m.at <= to).map((m) => <i key={m.at} class="track-mark" style={{ left: part(m.at) }} />)}
      <i class="track-now" style={{ left: part(now) }} />
      {trim && handle('start')}{trim && handle('end')}
      {over !== null && <output class="track-tip" style={{ left: part(near?.at ?? over) }}>{clock(near?.at ?? over)}{near?.words && <span>{near.words}</span>}</output>}
    </div>
  );
}
