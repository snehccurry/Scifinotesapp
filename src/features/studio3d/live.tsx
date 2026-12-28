// Looking around a drawing right in the page. It uses the app's only stage, and gives it back when someone clicks
// beside it, scrolls it away, presses Esc or opens another drawing.
import { useLayoutEffect, useRef } from 'preact/hooks';
import type { App } from '../../core/app';
import { Hands } from './hands';
import { isStill, kitFor } from './kit';
import type { Scene } from './model';
import { Stage } from './stage';
import { Studio } from './state';

export function Live({ app, page, scene, onClose, onOpen }: { app: App; page: () => string; scene: Scene; onClose(why?: string): void; onOpen(): void }) {
  const host = useRef<HTMLDivElement>(null), tools = useRef<Hands | null>(null);
  useLayoutEffect(() => {
    const el = host.current!, s = new Studio(app, scene, { readOnly: true });
    let st: Stage;
    try {
      st = Stage.open(el, kitFor(app, page, (f) => st?.modelChanged(f)), s.view.value, { still: isStill(app), ground: false, onFrame: (v) => { s.view.value = v; }, onClosed: () => onClose(), onLost: (back) => { if (!back) onClose(); } });
    } catch { onClose('This PC can’t show 3D right now.'); return; }
    s.stage = st;
    st.show(scene);
    st.setView(st.framed(scene.cover).v);
    const h = (tools.current = new Hands(s, el)), wheel = (e: WheelEvent) => h.wheel(e);
    const away = (e: PointerEvent) => { if (!el.contains(e.target as Node)) onClose(); }, key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); } };
    const seen = new IntersectionObserver((l) => { if (l.at(-1)!.intersectionRatio < 0.15) onClose(); }, { threshold: [0, 0.15, 0.3] });
    seen.observe(el);
    el.addEventListener('wheel', wheel, { passive: false });
    addEventListener('pointerdown', away, true);
    addEventListener('keydown', key, true);
    el.focus({ preventScroll: true });
    return () => { seen.disconnect(); el.removeEventListener('wheel', wheel); removeEventListener('pointerdown', away, true); removeEventListener('keydown', key, true); h.close(); st.close(); };
  }, []);
  return (
    <div ref={host} class="scene-live" data-hold tabIndex={-1} role="application" aria-label="Look around: drag to turn, use the wheel to come nearer, Esc to stop"
      onPointerDown={(e) => { e.stopPropagation(); tools.current?.down(e, true); }} onPointerMove={(e) => tools.current?.moved(e)} onPointerUp={(e) => tools.current?.up(e)} onPointerCancel={(e) => tools.current?.gone(e)}
      onDblClick={onOpen} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }} />
  );
}
