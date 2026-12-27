import { useRef } from 'preact/hooks';
import type { App } from '../core/app';
import { levelName, OPACITY_MIN } from '../core/settings';

const BAR = 6, STEP = 8.4, HIGH = 24;

/**
 * The neon meter: how solid the window is. Drag or click to set, scroll to nudge,
 * double-click to flip between solid and the last see-through level.
 */
export function OpacityMeter({ app, bars = 24 }: { app: App; bars?: number }) {
  const v = app.settings.value.opacity;
  const t = (v - OPACITY_MIN) / (100 - OPACITY_MIN);
  const lit = Math.round(t * bars), width = bars * STEP - (STEP - BAR);
  const scale = useRef<SVGSVGElement>(null);
  const setFrom = (x: number) => {
    const r = scale.current!.getBoundingClientRect();
    app.setOpacity(OPACITY_MIN + ((x - r.left) / r.width) * (100 - OPACITY_MIN));
  };
  const nudge: Record<string, number> = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5, PageUp: 20, PageDown: -20 };
  return (
    <div
      class="meter" role="slider" tabIndex={0} title="Opacity: drag, scroll, or double-click to flip"
      aria-label="Window opacity" aria-valuemin={OPACITY_MIN} aria-valuemax={100} aria-valuenow={v} aria-valuetext={`${v} percent, ${levelName(v)}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        if (e.detail < 2) setFrom(e.clientX);
      }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && setFrom(e.clientX)}
      onDblClick={() => app.flipOpacity()}
      onWheel={(e) => { e.preventDefault(); app.setOpacity(v + (e.deltaY < 0 ? 5 : -5)); }}
      onKeyDown={(e) => {
        if (e.ctrlKey || e.altKey) return;
        if (e.key in nudge) app.setOpacity(v + nudge[e.key]);
        else if (e.key === 'Home') app.setOpacity(OPACITY_MIN);
        else if (e.key === 'End') app.setOpacity(100);
        else if (e.key === 'Enter' || e.key === ' ') app.flipOpacity();
        else return;
        e.preventDefault();
      }}
    >
      <svg class="meter-eye" width="22" height="16" viewBox="0 0 22 16" aria-hidden="true">
        <path d="M1.5 8C4.2 3.8 7.3 2 11 2s6.8 1.8 9.5 6c-2.7 4.2-5.8 6-9.5 6s-6.8-1.8-9.5-6z" />
        <circle cx="11" cy="8" r={2 + 3 * t} />
      </svg>
      <svg class="meter-bars" ref={scale} width={width} height={HIGH + 6} viewBox={`0 0 ${width} ${HIGH + 6}`} aria-hidden="true">
        {Array.from({ length: bars }, (_, i) => {
          const h = 8 + (HIGH - 8) * (i / (bars - 1)), on = i < lit, edge = on && i === lit - 1;
          const cls = edge ? 'edge' : on ? 'on' : 'off';
          return <rect key={i} class={cls} x={i * STEP} y={HIGH - h} width={BAR} height={h} style={cls === 'on' ? { fill: `color-mix(in srgb, var(--meter-low), var(--accent) ${Math.round((i / (bars - 1)) * 100)}%)` } : undefined} />;
        })}
        <path class="meter-base" d={`M0 ${HIGH + 2.5}h${width}`} />
        <path class="meter-tick" d={`M${t * width - 3.5} ${HIGH + 6}h7l-3.5-5z`} />
      </svg>
      <span class="meter-read" aria-hidden="true"><b>{v}%</b><small>{levelName(v)}</small></span>
    </div>
  );
}
