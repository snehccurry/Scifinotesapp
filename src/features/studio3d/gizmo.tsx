// The handles over the drawing: arrows, rings and squares to pull at, the lines that show what is in line, and the
// little ball that turns the view. Every handle is also a control for the keyboard.
import { Icon } from '../../app/Icon';
import { showMenu, type MenuItem } from '../../app/Menu';
import { axes, onScreen, orbit, perPixel, type Side, type View } from './camera';
import { add, dot, middle, put as putIn, quatOf, round, sheetTurn, sizeOf, spin, times, type Vec2, type Vec3 } from './maths';
import type { Drag, Hands } from './hands';
import { find, LOOKS, own, placeOf, room, roomOf, stretches, type Thing } from './model';
import { Studio } from './state';

export const CORNER = 74;
const HUES = ['rose', 'lime', 'sky'] as const, WAYS = ['left and right', 'up and down', 'to and from you'] as const;
const step = (e: KeyboardEvent) => ({ ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 } as Record<string, number>)[e.key] ?? 0;

export function Gizmo({ s, hands }: { s: Studio; hands: Hands }) {
  const v = s.view.value, { w, h } = s.screen.value, scr = { w, h }, scene = s.scene.value, ids = s.picked.value.filter((id) => find(scene, id)), t = s.tool.value, busy = s.busy.value;
  const on = (p: Vec3) => onScreen(v, scr, p), at2 = (p: Vec3): Vec2 => { const q = on(p); return [round(q.x, 1), round(q.y, 1)]; };
  const hold = (make: (e: PointerEvent) => Drag | null) => (e: PointerEvent) => { if (e.button) return; e.preventDefault(); e.stopPropagation(); s.stage?.stop(); hands.begin(make(e), e); };
  const guides = s.guides.value.map((g, i) => { const [a, b] = [at2(g.from), at2(g.to)]; return <line key={`g${i}`} class="g-guide" x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />; });
  const parts: preact.JSX.Element[] = [];
  const box = t.id === 'select' && ids.length ? roomOf(scene, ids) : null, free = !s.o.readOnly && ids.some((id) => !find(scene, id)!.thing.locked), mode = s.mode.value;
  if (box && free) {
    const mid = middle(box), size = sizeOf(box), px = perPixel(v, scr, mid), back = axes(v).back, single = ids.length === 1 ? find(scene, ids[0])! : null;
    const arrow = (key: string, from: Vec3, dir: Vec3, hue: string, label: string, begin: (e: PointerEvent) => Drag | null, keys: (n: number, small: boolean) => void, big = false) => {
      const a = at2(from), b = at2(add(from, times(dir, px * (big ? 46 : 40)))), l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l < 13) return; // it points at the person: there is nothing to pull along
      const u: Vec2 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], k = big ? 1.35 : 1, tip: Vec2 = [b[0] + u[0] * 11 * k, b[1] + u[1] * 11 * k], n: Vec2 = [-u[1] * 6 * k, u[0] * 6 * k];
      parts.push(
        <g key={key} class={`g-arrow${big ? ' is-big' : ''}`} data-color={hue} data-handle={key} role="slider" tabIndex={0} aria-label={label} aria-valuenow={0} aria-valuetext="Arrow keys move it" onPointerDown={hold(begin) as never}
          onKeyDown={(e) => { const d = step(e); if (d) { e.preventDefault(); e.stopPropagation(); keys(d, e.shiftKey); } }}>
          <line class="g-hit" x1={a[0]} y1={a[1]} x2={tip[0]} y2={tip[1]} />
          <line class="g-line" x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />
          <path class="g-tip" d={`M${tip[0]} ${tip[1]}L${b[0] + n[0]} ${b[1] + n[1]}L${b[0] - n[0]} ${b[1] - n[1]}Z`} />
        </g>,
      );
    };
    const small = (n: number, fine: boolean) => n * (fine ? 0.1 : s.habits.value.step || 0.1);
    const sketch = single?.thing.kind === 'sketch' ? single : null;
    if (sketch && !sketch.thing.locked && sketch.thing.kind === 'sketch') {
      const k = sketch.thing, n = spin(sketch.outer.q, spin(placeOf(k).q, [0, 0, 1])), top = putIn(sketch.outer, putIn(placeOf(k), [0, 0, Math.max(k.pull, 0.05)]));
      arrow('pull', add(top, times(n, px * 5)), n, 'amber', 'Pull it higher or lower', (e) => hands.pulling(k.id, hands.point(e)), (d, f) => s.change(k.id, 'Pull', (x) => (x.kind === 'sketch' ? { ...x, pull: round(x.pull + small(d, f)) } : x), `pull${k.id}`), true);
    }
    const straightUp = sketch && Math.abs(spin(placeOf(sketch.thing).q, [0, 0, 1])[1]) > 0.9;
    if (mode === 'move') for (const i of [0, 1, 2] as const) {
      if (i === 1 && straightUp && !busy) { // the yellow arrow is there already: this one goes beside it
        const dir: Vec3 = [0, 1, 0], r = axes(v).right;
        arrow('move1', add([mid[0], box.max[1], mid[2]], times(r, size[0] / 2 + px * 26)), dir, HUES[i], `Move ${WAYS[i]}`, (e) => hands.sliding(i, mid, hands.point(e)), (d, f) => s.nudge([0, small(d, f), 0]));
        continue;
      }
      const dir: Vec3 = [0, 0, 0], sign = i === 1 ? 1 : Math.sign(back[i]) || 1;
      dir[i] = sign;
      arrow(`move${i}`, add(mid, times(dir, size[i] / 2 + px * 7)), dir, HUES[i], `Move ${WAYS[i]}`, (e) => hands.sliding(i, mid, hands.point(e)), (d, f) => { const by: Vec3 = [0, 0, 0]; by[i] = small(d, f) * sign; s.nudge(by); });
    }
    if (mode === 'turn' && !(single && ['label', 'lamp'].includes(single.thing.kind))) for (const i of [0, 2, 1] as const) {
      const axis: Vec3 = [0, 0, 0]; axis[i] = 1;
      const q = quatOf(sheetTurn(axis)), r = Math.max(Math.hypot(...size) / 2, px * 34) + px * (i === 1 ? 14 : 8), X = spin(q, [1, 0, 0]), Y = spin(q, [0, 1, 0]);
      const line = Array.from({ length: 73 }, (_, k) => { const a = (k / 72) * 2 * Math.PI; return { at: add(mid, add(times(X, Math.cos(a) * r), times(Y, Math.sin(a) * r))) }; });
      const d = (keep: (p: Vec3) => boolean) => { let s_ = '', pen = false; for (const { at } of line) { const ok = keep(at), p = at2(at); s_ += ok ? `${pen ? 'L' : 'M'}${p[0]} ${p[1]}` : ''; pen = ok; } return s_; };
      const front = (p: Vec3) => dot([p[0] - mid[0], p[1] - mid[1], p[2] - mid[2]], back) >= -1e-6;
      parts.push(
        <g key={`turn${i}`} class="g-ring" data-color={HUES[i]} data-handle={`turn${i}`} role="slider" tabIndex={0} aria-label={['Tilt forward and back', 'Turn round', 'Tilt to the side'][i]} aria-valuenow={0} aria-valuetext="Arrow keys turn it by 15 degrees" onPointerDown={hold((e) => hands.rotating(axis, mid, hands.point(e))) as never}
          onKeyDown={(e) => { const k = step(e); if (k) { e.preventDefault(); e.stopPropagation(); s.turnBy(axis, k * (e.shiftKey ? 1 : 15)); } }}>
          <path class="g-hit" d={d(front)} /><path class="g-line is-far" d={d(() => true)} /><path class="g-line" d={d(front)} />
        </g>,
      );
    }
    if (mode === 'size') {
      const how = single ? stretches(single.thing) : 'all';
      if (single && (how === 'free' || how === 'round') && !single.thing.locked) {
        const th = single.thing, b = own(th), p = placeOf(th), c = middle(b), e = sizeOf(b);
        for (const i of [0, 1, 2] as const) {
          if (th.kind === 'sketch' && i === 2) continue;
          const dir: Vec3 = [0, 0, 0]; dir[i] = 1;
          const out = spin(single.outer.q, spin(p.q, dir)), sign = i === 1 && th.kind !== 'sketch' ? 1 : dot(out, back) >= 0 ? 1 : -1;
          if (how === 'round' && i === 2) continue;
          const face = putIn(single.outer, putIn(p, add(c, times(dir, (sign * e[i]) / 2)))), q = at2(add(face, times(out, sign * px * 9)));
          parts.push(
            <g key={`size${i}`} class="g-square" data-color={i === 1 ? 'amber' : HUES[i]} data-handle={`size${i}`} role="slider" tabIndex={0} aria-label={['Width', 'Height', 'Depth'][i]} aria-valuenow={round(e[i], 2)} aria-valuetext={`${round(e[i], 2)} centimetres`} onPointerDown={hold((ev) => hands.stretching(th.id, i, sign, hands.point(ev))) as never}
              onKeyDown={(ev) => { const k = step(ev); if (k) { ev.preventDefault(); ev.stopPropagation(); s.size(th.id, i, Math.max(0.05, e[i] + small(k, ev.shiftKey))); } }}>
              <circle class="g-hit" cx={q[0]} cy={q[1]} r={15} /><rect class="g-tip" x={q[0] - 6} y={q[1] - 6} width={12} height={12} rx={2} />
            </g>,
          );
        }
      }
      const c = corner2(box, at2);
      parts.push(
        <g key="scale" class="g-square is-all" data-handle="scale" role="slider" tabIndex={0} aria-label="Everything larger or smaller" aria-valuenow={100} aria-valuetext="Arrow keys change the size" onPointerDown={hold((e) => hands.scaling(hands.point(e))) as never}
          onKeyDown={(e) => { const k = step(e); if (k) { e.preventDefault(); e.stopPropagation(); s.grow(k > 0 ? 1.1 : 1 / 1.1); } }}>
          <circle class="g-hit" cx={c[0]} cy={c[1]} r={15} /><circle class="g-tip" cx={c[0]} cy={c[1]} r={7} />
        </g>,
      );
    }
  }
  const labels = ids.flatMap((id) => { const f = find(scene, id)!; if (f.thing.kind !== 'label' || !s.stage) return []; const p = at2(putIn(f.outer, f.thing.at)), k = perPixel(v, scr, putIn(f.outer, f.thing.at)), [a, b] = s.stage.plate(f.thing); return [<rect key={id} class="g-label" x={p[0] - a / k - 3} y={p[1] - b / k - 3} width={(a / k) * 2 + 6} height={(b / k) * 2 + 6} rx={5} />]; });
  const pen = t.id === 'draw' && s.magnetAt.value ? at2(s.magnetAt.value) : null, m = s.box.value;
  return (
    <>
      <svg class="gizmo" width={w} height={h}>
        {guides}{labels}{!busy || parts.length < 2 ? parts : parts.filter((p) => String(p.key) === s.held.value)}
        {pen && <circle class="g-magnet" cx={pen[0]} cy={pen[1]} r={7} />}
        {m && <rect class="g-box" x={m.x} y={m.y} width={m.w} height={m.h} />}
      </svg>
      {box && !busy && !s.o.readOnly && <Mini s={s} at={barPlace(box, at2, scr, !!parts.length)} ids={ids} />}
      {s.read.value && <output class="g-read" style={{ left: `${Math.min(s.read.value.x + 16, w - 90)}px`, top: `${Math.max(s.read.value.y - 34, 4)}px` }}>{s.read.value.text}</output>}
    </>
  );
}
type B = NonNullable<ReturnType<typeof room>>;
const all = (b: B, at2: (p: Vec3) => Vec2) => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => at2([i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]]));
const corner2 = (b: B, at2: (p: Vec3) => Vec2): Vec2 => { const c = all(b, at2); return [Math.max(...c.map((p) => p[0])) + 13, Math.min(...c.map((p) => p[1])) - 5]; };
function barPlace(b: B, at2: (p: Vec3) => Vec2, s: { w: number; h: number }, handles: boolean): Vec2 {
  const c = all(b, at2), top = Math.min(...c.map((p) => p[1])) - (handles ? 78 : 20), low = Math.max(...c.map((p) => p[1])) + (handles ? 64 : 20), mid = (Math.min(...c.map((p) => p[0])) + Math.max(...c.map((p) => p[0]))) / 2;
  const y = top > 60 ? top : low < s.h - 74 ? low : 60;
  return [mid, y];
}

/** The small bar over what is selected. */
function Mini({ s, at, ids }: { s: Studio; at: Vec2; ids: string[] }) {
  const things = ids.map((id) => find(s.now, id)?.thing).filter((t): t is Thing => !!t), locked = things.every((t) => t.locked), one = things.length === 1 ? things[0] : null, words = things.every((t) => t.kind === 'label' || t.kind === 'lamp'), hue = hueOf(things), w = 306;
  if (!things.length) return null;
  const Do = ({ icon, label, on, run }: { icon: Parameters<typeof Icon>[0]['name']; label: string; on?: boolean; run(e: MouseEvent): void }) => <button type="button" class={`tool${on ? ' is-on' : ''}`} aria-pressed={on} aria-label={label} title={label} onClick={run}><Icon name={icon} /></button>;
  const more = (e: MouseEvent) => showMenu(e.currentTarget as HTMLElement, 'More', selectionMenu(s));
  return (
    <div class="bar mini" role="toolbar" aria-label="What is selected" style={{ left: `${Math.round(Math.max(6, Math.min(at[0] - w / 2, s.screen.value.w - w - 6)))}px`, top: `${Math.round(at[1] - 17)}px` }}>
      {locked ? <><span class="mini-word"><Icon name="lock" />Locked</span><button type="button" class="quiet" onClick={() => s.flag('locked', false)}>Unlock</button></> : <>
        <Do icon="arrows" label="Move  (M)" on={s.mode.value === 'move'} run={() => { s.mode.value = 'move'; }} />
        {!words && <Do icon="turn" label="Turn  (R)" on={s.mode.value === 'turn'} run={() => { s.mode.value = 'turn'; }} />}
        <Do icon="resize" label="Size  (S)" on={s.mode.value === 'size'} run={() => { s.mode.value = 'size'; }} />
        <i class="bar-line" />
        <button type="button" class="tool mini-hue" aria-label="Colour" title="Colour" aria-haspopup="menu" onClick={(e) => showMenu(e.currentTarget, 'Colour', [{ colors: ['cyan', 'sky', 'violet', 'rose', 'amber', 'lime', 'white', 'grey', 'ink'], now: hue ?? null, pick: (c) => { if (c || one?.kind === 'model') s.paint(c); } }])}><i class={`dot${hue ? '' : ' is-mixed'}`} data-color={hue} style={custom(hue)} /></button>
        <Do icon="copy" label="Copy  (Ctrl+D)" run={() => s.duplicate()} />
        <Do icon="ground" label="Put it down on what is below  (D)" run={() => s.drop()} />
        <Do icon="trash" label="Delete" run={() => s.delete()} />
      </>}
      <Do icon="more" label="More" run={more} />
    </div>
  );
}
export const custom = (c: string | undefined) => (c?.startsWith('#') ? { '--tag': c } : undefined);
/** The colour that everything here shares. */
export function hueOf(things: Thing[]): string | undefined {
  const l = new Set<string>(), go = (t: Thing) => { if (t.kind === 'group') t.things.forEach(go); else if (t.color) l.add(t.color); };
  things.forEach(go);
  return l.size === 1 ? [...l][0] : undefined;
}
const LOOK_NAMES = { matte: 'Matte', shiny: 'Shiny', metal: 'Metal', glass: 'Glass', glow: 'Glowing' } as const;
export function selectionMenu(s: Studio): MenuItem[] {
  const ids = s.picked.value, things = ids.map((id) => find(s.now, id)?.thing).filter((t): t is Thing => !!t), one = things.length === 1 ? things[0] : null, locked = things.every((t) => t.locked);
  if (!things.length) return [];
  return [
    ...(one?.kind === 'label' ? [{ label: 'Change the words', icon: 'rename' as const, keys: 'Enter', run: () => s.hands?.retype(one.id) }] : []),
    ...(one?.kind === 'line' ? [{ label: 'Fill it and pull it up', icon: 'pull' as const, run: () => void s.hands?.solidFrom(one.id) }] : []),
    ...(things.length > 1 ? [{ label: 'Group', icon: 'group' as const, keys: 'Ctrl+G', run: () => s.group() }] : []),
    ...(things.some((t) => t.kind === 'group') ? [{ label: 'Ungroup', icon: 'group' as const, keys: 'Ctrl+Shift+G', run: () => s.ungroup() }] : []),
    'line',
    ...LOOKS.map((l) => ({ label: LOOK_NAMES[l], checked: one ? (one.look ?? 'matte') === l && one.kind !== 'group' : undefined, run: () => s.look(l) })),
    'line',
    { label: 'Look at it', icon: 'search', keys: 'F', run: () => s.seeAll(true) },
    { label: locked ? 'Unlock' : 'Lock', icon: locked ? 'open' : 'lock', run: () => s.flag('locked', !locked) },
    { label: 'Hide', icon: 'hidden', keys: 'H', run: () => s.flag('hidden', true) },
    'line',
    { label: 'Delete', icon: 'trash', keys: 'Delete', danger: true, off: locked, run: () => s.delete() },
  ];
}

const ENDS: { dir: Vec3; side: Side; name: string; hue: string; letter: string }[] = [
  { dir: [0, 0, 1], side: 'front', name: 'Front', hue: 'sky', letter: 'F' }, { dir: [0, 0, -1], side: 'back', name: 'Back', hue: 'sky', letter: '' },
  { dir: [1, 0, 0], side: 'right', name: 'Right side', hue: 'rose', letter: 'R' }, { dir: [-1, 0, 0], side: 'left', name: 'Left side', hue: 'rose', letter: '' },
  { dir: [0, 1, 0], side: 'top', name: 'Top', hue: 'lime', letter: 'T' }, { dir: [0, -1, 0], side: 'below', name: 'From below', hue: 'lime', letter: '' },
];
/** Shows which way you look. Drag it to turn, or press a letter to look straight at that side. */
export function ViewBall({ s }: { s: Studio }) {
  const v: View = s.view.value, a = axes(v), R = CORNER / 2 - 11, from = { x: 0, y: 0, id: -1, moved: false };
  const ends = ENDS.map((e) => ({ ...e, x: dot(e.dir, a.right) * R, y: -dot(e.dir, a.up) * R, z: dot(e.dir, a.back) })).sort((p, q) => p.z - q.z);
  return (
    <svg class="view-ball" width={CORNER} height={CORNER} viewBox={`${-CORNER / 2} ${-CORNER / 2} ${CORNER} ${CORNER}`} role="group" aria-label="Look from"
      onPointerDown={(e) => { Object.assign(from, { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false }); s.ball = from; }}
      onPointerMove={(e) => { const b = s.ball; if (!b || b.id !== e.pointerId) return; if (!b.moved && Math.hypot(e.clientX - b.x, e.clientY - b.y) < 4) return; b.moved = true; e.currentTarget.setPointerCapture(e.pointerId); s.stage?.setView(orbit(s.stage.view, (e.clientX - b.x) * 2, (e.clientY - b.y) * 2)); b.x = e.clientX; b.y = e.clientY; }}
      onPointerUp={() => { s.ball = null; }} onPointerCancel={() => { s.ball = null; }}>
      <circle class="ball-back" r={CORNER / 2 - 1} />
      {ends.map((e) => <line key={`l${e.side}`} class="ball-line" data-color={e.hue} x1={0} y1={0} x2={round(e.x, 1)} y2={round(e.y, 1)} style={{ opacity: e.letter ? 1 : 0 }} />)}
      {ends.map((e) => (
        <g key={e.side} class={`ball-end${e.letter ? '' : ' is-far'}`} data-color={e.hue} role="button" tabIndex={-1} aria-label={e.name} onClick={() => s.side(e.side)}>
          <title>{e.name}</title><circle cx={round(e.x, 1)} cy={round(e.y, 1)} r={e.letter ? 8.5 : 5} />{e.letter && <text x={round(e.x, 1)} y={round(e.y, 1)}>{e.letter}</text>}
        </g>
      ))}
    </svg>
  );
}
