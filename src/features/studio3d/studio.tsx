// The studio: the window under the title bar while a drawing is open. This file, three.js and the tools are only
// loaded when somebody opens a drawing.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { effect, useSignal, useSignalEffect } from '@preact/signals';
import { Dialog } from '../../app/Dialog';
import { Icon, type IconName } from '../../app/Icon';
import { showMenu, type MenuItem } from '../../app/Menu';
import { width } from '../../app/viewport';
import type { App } from '../../core/app';
import { pick } from '../media/block';
import { sameView, type Side as SideName } from './camera';
import { Drawing, type Source } from './drawing';
import { EXAMPLES } from './examples';
import { contents } from './file';
import { Gizmo, selectionMenu, ViewBall } from './gizmo';
import { Hands } from './hands';
import { KEYS } from './keys';
import { isStill, kitFor } from './kit';
import { add, sheetTurn, type Vec3 } from './maths';
import { find, SHAPES, type NewThing, type Scene, type ShapeKind } from './model';
import { BadModel, kindOf, MODEL_FILES, readModel, sizeToFit } from './models';
import { studio } from './open';
import { Hues, Pick, Side } from './panel';
import { Stage } from './stage';
import { hint, Start } from './start';
import { Studio, type DrawOn, type ToolId } from './state';

const SHAPE_NAMES: Record<ShapeKind, [string, IconName]> = { box: ['Box', 'cube'], ball: ['Ball', 'ball'], cylinder: ['Cylinder', 'cylinder'], cone: ['Cone', 'cone'], pyramid: ['Pyramid', 'pyramid'], wedge: ['Ramp', 'wedge'], ring: ['Ring', 'ring'], arrow: ['Arrow', 'arrow'], spring: ['Spring', 'spring'] };
const TOOLS: { id: ToolId; name: string; icon: IconName; keys: string; tip: string }[] = [
  { id: 'select', name: 'Select', icon: 'cursor', keys: 'V', tip: 'Select and move things' },
  { id: 'shape', name: 'Shape', icon: 'cube', keys: 'B', tip: 'Place a solid shape' },
  { id: 'pull', name: 'Pull up', icon: 'pull', keys: 'U', tip: 'Draw an outline and pull it up into a solid' },
  { id: 'spin', name: 'Spin', icon: 'spin', keys: 'W', tip: 'Draw a line that is turned round, like clay on a wheel' },
  { id: 'draw', name: 'Draw', icon: 'pen', keys: 'P', tip: 'Draw lines in space' },
  { id: 'label', name: 'Label', icon: 'words', keys: 'T', tip: 'Write words with a line to a thing' },
  { id: 'erase', name: 'Erase', icon: 'eraser', keys: 'E', tip: 'Take things away' },
];

export function StudioView({ app, source, onClose }: { app: App; source: Source; onClose(src?: string | null): void }) {
  const [at, setAt] = useState<{ d: Drawing; s: Studio } | null>(null), [bad, setBad] = useState('');
  useEffect(() => {
    let gone = false;
    const d = new Drawing(app, source);
    d.open().then((scene) => {
      if (gone) return;
      setAt({ d, s: new Studio(app, scene, { readOnly: d.readOnly, page: d.page, onChange: (x) => d.change(x) }) });
    }, (e) => { if (!gone) setBad(app.words(e)); });
    return () => { gone = true; d.letGo(); };
  }, []);
  if (bad) return <section class="studio" aria-label="3D drawing"><div class="studio-sorry"><Icon name="alert" size={28} /><h2>This drawing can’t be opened</h2><p>{bad} Its file is still with the page, and nothing was changed.</p><button type="button" class="solid" autofocus onClick={() => onClose()}>Back to the page</button></div></section>;
  return at ? <Room app={app} d={at.d} s={at.s} source={source} onClose={onClose} /> : <section class="studio" aria-busy="true" aria-label="3D drawing" />;
}

function Room({ app, d, s, source, onClose }: { app: App; d: Drawing; s: Studio; source: Source; onClose(src?: string | null): void }) {
  const host = useRef<HTMLDivElement>(null), [hands, setHands] = useState<Hands | null>(null), help = useSignal(false), sorry = useSignal(''), closing = useSignal(false), touch = useSignal(false), side = useSignal(s.habits.value.side && width.value >= 760), kit = useRef<ReturnType<typeof kitFor> | null>(null), right = useRef<{ x: number; y: number } | null>(null);
  const w = width.value, narrow = w < 760, tiny = w < 520;

  useLayoutEffect(() => {
    const el = host.current!, h = new Hands(s, el);
    let st: Stage | null = null;
    kit.current = kitFor(app, () => d.page, (f) => st?.modelChanged(f));
    try {
      st = Stage.open(el, kit.current, s.view.value, {
        still: isStill(app),
        onFrame: (v) => { s.view.value = v; if (st && (s.screen.value.w !== st.w || s.screen.value.h !== st.h)) s.screen.value = { w: st.w, h: st.h }; },
        onLost: (back) => { sorry.value = back ? '' : 'The 3D picture stopped for a moment. Your drawing is safe.'; },
      });
    } catch { sorry.value = 'This PC can’t show 3D right now. Close other programs that use the graphics card, or update its driver, and try again.'; }
    s.stage = st;
    s.hands = h;
    s.screen.value = { w: el.clientWidth, h: el.clientHeight };
    if (st) {
      st.show(s.scene.value);
      if (!s.now.camera && s.now.things.length) s.seeAll(false);
      d.picture = async () => (st ? (await st.picture({ view: s.now.cover }))?.blob ?? null : null);
      d.quiet = () => !s.busy.value && !s.typing.value;
      const wheel = (e: WheelEvent) => h.wheel(e);
      el.addEventListener('wheel', wheel, { passive: false });
      setHands(h);
      el.focus({ preventScroll: true });
      // At once, not after the next paint: the handles are measured on the stage.
      const stop = effect(() => st!.show(s.scene.value));
      return () => { stop(); el.removeEventListener('wheel', wheel); h.close(); st!.close(); s.stage = null; };
    }
    setHands(h);
    el.focus();
  }, []);
  useEffect(() => { if (source.models?.length && hands && s.stage) void bring(source.models); }, [hands]);
  // What is on the screen follows the drawing, the selection and the tool.
  useSignalEffect(() => { const t = s.tool.value.id; s.stage?.mark(s.picked.value.filter((id) => find(s.scene.value, id)?.thing.kind !== 'label'), s.under.value && !(s.busy.value && t === 'select') ? [s.under.value] : []); });
  useSignalEffect(() => {
    const t = s.tool.value.id, st = s.stage;
    if (!st) return;
    if (t === 'draw' && s.drawOn.value !== 'things') { const a = s.sheet.value; st.setSheet({ at: a.at, turn: sheetTurn(a.normal), reach: s.view.value.far * 0.42, cut: s.drawOn.value === 'facing' && a.at[1] >= 0 && s.view.value.pitch > 2 }); } else if (t === 'spin') { const a = s.spinSheet.value; st.setSheet({ at: a.at, turn: sheetTurn(a.normal), reach: s.view.value.far * 0.5, axis: true, cut: s.view.value.pitch > 2 }); } else st.setSheet(null);
  });

  // In a small window the details lie over the drawing: they make room when a tool is taken.
  useSignalEffect(() => { if (s.tool.value.id !== 'select' && width.peek() < 760) side.value = false; });

  const last = (): Scene => { const v = s.stage?.goal; return !v || (s.now.camera ? sameView(s.now.camera, v) : !s.now.things.length) ? s.now : { ...s.now, camera: v }; };
  const leave = async (ask: boolean): Promise<boolean> => {
    if (closing.value) return false;
    (document.activeElement as HTMLElement | null)?.blur?.(); // words and numbers that are still being typed
    hands?.stopDrag();
    closing.value = true;
    let ok = await d.close(last());
    if (!ok && (app.quitting || (ask && (await app.ask({ title: `Close “${d.name.value}” without saving?`, text: `${d.why.value} What you changed since it was last saved is lost when you close.`, yes: 'Close without saving', danger: true }))))) { d.end(); ok = true; }
    closing.value = false;
    if (ok) onClose(d.src);
    return ok;
  };
  useEffect(() => { studio.leave = leave; return () => { studio.leave = null; }; });

  const example = (id: string) => { const e = EXAMPLES.find((x) => x.id === id)!, scene = e.make(); d.rename(e.name); s.commit(scene, [], 'Example'); s.use('select'); s.stage?.show(s.now); if (scene.camera && s.stage) s.stage.glide(s.stage.all({ ...scene.camera }, undefined, 0.8), 600); };
  const bring = async (files: File[], x?: number, y?: number) => {
    const good = files.filter((f) => kindOf(f.name));
    if (good.length < files.length) app.tell('Only .glb, .obj and .stl models can be added here.', { tone: 'bad' });
    for (const f of good) {
      try {
        const bytes = new Uint8Array(await f.arrayBuffer()), r = await readModel(kindOf(f.name)!, bytes), info = await app.storage.addFile(d.page, f, f.name), size = sizeToFit(r.size), to = s.stage?.goal.to ?? [0, 0, 0];
        kit.current!.give(info.name, r.object);
        const p: Vec3 = x === undefined || !s.stage ? [Math.round(to[0]), 0, Math.round(to[2])] : hands!.ground(x, y!);
        s.use('select');
        s.put([{ kind: 'model', name: f.name.replace(/\.[^.]+$/, ''), file: info.name, at: add(p, [0, size.size[1] / 2, 0]), size: size.size } as NewThing], 'Add a model');
        if (s.now.things.length === 1) s.seeAll(false);
        if (size.changed) s.said.value = `“${f.name}” had a very different size. It is ${Math.max(...size.size)} cm long now.`;
      } catch (e) { app.tell(`${f.name}: ${e instanceof BadModel ? e.message : app.words(e)}`, { tone: 'bad' }); }
    }
  };
  const addModel = async () => { const l = await pick(MODEL_FILES, true); if (l.length) await bring(l); };

  const send = async (what: 'glb' | 'stl' | 'png') => {
    const st = s.stage;
    if (!st) return;
    try {
      const { toGlb, toStl } = await import('./export'), name = d.name.value;
      const bytes = what === 'glb' ? await toGlb(s.now, kit.current!, name) : what === 'stl' ? toStl(s.now, kit.current!) : await st.picture({ view: s.now.cover, wide: 2400 }).then(async (p) => (p ? new Uint8Array(await p.blob.arrayBuffer()) : null));
      if (!bytes) return app.tell('There is nothing in this drawing yet.', { tone: 'bad' });
      const to = await app.host.pickExport(what, name);
      if (!to) return;
      await to.bytes(bytes);
      app.tell(`Saved to ${to.place}`, { action: { label: 'Show', run: () => void to.reveal() } });
    } catch (e) { app.tell(e instanceof Error && e.message ? app.words(e) : 'This could not be saved.', { tone: 'bad' }); }
  };
  const copyPicture = async () => {
    const p = await s.stage?.picture({ view: s.now.cover });
    if (!p) return app.tell('There is nothing in this drawing yet.', { tone: 'bad' });
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': p.blob })]).then(() => app.tell('Copied. Paste it in any app.'), (e) => app.tell(app.words(e), { tone: 'bad' }));
  };

  const views = (): MenuItem[] => {
    const go = (label: string, k: SideName | 'home', keys?: string): MenuItem => ({ label, keys, run: () => s.side(k) });
    return [{ label: 'See all of it', icon: 'full', keys: 'F', run: () => s.seeAll(false) }, go('From the corner', 'home', '4'), go('Front', 'front', '1'), go('Right side', 'right', '2'), go('Top', 'top', '3'), 'line',
      { label: 'Flat view, without depth', checked: !!s.view.value.flat, keys: '5', run: () => s.toggleFlat() }, 'line',
      ...s.now.views.map((v): MenuItem => ({ label: v.name, icon: 'eye', run: () => s.look3d(v.view) })),
      ...(s.o.readOnly ? [] : [{ label: 'Keep this view', icon: 'plus', run: () => s.saveView() } as MenuItem, { label: 'The page always shows this view', checked: !!s.now.cover, run: () => s.set({ cover: s.now.cover ? null : s.stage!.goal }, 'Picture on the page') } as MenuItem,
        ...(s.now.views.length ? ['line' as const, ...s.now.views.map((v, i): MenuItem => ({ label: `Forget “${v.name}”`, icon: 'close', run: () => s.set({ views: s.now.views.filter((_, k) => k !== i) }, 'Forget a view') }))] : [])])];
  };
  const exports_ = (): MenuItem[] => [
    { label: '3D model, for other apps (.glb)', icon: 'cube', run: () => void send('glb') }, { label: '3D printing (.stl)', icon: 'ground', run: () => void send('stl') }, { label: 'Picture (.png)', icon: 'picture', run: () => void send('png') },
    'line', { label: 'Copy picture', icon: 'copy', run: () => void copyPicture() },
  ];

  // The keyboard. Letters are for the drawing unless words are being typed.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement, ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      if (e.defaultPrevented || e.isComposing || document.querySelector('dialog[open]') || t.closest?.('.menu, textarea, .titlebar')) return;
      if (t.closest?.('input:not([type=range], [type=checkbox], [type=color])') && !(ctrl && ['z', 'y', 's'].includes(k))) return;
      const does = (f: () => void) => { e.preventDefault(); e.stopPropagation(); f(); };
      if (closing.value) return e.preventDefault();
      if (ctrl) {
        const c: Record<string, () => void> = { z: () => (e.shiftKey ? s.redo() : s.undo()), y: () => s.redo(), s: () => void d.save(true), d: () => s.duplicate(), g: () => (e.shiftKey ? s.ungroup() : s.group()), a: () => { s.use('select'); s.pick(s.now.things.filter((x) => !x.hidden && !x.locked).map((x) => x.id)); }, c: () => s.copy(), x: () => s.copy(true), v: () => s.paste(), enter: () => void leave(true) };
        if (c[k]) does(() => { if (!s.busy.value) c[k](); });
        return;
      }
      if (e.altKey) return;
      if (k === 'escape') return does(() => {
        if (hands?.stopDrag()) return;
        if (s.typing.value) { s.typing.value = null; return; }
        if (s.tool.value.id !== 'select') { s.use('select'); return; }
        if (s.opened.value) { const id = s.opened.value; s.opened.value = null; s.pick([id]); return; }
        s.pick([]);
      });
      if (s.busy.value) return;
      const onButton = !!t.closest?.('button, input, [role=slider], [role=button]');
      if (k === 'enter' && !onButton) return does(() => { const one = s.one(); if (s.tool.value.id === 'shape') hands?.addHere(s.tool.value.shape ?? 'box'); else if (one?.thing.kind === 'label') hands?.retype(one.thing.id); else if (one?.thing.kind === 'group') { s.opened.value = one.thing.id; s.pick([one.thing.things[0].id]); } });
      if (k === 'tab' || (onButton && [' ', 'enter'].includes(k))) return;
      const arrow = ({ arrowleft: 'left', arrowright: 'right', arrowup: 'up', arrowdown: 'down', pageup: 'higher', pagedown: 'lower' } as const)[k];
      if (arrow) {
        if (onButton && t.closest('input, [role=radiogroup]')) return;
        return does(() => {
          if (s.picked.value.length) { if (e.shiftKey && (arrow === 'left' || arrow === 'right')) s.turnBy([0, 1, 0], arrow === 'left' ? -15 : 15); else hands?.step(arrow, e.shiftKey); return; }
          const st = s.stage, by = { left: [-1, 0], right: [1, 0], up: [0, 1], down: [0, -1], higher: [0, 1], lower: [0, -1] }[arrow];
          if (st) st.setView({ ...st.goal, yaw: st.goal.yaw + by[0] * 10, pitch: Math.max(-90, Math.min(90, st.goal.pitch + by[1] * 10)) });
        });
      }
      const act: Record<string, () => void> = {
        v: () => s.use('select'), b: () => s.use('shape', s.tool.value.id === 'shape' ? next(s.tool.value.shape) : 'box'), u: () => s.use('pull'), w: () => s.use('spin'), p: () => s.use('draw'), t: () => s.use('label'), e: () => s.use('erase'),
        m: () => { s.mode.value = 'move'; }, r: () => { s.mode.value = 'turn'; }, s: () => { s.mode.value = 'size'; }, d: () => s.drop(), h: () => { if (s.picked.value.length) s.flag('hidden', true); }, f: () => s.seeAll(), delete: () => s.delete(), backspace: () => s.delete(),
        1: () => s.side('front'), 2: () => s.side('right'), 3: () => s.side('top'), 4: () => s.side('home'), 5: () => s.toggleFlat(), '=': () => zoomBy(0.8), '+': () => zoomBy(0.8), '-': () => zoomBy(1.25), '[': () => s.slideSheet(1), ']': () => s.slideSheet(-1), '?': () => { help.value = true; }, f1: () => { help.value = true; },
      };
      if (act[k]) does(act[k]);
    };
    const zoomBy = (f: number) => { const st = s.stage; if (st) st.glide({ ...st.goal, far: Math.max(0.4, Math.min(6000, st.goal.far * f)) }, 160); };
    // On the document, so it comes before the window's own rule against browser keys such as Ctrl+G.
    document.addEventListener('keydown', down);
    return () => document.removeEventListener('keydown', down);
  });

  const tool = s.tool.value, ready = !!hands && !sorry.value, empty = !s.scene.value.things.length, say = hint(s, touch.value, tiny || s.screen.value.h < 260), first = empty && tool.id === 'select' && !s.o.readOnly;
  const saving = d.readOnly ? 'Only to look at' : closing.value ? 'Saving' : { new: '', saved: 'Saved', saving: 'Saving', failed: 'Not saved' }[d.state.value];
  const toggleSide = () => { side.value = !side.value; if (!narrow) s.keep({ side: side.value }); };
  const Do = ({ icon, label, off, on, menu, run }: { icon: IconName; label: string; off?: boolean; on?: boolean; menu?: boolean; run(e: MouseEvent): void }) => <button type="button" class={`tool${on ? ' is-on' : ''}`} disabled={off} aria-pressed={on} aria-haspopup={menu ? 'menu' : undefined} aria-label={label} title={label} onClick={run}><Icon name={icon} /></button>;
  const open = (e: MouseEvent, label: string, items: MenuItem[]) => showMenu(e.currentTarget as HTMLElement, label, items);
  void s.step.value;
  return (
    <section class={`studio${narrow ? ' is-narrow' : ''}${s.busy.value ? ' is-busy' : ''}`} aria-label={`3D drawing ${d.name.value}`} aria-busy={closing.value}>
      <header class="studio-top">
        <button type="button" class="studio-done" disabled={closing.value} title="Save and go back to the page  (Ctrl+Enter)" onClick={() => void leave(true)}><Icon name="back" />Done</button>
        <input class="studio-name" type="text" aria-label="Name of the drawing" maxLength={120} value={d.name.value} readOnly={d.readOnly} onBlur={(e) => { d.rename(e.currentTarget.value); e.currentTarget.value = d.name.value; }} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') { if (e.key === 'Escape') e.currentTarget.value = d.name.value; e.preventDefault(); e.stopPropagation(); host.current?.focus(); } }} />
        {!tiny && <span class={`studio-state${d.state.value === 'failed' ? ' is-bad' : ''}`} role="status" title={d.why.value}>{saving}</span>}
        <div class="grow" />
        {!s.o.readOnly && <><Do icon="undo" label={s.steps.back ? `Undo: ${s.steps.back}  (Ctrl+Z)` : 'Undo  (Ctrl+Z)'} off={!s.steps.back} run={() => s.undo()} /><Do icon="redo" label={s.steps.forward ? `Redo: ${s.steps.forward}  (Ctrl+Y)` : 'Redo  (Ctrl+Y)'} off={!s.steps.forward} run={() => s.redo()} /><i class="bar-line" /></>}
        <Do icon="eye" label="Look from" menu run={(e) => open(e, 'Look from', views())} />
        {!tiny && <Do icon="export" label="Save as another file" menu run={(e) => open(e, 'Save as another file', exports_())} />}
        {!tiny && <Do icon="help" label="How it works  (?)" run={() => { help.value = true; }} />}
        {tiny && <Do icon="more" label="More" menu run={(e) => open(e, 'More', [...exports_(), 'line', { label: 'How it works', icon: 'help', run: () => { help.value = true; } }])} />}
        <Do icon="sliders" label={side.value ? 'Hide the details' : 'Show the details'} on={side.value} run={toggleSide} />
      </header>
      <div class="studio-body">
        {!s.o.readOnly && (
          <div class="studio-tools" role="toolbar" aria-label="Tools" aria-orientation={narrow ? 'horizontal' : 'vertical'}>
            {TOOLS.map((t) => <button key={t.id} type="button" data-tool={t.id} aria-pressed={tool.id === t.id} title={`${t.tip}  (${t.keys})`} onClick={() => s.use(t.id, t.id === 'shape' ? tool.shape ?? 'box' : undefined)}><Icon name={t.id === 'shape' && tool.shape ? SHAPE_NAMES[tool.shape][1] : t.icon} size={20} /><span>{t.name}</span></button>)}
            <i class="tools-line" />
            <button type="button" data-tool="model" title="Add a .glb, .obj or .stl model from this PC" onClick={() => void addModel()}><Icon name="import" size={20} /><span>Model</span></button>
          </div>
        )}
        <div ref={host} class="studio-stage" tabIndex={0} role="application" aria-label={empty ? 'Empty drawing' : `Drawing with ${contents(s.scene.value)}`} data-tool={tool.id} style={{ cursor: hands && ready ? hands.cursor() : 'default' }}
          onPointerDown={(e) => { if (!hands || !ready || closing.value || e.target !== s.stage?.canvas) return; touch.value = e.pointerType === 'touch'; const words = s.typing.value; host.current!.focus({ preventScroll: true }); if (words) return; right.current = e.button === 2 ? { x: e.clientX, y: e.clientY } : null; hands.down(e); }}
          onPointerMove={(e) => hands?.moved(e)} onPointerUp={(e) => hands?.up(e)} onPointerCancel={(e) => hands?.gone(e)} onPointerLeave={() => hands?.leave()}
          onDblClick={(e) => { if (e.target === s.stage?.canvas) hands?.twice(hands.point(e)); }}
          onContextMenu={(e) => { e.preventDefault(); const r = right.current; if (!r || !hands || Math.hypot(e.clientX - r.x, e.clientY - r.y) > 4 || s.o.readOnly) return; const p = hands.point(e), h = s.stage?.pick(p.x, p.y, 5); if (!h) { showMenu(e, 'Drawing', [{ label: 'Paste', icon: 'copy', keys: 'Ctrl+V', run: () => s.paste() }, ...views()]); return; } const id = s.meant(h.id); if (!s.picked.value.includes(id)) s.pick([id]); showMenu(e, 'Thing', selectionMenu(s)); }}
          onDragOver={(e) => { if (e.dataTransfer?.types.includes('Files') && !s.o.readOnly) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }}
          onDrop={(e) => { const l = [...(e.dataTransfer?.files ?? [])]; e.preventDefault(); if (l.length && hands && !s.o.readOnly) { const p = hands.point(e); void bring(l, p.x, p.y); } }}>
          {hands && ready && <Gizmo s={s} hands={hands} />}
          {ready && <div class="studio-ball"><ViewBall s={s} /><Do icon="full" label="See all of it  (F)" run={() => s.seeAll(false)} /></div>}
          {ready && <Options s={s} />}
          {ready && first && <Start s={s} open={example} />}
          {ready && <Words s={s} hands={hands!} />}
          {sorry.value && <div class="studio-sorry" role="alert"><Icon name="alert" size={28} /><p>{sorry.value}</p></div>}
          {ready && d.readOnly && d.why.value && <p class="studio-note">{d.why.value}</p>}
          {d.odd > 0 && !d.readOnly && ready && <p class="studio-note">{d.odd === 1 ? 'One thing' : `${d.odd} things`} in this drawing can’t be shown here. {d.odd === 1 ? 'It is' : 'They are'} kept as {d.odd === 1 ? 'it is' : 'they are'}.</p>}
          {say && !first && ready && <p class="studio-hint" role="status">{say}</p>}
        </div>
        {side.value && ready && <Side s={s} />}
      </div>
      {help.value && <Help onClose={() => { help.value = false; }} />}
    </section>
  );
}
const next = (k?: ShapeKind): ShapeKind => SHAPES[(SHAPES.indexOf(k ?? 'spring') + 1) % SHAPES.length];

/** What can be chosen for the tool in the hand. */
function Options({ s }: { s: Studio }) {
  const t = s.tool.value, hue = <Hues label="Colour of new things" now={s.ink.value} set={(c) => { s.ink.value = c; }} auto={() => { s.ink.value = null; }} />;
  if (t.id === 'shape') return <div class="options" role="group" aria-label="Shape"><div class="shapes" role="radiogroup" aria-label="Shape">{SHAPES.map((k) => <button key={k} type="button" class="tool" role="radio" aria-checked={t.shape === k} title={SHAPE_NAMES[k][0]} aria-label={SHAPE_NAMES[k][0]} onClick={() => s.use('shape', k)}><Icon name={SHAPE_NAMES[k][1]} size={18} /></button>)}</div>{hue}</div>;
  if (t.id === 'pull') return <div class="options" role="group" aria-label="Outline"><Pick label="Outline" now={s.outline.value} options={[['free', 'By hand'], ['box', 'Rectangle'], ['circle', 'Circle']]} set={(v) => { s.outline.value = v; }} />{hue}</div>;
  if (t.id === 'spin') return <div class="options" role="group" aria-label="Colour">{hue}</div>;
  if (t.id !== 'draw') return null;
  const on: [DrawOn, string][] = [['facing', 'Facing you'], ['ground', 'Flat'], ['front', 'Front'], ['side', 'Side'], ['things', 'On things']], flat = s.drawOn.value === 'ground';
  return (
    <div class="options" role="group" aria-label="Lines">
      <Pick label="Line" now={s.lineKind.value} options={[['free', 'By hand'], ['straight', 'Straight']]} set={(v) => { s.lineKind.value = v; }} />
      <label class="thick" title="Thickness of the line"><i style={{ height: `${Math.max(2, Math.min(18, s.habits.value.width * 22))}px` }} /><input type="range" min={0.04} max={0.8} step={0.02} value={s.habits.value.width} aria-label="Thickness of the line" style={{ '--fill': `${((s.habits.value.width - 0.04) / 0.76) * 100}%` }} onInput={(e) => s.keep({ width: Number(e.currentTarget.value) })} /></label>
      <Pick label="Draw on" now={s.drawOn.value} options={on} set={(v) => s.drawAt(v)} />
      {s.drawOn.value !== 'things' && <span class="near"><button type="button" class="tool" title={flat ? 'Lower  ([)' : 'Nearer  ([)'} aria-label={flat ? 'Lower' : 'Nearer'} onClick={() => s.slideSheet(flat ? -1 : 1)}><Icon name="minus" /></button><small>{flat ? 'Height' : 'Depth'}</small><button type="button" class="tool" title={flat ? 'Higher  (])' : 'Further  (])'} aria-label={flat ? 'Higher' : 'Further'} onClick={() => s.slideSheet(flat ? 1 : -1)}><Icon name="plus" /></button></span>}
      {hue}
    </div>
  );
}

/** Words typed right where they will be. */
function Words({ s, hands }: { s: Studio; hands: Hands }) {
  const t = s.typing.value, box = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => { if (t) { box.current?.focus(); box.current?.select(); } }, [t]);
  if (!t || !s.stage) return null;
  const p = s.place2(t.at), w = s.screen.value.w;
  return <textarea ref={box} class="words3d" rows={1} maxLength={500} placeholder="Write a label" aria-label="Words of the label" defaultValue={t.text} style={{ left: `${Math.max(8, Math.min(p[0] - 90, w - 188))}px`, top: `${Math.max(8, p[1] - 18)}px` }} onPointerDown={(e) => e.stopPropagation()}
    onBlur={(e) => { if (s.typing.value === t) hands.say(e.currentTarget.value); }}
    onKeyDown={(e) => { e.stopPropagation(); if (e.isComposing) return; if (e.key === 'Escape') { e.preventDefault(); s.typing.value = null; } else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); hands.say(e.currentTarget.value); } }} />;
}

function Help({ onClose }: { onClose(): void }) {
  const rows: [string, string][] = [['Drag on empty space', 'Look around'], ['Wheel, or two fingers', 'Nearer and further'], ['Shift + right button, or the middle button', 'Move the picture'], ['Right button, dragged', 'Look around while a tool is in the hand'], ['Click', 'Select. Shift adds one more'], ['Shift + drag', 'Select everything in a box'], ['Double-click a group', 'Change one thing in it'], ['Ctrl + drag a thing', 'Pull out a copy'], ['Alt while dragging', 'Move freely, without steps']];
  return (
    <Dialog title="How the 3D studio works" onClose={onClose} wide>
      <div class="help3d">
        <section><h3>With the mouse or a finger</h3><dl>{rows.map(([a, b]) => <div key={a}><dt>{b}</dt><dd>{a}</dd></div>)}</dl></section>
        <section><h3>Keys</h3><dl>{KEYS.map((k) => <div key={k.title}><dt>{k.title}</dt><dd>{k.keys.map((x) => <kbd key={x}>{x}</kbd>)}</dd></div>)}</dl></section>
      </div>
      <p class="hint is-flush">The page shows the drawing the way you leave it. Everything is saved while you draw, in centimetres, in a file next to the page.</p>
    </Dialog>
  );
}
