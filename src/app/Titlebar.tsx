import type { App } from '../core/app';
import { command, keysOf, run } from '../core/commands';
import { Emblem, Icon, type IconName } from './Icon';
import { showMenu, type MenuItem } from './Menu';
import { OpacityMeter } from './OpacityMeter';
import { slots } from './slots';
import { width } from './viewport';

export function Tool({ id, icon, label, on, text }: { id: string; icon: IconName; label?: string; on?: boolean; text?: string }) {
  const c = command(id), name = label ?? c?.title ?? id, keys = keysOf(id);
  return (
    <button type="button" class={`tool${on ? ' is-on' : ''}`} aria-label={name} aria-pressed={on} title={keys ? `${name}  (${keys})` : name} onClick={() => run(id)}>
      <Icon name={icon} />
      {text && <span>{text}</span>}
    </button>
  );
}

const fromCommand = (id: string, icon?: IconName): MenuItem[] => {
  const c = command(id);
  return c ? [{ label: c.title, icon, keys: c.keys?.[0], off: c.when ? !c.when() : false, run: () => run(id) }] : [];
};

/** `whole`: something fills the window, so only what belongs to the window itself is here. */
export function Titlebar({ app, whole }: { app: App; whole?: boolean }) {
  const w = width.value, s = app.settings.value, page = app.host.page !== null;
  const glass = s.look === 'glass';
  const more = (e: MouseEvent) => showMenu(e.currentTarget as HTMLElement, 'More', [
    ...fromCommand('app.palette', 'search'),
    'line',
    ...fromCommand('look.bigger'), ...fromCommand('look.smaller'),
    'line',
    ...slots.appMenu.sort((a, b) => a.order - b.order).flatMap((m) => fromCommand(m.command)),
    ...fromCommand('app.settings', 'gear'), ...fromCommand('app.shortcuts', 'keys'),
  ]);
  return (
    <header class="titlebar" data-tauri-drag-region>
      {!page && !whole && <Tool id="window.sidebar" icon="sidebar" on={app.narrow.value ? app.drawer.value : s.sidebar} />}
      {(w >= 620 || page) && (
        <div class="brand" data-tauri-drag-region>
          <Emblem />
          {w >= 860 && !page && <span data-tauri-drag-region>SCI-FI NOTES</span>}
        </div>
      )}
      <div class="grow" data-tauri-drag-region />
      {whole ? null : !page && w >= 1000 ? (
        <button type="button" class="jump" onClick={() => run('app.palette')}><Icon name="search" /><span>Search</span><kbd>Ctrl+K</kbd></button>
      ) : w >= 480 && !page ? <Tool id="app.palette" icon="search" /> : null}
      <OpacityMeter app={app} bars={w >= 760 ? 24 : w >= 420 ? 12 : 8} />
      <Tool id="look.pin" icon="pin" on={s.pinned} label={s.pinned ? 'Pinned on top' : 'Pin on top'} text={w >= 1160 ? (s.pinned ? 'Pinned' : 'Pin on top') : undefined} />
      <Tool id="look.toggle" icon={glass ? 'glass' : 'dark'} label={glass ? 'Glass look. Switch to Dark' : 'Dark look. Switch to Glass'} text={w >= 1160 ? (glass ? 'Glass' : 'Dark') : undefined} />
      {!whole && <button type="button" class="tool" aria-label="More" aria-haspopup="menu" title="More" onClick={more}><Icon name="more" /></button>}
      <div class="window-buttons">
        <button type="button" aria-label="Minimize" onClick={() => app.host.minimize()}><Icon name="minimize" /></button>
        {w >= 440 && <button type="button" aria-label="Maximize" onClick={() => app.host.toggleMaximize()}><Icon name="maximize" /></button>}
        <button type="button" class="is-close" aria-label="Close" onClick={() => app.host.close()}><Icon name="close" /></button>
      </div>
    </header>
  );
}
