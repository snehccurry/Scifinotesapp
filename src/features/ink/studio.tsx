// The ink studio: the window under the title bar while an ink drawing is open. Loaded when somebody opens one.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { effect, useSignal } from '@preact/signals';
import { Hues, Pick } from '../../app/Choose';
import { Dialog } from '../../app/Dialog';
import { Icon, type IconName } from '../../app/Icon';
import { Sorry } from '../../app/Sorry';
import { showMenu, type MenuItem } from '../../app/Menu';
import { width } from '../../app/viewport';
import type { App } from '../../core/app';
import { COLORS, ON_WHITE } from '../../core/colors';
import { openHistory } from '../history';
import { Do, Rows, Steps_, StudioTop } from '../media/studio-top';
import { Board } from './board';
import { pngOf, svgOf } from './draw';
import { InkFile, type Source } from './drawing';
import { Hands } from './hands';
import { KEYS } from './keys';
import { boxOfAll, CELL, contents, EMPTY, SHAPES, type Lines, type Paper, type ShapeKind } from './model';
import { studio } from './open';
import { HABITS, InkStudio, sheetFor, SIZES, type Habits, type ToolId } from './state';

const SHAPE_NAMES: Record<ShapeKind, [string, IconName]> = { line: ['Line', 'stroke'], arrow: ['Arrow', 'pointer'], box: ['Rectangle', 'maximize'], oval: ['Circle', 'oval'] };
const TOOLS: { id: ToolId; name: string; icon: IconName; keys: string; tip: string }[] = [
  { id: 'pen', name: 'Pen', icon: 'pen', keys: 'P', tip: 'Write and draw' },
  { id: 'marker', name: 'Highlight', icon: 'marker', keys: 'H', tip: 'Mark words and lines with see-through colour' },
  { id: 'erase', name: 'Erase', icon: 'eraser', keys: 'E', tip: 'Rub out' },
  { id: 'shape', name: 'Shape', icon: 'shapes', keys: 'S', tip: 'Draw a straight line, an arrow, a rectangle or a circle' },
  { id: 'select', name: 'Select', icon: 'lasso', keys: 'V', tip: 'Draw a loop round ink to move it or change it' },
];
const PAPERS: [Paper, string][] = [['clear', 'See-through'], ['dark', 'Dark'], ['white', 'White']], RULES: [Lines, string][] = [['plain', 'Plain'], ['lines', 'Lines'], ['squares', 'Squares'], ['dots', 'Dots']];
/** The names of the colours stay, their tones are the ones for white paper. */
const TONES = Object.fromEntries(COLORS.map((c) => [`--c-${c}`, ON_WHITE[c]]));

export function InkView({ app, source, onClose }: { app: App; source: Source; onClose(src?: string | null): void }) {
  const [at, setAt] = useState<{ d: InkFile; s: InkStudio } | null>(null), [bad, setBad] = useState('');
  useEffect(() => {
    let gone = false;
    const kept = (app.settings.value.more.ink ?? {}) as Partial<Habits>, o = source.over, d = new InkFile(app, { ...source, start: o ? { ...EMPTY, w: o.w, h: o.h, paper: 'none' } : sheetFor(innerWidth - (width.value < 760 ? 0 : 66), innerHeight - 170, kept.paper ?? HABITS.paper, kept.lines ?? HABITS.lines) });
    d.open().then((ink) => { if (!gone) setAt({ d, s: new InkStudio(app, ink, { readOnly: d.readOnly, onChange: (x) => d.change(x) }) }); }, (e) => { if (!gone) setBad(app.words(e)); });
    return () => { gone = true; d.letGo(); };
  }, []);
  if (bad) return <Sorry label="Ink drawing" title="This drawing can’t be opened" onBack={() => onClose()}>{bad} Its file is still with the page, and nothing was changed.</Sorry>;
  return at ? <Room app={app} d={at.d} s={at.s} source={source} onClose={onClose} /> : <section class="studio" aria-busy="true" aria-label="Ink drawing" />;
}

function Room({ app, d, s, source, onClose }: { app: App; d: InkFile; s: InkStudio; source: Source; onClose(src?: string | null): void }) {
  const host = useRef<HTMLDivElement>(null), [hands, setHands] = useState<Hands | null>(null), help = useSignal(false), closing = useSignal(false), right = useRef<{ x: number; y: number } | null>(null);
  const w = width.value, narrow = w < 760, tiny = w < 520, over = source.over;

  useLayoutEffect(() => {
    const el = host.current!, b = new Board(el, (bw, bh) => { const first = s.screen.peek().w === 1; s.screen.value = { w: bw, h: bh }; if (first) s.fit(); }), h = new Hands(s, el, b);
    s.screen.value = { w: b.w, h: b.h };
    s.fit();
    const wheel = (e: WheelEvent) => h.wheel(e), stop = effect(() => b.show({ ink: s.ink.value, view: s.view.value, picked: s.picked.value, shift: s.shift.value }));
    el.addEventListener('wheel', wheel, { passive: false });
    setHands(h);
    el.focus({ preventScroll: true });
    return () => { stop(); el.removeEventListener('wheel', wheel); h.stop(); b.close(); };
  }, []);

  const leave = async (ask: boolean): Promise<boolean> => {
    if (closing.value) return false;
    (document.activeElement as HTMLElement | null)?.blur?.(); // a name that is still being typed
    hands?.stop();
    closing.value = true;
    let ok = await d.close(s.now);
    if (!ok && (app.quitting || (ask && (await app.ask({ title: `Close “${d.name.value}” without saving?`, text: `${d.why.value} What you drew since it was last saved is lost when you close.`, yes: 'Close without saving', danger: true }))))) { d.end(); ok = true; }
    closing.value = false;
    if (ok) onClose(over ? over.src : d.src);
    return ok;
  };
  useEffect(() => { studio.leave = leave; return () => { studio.leave = null; }; });
  // Ink that was wiped off a picture is gone from it, so there is nothing to go back to when it closes.
  const now_ = d.state.value !== 'new' && !(over && !s.ink.value.strokes.length), earlier = async () => { if ((await leave(true)) && d.saved) openHistory(app, d.page, d.saved); };

  const send = async (what: 'png' | 'svg' | 'copy') => {
    try {
      if (!s.now.strokes.length) return app.tell('There is nothing in this drawing yet.', { tone: 'bad' });
      const svg = svgOf(s.now, d.name.value);
      if (what === 'copy') { await navigator.clipboard.write([new ClipboardItem({ 'image/png': await pngOf(svg) })]); return app.tell('Copied. Paste it in any app.'); }
      const bytes = what === 'svg' ? new TextEncoder().encode(svg) : new Uint8Array(await (await pngOf(svg)).arrayBuffer()), to = await app.host.pickExport(what, d.name.value);
      if (!to) return;
      await to.bytes(bytes);
      app.tell(`Saved to ${to.place}`, { action: { label: 'Show', run: () => void to.reveal() } });
    } catch (e) { app.tell(e instanceof Error && e.message ? app.words(e) : 'This could not be saved.', { tone: 'bad' }); }
  };
  const paper = (): MenuItem[] => [
    ...PAPERS.map(([p, label]): MenuItem => ({ label, checked: s.now.paper === p, run: () => s.sheet({ paper: p }) })), 'line',
    ...RULES.map(([l, label]): MenuItem => ({ label, checked: s.now.lines === l, run: () => s.sheet({ lines: l }) })),
  ];
  const exports_: MenuItem[] = [{ label: 'Picture (.png)', icon: 'picture', run: () => void send('png') }, { label: 'Lines for other apps (.svg)', icon: 'pen', run: () => void send('svg') }, 'line', { label: 'Copy picture', icon: 'copy', run: () => void send('copy') }];
  const wipe: MenuItem = { label: over ? 'Take all ink off the picture' : 'Wipe the sheet', icon: 'eraser', danger: true, off: !s.ink.value.strokes.length, run: () => s.clear() };

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement, ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      if (e.defaultPrevented || e.isComposing || document.querySelector('dialog[open]') || t.closest?.('.menu, .titlebar')) return;
      if (t.closest?.('input:not([type=range], [type=color])') && !(ctrl && ['z', 'y'].includes(k))) return;
      const does = (f: () => void) => { e.preventDefault(); e.stopPropagation(); f(); };
      if (closing.value) return e.preventDefault();
      const picked = s.picked.value.length > 0;
      if (ctrl) {
        const c: Record<string, () => void> = { z: () => (e.shiftKey ? s.redo() : s.undo()), y: () => s.redo(), s: () => void d.save(true), d: () => s.duplicate(), a: () => s.all(), c: () => s.copy(), x: () => s.copy(true), v: () => s.paste(), enter: () => void leave(true), arrowup: () => s.resize(1.1), arrowdown: () => s.resize(1 / 1.1) };
        if (c[k]) does(() => { if (!s.busy.value) c[k](); });
        return;
      }
      if (e.altKey) return;
      if (k === 'escape') return does(() => { if (hands?.stop()) return; if (picked) s.pick([]); else if (s.tool.value !== 'pen') s.use('pen'); });
      if (s.busy.value) return;
      const onButton = !!t.closest?.('button, input, [role=slider]');
      if (k === ' ' && !onButton) return does(() => { if (hands) hands.space = true; host.current!.style.cursor = 'grab'; });
      if (k === 'enter' && !onButton) return does(() => { if (s.tool.value === 'shape') s.place(s.habits.value.shape.kind); });
      if (k === 'tab' || (onButton && [' ', 'enter'].includes(k))) return;
      const arrow = ({ arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] } as const)[k];
      if (arrow) {
        if (onButton && t.closest('input, [role=radiogroup]')) return;
        const by = e.shiftKey ? 1 : 10, v = s.view.value;
        return does(() => (picked ? s.moveBy(arrow[0] * by, arrow[1] * by, 'nudge') : s.setView({ ...v, x: v.x - arrow[0] * 60, y: v.y - arrow[1] * 60 })));
      }
      const act: Record<string, () => void> = {
        p: () => s.use('pen'), h: () => s.use('marker'), e: () => (s.tool.value === 'erase' ? s.set('erase', { whole: !s.habits.value.erase.whole }) : s.use('erase')), v: () => s.use('select'), l: () => s.use('select'),
        s: () => s.use('shape', s.tool.value === 'shape' ? SHAPES[(SHAPES.indexOf(s.habits.value.shape.kind) + 1) % SHAPES.length] : undefined), n: () => s.next(e.shiftKey ? -1 : 1), delete: () => s.delete(), backspace: () => s.delete(),
        '[': () => thick(-1), ']': () => thick(1), '=': () => s.zoomAt(1.25), '+': () => s.zoomAt(1.25), '-': () => s.zoomAt(0.8), 0: () => s.fit(false), f: () => s.fit(true), '?': () => { help.value = true; }, f1: () => { help.value = true; },
      };
      if (/^[1-9]$/.test(k)) return does(() => colour(COLORS[Number(k) - 1]));
      if (act[k]) does(act[k]);
    };
    const up = (e: KeyboardEvent) => { if (e.key === ' ' && hands?.space) { hands.space = false; host.current!.style.cursor = hands.cursor(); } };
    // On the document, so it comes before the window's own rule against browser keys.
    document.addEventListener('keydown', down);
    document.addEventListener('keyup', up);
    return () => { document.removeEventListener('keydown', down); document.removeEventListener('keyup', up); };
  });
  const thick = (by: 1 | -1) => {
    const t = s.tool.value;
    if (s.picked.value.length) return s.thicker(by);
    if (t === 'select') return;
    const [min, max] = SIZES[t], now = s.habits.value[t].size;
    s.set(t, { size: Math.round(Math.max(min, Math.min(max, by > 0 ? Math.max(now + 0.5, now * 1.2) : Math.min(now - 0.5, now / 1.2))) * 2) / 2 });
  };
  const colour = (c: string) => { const t = s.tool.value; if (s.picked.value.length) s.paint(c); else if (t !== 'select' && t !== 'erase') s.set(t, { color: c }); };

  const tool = s.tool.value, d_ = s.ink.value, v = s.view.value, empty = !d_.strokes.length, white = d_.paper === 'white';
  const open = (e: MouseEvent, label: string, items: MenuItem[]) => showMenu(e.currentTarget as HTMLElement, label, items);
  const say = s.o.readOnly ? 'This drawing can’t be changed here.' : s.said.value || (tool === 'select' ? (empty || s.picked.value.length ? '' : 'Draw a loop round ink, or click a line.') : empty ? (over ? 'Draw on the picture. The picture itself is not changed.' : tiny ? 'Draw here.' : 'Draw with the mouse, a finger or a pen. The wheel scrolls, Ctrl and the wheel come nearer.') : '');
  const sheet = { left: `${v.x}px`, top: `${v.y}px`, width: `${d_.w * v.zoom}px`, height: `${d_.h * v.zoom}px`, '--cell': `${CELL * v.zoom}px` };
  return (
    <section class={`studio is-ink${narrow ? ' is-narrow' : ''}${s.busy.value ? ' is-busy' : ''}`} aria-label={over ? `Ink on ${over.src}` : `Ink drawing ${d.name.value}`} aria-busy={closing.value}>
      <StudioTop d={d} closing={closing.value} tiny={tiny} fixed={over ? (tiny ? 'On the picture' : 'Drawing on the picture') : undefined} done={() => void leave(true)} back={() => host.current?.focus()}>
        {!s.o.readOnly && <Steps_ steps={s.steps} undo={() => s.undo()} redo={() => s.redo()} />}
        {!s.o.readOnly && !over && <Do icon="page" label="Paper" menu run={(e) => open(e, 'Paper', paper())} />}
        {!tiny && !over && <Do icon="export" label="Save as another file" menu run={(e) => open(e, 'Save as another file', exports_)} />}
        {!tiny && !s.o.readOnly && <Do icon="history" label="Earlier versions" off={!now_} run={() => void earlier()} />}
        {!tiny && <Do icon="help" label="How it works  (?)" run={() => { help.value = true; }} />}
        <Do icon="more" label="More" menu run={(e) => open(e, 'More', [...(tiny && !over ? [...exports_, 'line' as const] : []), { label: 'Paste', icon: 'copy', keys: 'Ctrl+V', off: !s.canPaste, run: () => s.paste() }, { label: 'Select everything', keys: 'Ctrl+A', off: empty, run: () => s.all() }, { label: 'See all of it', icon: 'full', keys: 'F', run: () => s.fit(true) }, ...(tiny && !s.o.readOnly ? [{ label: 'Earlier versions', icon: 'history', off: !now_, run: () => void earlier() } as MenuItem] : []), ...(tiny ? [{ label: 'How it works', icon: 'help', run: () => { help.value = true; } } as MenuItem] : []), ...(s.o.readOnly ? [] : ['line' as const, wipe])])} />
      </StudioTop>
      {!s.o.readOnly && <Options s={s} white={white} tiny={tiny} />}
      <div class="studio-body">
        {!s.o.readOnly && (
          <div class="studio-tools" role="toolbar" aria-label="Tools" aria-orientation={narrow ? 'horizontal' : 'vertical'}>
            {TOOLS.map((t) => <button key={t.id} type="button" data-tool={t.id} aria-pressed={tool === t.id} title={`${t.tip}  (${t.keys})`} onClick={() => { s.use(t.id); host.current?.focus({ preventScroll: true }); }}><Icon name={t.icon} size={20} /><span>{t.name}</span></button>)}
          </div>
        )}
        <div ref={host} class="studio-stage" tabIndex={0} role="application" aria-label={empty ? 'Empty sheet' : `Sheet with ${contents(d_)}`} data-tool={tool} style={{ cursor: hands?.cursor() ?? 'default' }}
          onPointerDown={(e) => { if (!hands || closing.value || (e.target as Element).closest('button, .ink-corner, .mini, .ink-zoom')) return; host.current!.focus({ preventScroll: true }); right.current = e.button === 2 ? { x: e.clientX, y: e.clientY } : null; hands.down(e); }}
          onPointerMove={(e) => hands?.moved(e)} onPointerUp={(e) => hands?.up(e)} onPointerCancel={(e) => hands?.gone(e)} onPointerLeave={() => hands?.leave()}
          onContextMenu={(e) => { e.preventDefault(); const r = right.current; if (!r || Math.hypot(e.clientX - r.x, e.clientY - r.y) > 4 || s.o.readOnly) return; showMenu(e, 'Drawing', s.picked.value.length ? pickedMenu(s) : [{ label: 'Paste', icon: 'copy', keys: 'Ctrl+V', off: !s.canPaste, run: () => s.paste() }, { label: 'Select everything', keys: 'Ctrl+A', off: empty, run: () => s.all() }]); }}>
          <div class="ink-sheet" data-paper={d_.paper} data-lines={d_.lines} style={sheet}>{over && <img src={app.storage.fileUrl(d.page, over.src)} alt="" draggable={false} />}</div>
          {hands && <Picked s={s} hands={hands} white={white} />}
          {hands && <Marks s={s} hands={hands} />}
          {say && <p class="studio-hint" role="status">{say}</p>}
          {d.readOnly && d.why.value && <p class="studio-note">{d.why.value}</p>}
          {d.odd > 0 && !d.readOnly && <p class="studio-note">{d.odd === 1 ? 'One line' : `${d.odd} lines`} in this drawing can’t be shown here. {d.odd === 1 ? 'It is' : 'They are'} kept as {d.odd === 1 ? 'it is' : 'they are'}.</p>}
          <div class="ink-zoom"><Do icon="minus" label="Further  (-)" run={() => s.zoomAt(0.8)} /><button type="button" class="tool" title="Fit the width  (0)" aria-label={`${Math.round(v.zoom * 100)} percent. Fit the width`} onClick={() => s.fit(false)}>{Math.round(v.zoom * 100)}%</button><Do icon="plus" label="Nearer  (+)" run={() => s.zoomAt(1.25)} /></div>
        </div>
      </div>
      {help.value && <Help onClose={() => { help.value = false; }} />}
    </section>
  );
}

/** What can be chosen for the tool in the hand. It lies above the sheet, never on it. */
function Options({ s, white, tiny }: { s: InkStudio; white: boolean; tiny: boolean }) {
  const t = s.tool.value, h = s.habits.value;
  if (t === 'select') return <div class="options is-docked" role="group" aria-label="Selection"><span class="options-word">{s.picked.value.length ? `${s.picked.value.length === 1 ? '1 line' : `${s.picked.value.length} lines`} selected` : 'Nothing selected'}</span></div>;
  const [min, max] = SIZES[t], size = h[t].size;
  const slider = <label class="thick" title="Thickness  ([ and ])"><i style={{ height: `${Math.max(2, Math.min(18, t === 'pen' || t === 'shape' ? size : size / 4))}px` }} /><input type="range" min={min} max={max} step={0.5} value={size} aria-label={t === 'erase' ? 'Size of the eraser' : 'Thickness of the line'} style={{ '--fill': `${((size - min) / (max - min)) * 100}%` }} onInput={(e) => s.set(t, { size: Number(e.currentTarget.value) })} /></label>;
  return (
    <div class="options is-docked" role="group" aria-label={TOOLS.find((x) => x.id === t)!.name} style={white ? TONES : undefined}>
      {t === 'shape' && <div class="shapes" role="radiogroup" aria-label="Shape">{SHAPES.map((k) => <button key={k} type="button" class="tool" role="radio" aria-checked={h.shape.kind === k} title={SHAPE_NAMES[k][0]} aria-label={SHAPE_NAMES[k][0]} onClick={() => s.set('shape', { kind: k })}><Icon name={SHAPE_NAMES[k][1]} size={18} /></button>)}</div>}
      {t === 'erase' && <Pick label="What is rubbed out" now={h.erase.whole ? 'whole' : 'part'} options={[['part', tiny ? 'A part' : 'Only where you rub'], ['whole', 'Whole lines']]} set={(v) => s.set('erase', { whole: v === 'whole' })} />}
      {slider}
      {t !== 'erase' && <Hues label="Colour" now={h[t].color} set={(c) => s.set(t, { color: c })} />}
    </div>
  );
}

const pickedMenu = (s: InkStudio): MenuItem[] => [
  { label: 'Copy', icon: 'copy', keys: 'Ctrl+C', run: () => s.copy() }, { label: 'Cut', keys: 'Ctrl+X', run: () => s.copy(true) }, { label: 'Paste', keys: 'Ctrl+V', off: !s.canPaste, run: () => s.paste() }, 'line',
  { label: 'Thicker', icon: 'plus', keys: ']', run: () => s.thicker(1) }, { label: 'Thinner', icon: 'minus', keys: '[', run: () => s.thicker(-1) }, 'line',
  { label: 'To the front', icon: 'up', run: () => s.layer(true) }, { label: 'To the back', icon: 'down', run: () => s.layer(false) }, 'line',
  { label: 'Delete', icon: 'trash', keys: 'Delete', danger: true, run: () => s.delete() },
];

/** The box round what is selected, its corners, and a small bar with what can be done. */
function Picked({ s, hands, white }: { s: InkStudio; hands: Hands; white: boolean }) {
  const b = boxOfAll(s.picked.value), v = s.view.value, m = s.shift.value;
  if (!b) return null;
  const X = (x: number) => ((m ? m.x + m.dx + (x - m.x) * m.k : x) * v.zoom) + v.x, Y = (y: number) => ((m ? m.y + m.dy + (y - m.y) * m.k : y) * v.zoom) + v.y;
  const [l, t, r, u] = [X(b.x) - 5, Y(b.y) - 5, X(b.x + b.w) + 5, Y(b.y + b.h) + 5], { w, h } = s.screen.value, wide = 172, color = s.picked.value.every((x) => x.color === s.picked.value[0].color) ? s.picked.value[0].color : null;
  const top = t > 48 ? t - 42 : u + 42 < h ? u + 8 : Math.max(6, Math.min(h - 42, t + 8));
  return (
    <>
      <div class="ink-picked" style={{ left: `${l}px`, top: `${t}px`, width: `${r - l}px`, height: `${u - t}px` }} />
      {(['nw', 'ne', 'sw', 'se'] as const).map((c) => <i key={c} class={`ink-corner is-${c}`} style={{ left: `${c.endsWith('w') ? l : r}px`, top: `${c.startsWith('n') ? t : u}px` }} onPointerDown={(e) => { e.stopPropagation(); hands.corner(e, c); }} />)}
      {!s.busy.value && (
        <div class="bar mini" role="toolbar" aria-label="What is selected" style={{ left: `${Math.round(Math.max(6, Math.min((l + r) / 2 - wide / 2, w - wide - 6)))}px`, top: `${Math.round(top)}px`, ...(white ? TONES : {}) }}>
          <button type="button" class="tool mini-hue" aria-label="Colour" title="Colour" aria-haspopup="menu" onClick={(e) => showMenu(e.currentTarget, 'Colour', [{ colors: [...COLORS], now: color, pick: (c) => { if (c) s.paint(c); } }])}><i class={`dot${color ? '' : ' is-mixed'}`} data-color={color ?? undefined} style={color?.startsWith('#') ? { '--tag': color } : undefined} /></button>
          <Do icon="copyText" label="Copy it beside itself  (Ctrl+D)" run={() => s.duplicate()} />
          <Do icon="minus" label="Thinner  ([)" run={() => s.thicker(-1)} /><Do icon="plus" label="Thicker  (])" run={() => s.thicker(1)} />
          <Do icon="trash" label="Delete" run={() => s.delete()} />
          <Do icon="more" label="More" menu run={(e) => showMenu(e.currentTarget as HTMLElement, 'More', pickedMenu(s))} />
        </div>
      )}
    </>
  );
}
/** The loop of the selection, and the ring of the eraser. */
function Marks({ s, hands }: { s: InkStudio; hands: Hands }) {
  const l = hands.loop.value, r = hands.ring.value, v = s.view.value;
  return (
    <svg class="ink-marks" aria-hidden="true">
      {l && <path class="ink-loop" d={`M${l.reduce((t, n, i) => t + (i ? (i % 2 ? ' ' : 'L') : '') + Math.round(n * v.zoom + (i % 2 ? v.y : v.x)), '')}Z`} />}
      {r && s.tool.value === 'erase' && <circle class="ink-ring" cx={r.x} cy={r.y} r={Math.max(3, s.habits.value.erase.size / 2)} />}
    </svg>
  );
}

function Help({ onClose }: { onClose(): void }) {
  const rows: [string, string][] = [['Draw with the left button', 'Write and draw'], ['Shift while drawing', 'A straight line, a square, a true circle'], ['Wheel', 'Scroll the sheet'], ['Ctrl + wheel, or two fingers', 'Nearer and further'], ['Right or middle button, or Space', 'Move the sheet'], ['A click, or a loop round it', 'Select ink. Shift adds more'], ['The other end of the pen', 'Rub out']];
  return (
    <Dialog title="How ink works" onClose={onClose} wide>
      <div class="help3d"><Rows title="With the mouse, a finger or a pen" rows={rows.map(([a, b]) => ({ name: b, what: a }))} /><Rows title="Keys" rows={KEYS.map((k) => ({ name: k.title, keys: k.keys }))} /></div>
      <p class="hint is-flush">A pen that feels how hard you press makes thicker and thinner lines. The sheet grows while you write. Everything is saved while you draw, in a file next to the page.</p>
    </Dialog>
  );
}
