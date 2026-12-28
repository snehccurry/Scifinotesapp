import { useLayoutEffect } from 'preact/hooks';
import type { App } from '../core/app';
import { run } from '../core/commands';
import { Dialog } from './Dialog';
import { drag } from './drag';
import { PageGuard, PanelGuard } from './Guard';
import { Emblem, Icon } from './Icon';
import { keepKeyboard } from './keyboard';
import { MenuHost } from './Menu';
import { PageView } from './PageView';
import { Palette, SettingsPanel, Shortcuts } from './panels';
import { Notebooks, Pages, Splitter } from './Sidebar';
import { slots } from './slots';
import { Tabs } from './Tabs';
import { Titlebar } from './Titlebar';
import { NARROW, STACK, width } from './viewport';

/** Where the middle button does something. Without this, Windows starts to scroll there by moving the mouse as soon as
 * the list, the tabs or the page can scroll, and the click never arrives. */
const MIDDLE = '.tabs, .row.is-page, a[href], .wiki, .tag-word, .scene-live';
const noScrolling = (e: MouseEvent) => { if (e.button === 1 && (e.target as Element).closest(MIDDLE)) e.preventDefault(); };

function Empty({ app }: { app: App }) {
  return (
    <div class="empty">
      <Emblem size={72} />
      <h2>{app.tree.value.length ? 'Nothing open' : 'No notebooks yet'}</h2>
      <p>{app.tree.value.length ? 'Pick a page from your notebooks, or start a new one.' : 'Start a page, and its notebook is made with it.'}</p>
      <div><button type="button" class="solid" onClick={() => run('page.new')}>New page</button>{app.tree.value.length ? <button type="button" class="quiet" onClick={() => run('app.palette')}>Find a page</button> : <button type="button" class="quiet" onClick={() => run('app.firstSteps')}>Show me around</button>}</div>
      {app.narrow.value && app.tree.value.length > 0 && <button type="button" class="quiet" onClick={() => app.toggleSidebar()}>Show notebooks</button>}
    </div>
  );
}

export function Shell({ app }: { app: App }) {
  const s = app.settings.value, alone = app.host.page !== null, w = width.value;
  const narrow = w < NARROW, stacked = !narrow && w < STACK;
  useLayoutEffect(() => { app.narrow.value = narrow; if (!narrow) app.drawer.value = false; }, [narrow]);
  useLayoutEffect(() => keepKeyboard(app), []);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.look = s.look;
    root.dataset.motion = s.motion;
    root.dataset.level = s.opacity >= 100 ? 'solid' : s.opacity <= 40 ? 'ghost' : 'clear';
    root.style.setProperty('--a', String(s.opacity / 100));
    root.style.setProperty('--text-size', `${s.textSize}px`);
  }, [s.look, s.motion, s.opacity, s.textSize]);

  const side = !alone && (narrow ? app.drawer.value : s.sidebar);
  const panel = app.panel.value, Extra = panel ? slots.panels.get(panel) : undefined, q = app.question.value, whole = !!panel && slots.whole.has(panel);
  return (
    <div class={`shell${narrow ? ' is-narrow' : stacked ? ' is-stacked' : ''}${whole ? ' is-whole' : ''}`} onMouseDown={noScrolling}>
      <Titlebar app={app} whole={whole} />
      <div class="deck" inert={whole}>
        {narrow && side && <div class="shade" onClick={() => { app.drawer.value = false; }} />}
        {side && (
          <div class="side" style={narrow ? undefined : { width: `${stacked ? s.midWidth : s.leftWidth + s.midWidth}px` }} onKeyDown={(e) => { if (narrow && e.key === 'Escape') app.drawer.value = false; }}>
            <div class="side-left" style={narrow || stacked ? undefined : { width: `${s.leftWidth}px` }}><Notebooks app={app} /></div>
            {!narrow && !stacked && <Splitter label="Width of notebooks" value={s.leftWidth} onSet={(v) => app.set({ leftWidth: v })} />}
            <Pages app={app} />
          </div>
        )}
        {side && !narrow && <Splitter label="Width of pages" value={s.midWidth} onSet={(v) => app.set({ midWidth: v })} />}
        <main class="desk">
          {!alone && <Tabs app={app} />}
          {app.tabs.value.map((t) => <PageGuard key={t.key} app={app} tab={t}><PageView app={app} tab={t} /></PageGuard>)}
          {!app.tabs.value.length && !alone && <Empty app={app} />}
        </main>
      </div>
      {slots.overlays.map((V, i) => <V key={i} app={app} />)}
      {drag.value && <div class="drag-ghost" aria-hidden="true" style={{ left: `${drag.value.x + 12}px`, top: `${drag.value.y + 8}px` }}>{drag.value.label}</div>}
      <MenuHost />
      <PanelGuard app={app} name={panel ?? ''}>
        {panel === 'palette' && <Palette app={app} />}
        {panel === 'shortcuts' && <Shortcuts app={app} />}
        {panel === 'settings' && <SettingsPanel app={app} />}
        {Extra && <Extra app={app} />}
      </PanelGuard>
      {q && (
        <Dialog title={q.title} onClose={() => q.answer(false)} focusInside>
          {q.text.split('\n').map((t) => <p key={t}>{t}</p>)}
          <div class="dialog-buttons"><button type="button" class="quiet" autofocus={q.danger} onClick={() => q.answer(false)}>Cancel</button><button type="button" class={q.danger ? 'solid is-danger' : 'solid'} autofocus={!q.danger} onClick={() => q.answer(true)}>{q.yes}</button></div>
        </Dialog>
      )}
      <div class="toasts" role="status" aria-live="polite">
        {app.toasts.value.map((t) => (
          <div key={t.id} class={`toast${t.tone ? ' is-bad' : ''}`}>
            {t.tone && <Icon name="alert" />}<span>{t.text}</span>
            {t.action && <button type="button" onClick={() => { app.hush(t.id); t.action!.run(); }}>{t.action.label}</button>}
            <button type="button" class="tool" aria-label="Dismiss" onClick={() => app.hush(t.id)}><Icon name="close" size={12} /></button>
          </div>
        ))}
      </div>
    </div>
  );
}
