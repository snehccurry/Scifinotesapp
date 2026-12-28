// What someone sees who has never drawn in 3D: four ways to begin, each one movement of the hand, and four drawings to
// play with.
import type { ComponentChildren } from 'preact';
import type { ShapeKind } from './model';
import type { Studio, ToolId } from './state';
import { EXAMPLES } from './examples';

/** Small pictures of the movement: what the hand does, and what comes of it. */
const PICTURES: Record<string, ComponentChildren> = {
  shape: <><path class="p-soft" d="M22 40l20-10 20 10-20 10z" /><path class="p-line" d="M22 40V22l20-10 20 10v18L42 50zM22 22l20 10 20-10M42 32v18" /><path class="p-hand" d="M66 44l12 7-5 1.5-2.5 5z" /></>,
  pull: <><path class="p-soft" d="M20 44c4-9 14-9 20-6s16-1 22 5-6 9-20 9-26 0-22-8z" /><path class="p-line" d="M20 30c4-9 14-9 20-6s16-1 22 5-6 9-20 9-26 0-22-8zM20 30v14c-4 8 8 8 22 8s26-3 20-9V29" /><path class="p-hot" d="M41 24V7M35.5 12.5L41 7l5.5 5.5" /></>,
  spin: <><path class="p-hot" d="M42 6v50" /><path class="p-line" d="M42 12h8c5 8-4 12 0 19 3 6 13 8 9 20H42" /><path class="p-soft" d="M42 12h-8c-5 8 4 12 0 19-3 6-13 8-9 20h17z" /><path class="p-dash" d="M30 57c6 3 18 3 24 0" /></>,
  draw: <><path class="p-soft" d="M16 14l44-6v40l-44 8z" /><path class="p-line p-thick" d="M22 40c6-24 14-20 14-8s8 14 11 2 4-14 9-14" /><path class="p-hand" d="M57 19l12 7-5 1.5-2.5 5z" /></>,
};
export const STARTS: { id: ToolId; shape?: ShapeKind; name: string; text: string }[] = [
  { id: 'shape', shape: 'box', name: 'Place a shape', text: 'Click, or drag to size it' },
  { id: 'pull', name: 'Pull a sketch up', text: 'Draw round a shape' },
  { id: 'spin', name: 'Spin a line', text: 'Make a vase or a wheel' },
  { id: 'draw', name: 'Draw in the air', text: 'Lines that stand in space' },
];

export function Start({ s, open }: { s: Studio; open(id: string): void }) {
  return (
    <div class="start3d" role="group" aria-label="Ways to begin">
      <h2>What do you want to draw?</h2>
      <div class="starts">
        {STARTS.map((c) => <button key={c.id} type="button" onClick={() => s.use(c.id, c.shape)}><svg viewBox="0 0 84 62" aria-hidden="true">{PICTURES[c.id]}</svg><b>{c.name}</b><span>{c.text}</span></button>)}
      </div>
      <p>Or open an example: {EXAMPLES.map((e, i) => <>{i > 0 && ', '}<button key={e.id} type="button" onClick={() => open(e.id)}>{e.name}</button></>)}</p>
    </div>
  );
}

/** One line that says what to do next. */
export function hint(s: Studio, touch: boolean, small = false): string {
  if (s.o.readOnly) return 'Drag to look around. This drawing can’t be changed here.';
  if (s.said.value) return s.said.value;
  const t = s.tool.value, n = s.picked.value.length, busy = s.busy.value;
  switch (t.id) {
    case 'shape': return small && !busy ? (touch ? 'Tap to place it, or drag to size it.' : 'Click to place it, or drag to size it.') : busy ? 'Let go when it is as large as you like.' : touch ? 'Tap the ground, or a side of something. Drag to size it.' : 'Click the ground, or a side of something. Drag to size it.';
    case 'pull': return small ? 'Draw round a shape on the ground or on a side.' : s.outline.value === 'free' ? 'Draw round a shape on the ground, or on a side of something. It closes by itself.' : 'Press on the ground, or on a side of something, and drag.';
    case 'spin': return small ? 'Draw one side of a vase beside the yellow line.' : 'Draw one side of a vase beside the yellow line, from the bottom to the top.';
    case 'draw': return small ? 'Draw. The right button turns the view.' : { facing: 'Draw on the sheet in front of you. Turn the view and draw on: the sheet turns with you.', front: 'Draw on the upright sheet. Nearer and Further move it.', side: 'Draw on the sheet at the side. Nearer and Further move it.', ground: 'Draw on the flat sheet. Higher and Lower move it.', things: 'Draw right on the things.' }[s.drawOn.value];
    case 'label': return 'Click what the words are about.';
    case 'erase': return 'Drag over what should go.';
  }
  if (busy) return s.live.value ? 'Alt moves freely, without steps.' : '';
  if (s.opened.value && n) return 'You are inside a group. Esc goes back out.';
  if (n > 1) return `${n} things selected. Ctrl+G makes them one.`;
  if (n === 1) return { move: 'Drag it, or pull an arrow.', turn: 'Pull a ring to turn it.', size: 'Pull a square. The yellow one is the height.' }[s.mode.value];
  if (!s.now.things.length) return '';
  if (small) return touch ? 'Tap a thing, or drag to look around.' : 'Click a thing, or drag to look around.';
  return touch ? 'Tap a thing to change it. Drag beside it to look around. Two fingers come nearer.' : 'Click a thing to change it. Drag beside it to look around. The wheel comes nearer.';
}
