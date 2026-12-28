import { useLayoutEffect, useRef } from 'preact/hooks';

/**
 * Type a name in place: Enter or leaving keeps it, Escape puts the old one back. `byKey` says that the keyboard was used,
 * so it should go on from the row.
 */
export function NameField({ value, label, onDone }: { value: string; label: string; onDone(name: string | null, byKey: boolean): void }) {
  const el = useRef<HTMLInputElement>(null), done = useRef(false);
  const finish = (v: string | null, byKey = false) => {
    if (done.current) return;
    done.current = true;
    onDone(v, byKey);
  };
  useLayoutEffect(() => { el.current?.focus(); el.current?.select(); }, []);
  return (
    <input ref={el} class="name-field" defaultValue={value} aria-label={label} maxLength={200} spellcheck={false} autocomplete="off"
      onClick={(e) => e.stopPropagation()} onDblClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}
      onBlur={(e) => finish(e.currentTarget.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.isComposing) return;
        if (e.key === 'Enter') finish(e.currentTarget.value, true);
        if (e.key === 'Escape') finish(null, true);
      }} />
  );
}
