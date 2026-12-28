import { DOMParser as PMDOMParser, type Slice } from '@tiptap/pm/model';
import { insertInto, insertItems, registerInsert, ensureRich } from '../../app/insert';
import { editorOf } from '../../app/PageView';
import { addNodeMenu, addOverlay, addPanel } from '../../app/slots';
import type { App, Tab } from '../../core/app';
import { registerCommands } from '../../core/commands';
import { accept, kindOf } from '../../core/kinds';
import { momentIn } from '../../core/links';
import { depthOf, follow } from '../../core/names';
import { registerBlock } from '../../editor/blocks';
import { addEditorHooks, type EditorHooks } from '../../editor/hooks';
import { isRich } from '../../editor/rich/rich';
import type { PageEditor } from '../../editor/types';
import { filesOf } from '../../format/embed';
import type { Ref } from '../../storage/types';
import { addFiles, blockOf, bringBlocks, cursorMoved, embedsIn, importing, putOn, tabOf, takers } from './add';
import { arrivals, Elsewhere } from './arriving';
import { barHooks, MediaBar } from './bar';
import { drawBlock, pick } from './block';
import { some, sort, type Clip } from './clip';
import { CropPanel } from './crop';
import { FilesPanel } from './files';
import { clamp } from './maths';
import { wordsSeen } from './moments';
import { Picture } from './picture';
import { PlayerBlock, playerHere, players } from './player';
import { mayCloseList, pictureOfWindow } from './screen';
import { Viewer } from './view';
import { record, recording, RecordingLight } from './voice';

/** Pictures, videos and sounds: getting them into a page, looking at them, playing them, and notes about them. */
export function media(app: App) {
  importing(app);
  arrivals(app);
  app.beforeClose.push(() => mayCloseList(app));
  registerBlock(drawBlock(app, 'image', 'Picture', Picture));
  registerBlock(drawBlock(app, 'video', 'Video', PlayerBlock));
  registerBlock(drawBlock(app, 'audio', 'Sound', PlayerBlock));

  // The page a block was copied from may have another place by the time it is pasted.
  const moves: [Ref, Ref][] = [];
  app.onMoved.push((from, to) => void moves.push([from, to]));
  const placeNow = (r: Ref) => moves.reduce((at, [from, to]) => follow(at, from, to), r);

  /** Deal with what was pasted or dropped on a page. False: the editor does what it always does. */
  const take = (ed: PageEditor, clip: Clip, slice: Slice | undefined, at?: number): boolean => {
    const tab = tabOf(ed.page);
    if (!tab) return false;
    if (clip.page) {
      const from = placeNow(clip.page);
      if (from === ed.page.ref() || !app.page(from)) return false;
      void (async () => {
        const plain = !isRich(ed);
        if (plain && !(await ensureRich(tab))) return;
        const now = editorOf(tab);
        if (!isRich(now)) return;
        const what = !plain && slice ? slice : PMDOMParser.fromSchema(now.editor.schema).parseSlice(new DOMParser().parseFromString(clip.html, 'text/html').body);
        const files = [...new Set(embedsIn(what).flatMap(filesOf))];
        await bringBlocks(app.tabs.value.find((t) => t.key === tab.key) ?? tab, from, what, files, plain ? undefined : at);
      })();
      return true;
    }
    if (clip.media.length) {
      if (clip.other.length) app.tell(`${some(clip.other)} was left out. A page can hold pictures, videos and sounds.`, { tone: 'bad' });
      void addFiles(tab, clip.media, { at });
      return true;
    }
    if (clip.rest.length && takers.some((f) => f(tab, clip.rest))) return true;
    if (clip.other.length && at === undefined) {
      app.tell(`${some(clip.other)} can’t go on a page. Drop text files on your notebooks to bring them in.`, { tone: 'bad' });
      return true;
    }
    if (clip.lost) app.tell('Pictures from other apps stayed behind. To add one, copy just the picture.');
    return false;
  };

  const goTo = async (ed: PageEditor, file: string, at: number) => {
    const p = [...players.values()].find((x) => x.s.ctx.page === ed.page && x.s.embed.value.src === file);
    if (p) {
      const screen = p.s.dom.querySelector('.player') ?? p.s.dom, r = screen.getBoundingClientRect(), view = p.s.dom.closest('.page-scroll')?.getBoundingClientRect();
      if (p.s.embed.value.type === 'video' && view && (r.top < view.top || r.bottom > view.bottom)) screen.scrollIntoView({ block: 'nearest' });
      return p.seek(at, true);
    }
    const info = (await app.storage.files(ed.page.ref()).catch(() => [])).find((f) => f.name === file);
    if (!info) return app.tell(`“${file}” is not with this page any more.`, { tone: 'bad' });
    app.tell(`“${file}” is not on this page now.`, { action: { label: 'Put it back', run: () => void putOn(ed.page.ref(), [blockOf(info)]) } });
  };

  let soon: ReturnType<typeof setTimeout>;
  const hooks: EditorHooks = {
    paste: (ed, e, slice) => (e.clipboardData ? take(ed, sort(e.clipboardData, true), slice) : false),
    drop(ed, e, at, slice) {
      if (!e.dataTransfer || !take(ed, sort(e.dataTransfer, false), slice, at)) return false;
      e.preventDefault();
      return true;
    },
    follow(ed, href) { const m = momentIn(href); if (m) void goTo(ed, m.file, m.at ?? 0); },
    change(ed, why) {
      if (!isRich(ed) || why === 'left') return;
      cursorMoved(ed);
      clearTimeout(soon);
      soon = setTimeout(() => { wordsSeen.value++; }, 250);
    },
  };
  addEditorHooks(hooks);
  addEditorHooks(barHooks());

  // Files dropped beside the words, on the title or in the margin: they go to the nearest line of the page.
  const over = (e: DragEvent) => {
    const on = !app.panel.value && (e.dataTransfer?.types.includes('Files') ?? false) && !!(e.target as Element).closest?.('.page');
    document.documentElement.toggleAttribute('data-dropping-page', on);
    if (on) e.dataTransfer!.dropEffect = 'copy';
  };
  addEventListener('dragover', over);
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.documentElement.removeAttribute('data-dropping-page'); });
  addEventListener('drop', (e) => {
    document.documentElement.removeAttribute('data-dropping-page');
    const tab = app.active.value, ed = editorOf(tab);
    if (e.defaultPrevented || app.panel.value || !tab || !ed || !e.dataTransfer || !(e.target as Element).closest?.('.page')) return;
    const clip = sort(e.dataTransfer, false);
    if (!clip.media.length && !clip.rest.some((f) => kindOf(f.name) === 'model')) return; // text files and folders are for the import
    e.preventDefault();
    const r = isRich(ed) ? ed.editor.view.dom.getBoundingClientRect() : null;
    take(ed, clip, undefined, isRich(ed) && r ? ed.editor.view.posAtCoords({ left: clamp(e.clientX, r.left + 2, r.right - 2), top: clamp(e.clientY, r.top + 2, r.bottom - 2) })?.pos ?? ed.editor.state.doc.content.size : 0);
  });

  const here = () => app.active.value !== null && !!editorOf(app.active.value);
  const picked = async (tab: Tab) => { const l = await pick(accept('image', 'video', 'audio'), true); if (l.length) await addFiles(tab, l.map((f) => ({ file: f, name: f.name }))); };
  registerInsert(
    { id: 'media.file', title: 'Picture, video or sound', words: 'image photo film movie music audio file attach', icon: 'picture', keys: 'Ctrl+Shift+M', order: 100, run: ({ tab }) => picked(tab) },
    { id: 'media.voice', title: 'Voice note', words: 'record microphone speak sound audio', icon: 'mic', keys: 'Ctrl+Alt+R', order: 110, run: ({ tab }) => record(app, tab) },
    { id: 'media.window', title: 'Picture of a window', words: 'screenshot screen capture snip slide', icon: 'screen', order: 120, run: ({ tab }) => pictureOfWindow(app, tab) },
  );
  const insert = (id: string) => insertInto(app.active.value!, insertItems().find((i) => i.id === id)!);
  const player = () => playerHere(app), shown = (id: string, title: string, ...keys: string[]) => ({ id, title, group: 'Media' as const, keys, shown: true, run() {} });
  registerCommands(
    { id: 'media.add', title: 'Add a picture, video or sound', group: 'Media', keys: ['Ctrl+Shift+M'], when: here, run: () => insert('media.file') },
    { id: 'media.record', title: 'Record a voice note, or stop', group: 'Media', keys: ['Ctrl+Alt+R'], when: () => here() || !!recording.value, run: () => (recording.value ? recording.value.stop() : insert('media.voice')) },
    { id: 'media.screen', title: 'Picture of a window', group: 'Media', when: here, run: () => insert('media.window') },
    { id: 'media.files', title: 'Files of this page', group: 'Media', when: () => app.active.value?.session.kind === 'rich', run: () => { app.panel.value = 'media.files'; } },
    { id: 'media.play', title: 'Play or pause, also while typing', group: 'Media', keys: ['F8'], when: () => !!player(), run: () => player()?.toggle() },
    { id: 'media.note', title: 'Note this moment of the video or sound', group: 'Media', keys: ['F9'], when: () => !!player(), run: () => player()?.note() },
    { id: 'media.capture', title: 'Save this moment of the video as a picture', group: 'Media', when: () => player()?.hasPicture() ?? false, run: () => player()?.capture() },
    shown('media.keysSteps', 'On a player: 5 seconds, 10 seconds, one frame', 'Left', 'Right', 'J', 'L', ',', '.'),
    shown('media.keysMore', 'On a player: sound, note, picture, whole screen', 'M', 'N', 'C', 'F'),
    shown('media.keysOpen', 'Play, or show the selected picture large', 'Space'),
  );
  addNodeMenu(45, (a, r) => (depthOf(r) === 3 && a.active.value?.session.ref === r && a.active.value.session.kind === 'rich' ? [{ label: 'Files of this page', icon: 'files', run: () => { a.panel.value = 'media.files'; } }] : []));
  addPanel('media.view', Viewer);
  addPanel('media.crop', CropPanel);
  addPanel('media.files', FilesPanel);
  addOverlay(MediaBar);
  addOverlay(Elsewhere);
  addOverlay(RecordingLight);
  app.beforeClose.push(async () => { await recording.value?.stop(); return true; });
}
