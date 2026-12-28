// A place that cannot show what it should. Says what happened, that nothing was lost, and one way on.
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { Icon } from './Icon';

export function Sorry({ label, title, children, back = 'Back to the page', onBack }: { label: string; title: string; children: ComponentChildren; back?: string; onBack(): void }) {
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    button.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) { e.preventDefault(); onBack(); } };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
  return (
    <section class="studio" aria-label={label}>
      <div class="sorry"><Icon name="alert" size={28} /><h2>{title}</h2><p>{children}</p><button ref={button} type="button" class="solid" onClick={onBack}>{back}</button></div>
    </section>
  );
}
