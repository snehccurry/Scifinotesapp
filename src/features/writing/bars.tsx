// The bar over selected words, and the one over a table.
import { signal } from '@preact/signals';
import { TextSelection } from '@tiptap/pm/state';
import { Float } from '../../app/Float';
import { Icon, type IconName } from '../../app/Icon';
import { showMenu, type MenuItem } from '../../app/Menu';
import { front } from '../../app/PageView';
import type { App } from '../../core/app';
import type { EditorHooks } from '../../editor/hooks';
import { isRich, type RichEditor } from '../../editor/rich/rich';
import { columnSide, inTable, tableDo, type TableAction } from '../../editor/rich/table';
import { BLOCKS, WORDS } from './styles';

/** `seen` goes up so the bars are drawn again when only the cursor or a style changed. A bar belongs to the page in front:
 * a page that is closed or deleted takes its bar with it, though its editor has no time to say that it was left. */
const words = signal<{ ed: RichEditor; seen: number } | null>(null), table = signal<{ ed: RichEditor; seen: number } | null>(null);
let pressed = false, last: RichEditor | null = null, seen = 0;

function look(ed: RichEditor) {
  const { selection } = ed.editor.state, on = ed.editor.view.hasFocus() && ed.editor.isEditable;
  const some = selection instanceof TextSelection && !selection.empty && /\S/.test(ed.selection()) && !ed.editor.isActive('codeBlock');
  words.value = on && some && !pressed ? { ed, seen: ++seen } : null;
  table.value = on && !words.value && inTable(ed.editor) ? { ed, seen: ++seen } : null;
}
export function barHooks(): EditorHooks {
  // While words are being selected with the mouse, nothing gets in the way.
  addEventListener('pointerdown', (e) => { if ((e.target as Element).closest?.('.ProseMirror')) { pressed = true; words.value = null; } }, true);
  for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => { pressed = false; setTimeout(() => last && !last.editor.isDestroyed && look(last), 0); }, true);
  return {
    change(ed, why) {
      if (!isRich(ed)) return;
      last = ed;
      if (why === 'left') words.value = table.value = null;
      else look(ed);
    },
  };
}

/** Buttons that leave the cursor where it is. */
function Do({ icon, label, keys, on, menu, run }: { icon: IconName; label: string; keys?: string; on?: boolean; menu?: boolean; run(e: MouseEvent): void }) {
  return (
    <button type="button" class={`tool${on ? ' is-on' : ''}`} tabIndex={-1} aria-pressed={on} aria-haspopup={menu ? 'menu' : undefined} aria-label={label} title={keys ? `${label}  (${keys})` : label} onMouseDown={(e) => e.preventDefault()} onClick={run}>
      <Icon name={icon} />{menu && <Icon name="chevron" size={10} />}
    </button>
  );
}

export function WordBar({ app }: { app: App }) {
  const b = words.value;
  if (!b || b.ed !== front(app)) return null;
  const { ed } = b, { view, state } = ed.editor;
  const at = () => {
    const a = view.coordsAtPos(state.selection.from), z = view.coordsAtPos(state.selection.to, -1);
    return a.top === z.top ? new DOMRect(a.left, a.top, z.right - a.left, a.bottom - a.top) : new DOMRect(Math.min(a.left, z.left), a.top, 0, z.bottom - a.top);
  };
  // A cell of a table holds one run of words: it cannot become a heading, a list, a quote or code.
  const { $from, to } = state.selection, cell = Array.from({ length: $from.sharedDepth(to) }, (_, d) => $from.node(d + 1)).some((n) => n.type.name === 'table');
  const now = BLOCKS.find((s) => s.id !== 'text' && s.on(ed)) ?? BLOCKS[0];
  const styles = (e: MouseEvent) => showMenu(e.currentTarget as HTMLElement, 'Style', BLOCKS.map((s): MenuItem => ({ label: s.title, icon: s.icon, keys: s.keys, checked: s === now, run: () => { s.run(ed); ed.focus(); } })));
  return (
    <Float at={at} class="bar" role="toolbar" label="Style of the selected words">
      {WORDS.map((s) => <Do key={s.id} icon={s.icon} label={s.title} keys={s.keys} on={s.on(ed)} run={() => s.run(ed)} />)}
      <Do icon="link" label="Link" keys="Ctrl+L" on={ed.editor.isActive('link')} run={() => { app.panel.value = 'link'; }} />
      {!cell && <i class="bar-line" />}
      {!cell && <button type="button" class="tool" tabIndex={-1} aria-haspopup="menu" title="Style of the line" onMouseDown={(e) => e.preventDefault()} onClick={styles}><Icon name={now.icon} /><span>{now.title}</span></button>}
    </Float>
  );
}

export function TableBar({ app }: { app: App }) {
  const b = table.value;
  if (!b || b.ed !== front(app) || !inTable(b.ed.editor)) return null;
  const { ed } = b, { view, state } = ed.editor;
  const at = () => {
    const n = view.domAtPos(state.selection.from).node;
    return (n instanceof Element ? n : n.parentElement)?.closest('.table-wrap')?.getBoundingClientRect() ?? null;
  };
  const go = (what: TableAction) => () => { tableDo(ed.editor, what); ed.focus(); };
  const side = columnSide(ed.editor);
  const more = (e: MouseEvent) => showMenu(e.currentTarget as HTMLElement, 'Table', [
    { label: 'Row above', icon: 'up', run: go('rowAbove') },
    { label: 'Row below', icon: 'down', keys: 'Enter in the last row', run: go('rowBelow') },
    { label: 'Column on the left', icon: 'back', run: go('columnLeft') },
    { label: 'Column on the right', icon: 'chevron', run: go('columnRight') },
    'line',
    { label: 'Delete row', run: go('deleteRow') },
    { label: 'Delete column', run: go('deleteColumn') },
    { label: 'Delete table', icon: 'trash', danger: true, run: go('deleteTable') },
  ]);
  return (
    <Float at={at} end class="bar" role="toolbar" label="Table">
      {(['left', 'center', 'right'] as const).map((s) => <Do key={s} icon={s} label={{ left: 'Column to the left side', center: 'Column in the middle', right: 'Column to the right side' }[s]} on={side === s} run={go(s)} />)}
      <i class="bar-line" />
      <button type="button" class="tool" tabIndex={-1} title="Add a row below" onMouseDown={(e) => e.preventDefault()} onClick={go('rowBelow')}><Icon name="plus" size={12} /><span>Row</span></button>
      <button type="button" class="tool" tabIndex={-1} title="Add a column on the right" onMouseDown={(e) => e.preventDefault()} onClick={go('columnRight')}><Icon name="plus" size={12} /><span>Column</span></button>
      <Do icon="more" label="More for this table" run={more} />
    </Float>
  );
}
