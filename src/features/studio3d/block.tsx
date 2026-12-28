// A 3D drawing in a page: its picture, like any other picture, until someone wants to look around it or to draw on.
import type { ComponentType } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { Icon } from '../../app/Icon';
import { address, Caption, Card, isThere, shown, type Shown } from '../media/block';
import { openHistory } from '../history';
import { alignOf, widthOf } from '../media/maths';
import { Widen } from '../media/picture';
import { readText } from './drawing';
import { readScene } from './file';
import type { Scene } from './model';
import { drawingOf, openStudio } from './open';

export const openBlock = (s: Shown) => openStudio(s.app, { page: s.ctx.page.ref(), file: drawingOf(s.embed.value), src: s.embed.value.src, name: s.embed.value.alt, readOnly: !s.ctx.editable });

type LiveView = ComponentType<Parameters<typeof import('./live').Live>[0]>;
export function SceneBlock({ s }: { s: Shown }) {
  const e = s.embed.value, url = address(s, e.src), img = useRef<HTMLImageElement>(null);
  const [width, setWidth] = useState<number | null>(null), [wrong, setWrong] = useState(''), [seenAt, setSeen] = useState(''), [dots, setDots] = useState({ url: '', n: 0 }), [live, setLive] = useState<{ View: LiveView; scene: Scene } | null>(null), asked = useRef(false);
  const wide = width ?? widthOf(e.data), bad = wrong === url, open = () => openBlock(s);
  const around = async () => {
    if (asked.current || live) return;
    asked.current = true;
    try {
      const [{ Live: View }, text] = await Promise.all([import('./live'), readText(s.app.storage, s.ctx.page.ref(), drawingOf(s.embed.value))]);
      if (s.dom.isConnected) setLive({ View, scene: readScene(text).scene });
    } catch (x) { s.app.tell(s.app.words(x), { tone: 'bad' }); }
    asked.current = false;
  };
  const stop = (why?: string) => { setLive(null); if (why) s.app.tell(why, { tone: 'bad' }); };
  s.keys.open = open;
  s.keys.enter = () => s.dom.querySelector<HTMLElement>('.scene-look, .media-card button, .widen')?.focus();
  s.dom.dataset.align = alignOf(e.data);
  s.dom.toggleAttribute('data-sized', wide !== null);
  s.dom.dataset.state = bad ? 'missing' : '';
  if (bad) {
    return (
      <Card icon="cube" title={e.alt || '3D drawing'} actions={[{ label: 'Open the drawing', run: open }, { label: 'Look again', run: () => void isThere(s).then((ok) => (ok ? setWrong('') : s.app.tell(`“${e.src}” is still missing.`, { tone: 'bad' }))) }, ...(s.ctx.editable ? [{ label: 'Remove', run: () => s.ctx.remove() }] : [])]}>
        The picture of this drawing is missing. Open the drawing, and it is made again.
      </Card>
    );
  }
  // Pictures this small are a sign, see drawing.ts.
  if (dots.url === url && dots.n < 3) {
    const more = s.ctx.editable ? [{ label: 'Earlier versions', run: () => openHistory(s.app, s.ctx.page.ref(), drawingOf(e)) }, { label: 'Remove', run: () => s.ctx.remove() }] : [];
    return <Card icon="cube" fine={dots.n === 2} title={e.alt || '3D drawing'} actions={[{ label: 'Open the drawing', run: open }, ...more]}>{dots.n === 2 ? 'This drawing is empty.' : 'The picture of this drawing could not be made. Open the drawing, and it is made again.'}</Card>;
  }
  return (
    <div class="media-frame" style={{ width: wide === null ? '' : `${wide}%` }}>
      <div class={`media-sheet${seenAt === url ? '' : ' is-loading'}${live ? ' is-live' : ''}`} onPointerDown={(p) => { if (!p.button && !(p.target as Element).closest('.widen, .scene-look, .scene-live')) s.ctx.select(); }} onDblClick={(p) => { if (!(p.target as Element).closest('.widen, .scene-look')) open(); }}>
        <img ref={img} src={url} alt={e.alt || '3D drawing without a caption'} draggable={false} decoding="async" crossOrigin="anonymous" onLoad={(p) => { setSeen(url); setDots({ url, n: p.currentTarget.naturalWidth }); }} onError={() => setWrong(url)} />
        {live && <live.View app={s.app} page={() => s.ctx.page.ref()} scene={live.scene} onClose={stop} onOpen={() => { stop(); open(); }} />}
        {s.ctx.editable && !live && <button type="button" class="scene-look" tabIndex={-1} title="Turn it with the mouse, here in the page" onMouseDown={(p) => p.preventDefault()} onClick={() => void around()} onKeyDown={(k) => { if (k.key === 'Escape') { k.preventDefault(); k.stopPropagation(); s.ctx.select(); } }}><Icon name="cube" /><span>Look around</span></button>}
        {live && <span class="scene-tip">Drag to turn. Esc to stop.</span>}
        {!live && <Widen s={s} live={width} setLive={setWidth} />}
      </div>
      <Caption s={s} label="Name of the drawing" />
    </div>
  );
}
/** The drawing that is selected on the page in front, for the keyboard. */
export const chosenScene = (): Shown | null => { const n = document.querySelector('.page:not([hidden]) .block.is-selected > .media.is-scene'); return (n && shown.get(n)) ?? null; };
