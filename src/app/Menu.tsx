import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { giveBack } from './Dialog';
import { Icon, type IconName } from './Icon';

export type MenuItem = { label: string; icon?: IconName; keys?: string; danger?: boolean; checked?: boolean; off?: boolean; deep?: number; run(): void } | 'line' | { colors: string[]; now: string | null; pick(c: string | null): void };
interface Open { x: number; y: number; items: MenuItem[]; label: string; back: HTMLElement | null }

const open = signal<Open | null>(null);

/** Show a menu at the pointer, or under the control that has the focus when it was opened from the keyboard. */
export function showMenu(e: MouseEvent | HTMLElement, label: string, items: MenuItem[]) {
  let x: number, y: number;
  const el = e instanceof HTMLElement ? e : null;
  if (e instanceof MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
  }
  if (e instanceof MouseEvent && (e.clientX || e.clientY)) ({ clientX: x, clientY: y } = e);
  else {
    const r = (el ?? (document.activeElement as HTMLElement)).getBoundingClientRect();
    [x, y] = [r.left, r.bottom + 4];
  }
  open.value = { x, y, items: tidy(items), label, back: document.activeElement as HTMLElement };
}
export const closeMenu = () => { open.value = null; };

/** No lines at the ends or side by side, whatever was left out between them. */
const tidy = (items: MenuItem[]) => items.filter((it, i) => it !== 'line' || (i > 0 && i < items.length - 1 && items[i + 1] !== 'line'));

export function MenuHost() {
  const m = open.value, box = useRef<HTMLDivElement>(null);
  const shut = (focus = true) => {
    if (focus) giveBack(m?.back);
    open.value = null;
  };
  useLayoutEffect(() => {
    const b = box.current;
    if (!m || !b) return;
    const r = b.getBoundingClientRect();
    b.style.left = `${Math.max(6, Math.min(m.x, innerWidth - r.width - 6))}px`;
    b.style.top = `${Math.max(6, Math.min(m.y, innerHeight - r.height - 6))}px`;
    b.querySelector<HTMLElement>('[role^=menuitem]:not(:disabled)')?.focus();
  }, [m]);
  useEffect(() => {
    if (!m) return;
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) shut(false); };
    const gone = () => shut(false);
    addEventListener('pointerdown', away, true);
    addEventListener('blur', gone);
    addEventListener('resize', gone);
    return () => {
      removeEventListener('pointerdown', away, true);
      removeEventListener('blur', gone);
      removeEventListener('resize', gone);
    };
  }, [m]);
  if (!m) return null;
  const go = (by: number | string) => {
    const all = [...box.current!.querySelectorAll<HTMLElement>('[role^=menuitem]:not(:disabled)')];
    const i = all.indexOf(document.activeElement as HTMLElement);
    if (typeof by === 'string' && by.length === 1) { // the first letter goes to the next one that starts with it
      const from = [...all.slice(i + 1), ...all.slice(0, i + 1)];
      return from.find((x) => x.textContent!.trim().toLowerCase().startsWith(by))?.focus();
    }
    all[by === 'first' ? 0 : by === 'last' ? all.length - 1 : (i + Number(by) + all.length) % all.length]?.focus();
  };
  return (
    <div class="menu" ref={box} role="menu" aria-label={m.label} onContextMenu={(e) => e.preventDefault()} onKeyDown={(e) => {
      const act = { ArrowDown: () => go(1), ArrowUp: () => go(-1), ArrowRight: () => go(1), ArrowLeft: () => go(-1), Home: () => go('first'), End: () => go('last'), Escape: () => shut(), Tab: () => shut() }[e.key];
      e.stopPropagation();
      if (act) { e.preventDefault(); act(); } else if (/^[\p{L}\p{N}]$/u.test(e.key) && !e.ctrlKey && !e.altKey) go(e.key.toLowerCase());
    }}>
      {m.items.map((it, i) => {
        if (it === 'line') return <div key={i} class="menu-line" role="separator" />;
        if ('colors' in it) {
          return (
            <div key={i} class="menu-colors" role="group" aria-label="Colour">
              {[null, ...it.colors].map((c) => (
                <button key={c ?? 'none'} type="button" role="menuitemradio" aria-checked={it.now === c} aria-label={c ?? 'No colour'} title={c ?? 'No colour'} class="swatch" data-color={c ?? undefined} onClick={() => { shut(); it.pick(c); }} />
              ))}
            </div>
          );
        }
        return (
          <button key={i} type="button" class={it.danger ? 'danger' : ''} role={it.checked === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={it.checked} disabled={it.off} onClick={() => { shut(); it.run(); }}>
            {it.checked ? <Icon name="check" /> : it.icon ? <Icon name={it.icon} /> : <span class="icon" />}
            <span style={it.deep ? { paddingLeft: `${it.deep * 12}px` } : undefined}>{it.label}</span>
            {it.keys && <kbd>{it.keys}</kbd>}
          </button>
        );
      })}
    </div>
  );
}
