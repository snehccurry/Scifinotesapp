import { signal } from '@preact/signals';

/** Something the app can do. The palette, the shortcuts sheet and the keyboard all read this one list. */
export interface Command {
  /** `area.action`, for example `page.new`. */
  id: string;
  title: string;
  group: 'Pages' | 'Tabs and windows' | 'Look' | 'Writing' | 'Media' | '3D' | 'Drawing' | 'App';
  /** `Ctrl+Shift+K` style. The first is shown; the others also work. */
  keys?: string[];
  /** Left out of the palette and does nothing while this is false. */
  when?: () => boolean;
  /** Listed on the shortcuts sheet only: the editor handles these keys itself. */
  shown?: boolean;
  /** These keys only work in one place, such as the 3D studio, so they may do something else outside it. */
  scope?: string;
  /** Takes something away. The palette lists it after everything else that fits. */
  danger?: boolean;
  run(): void | Promise<void>;
}

const all = new Map<string, Command>();
export const commandCount = signal(0);

export function registerCommands(...list: Command[]): () => void {
  for (const c of list) {
    if (all.has(c.id)) throw new Error(`Two commands are called ${c.id}`);
    for (const k of c.keys ?? []) {
      const other = [...all.values()].find((o) => o.scope === c.scope && o.keys?.some((x) => normal(x) === normal(k)));
      if (other) throw new Error(`${k} already runs ${other.id}, so ${c.id} cannot use it`);
    }
    all.set(c.id, c);
  }
  commandCount.value = all.size;
  return () => {
    list.forEach((c) => all.delete(c.id));
    commandCount.value = all.size;
  };
}
export const commands = () => [...all.values()];
export const command = (id: string) => all.get(id);
export function run(id: string) {
  const c = all.get(id);
  if (c && !c.shown && (c.when?.() ?? true)) return c.run();
}
export const keysOf = (id: string) => all.get(id)?.keys?.[0] ?? '';

const normal = (k: string) => {
  const p = k.toLowerCase().split('+').map((x) => x || 'plus');
  const key = p.pop()!;
  return [...['ctrl', 'alt', 'shift'].filter((m) => p.includes(m)), key].join('+');
};

/** The key someone pressed, in the same form. Uses the physical key for =, - and . so every layout works. */
export function pressed(e: KeyboardEvent): string {
  const byCode: Record<string, string> = { Equal: '=', Minus: '-', Period: '.', Comma: ',', Slash: '/', NumpadAdd: '=', NumpadSubtract: '-', Backslash: '\\' };
  const key = byCode[e.code] ?? (e.key === ' ' ? 'space' : e.key.toLowerCase());
  return [e.ctrlKey || e.metaKey ? 'ctrl' : '', e.altKey ? 'alt' : '', e.shiftKey ? 'shift' : '', key].filter(Boolean).join('+');
}

export function handleKey(e: KeyboardEvent, only?: (c: Command) => boolean): boolean {
  if (e.isComposing || e.defaultPrevented) return false;
  const k = pressed(e);
  const c = commands().find((x) => !x.shown && (only?.(x) ?? true) && x.keys?.some((y) => normal(y) === k) && (x.when?.() ?? true));
  if (!c) return false;
  e.preventDefault();
  e.stopPropagation();
  void c.run();
  return true;
}
