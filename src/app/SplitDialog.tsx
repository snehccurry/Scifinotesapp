import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { Dialog } from './Dialog';

export interface SplitItem { key: string; title: string; side?: string; /** A line of its own below the title. */ about?: string; group?: string }

/** A list on the left and what is picked on the right: page history, templates. */
export function SplitDialog({ title, top, items, now, onPick, onEnter, onClose, empty, foot, children }: {
  title: string;
  /** Above the list: what the list is of. */
  top?: ComponentChildren;
  items: SplitItem[];
  now: string | null;
  onPick(key: string): void;
  onEnter(): void;
  onClose(): void;
  empty: ComponentChildren;
  foot: ComponentChildren;
  children: ComponentChildren;
}) {
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { list.current?.querySelector<HTMLElement>('[aria-selected=true]')?.focus(); }, [items.length > 0]);
  const keys = (e: KeyboardEvent) => {
    const by = { ArrowDown: 1, ArrowUp: -1, Home: -1e6, End: 1e6 }[e.key], i = items.findIndex((x) => x.key === now);
    if (e.key === 'Enter') { e.preventDefault(); return onEnter(); }
    if (!by) return;
    e.preventDefault();
    const to = items[Math.max(0, Math.min(items.length - 1, i + by))];
    onPick(to.key);
    requestAnimationFrame(() => list.current?.querySelector<HTMLElement>('[aria-selected=true]')?.focus());
  };
  return (
    <Dialog title={title} onClose={onClose} class={items.length ? 'is-split' : ''} focusInside={items.length > 0}>
      {top}
      {!items.length ? typeof empty === 'string' ? <p>{empty}</p> : empty : (
        <div class="split">
          <div class="split-list" ref={list} role="listbox" aria-label={title} onKeyDown={keys}>
            {items.map((x, i) => (
              <>
                {x.group && x.group !== items[i - 1]?.group && <h3 key={`g${x.group}`}>{x.group}</h3>}
                <div key={x.key} class="hit" role="option" tabIndex={x.key === now ? 0 : -1} aria-selected={x.key === now} onClick={() => onPick(x.key)} onDblClick={onEnter}><span>{x.title}</span>{x.side && <small>{x.side}</small>}{x.about && <p>{x.about}</p>}</div>
              </>
            ))}
          </div>
          <div class="split-view">{children}</div>
          <footer>{foot}</footer>
        </div>
      )}
    </Dialog>
  );
}
