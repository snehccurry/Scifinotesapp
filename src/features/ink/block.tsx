// Ink in a page: its picture, with nothing behind it, so the ink stands among the words. And ink over a picture.
import { useState } from 'preact/hooks';
import { address, Caption, Card, isThere, shown, type Shown } from '../media/block';
import { alignOf, widthOf, type Crop } from '../media/maths';
import { showing, Widen } from '../media/picture';
import { inkOf, pictureOf } from './drawing';
import { openBlock } from './open';

export function InkBlock({ s }: { s: Shown }) {
  const e = s.embed.value, url = address(s, e.src);
  const [width, setWidth] = useState<number | null>(null), [wrong, setWrong] = useState(''), [seenAt, setSeen] = useState('');
  const wide = width ?? widthOf(e.data), bad = wrong === url, open = () => openBlock(s);
  s.keys.open = open;
  s.keys.enter = () => s.dom.querySelector<HTMLElement>('.media-card button, .widen')?.focus();
  s.dom.dataset.align = alignOf(e.data);
  s.dom.toggleAttribute('data-sized', wide !== null);
  s.dom.dataset.state = bad ? 'missing' : '';
  if (bad) {
    return (
      <Card icon="pen" title={e.alt || 'Ink drawing'} actions={[{ label: 'Open the drawing', run: open }, { label: 'Look again', run: () => void isThere(s).then((ok) => (ok ? setWrong('') : s.app.tell(`“${e.src}” is still missing.`, { tone: 'bad' }))) }, ...(s.ctx.editable ? [{ label: 'Remove', run: () => s.ctx.remove() }] : [])]}>
        The picture of this drawing is missing. Open the drawing, and it is made again.
      </Card>
    );
  }
  return (
    <div class="media-frame" style={{ width: wide === null ? '' : `${wide}%` }}>
      <div class={`media-sheet${seenAt === url ? '' : ' is-loading'}`} onPointerDown={(p) => { if (!p.button && !(p.target as Element).closest('.widen')) s.ctx.select(); }} onDblClick={(p) => { if (!(p.target as Element).closest('.widen')) open(); }}>
        <img src={`${url}#clear`} alt={e.alt || 'Ink drawing without a name'} draggable={false} decoding="async" crossOrigin="anonymous" onLoad={() => setSeen(url)} onError={() => setWrong(url)} />
        <Widen s={s} live={width} setLive={setWidth} />
      </div>
      <Caption s={s} label="Name of the drawing" />
    </div>
  );
}
/** The ink over a picture, cut the same way as the picture. */
export function InkOver({ s, crop }: { s: Shown; crop: Crop | null }) {
  const ink = inkOf(s.embed.value), [wrong, setWrong] = useState(''), url = ink ? address(s, pictureOf(ink)) : '';
  return ink && wrong !== url ? <img class="ink-over" src={url} alt="" draggable={false} decoding="async" crossOrigin="anonymous" style={{ objectViewBox: showing(crop) } as never} onError={() => setWrong(url)} /> : null;
}
const chosen = (kind: string) => (): Shown | null => { const n = document.querySelector(`.page:not([hidden]) .block.is-selected > .media.is-${kind}`); return (n && shown.get(n)) ?? null; };
export const chosenInk = chosen('ink'), chosenPicture = chosen('image');
