// The column beside the drawing: the numbers, colour and look of what is selected, the light, and the list of things.
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon, type IconName } from '../../app/Icon';
import { showMenu } from '../../app/Menu';
import { round, sizeOf, middle, type Vec3 } from './maths';
import { COLORS, find, isShape, LOOKS, MOODS, own, roomOf, stretches, withTurn, type Back, type Color, type Light, type Look, type Thing } from './model';
import { roundsOf, softEdge, wireOf } from './numbers';
import { custom, hueOf, selectionMenu } from './gizmo';
import type { Studio } from './state';

export const LOOK_NAMES: Record<Look, string> = { matte: 'Matte', shiny: 'Shiny', metal: 'Metal', glass: 'Glass', glow: 'Glow' };
const ICONS: Record<Thing['kind'], IconName> = { box: 'cube', ball: 'ball', cylinder: 'cylinder', cone: 'cone', pyramid: 'pyramid', wedge: 'wedge', ring: 'ring', arrow: 'arrow', spring: 'spring', line: 'pen', sketch: 'pull', spun: 'spin', label: 'words', lamp: 'lamp', model: 'import', group: 'group', odd: 'alert' };
const lit = (v: number, min: number, max: number) => ({ '--fill': `${Math.min(100, ((v - min) / (max - min)) * 100)}%` });

/** A number in centimetres or degrees. Arrow keys change it a little, Enter or leaving keeps it. */
export function Num({ label, value, unit = 'cm', by = 0.5, min, set }: { label: string; value: number; unit?: string; by?: number; min?: number; set(v: number): void }) {
  const box = useRef<HTMLInputElement>(null), shown = String(round(value, unit === '°' ? 1 : 2));
  useLayoutEffect(() => { if (box.current && document.activeElement !== box.current) box.current.value = shown; }, [shown]);
  const keep = () => {
    const v = Number(box.current!.value.replace(',', '.').replace(/[^\d.+-]/g, ''));
    if (box.current!.value.trim() === '' || !Number.isFinite(v) || (min !== undefined && v < min)) { box.current!.value = shown; return; }
    if (round(v) !== round(Number(shown))) set(v);
  };
  return (
    <label class="num"><span>{label}</span>
      <input ref={box} type="text" inputMode="decimal" defaultValue={shown} aria-label={`${label}, ${unit === '°' ? 'degrees' : unit === 'cm' ? 'centimetres' : unit}`} onBlur={keep} onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { keep(); e.currentTarget.select(); } else if (e.key === 'Escape') { box.current!.value = shown; box.current!.blur(); } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            const v = round(Number(box.current!.value.replace(',', '.')) + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? by * 10 : by), 3);
            if (min === undefined || v >= min) { box.current!.value = String(v); set(v); }
          } else if (!(e.ctrlKey && ['z', 'y'].includes(e.key.toLowerCase()))) { e.stopPropagation(); return; } else return;
          e.preventDefault();
          e.stopPropagation();
        }} /><i>{unit}</i>
    </label>
  );
}
const Slide = ({ label, value, min, max, by = 0.01, say, set }: { label: string; value: number; min: number; max: number; by?: number; say?: string; set(v: number): void }) => (
  <label class="slide"><span>{label}{say && <small>{say}</small>}</span><input type="range" min={min} max={max} step={by} value={value} style={lit(value, min, max)} aria-valuetext={say} onInput={(e) => set(Number(e.currentTarget.value))} /></label>
);
const Switch = ({ label, on, set }: { label: string; on: boolean; set(v: boolean): void }) => <label class="flip"><span>{label}</span><input type="checkbox" role="switch" checked={on} onChange={(e) => set(e.currentTarget.checked)} /></label>;
export function Pick<T extends string>({ label, now, options, set, wide }: { label: string; now: T; options: [T, string, IconName?][]; set(v: T): void; wide?: boolean }) {
  return <div class={`seg${wide ? ' is-wide' : ''}`} role="radiogroup" aria-label={label}>{options.map(([v, name, icon]) => <button key={v} type="button" role="radio" aria-checked={v === now} title={name} aria-label={name} onClick={() => set(v)}>{icon ? <Icon name={icon} /> : name}</button>)}</div>;
}
/** The nine colours, and any other one. */
export function Hues({ now, set, label = 'Colour', auto }: { now: Color | undefined | null; set(c: Color, key?: string): void; label?: string; /** Lets the drawing choose the next colour. */ auto?(): void }) {
  const own_ = !!now?.startsWith('#');
  return (
    <div class="hues" role="radiogroup" aria-label={label}>
      {auto && <button type="button" class="hue is-auto" role="radio" aria-checked={!now} aria-label="A new colour each time" title="A new colour each time" onClick={auto} />}
      {COLORS.map((c) => <button key={c} type="button" class="hue" role="radio" aria-checked={now === c} aria-label={c[0].toUpperCase() + c.slice(1)} title={c[0].toUpperCase() + c.slice(1)} data-color={c} onClick={() => set(c)} />)}
      <label class={`hue is-own${own_ ? ' is-on' : ''}`} title="Another colour" style={custom(now ?? undefined)}><input type="color" aria-label="Another colour" value={own_ ? now! : '#ff7a3d'} onInput={(e) => set(e.currentTarget.value, 'colour')} />{!own_ && <Icon name="plus" size={11} />}</label>
    </div>
  );
}
const Part = ({ title, children, side }: { title: string; children: ComponentChildren; side?: ComponentChildren }) => <section class="part"><header><h3>{title}</h3>{side}</header>{children}</section>;

function Selected({ s }: { s: Studio }) {
  const scene = s.scene.value, ids = s.picked.value.filter((id) => find(scene, id)), found = ids.map((id) => find(scene, id)!), things = found.map((f) => f.thing), one = things.length === 1 ? things[0] : null, b = roomOf(scene, ids), name = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => { if (one && name.current && document.activeElement !== name.current) name.current.value = one.name; }, [one?.id, one?.name]);
  if (!things.length) return null;
  const free = one ? stretches(one) : 'all', size = one ? sizeOf(own(one)) : b ? sizeOf(b) : null, id = one?.id ?? '', by = s.habits.value.step || 0.1, words = things.every((t) => t.kind === 'label');
  const set = (what: string, f: (t: Thing) => Thing, key = '') => s.change(id, what, f, key && `${key}${id}`);
  return (
    <>
      <Part title={one ? 'Selected' : `${things.length} selected`} side={<button type="button" class="tool" aria-label="More" title="More" aria-haspopup="menu" onClick={(e) => showMenu(e.currentTarget, 'More', selectionMenu(s))}><Icon name="more" /></button>}>
        {one && <input ref={name} class="thing-name" type="text" aria-label="Name of this thing" maxLength={80} defaultValue={one.name} onBlur={(e) => { if (!e.currentTarget.value.trim()) e.currentTarget.value = one.name; else s.rename(id, e.currentTarget.value); }} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') { if (e.key === 'Escape') e.currentTarget.value = one.name; e.currentTarget.blur(); e.preventDefault(); } e.stopPropagation(); }} />}
        {one?.kind === 'odd' ? <p class="hint is-flush">This was made with another version of the app. It is kept, but can’t be shown here.</p> : <>
          <Hues now={hueOf(things)} set={(c, k) => s.paint(c, k)} />
          {!words && <div class="looks" role="radiogroup" aria-label="Look">{LOOKS.map((l) => <button key={l} type="button" role="radio" aria-checked={!!one && one.kind !== 'group' && (one.look ?? 'matte') === l} onClick={() => s.look(l)}><i class={`ball is-${l}`} data-color={hueOf(things) ?? 'sky'} style={custom(hueOf(things))} />{LOOK_NAMES[l]}</button>)}</div>}
          {one?.kind === 'model' && one.color && <button type="button" class="quiet is-small" onClick={() => s.paint(null)}>Its own colours</button>}
        </>}
      </Part>
      {one && size && one.kind !== 'odd' && one.kind !== 'lamp' && (
        <Part title="Size">
          {one.kind === 'label' ? <Num label="Words" value={one.size} by={0.1} min={0.05} set={(v) => set('Size', (t) => (t.kind === 'label' ? { ...t, size: v } : t), 'words')} /> : <div class="nums">
            <Num label="Width" value={size[0]} by={by} min={0.01} set={(v) => s.size(id, 0, v)} />
            {one.kind === 'sketch' ? <><Num label="Length" value={size[1]} by={by} min={0.01} set={(v) => s.size(id, 1, v)} /><Num label="Height" value={one.pull} by={by} set={(v) => set('Pull', (t) => (t.kind === 'sketch' ? { ...t, pull: v } : t), 'pull')} /></>
              : <><Num label="Height" value={size[1]} by={by} min={0.01} set={(v) => s.size(id, 1, v)} />{free !== 'round' && <Num label="Depth" value={size[2]} by={by} min={0.01} set={(v) => s.size(id, 2, v)} />}</>}
          </div>}
          {isShape(one) && ['box', 'cylinder', 'cone', 'wedge'].includes(one.kind) && <Slide label="Round edges" value={Math.min(1, (one.edge ?? softEdge(one.size)) / (Math.min(...one.size) / 2))} min={0} max={1} set={(v) => set('Round edges', (t) => (isShape(t) ? { ...t, edge: round((v * Math.min(...t.size)) / 2) } : t), 'edge')} />}
          {one.kind === 'spring' && <><Slide label="Turns" value={roundsOf(one)} min={1} max={20} by={0.5} say={String(roundsOf(one))} set={(v) => set('Turns', (t) => ({ ...t, rounds: v }) as Thing, 'rounds')} /><Slide label="Wire" value={wireOf(one)} min={0.02} max={Math.min(one.size[0], one.size[2]) * 0.4} say={`${round(wireOf(one), 2)} cm`} set={(v) => set('Wire', (t) => ({ ...t, wire: round(v) }) as Thing, 'wire')} /></>}
          {one.kind === 'line' && <Slide label="Thickness" value={Math.min(2, one.width)} min={0.02} max={2} by={0.02} say={`${round(one.width, 2)} cm`} set={(v) => set('Thickness', (t) => (t.kind === 'line' ? { ...t, width: v } : t), 'width')} />}
          {one.kind === 'spun' && <Slide label="How far round" value={one.round} min={15} max={360} by={15} say={`${one.round}°`} set={(v) => set('How far round', (t) => (t.kind === 'spun' ? { ...t, round: v } : t), 'round')} />}
          {(one.kind === 'sketch' || one.kind === 'spun') && (one.kind === 'sketch' ? one.outline.length : one.profile.length) < 90 && <Switch label="Soft curves" on={!!one.soft} set={(v) => set('Soft curves', (t) => { const { soft: _, ...rest } = t as Extract<Thing, { kind: 'sketch' }>; return (v ? { ...rest, soft: true } : rest) as Thing; })} />}
          {one.kind === 'line' && !s.o.readOnly && <button type="button" class="quiet is-small" onClick={() => s.hands?.solidFrom(id)}><Icon name="pull" />Fill it and pull it up</button>}
        </Part>
      )}
      {one?.kind === 'lamp' && <Part title="Lamp"><Slide label="Brightness" value={one.power} min={0.1} max={4} by={0.1} set={(v) => set('Brightness', (t) => (t.kind === 'lamp' ? { ...t, power: v } : t), 'power')} /></Part>}
      {b && one?.kind !== 'odd' && (
        <Part title="Place">
          <div class="nums"><Num label="Across" value={middle(b)[0]} by={by} set={(v) => s.placeAt(0, v)} /><Num label="Up" value={b.min[1]} by={by} set={(v) => s.placeAt(1, v)} /><Num label="Deep" value={middle(b)[2]} by={by} set={(v) => s.placeAt(2, v)} /></div>
          {one && one.kind !== 'label' && one.kind !== 'lamp' && <div class="nums">{(['Tilt', 'Turn', 'Lean'] as const).map((l, i) => <Num key={l} label={l} unit="°" by={15} value={one.turn?.[i] ?? 0} set={(v) => set('Turn', (t) => { const n: Vec3 = [...(t.turn ?? [0, 0, 0])]; n[i] = v; return withTurn(t, n); }, `turn${i}`)} />)}</div>}
        </Part>
      )}
    </>
  );
}

const MOOD: Record<Light['mood'], string> = { studio: 'Studio', day: 'Day', evening: 'Evening', space: 'Space' }, BACKS: [Back, string][] = [['clear', 'Clear'], ['dark', 'Dark'], ['light', 'Light']];
function Whole({ s }: { s: Studio }) {
  const scene = s.scene.value, l = scene.light, light = (c: Partial<Light>, what: string, key = '') => s.set({ light: { ...l, ...c } }, what, key), h = s.habits.value;
  return (
    <>
      <Part title="Light">
        <div class="moods" role="radiogroup" aria-label="Light">{MOODS.map((m) => <button key={m} type="button" role="radio" aria-checked={l.mood === m} onClick={() => light({ mood: m }, 'Light')}><i class={`mood is-${m}`} />{MOOD[m]}</button>)}</div>
        <Slide label="Comes from" value={((l.angle % 360) + 360) % 360} min={0} max={359} by={1} say={`${Math.round(((l.angle % 360) + 360) % 360)}°`} set={(v) => light({ angle: v }, 'Light', 'angle')} />
        <Slide label="How high" value={l.height} min={8} max={90} by={1} say={`${Math.round(l.height)}°`} set={(v) => light({ height: v }, 'Light', 'height')} />
        <Slide label="Brightness" value={l.power} min={0.2} max={2} by={0.05} say={`${Math.round(l.power * 100)}%`} set={(v) => light({ power: v }, 'Light', 'power')} />
        <Switch label="Shadows" on={l.shadows} set={(v) => light({ shadows: v }, 'Shadows')} />
        <button type="button" class="quiet is-small" onClick={() => { const b = roomOf(s.now, s.now.things.map((t) => t.id)); s.use('select'); s.put([{ kind: 'lamp', at: [round(b ? b.max[0] + 1 : 2, 1), round(b ? b.max[1] + 1 : 4, 1), round(b ? b.max[2] + 1 : 2, 1)], power: 1, color: 'amber' }], 'Add a lamp'); }}><Icon name="lamp" />Add a lamp</button>
      </Part>
      <Part title="Drawing">
        <div class="row-2"><span>Behind it</span><Pick label="Behind the drawing" now={scene.back} options={BACKS} set={(back) => s.set({ back }, 'Background')} /></div>
        <Switch label="Lines on the edges" on={scene.lines} set={(lines) => s.set({ lines }, 'Lines on the edges')} />
      </Part>
      <Part title="Help while moving">
        <div class="row-2"><span>Steps</span><Pick label="Steps" now={String(h.step)} options={[['0', 'Off'], ['0.1', '0.1'], ['0.5', '0.5'], ['1', '1 cm']]} set={(v) => s.keep({ step: Number(v) })} /></div>
        <Switch label="Line up with other things" on={h.lines} set={(lines) => s.keep({ lines })} />
      </Part>
    </>
  );
}

function List({ s }: { s: Studio }) {
  const scene = s.now, picked = s.picked.value, [shut, setShut] = useState<Record<string, boolean>>({});
  const row = (t: Thing, deep: number): ComponentChildren => {
    const name = t.kind === 'label' ? t.text : t.name;
    const on = picked.includes(t.id), kids = t.kind === 'group' ? t.things : null, open = kids && !shut[t.id] && (picked.includes(t.id) || s.opened.value === t.id || kids.some((k) => picked.includes(k.id)));
    return (
      <li key={t.id} class={`${on ? 'is-on' : ''}${t.hidden ? ' is-hidden' : ''}`}>
        <div class="thing" style={{ paddingLeft: `${4 + deep * 14}px` }}>
          <button type="button" class="thing-pick" data-thing={t.id} aria-pressed={on} onClick={(e) => { if (s.tool.value.id !== 'select') s.use('select'); s.opened.value = deep ? find(s.now, t.id)?.path.at(-1) ?? null : null; s.pick(e.ctrlKey || e.shiftKey ? (on ? picked.filter((x) => x !== t.id) : [...picked, t.id]) : [t.id]); }} onDblClick={() => s.seeAll(true)} onPointerEnter={() => { s.under.value = t.id; }} onPointerLeave={() => { s.under.value = null; }}>
            <Icon name={ICONS[t.kind]} size={14} /><i class="dot" data-color={hueOf([t]) ?? undefined} style={custom(hueOf([t]))} /><span>{name}</span>{kids && <small>{kids.length}</small>}
          </button>
          {kids && <button type="button" class="tool is-tiny" aria-label={open ? `Close ${name}` : `Open ${name}`} aria-expanded={!!open} onClick={() => { if (open) setShut({ ...shut, [t.id]: true }); else { setShut({ ...shut, [t.id]: false }); s.pick([t.id]); } }}><Icon name={open ? 'down' : 'chevron'} size={12} /></button>}
          {t.kind !== 'odd' && !s.o.readOnly && <>
            <button type="button" class={`tool is-tiny${t.locked ? ' is-on' : ' is-quiet'}`} aria-pressed={!!t.locked} aria-label={t.locked ? `Unlock ${name}` : `Lock ${name}`} title={t.locked ? 'Unlock' : 'Lock'} onClick={() => s.flag('locked', !t.locked, [t.id])}><Icon name={t.locked ? 'lock' : 'open'} size={13} /></button>
            <button type="button" class={`tool is-tiny${t.hidden ? ' is-on' : ' is-quiet'}`} aria-pressed={!!t.hidden} aria-label={t.hidden ? `Show ${name}` : `Hide ${name}`} title={t.hidden ? 'Show' : 'Hide'} onClick={() => s.flag('hidden', !t.hidden, [t.id])}><Icon name={t.hidden ? 'hidden' : 'eye'} size={13} /></button>
          </>}
        </div>
        {open && kids && <ul>{kids.slice(0, 200).map((k) => row(k, deep + 1))}</ul>}
      </li>
    );
  };
  if (!scene.things.length) return null;
  return <Part title="Things"><ul class="things">{[...scene.things].reverse().slice(0, 400).map((t) => row(t, 0))}</ul>{scene.things.length > 400 && <p class="hint is-flush">The newest 400 of {scene.things.length}.</p>}</Part>;
}

export function Side({ s }: { s: Studio }) {
  return <aside class="studio-side" aria-label="Details">{!s.o.readOnly && <fieldset>{s.picked.value.length ? <Selected s={s} /> : <Whole s={s} />}</fieldset>}<List s={s} /></aside>;
}
