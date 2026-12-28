// The bar over a selected picture, video or sound.
import { signal } from '@preact/signals';
import { NodeSelection } from '@tiptap/pm/state';
import { Float } from '../../app/Float';
import { Icon, type IconName } from '../../app/Icon';
import { showMenu, type MenuItem } from '../../app/Menu';
import { front } from '../../app/PageView';
import type { App } from '../../core/app';
import type { EditorHooks } from '../../editor/hooks';
import { isRich } from '../../editor/rich/rich';
import { address, openElsewhere, setData, showFile, type Shown } from './block';
import { openCrop } from './crop';
import { alignOf, cropOf, stepWidth, widthOf } from './maths';
import { layersOf } from './over';
import { wideNow } from './picture';
import { players } from './player';
import { openView, shownAt } from './view';

/** What other kinds of block have in this bar: a drawing can be opened, and has a name instead of a caption. */
export const barFor = new Map<string, (s: Shown) => { name: string; caption: string; open: { icon: IconName; label: string; run(): void }; more?: MenuItem[] }>();

/** More buttons in the bar over a picture. */
export const pictureTools: ((s: Shown) => { icon: IconName; label: string; on?: boolean; run(): void; more?: MenuItem[] })[] = [];

const chosen = signal<{ s: Shown; seen: number } | null>(null);
let seen = 0;

export function barHooks(): EditorHooks {
  return {
    change(ed, why) {
      if (!isRich(ed)) return;
      if (why === 'left') {
        // The keyboard may have gone to the block's own buttons, or to a menu of this bar: then it stays.
        setTimeout(() => {
          const s = chosen.value?.s, at = document.activeElement;
          if (s && !s.dom.contains(at) && !at?.closest('.menu, dialog') && !(ed.editor.isDestroyed ? false : ed.editor.view.hasFocus())) chosen.value = null;
        }, 0);
        return;
      }
      const sel = ed.editor.state.selection, s = ed.editor.isEditable && sel instanceof NodeSelection && sel.node.type.name === 'embed' ? shownAt(ed.editor.view, sel.from) : null;
      if (s || chosen.value) chosen.value = s ? { s, seen: ++seen } : null;
    },
  };
}

/** The part of a picture that is shown, for other programs. */
async function copyPicture(s: Shown) {
  try {
    const img = s.dom.querySelector('img')!, c = document.createElement('canvas'), [x, y, w, h] = cropOf(s.embed.value.data) ?? [0, 0, 100, 100];
    const read = async (src: string) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.src = src; await i.decode(); return i; };
    // Ink alone is copied as it is made for other apps, with paper behind it.
    const whole = await read(img.src.replace(/#clear$/, '')), W = whole.naturalWidth || 1200, H = whole.naturalHeight || 800, all = [whole];
    for (const n of layersOf(s.embed.value)) all.push(await read(address(s, n)));
    [c.width, c.height] = [Math.max(1, Math.round((W * w) / 100)), Math.max(1, Math.round((H * h) / 100))];
    for (const i of all) c.getContext('2d')!.drawImage(i, (-W * x) / 100, (-H * y) / 100, W, H);
    const blob = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('This picture is too big to copy.'))), 'image/png'));
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    s.app.tell('Copied. Paste it in any app.');
  } catch (e) {
    s.app.tell(s.app.words(e), { tone: 'bad' });
  }
}

const Do = ({ icon, label, on, menu, run }: { icon: IconName; label: string; on?: boolean; menu?: boolean; run(e: MouseEvent): void }) => (
  <button type="button" class={`tool${on ? ' is-on' : ''}`} tabIndex={-1} aria-pressed={on} aria-haspopup={menu ? 'menu' : undefined} aria-label={label} title={label} onMouseDown={(e) => e.preventDefault()} onClick={run}><Icon name={icon} /></button>
);

export function MediaBar({ app }: { app: App }) {
  const c = chosen.value, ed = front(app);
  if (!c || !isRich(ed) || ed.editor !== c.s.ctx.editor || !c.s.dom.isConnected || c.s.dom.dataset.state || !c.s.ctx.editable) return null;
  const { s } = c, e = s.embed.value, picture = e.type === 'image', sound = e.type === 'audio', side = alignOf(e.data), player = players.get(s), extra = barFor.get(e.type)?.(s), tools = picture ? pictureTools.map((f) => f(s)) : [];
  if (!picture && !player && !extra) return null; // it is being recorded
  const at = () => {
    const r = s.dom.querySelector('.media-frame')?.getBoundingClientRect(), view = s.dom.closest('.page-scroll')?.getBoundingClientRect();
    if (!r || !view) return r;
    const top = Math.min(Math.max(r.top, view.top + 46), r.bottom); // a tall picture: the bar stays where it can be seen
    return new DOMRect(r.left, top, r.width, r.bottom - top);
  };
  const widen = (by: 1 | -1) => setData(s, { width: stepWidth(widthOf(e.data) ?? wideNow(s.dom), by) });
  const caption = () => { s.naming.value = true; };
  const more = (m: MouseEvent) => {
    const items: MenuItem[] = [
      ...(sound ? [] : [{ label: 'As wide as the page', checked: widthOf(e.data) === 100, run: () => setData(s, { width: 100 }) }, { label: 'Its own size', checked: widthOf(e.data) === null, run: () => setData(s, { width: undefined }) }, 'line' as const]),
      ...(extra?.more ?? []), ...tools.flatMap((t) => t.more ?? []),
      ...(picture || extra ? [
        { label: 'Copy picture', icon: 'copy' as const, run: () => void copyPicture(s) },
        ...(cropOf(e.data) ? [{ label: 'Show the whole picture', icon: 'picture' as const, run: () => setData(s, { crop: undefined }) }] : []),
      ] : []),
      ...(player?.hasPicture() ? [
        { label: 'Save this moment as a picture', icon: 'camera' as const, run: () => void player.capture() },
        { label: 'Use this moment as the cover', icon: 'picture' as const, run: () => void player.cover() },
        ...(e.data.poster ? [{ label: 'Remove the cover', run: () => setData(s, { poster: undefined }) }] : []),
      ] : []),
      'line',
      { label: 'Open in another app', icon: 'outside', run: () => openElsewhere(s) },
      { label: 'Show in File Explorer', icon: 'folder', run: () => showFile(s) },
      { label: 'Files of this page', icon: 'files', run: () => { s.app.panel.value = 'media.files'; } },
      'line',
      { label: 'Remove from the page', icon: 'close', keys: 'Delete', danger: true, run: () => s.ctx.remove() },
    ];
    showMenu(m.currentTarget as HTMLElement, 'More', items);
  };
  return (
    <Float key={e.src} at={at} class="bar media-bar" role="toolbar" label={extra ? extra.name : picture ? 'Picture' : sound ? 'Sound' : 'Video'}>
      {!sound && <>
        {(['left', 'center', 'right'] as const).map((a) => <Do key={a} icon={a} label={{ left: 'On the left', center: 'In the middle', right: 'On the right' }[a]} on={side === a} run={() => setData(s, { align: a === 'left' ? undefined : a })} />)}
        <i class="bar-line" />
        <Do icon="minus" label="Smaller" run={() => widen(-1)} /><Do icon="plus" label="Bigger" run={() => widen(1)} />
        <i class="bar-line" />
      </>}
      {extra ? <Do icon={extra.open.icon} label={extra.open.label} run={extra.open.run} /> : picture ? <Do icon="crop" label="Crop" on={!!cropOf(e.data)} run={() => openCrop(s)} /> : <Do icon="trim" label="Choose what is played" on={player!.trimming()} run={() => { player!.trim(!player!.trimming()); chosen.value = { s, seen: ++seen }; }} />}
      {tools.map((t) => <Do key={t.label} icon={t.icon} label={t.label} on={t.on} run={t.run} />)}
      <Do icon="caption" label={extra ? extra.caption : sound ? 'Name' : 'Caption'} run={caption} />
      {picture && <Do icon="full" label="Full view  (Space)" run={() => openView(s)} />}
      <Do icon="more" label="More" menu run={more} />
    </Float>
  );
}
