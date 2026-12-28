// The line at the top of a studio: back to the page, the name of the drawing, whether it is saved, and its tools.
import type { ComponentChildren } from 'preact';
import type { Signal } from '@preact/signals';
import { Icon, type IconName } from '../../app/Icon';

interface Open { name: Signal<string>; why: Signal<string>; state: Signal<'saved' | 'saving' | 'failed' | 'new'>; readOnly: boolean; rename(n: string): void }

export function StudioTop({ d, closing, tiny, fixed, done, back, children }: { d: Open; closing: boolean; tiny: boolean; /** Its name is not for changing, like ink over a picture. */ fixed?: string; done(): void; /** Leave the name field. */ back(): void; children: ComponentChildren }) {
  const saving = d.readOnly ? 'Only to look at' : closing ? 'Saving' : { new: '', saved: 'Saved', saving: 'Saving', failed: 'Not saved' }[d.state.value];
  return (
    <header class="studio-top">
      <button type="button" class="studio-done" disabled={closing} title="Save and go back to the page  (Ctrl+Enter)" onClick={done}><Icon name="back" />Done</button>
      {fixed ? <span class="studio-title">{fixed}</span>
        : <input class="studio-name" type="text" aria-label="Name of the drawing" maxLength={120} value={d.name.value} readOnly={d.readOnly} onBlur={(e) => { d.rename(e.currentTarget.value); e.currentTarget.value = d.name.value; }} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') { if (e.key === 'Escape') e.currentTarget.value = d.name.value; e.preventDefault(); e.stopPropagation(); back(); } }} />}
      {!tiny && <span class={`studio-state${d.state.value === 'failed' ? ' is-bad' : ''}`} role="status" title={d.why.value}>{saving}</span>}
      <div class="grow" />
      {children}
    </header>
  );
}
export const Do = ({ icon, label, off, on, menu, run }: { icon: IconName; label: string; off?: boolean; on?: boolean; menu?: boolean; run(e: MouseEvent): void }) => <button type="button" class={`tool${on ? ' is-on' : ''}`} disabled={off} aria-pressed={on} aria-haspopup={menu ? 'menu' : undefined} aria-label={label} title={label} onClick={run}><Icon name={icon} /></button>;
/** Undo and redo say what they take back. */
export const Steps_ = ({ steps, undo, redo }: { steps: { back: string | null; forward: string | null }; undo(): void; redo(): void }) => <><Do icon="undo" label={steps.back ? `Undo: ${steps.back}  (Ctrl+Z)` : 'Undo  (Ctrl+Z)'} off={!steps.back} run={undo} /><Do icon="redo" label={steps.forward ? `Redo: ${steps.forward}  (Ctrl+Y)` : 'Redo  (Ctrl+Y)'} off={!steps.forward} run={redo} /><i class="bar-line" /></>;
/** A list of keys and what they do, for the help of a studio. */
export const Rows = ({ title, rows }: { title: string; rows: { name: string; what?: string; keys?: string[] }[] }) => <section><h3>{title}</h3><dl>{rows.map((r) => <div key={r.name}><dt>{r.name}</dt><dd>{r.what}{r.keys?.map((x) => <kbd key={x}>{x}</kbd>)}</dd></div>)}</dl></section>;
