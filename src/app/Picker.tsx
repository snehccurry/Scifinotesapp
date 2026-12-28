import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Dialog } from './Dialog';
import { Icon, type IconName } from './Icon';

/** How well `text` answers what was typed: every word must be there; starts of words count for more. */
export function score(text: string, typed: string): number {
  const t = text.toLowerCase();
  let total = 1;
  for (const w of typed.toLowerCase().split(/\s+/).filter(Boolean)) {
    const i = t.indexOf(w);
    if (i < 0) return 0;
    total += i === 0 ? 4 : /[\s/\-(]/.test(t[i - 1]) ? 2 : 1;
  }
  return total / Math.sqrt(t.length + 8);
}
export const best = <T,>(list: T[], typed: string, text: (x: T) => string, most: number, plus: (x: T) => number = () => 0): T[] =>
  list.map((x, i) => ({ x, i, v: score(text(x), typed) })).filter((s) => s.v).map((s) => ({ ...s, v: s.v + plus(s.x) })).sort((a, b) => b.v - a.v || a.i - b.i).slice(0, most).map((s) => s.x);

export interface Hit { key: string; icon: IconName; title: string; side?: string; keys?: string; run(): void }
export interface HitGroup { name: string; hits: Hit[] }

/** Type a few letters and pick one: pages, actions, places. Everything works from the keyboard. */
export function Picker({ title, placeholder, icon = 'search', groups, onClose, start = '', again }: {
  title: string;
  placeholder: string;
  icon?: IconName;
  groups(typed: string): HitGroup[];
  onClose(): void;
  start?: string;
  /** Look again when this changes. */
  again?: unknown;
}) {
  const [typed, setTyped] = useState(start), [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null), field = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => field.current?.select(), []);
  const found = useMemo(() => groups(typed).filter((g) => g.hits.length), [typed, again]);
  const flat = found.flatMap((g) => g.hits);
  const go = (h: Hit | undefined) => { if (h) { onClose(); h.run(); } };
  const step = (by: number) => {
    setAt((at + by + flat.length) % flat.length);
    requestAnimationFrame(() => list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }));
  };
  return (
    <Dialog title={title} onClose={onClose} bare>
      <div class="palette">
        <label class="palette-field"><Icon name={icon} />
          <input ref={field} autofocus type="text" role="combobox" aria-expanded="true" aria-controls="palette-list" aria-activedescendant={flat[at] ? `hit-${at}` : undefined} aria-label={title} placeholder={placeholder} autocomplete="off" spellcheck={false} value={typed}
            onInput={(e) => { setTyped(e.currentTarget.value); setAt(0); }}
            onKeyDown={(e) => {
              if (e.isComposing || !flat.length) return;
              if (e.key === 'ArrowDown') step(1);
              else if (e.key === 'ArrowUp') step(-1);
              else if (e.key === 'Enter') go(flat[at]);
              else return;
              e.preventDefault();
            }} />
        </label>
        <div class="palette-list" id="palette-list" role="listbox" aria-label="Results" ref={list}>
          {found.map((g) => (
            <div key={g.name} role="group" aria-label={g.name}>
              <h3>{g.name}</h3>
              {g.hits.map((h) => {
                const i = flat.indexOf(h);
                return (
                  <div key={h.key} id={`hit-${i}`} class="hit" role="option" aria-selected={i === at} onPointerMove={() => i !== at && setAt(i)} onClick={() => go(h)}>
                    <Icon name={h.icon} /><span>{h.title}</span><small>{h.side}</small>{h.keys && <kbd>{h.keys}</kbd>}
                  </div>
                );
              })}
            </div>
          ))}
          {!flat.length && <p class="hint">Nothing matches “{typed}”.</p>}
        </div>
      </div>
    </Dialog>
  );
}
