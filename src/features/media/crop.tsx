// Choosing the part of a picture that is shown. Only four numbers are written in the page: the file stays whole, so
// the rest can always be brought back.
import { signal } from '@preact/signals';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Dialog } from '../../app/Dialog';
import type { App } from '../../core/app';
import { address, setData, type Shown } from './block';
import { cropOf, dragCrop, tidyCrop, WHOLE, type Crop, type Handle } from './maths';

const of = signal<Shown | null>(null);
export function openCrop(s: Shown) {
  of.value = s;
  s.app.panel.value = 'media.crop';
}
const NAMES: Record<Handle, string> = { n: 'Top', s: 'Bottom', e: 'Right side', w: 'Left side', ne: 'Top right corner', nw: 'Top left corner', se: 'Bottom right corner', sw: 'Bottom left corner', move: 'The part that stays. Arrow keys move it' };

export function CropPanel({ app }: { app: App }) {
  const s = of.value!, [c, setC] = useState<Crop>(() => cropOf(s.embed.value.data) ?? WHOLE), [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const sheet = useRef<HTMLDivElement>(null), from = useRef<{ x: number; y: number; c: Crop } | null>(null), first = useRef<HTMLDivElement>(null);
  const close = () => { app.panel.value = null; };
  const save = () => { close(); setData(s, { crop: tidyCrop(c) }); };
  // Back to the picture, as soon as the panel no longer keeps the page from having the focus.
  useLayoutEffect(() => () => queueMicrotask(() => s.ctx.select()), []);
  useLayoutEffect(() => { if (size) first.current?.focus(); }, [size === null]);
  const whole = tidyCrop(c) === undefined;
  // A plain function, not a component: a new component on every draw would let go of the pointer.
  const part = (at: Handle) => (
    <div key={at} class={`crop-${at === 'move' ? 'part' : `handle is-${at}`}`} role="button" tabIndex={0} aria-label={NAMES[at]} ref={at === 'move' ? first : undefined}
      onPointerDown={(p) => { if (p.button) return; p.stopPropagation(); p.currentTarget.setPointerCapture(p.pointerId); from.current = { x: p.clientX, y: p.clientY, c }; }}
      onPointerMove={(p) => { const f = from.current, r = sheet.current!.getBoundingClientRect(); if (f && p.currentTarget.hasPointerCapture(p.pointerId)) setC(dragCrop(f.c, at, ((p.clientX - f.x) / r.width) * 100, ((p.clientY - f.y) / r.height) * 100)); }}
      onPointerUp={() => { from.current = null; }}
      onKeyDown={(k) => {
        const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k.key];
        if (k.key === 'Enter') { k.preventDefault(); return save(); }
        if (!d) return;
        k.preventDefault();
        const by = k.shiftKey ? 5 : 1;
        setC(dragCrop(c, at, d[0] * by, d[1] * by));
      }} />
  );
  const [x, y, w, h] = c;
  return (
    <Dialog title="Crop the picture" onClose={close} wide class="is-crop" focusInside>
      <div class="crop-room">
        <div class="crop-sheet" ref={sheet}>
          <img src={address(s, s.embed.value.src)} alt="" draggable={false} onLoad={(l) => setSize({ w: l.currentTarget.naturalWidth, h: l.currentTarget.naturalHeight })} />
          {size && <>
            <div class="crop-out" style={{ clipPath: `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${x}% ${y}%, ${x + w}% ${y}%, ${x + w}% ${y + h}%, ${x}% ${y + h}%, ${x}% ${y}%)` }} />
            <div class="crop-box" style={{ left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%` }}>
              {(['move', 'nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const).map(part)}
            </div>
          </>}
        </div>
      </div>
      <div class="dialog-buttons">
        <p class="hint is-flush grow">{size && `${Math.round((size.w * w) / 100)} × ${Math.round((size.h * h) / 100)} pixels. `}The file itself stays whole.</p>
        <button type="button" class="quiet" disabled={whole} onClick={() => setC(WHOLE)}>Whole picture</button>
        <button type="button" class="quiet" onClick={close}>Cancel</button>
        <button type="button" class="solid" onClick={save}>Save</button>
      </div>
    </Dialog>
  );
}
