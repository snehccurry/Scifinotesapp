import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Dialog } from './Dialog';
import { Keys } from './Keys';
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

/** `run` hears whether Ctrl was held: a page then opens in a new tab. */
export interface Hit { key: string; icon: IconName; title: string; side?: string; keys?: string; run(ctrl: boolean): void }

/** The pieces of a text, and whether each is what was typed. */
export function lit(text: string, typed: string): [string, boolean][] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean), low = text.toLowerCase(), on = new Array<boolean>(text.length).fill(false);
  if (low.length !== text.length) return [[text, false]]; // a letter that changes its length: leave it alone
  for (const w of words) for (let i = low.indexOf(w); i >= 0; i = low.indexOf(w, i + w.length)) on.fill(true, i, i + w.length);
  const out: [string, boolean][] = [];
  for (let i = 0; i < text.length; i++) if (out.length && out.at(-1)![1] === on[i]) out.at(-1)![0] += text[i]; else out.push([text[i], on[i]]);
  return out;
}
export const Lit = ({ text, typed }: { text: string; typed: string }) => <>{typed.trim() ? lit(text, typed).map(([t, on], i) => (on ? <mark key={i}>{t}</mark> : t)) : text}</>;
export interface HitGroup { name: string; hits: Hit[] }

/** Type a few letters and pick one: pages, actions, places. Everything works from the keyboard. */
export function Picker({ title, placeholder, icon = 'search', groups, onClose, start = '', again, foot }: {
  title: string;
  placeholder: string;
  icon?: IconName;
  groups(typed: string): HitGroup[];
  onClose(): void;
  start?: string;
  /** Look again when this changes. */
  again?: unknown;
  /** One quiet line about the keys. */
  foot?: ComponentChildren;
}) {
  const [typed, setTyped] = useState(start), [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null), field = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => field.current?.select(), []);
  const found = useMemo(() => groups(typed).filter((g) => g.hits.length), [typed, again]);
  const flat = found.flatMap((g) => g.hits);
  const go = (h: Hit | undefined, ctrl: boolean) => { if (h) { onClose(); h.run(ctrl); } };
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
              else if (e.key === 'Enter') go(flat[at], e.ctrlKey);
              else if (e.key === 'PageDown') step(Math.min(8, flat.length - 1 - at));
              else if (e.key === 'PageUp') step(-Math.min(8, at));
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
                  <div key={h.key} id={`hit-${i}`} class="hit" role="option" aria-selected={i === at} onPointerMove={() => i !== at && setAt(i)} onClick={(e) => go(h, e.ctrlKey)}>
                    <Icon name={h.icon} /><span><Lit text={h.title} typed={typed} /></span><small>{h.side}</small>{h.keys && <Keys of={h.keys} />}
                  </div>
                );
              })}
            </div>
          ))}
          {!flat.length && <p class="hint">Nothing matches “{typed}”.</p>}
        </div>
        {foot && <p class="palette-foot">{foot}</p>}
      </div>
    </Dialog>
  );
}
