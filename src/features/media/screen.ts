// A picture of another window or of the whole screen. The browser engine shows its own list, someone picks, one
// picture is taken and the stream ends at once. Nothing is ever captured without that pick.
import { ensureRich } from '../../app/insert';
import { editorOf } from '../../app/PageView';
import type { App, Tab } from '../../core/app';
import { isRich } from '../../editor/rich/rich';
import { addFiles, tabFor } from './add';
import { stamped } from './clip';
import { openCrop } from './crop';
import { shownAt } from './view';

let asking = false;
/** The list belongs to the browser engine, which cannot be told to put it away: the window waits for an answer. */
export async function mayCloseList(app: App) {
  if (asking) app.tell('Pick a window first, or close the list of windows.', { tone: 'bad' });
  return !asking;
}
const inTime = <T>(work: Promise<T>) => Promise.race([work, new Promise<never>((_, no) => setTimeout(() => no(new Error('No picture came from that window. Try again.')), 8000))]);

export async function pictureOfWindow(app: App, tab: Tab) {
  if (asking) return;
  const page = await ensureRich(tab);
  if (!page) return;
  let file: Blob;
  try {
    asking = true;
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 5 }, audio: false }).finally(() => { asking = false; });
    try {
      const v = document.createElement('video');
      v.muted = true;
      v.srcObject = stream;
      await inTime(v.play());
      // The first frame can still be black.
      await new Promise<void>((r) => { let n = 0; const next = () => (++n < 3 ? v.requestVideoFrameCallback(next) : r()); v.requestVideoFrameCallback(next); setTimeout(r, 1200); });
      const c = document.createElement('canvas');
      [c.width, c.height] = [v.videoWidth, v.videoHeight];
      c.getContext('2d')!.drawImage(v, 0, 0);
      file = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('The picture could not be made.'))), 'image/png'));
    } finally {
      stream.getTracks().forEach((t) => t.stop());
    }
  } catch (e) {
    if ((e as Error).name !== 'NotAllowedError') app.tell(app.words(e), { tone: 'bad' }); // nothing was picked
    return;
  }
  const name = stamped('Screen'), now = tabFor(page);
  if (!now) return;
  await addFiles(now, [{ file, name: `${name}.png` }]);
  const ed = editorOf(now);
  if (!isRich(ed)) return;
  ed.editor.state.doc.descendants((n, pos) => {
    if (n.type.name !== 'embed' || !String(n.attrs.src).startsWith(name)) return;
    const s = shownAt(ed.editor.view, pos);
    if (s && app.active.value === now) openCrop(s);
  });
}
