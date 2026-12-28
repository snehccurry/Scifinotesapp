import { useEffect, useRef } from 'preact/hooks';
import type { App } from '../core/app';
import { Icon } from './Icon';
import { showMenu } from './Menu';

export function Tabs({ app }: { app: App }) {
  const tabs = app.tabs.value, now = app.activeKey.value;
  const bar = useRef<HTMLDivElement>(null);
  const drag = useRef<{ key: number; x: number; moved: boolean } | null>(null);
  useEffect(() => { bar.current?.querySelector('.is-here')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [now, tabs.length]);
  if (!tabs.length) return null;
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || (!d.moved && Math.abs(e.clientX - d.x) < 8)) return;
    d.moved = true;
    const at = [...bar.current!.querySelectorAll<HTMLElement>('.tab')].findIndex((t) => { const r = t.getBoundingClientRect(); return e.clientX < r.right; });
    const i = tabs.findIndex((t) => t.key === d.key), to = at < 0 ? tabs.length - 1 : at;
    if (to !== i) app.moveTab(d.key, to);
  };
  return (
    <div class="tabs" ref={bar} role="tablist" aria-label="Open pages" onWheel={(e) => { if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY; }}
      onKeyDown={(e) => {
        const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (!by || e.ctrlKey) return;
        app.cycle(by as 1 | -1, true);
        requestAnimationFrame(() => bar.current?.querySelector<HTMLElement>('.is-here [role=tab]')?.focus());
      }}>
      {tabs.map((t) => {
        const here = t.key === now, title = t.session.title.value;
        return (
          <div key={t.key} class={`tab${here ? ' is-here' : ''}`}
            onPointerDown={(e) => { if (e.button === 0) { drag.current = { key: t.key, x: e.clientX, moved: false }; } }} onPointerMove={move}
            onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
            onAuxClick={(e) => { if (e.button === 1) app.closeTab(t.key); }}
            onContextMenu={(e) => showMenu(e, title, [
              { label: 'Close', icon: 'close', keys: 'Ctrl+W', run: () => app.closeTab(t.key) },
              { label: 'Close the others', off: tabs.length < 2, run: () => tabs.forEach((x) => x !== t && app.closeTab(x.key)) },
              'line',
              { label: 'Open in new window', icon: 'window', run: () => void app.openWindow(t.session.ref) },
            ])}>
            <button type="button" role="tab" id={`tab-${t.key}`} aria-selected={here} aria-controls={`page-${t.key}`} tabIndex={here ? 0 : -1} title={title} onClick={() => app.activate(t.key)}>
              {t.session.dirty && t.session.state.value.is === 'failed' && <Icon name="alert" size={12} />}{title}
            </button>
            <button type="button" class="tab-close" aria-label={`Close ${title}`} tabIndex={-1} onClick={() => app.closeTab(t.key)}><Icon name="close" size={12} /></button>
          </div>
        );
      })}
      <button type="button" class="tool tab-new" aria-label="New page" title="New page  (Ctrl+N)" onClick={() => void app.newPage()}><Icon name="plus" /></button>
    </div>
  );
}
