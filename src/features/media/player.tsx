// The player for videos and sounds. One plays at a time. It starts loading when it comes near the part of the page
// that can be seen, keeps its place when the page is renamed or moved while it plays, and never changes the file.
import { signal, useComputed, useSignal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon, type IconName } from '../../app/Icon';
import { showMenu, type MenuItem } from '../../app/Menu';
import type { App } from '../../core/app';
import { kindOf } from '../../core/kinds';
import { splitExt } from '../../core/names';
import { isRich } from '../../editor/rich/rich';
import { editorOf } from '../../app/PageView';
import { addFiles, tabOf } from './add';
import { address, Caption, Card, isThere, Missing, Odd, setData, type Shown } from './block';
import { alignOf, clamp, clock, SPEEDS, speedOf, trimOf, trimTo, widthOf } from './maths';
import { momentsOf, noteMoment, wordsSeen } from './moments';
import { peaksOf } from './peaks';
import { Widen } from './picture';
import { Timeline } from './timeline';
import { recording } from './voice';

export interface Player {
  s: Shown;
  playing(): boolean;
  toggle(): void;
  seek(t: number, play?: boolean): void;
  note(): void;
  capture(): Promise<void>;
  cover(): Promise<void>;
  /** Show the two handles that choose what is played. */
  trim(on: boolean): void;
  trimming(): boolean;
  hasPicture(): boolean;
}
export const players = new Map<Shown, Player>();
/** The one that was used last: F8 and F9 mean this one. */
let latest: Player | null = null;
export function playerHere(app: App): Player | null {
  const page = editorOf(app.active.value)?.page, here = [...players.values()].filter((p) => p.s.ctx.page === page);
  return here.find((p) => p === latest) ?? here[0] ?? null;
}

const loud = signal<{ level: number; muted: boolean } | null>(null);
function loudness(app: App) {
  const m = app.settings.value.more.media as { level?: number; muted?: boolean } | undefined;
  return loud.value ?? { level: typeof m?.level === 'number' ? clamp(m.level, 0, 1) : 1, muted: m?.muted === true };
}
function setLoud(app: App, v: { level: number; muted: boolean }) {
  loud.value = v;
  app.set({ more: { ...app.settings.value.more, media: { ...(app.settings.value.more.media as object), ...v } } });
}

/** The picture a video shows now, at its own size. After a jump it waits until that moment is there. */
async function frame(el: HTMLVideoElement, type: string, quality?: number): Promise<Blob> {
  if (el.seeking) await new Promise<void>((r) => { el.addEventListener('seeked', () => r(), { once: true }); setTimeout(r, 5000); });
  if (el.paused) await new Promise<void>((r) => { el.requestVideoFrameCallback(() => r()); setTimeout(r, 120); });
  const c = document.createElement('canvas');
  [c.width, c.height] = [el.videoWidth, el.videoHeight];
  c.getContext('2d')!.drawImage(el, 0, 0);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('This moment could not be saved as a picture.'))), type, quality));
}

/** A button that leaves the cursor in the words, so someone can go on writing. */
function Do({ icon, label, on, class: cls = '', run }: { icon: IconName; label: string; on?: boolean; class?: string; run(e: MouseEvent): void }) {
  return <button type="button" class={`tool ${cls}${on ? ' is-on' : ''}`} aria-label={label.replace(/ {2}\(.*/, '')} aria-pressed={on} title={label} onMouseDown={(e) => e.preventDefault()} onClick={run}><Icon name={icon} /></button>;
}

export function PlayerBlock({ s }: { s: Shown }) {
  const rec = recording.value;
  if (rec && rec.name === s.embed.value.src && rec.page() === s.ctx.page.ref()) return <Card fine icon="mic" title="Recording" actions={[{ label: 'Stop and keep', run: () => void rec.stop() }]}>{clock(rec.time.value)}</Card>;
  return <Playing s={s} />;
}

function Playing({ s }: { s: Shown }) {
  const { app } = s, e = s.embed.value, url = address(s, e.src), film = e.type === 'video';
  const media = useRef<HTMLVideoElement>(null), root = useRef<HTMLDivElement>(null), me = useRef<Player | null>(null);
  const [near, setNear] = useState(false), [bad, setBad] = useState<'missing' | 'odd' | null>(null), [play, setPlay] = useState(false), [length, setLength] = useState(0), [pictures, setPictures] = useState<boolean | null>(null);
  const [trimming, setTrimming] = useState(false), [draft, setDraft] = useState<{ start: number; end: number } | null>(null), [keep, setKeep] = useState(false), [wide, setWide] = useState(false), [quiet, setQuiet] = useState(false), [flash, setFlash] = useState(0), [peaks, setPeaks] = useState<number[] | null>(null), [live, setLive] = useState<number | null>(null);
  const time = useSignal(0), want = useRef<{ t: number; play: boolean } | null>(null), had = useRef(''), measuring = useRef(false);
  const marks = useComputed(() => { void wordsSeen.value; return momentsOf(s.ctx.editor.state.doc, s.embed.value.src); });

  const saved = trimOf(e.data, length), cut = draft ? { from: draft.start, to: draft.end } : saved, speed = speedOf(e.data), sound = loudness(app);
  const now = useRef({ cut, speed, length, play });
  now.current = { cut, speed, length, play };
  const cover = typeof e.data.poster === 'string' && kindOf(e.data.poster) === 'image' ? address(s, e.data.poster) : undefined;

  // Load only what is near the part that can be seen.
  useEffect(() => {
    if (near || bad) return;
    if (typeof IntersectionObserver === 'undefined') return setNear(true);
    const o = new IntersectionObserver((l) => { if (l.some((x) => x.isIntersecting)) setNear(true); }, { rootMargin: '500px' });
    o.observe(root.current!);
    return () => o.disconnect();
  }, [near, bad]);

  // The page got another name or place: go on from the same moment at the new address.
  useLayoutEffect(() => {
    if (!near) return;
    if (had.current && had.current !== url && now.current.length) want.current = { t: time.value, play: now.current.play };
    had.current = url;
  }, [url, near]);

  const start = async () => {
    const el = media.current!;
    for (const p of players.values()) if (p !== me.current && p.playing()) p.toggle();
    latest = me.current;
    const { from, to } = now.current.cut;
    if (el.currentTime >= to - 0.05 || el.currentTime < from - 0.05) el.currentTime = from;
    el.playbackRate = now.current.speed;
    await el.play().catch((x) => { if (x?.name === 'NotSupportedError') void fail(); });
  };
  const go = (t: number, then?: boolean) => {
    const el = media.current;
    if (!el || !now.current.length) { want.current = { t, play: then ?? false }; return setNear(true); }
    el.currentTime = clamp(t, 0, now.current.length);
    time.value = el.currentTime;
    if (then) void start();
  };
  const fail = async () => { const there = await isThere(s); if (media.current) setBad(there ? 'odd' : 'missing'); };
  const loaded = () => {
    const el = media.current!;
    if (!Number.isFinite(el.duration)) { // a recording that never ended well does not say how long it is
      measuring.current = true;
      el.currentTime = 1e7;
      return;
    }
    ready(el.duration);
  };
  const ready = (d: number) => {
    const el = media.current!, w = want.current;
    measuring.current = false;
    now.current.length = d;
    now.current.cut = trimOf(s.embed.value.data, d);
    setLength(d);
    setPictures(film && el.videoWidth > 0);
    want.current = null;
    time.value = w ? w.t : now.current.cut.from;
    if (w || time.value > 0 || el.currentTime > 0) { if (w || !cover) el.currentTime = time.value; }
    if (w?.play) void start();
  };

  // While it plays, look at every frame: the end of the trimmed part has to be exact, and the timeline smooth.
  useEffect(() => {
    if (!play) return;
    let id = 0;
    const look = () => {
      const el = media.current;
      if (!el) return;
      time.value = el.currentTime;
      if (el.currentTime >= now.current.cut.to) { el.pause(); time.value = now.current.cut.to; }
    };
    const tick = () => { look(); id = requestAnimationFrame(tick); };
    tick();
    const slow = setInterval(look, 200); // a window that cannot be seen gets no frames
    return () => { cancelAnimationFrame(id); clearInterval(slow); };
  }, [play]);
  useEffect(() => { const el = media.current; if (el) { el.volume = sound.level; el.muted = sound.muted; el.playbackRate = speed; } }, [sound.level, sound.muted, speed, near, bad]);
  useEffect(() => {
    if (film || !length || !near) return;
    let on = true;
    void s.ctx.page.storage.files(s.ctx.page.ref()).then((l) => peaksOf(url, l.find((f) => f.name === e.src)?.size ?? Infinity, length)).then((p) => { if (on && p) setPeaks(p); }, () => {});
    return () => { on = false; };
  }, [length, e.src]);

  const stem = splitExt(e.src)[0], moment = () => clock(media.current!.currentTime);
  const capture = async () => {
    const tab = tabOf(s.ctx.page), pos = s.ctx.pos();
    if (!pictures || !tab || pos === undefined) return;
    try {
      const at = moment(), file = await frame(media.current!, 'image/png');
      setFlash((n) => n + 1);
      await addFiles(tab, [{ file, name: `${stem} at ${at.replace(/:/g, '-')}.png` }], { at: pos + 1, more: { alt: `${s.embed.value.alt || stem}, ${at}` } });
    } catch (x) { app.tell(app.words(x), { tone: 'bad' }); }
  };
  const makeCover = async () => {
    try {
      const file = await frame(media.current!, 'image/jpeg', 0.88);
      const f = await s.ctx.page.storage.writeFile(s.ctx.page.ref(), `${stem} cover.jpg`, new Uint8Array(await file.arrayBuffer()), false);
      setData(s, { poster: f.name });
      app.tell('This picture is the cover now.');
    } catch (x) { app.tell(app.words(x), { tone: 'bad' }); }
  };
  const note = () => {
    const ed = editorOf(tabOf(s.ctx.page)), pos = s.ctx.pos();
    if (!isRich(ed) || pos === undefined) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    noteMoment(ed, pos, s.embed.value.src, media.current?.currentTime ?? 0);
  };
  const toggle = () => { const el = media.current; if (!el) return; if (el.paused) { if (now.current.length) void start(); else { want.current = { t: time.value, play: true }; setNear(true); } } else el.pause(); };
  if (!me.current) {
    me.current = {
      s, playing: () => now.current.play, toggle: () => calls.current.toggle(), seek: (t, p) => calls.current.go(t, p), note: () => calls.current.note(), capture: () => calls.current.capture(), cover: () => calls.current.makeCover(),
      trim: (on) => { setTrimming(on); if (on) setNear(true); else setDraft(null); }, trimming: () => calls.current.trimming, hasPicture: () => !!calls.current.pictures,
    };
  }
  const calls = useRef({ toggle, go, note, capture, makeCover, trimming, pictures });
  calls.current = { toggle, go, note, capture, makeCover, trimming, pictures };
  useLayoutEffect(() => { players.set(s, me.current!); return () => { players.delete(s); if (latest === me.current) latest = null; }; }, []);

  const full = () => void (document.fullscreenElement ? document.exitFullscreen() : root.current!.requestFullscreen()).catch(() => {});
  useEffect(() => {
    const f = () => setWide(document.fullscreenElement === root.current);
    document.addEventListener('fullscreenchange', f);
    return () => document.removeEventListener('fullscreenchange', f);
  }, []);
  // On the whole screen the controls go away while nothing moves.
  useEffect(() => {
    setQuiet(false);
    if (!wide || !play) return;
    let t: ReturnType<typeof setTimeout>;
    const stir = () => { setQuiet(false); clearTimeout(t); t = setTimeout(() => setQuiet(true), 2500); };
    stir();
    const el = root.current!;
    el.addEventListener('pointermove', stir);
    el.addEventListener('keydown', stir);
    return () => { clearTimeout(t); el.removeEventListener('pointermove', stir); el.removeEventListener('keydown', stir); };
  }, [wide, play]);
  useLayoutEffect(() => { s.dom.closest('.block')?.toggleAttribute('data-keep', keep); }, [keep]);

  const align = alignOf(e.data), width = live ?? widthOf(e.data);
  s.dom.dataset.align = align;
  s.dom.toggleAttribute('data-sized', width !== null);
  s.dom.dataset.state = bad ?? '';
  s.keys.open = bad ? undefined : toggle;
  s.keys.enter = () => s.dom.querySelector<HTMLElement>('.player-play, .media-card button')?.focus();
  // Another file: start again. Not when the block is new, because its file may have failed already.
  const file = useRef(e.src);
  useEffect(() => {
    if (file.current === e.src) return;
    file.current = e.src;
    setBad(null); setNear(false); setLength(0); setPictures(null); setPeaks(null);
  }, [e.src]);
  if (bad === 'missing') return <Missing s={s} retry={() => { setLength(0); setBad(null); setNear(true); }} />;
  if (bad) return <><Odd s={s} /><Caption s={s} label={film ? 'Caption of the video' : 'Name of the sound'} /></>;

  const step = (by: number) => go(clamp(time.value + by, cut.from, cut.to));
  const keysHere: Record<string, () => void> = {
    ' ': toggle, k: toggle, ArrowLeft: () => step(-5), ArrowRight: () => step(5), j: () => step(-10), l: () => step(10), ',': () => step(-1 / 25), '.': () => step(1 / 25), Home: () => go(cut.from), End: () => go(cut.to),
    m: () => setLoud(app, { ...sound, muted: !sound.muted }), ...(film ? { f: full, c: () => void capture() } : {}), ...(s.ctx.editable ? { n: note } : {}),
  };
  const setTrim = (which: 'start' | 'end', t: number, done: boolean) => {
    const v = trimTo({ start: cut.from, end: cut.to }, length, which, t);
    go(which === 'start' ? v.start ?? 0 : v.end ?? length);
    if (done) { setDraft(null); setData(s, v); } else setDraft({ start: v.start ?? 0, end: v.end ?? length });
  };
  const speeds = (x: MouseEvent) => showMenu(x.currentTarget as HTMLElement, 'Speed', SPEEDS.map((v): MenuItem => ({ label: v === 1 ? 'Normal' : `${v} times`, checked: v === speed, run: () => setData(s, { speed: v === 1 ? undefined : v }) })));
  const name = e.alt || stem;
  return (
    <div class="media-frame" style={{ width: width === null ? '' : `${width}%` }}>
      <div class={`player${wide ? ' is-wide' : ''}${quiet ? ' is-quiet' : ''}${play ? ' is-playing' : ''}`} ref={root} role="group" aria-label={`${film ? 'Video' : 'Sound'}: ${name}`}
        onPointerDown={(p) => { if (!p.button && !(p.target as Element).closest('button, input, [role=slider], .player-screen, textarea')) s.ctx.select(); }}
        onKeyDown={(k) => {
          if (k.ctrlKey || k.altKey || k.metaKey || (k.target as Element).closest('textarea, input') || (k.key === ' ' && (k.target as Element).closest('button'))) return;
          if (k.key === 'Escape' && !document.fullscreenElement) { k.preventDefault(); return trimming ? setTrimming(false) : s.ctx.select(); }
          const f = keysHere[k.key.length === 1 ? k.key.toLowerCase() : k.key];
          if (f) { k.preventDefault(); k.stopPropagation(); f(); }
        }}>
        <div class="player-screen" hidden={!film || pictures === false} onMouseDown={(m) => m.preventDefault()} onClick={toggle} onDblClick={full}>
          <video ref={media} src={near ? url : undefined} poster={cover} preload="metadata" crossOrigin="anonymous" playsInline tabIndex={-1} aria-label={name}
            onLoadedMetadata={loaded}
            onDurationChange={(x) => { const d = x.currentTarget.duration; if (measuring.current && Number.isFinite(d)) ready(d); }}
            onTimeUpdate={(x) => { const el = x.currentTarget; if (measuring.current) { if (Number.isFinite(el.duration)) ready(el.duration); } else if (now.current.length && !want.current) time.value = el.currentTime; }}
            onPlay={() => setPlay(true)} onPause={() => setPlay(false)} onEnded={() => setPlay(false)} onEmptied={() => setPlay(false)} onError={() => void fail()} />
          {!play && pictures !== false && <span class="player-big" aria-hidden="true"><Icon name="play" size={26} /></span>}
          {flash > 0 && <i key={flash} class="player-flash" />}
        </div>
        <div class="player-panel">
          {!film && <p class="player-name"><Icon name="sound" /><span>{name}</span></p>}
          {film && pictures === false && <p class="player-name"><Icon name="video" /><span>There is no picture in this video, or this PC can’t show it. The sound can be played.</span></p>}
          <Timeline time={time} from={trimming ? 0 : cut.from} to={trimming ? length : cut.to} marks={marks.value} peaks={peaks} label={film ? 'Place in the video' : 'Place in the sound'} onSeek={(t) => go(t)} trim={trimming && length ? { start: cut.from, end: cut.to, onTrim: setTrim } : undefined} />
          <div class="player-row">
            <Do class="player-play" icon={play ? 'pause' : 'play'} label={play ? 'Pause  (Space, F8)' : 'Play  (Space, F8)'} run={toggle} />
            <Clock time={time} to={trimming ? length : cut.to} />
            <span class="grow" />
            {s.ctx.editable && <Do icon="flag" label="Note this moment  (N, F9)" run={note} />}
            {s.ctx.editable && film && pictures && <Do class="is-extra" icon="camera" label="Save this moment as a picture  (C)" run={() => void capture()} />}
            <button type="button" class={`tool player-speed${speed !== 1 ? ' is-on' : ''}`} aria-haspopup="menu" aria-label={`Speed: ${speed} times`} title="Speed" disabled={!s.ctx.editable} onMouseDown={(m) => m.preventDefault()} onClick={speeds}>{speed}×</button>
            <Do class="is-extra" icon={sound.muted || !sound.level ? 'mute' : 'volume'} label={sound.muted ? 'Sound on  (M)' : 'Sound off  (M)'} run={() => setLoud(app, sound.level ? { ...sound, muted: !sound.muted } : { level: 1, muted: false })} />
            <input class="player-loud" type="range" min={0} max={100} step={5} aria-label="How loud" value={sound.muted ? 0 : Math.round(sound.level * 100)} style={{ '--fill': `${sound.muted ? 0 : sound.level * 100}%` }} onInput={(i) => { const v = Number(i.currentTarget.value) / 100; setLoud(app, { level: v, muted: v === 0 }); }} />
            {film && pictures && !wide && <Do class="is-extra" icon="pin" on={keep} label="Keep in view while the page scrolls" run={() => setKeep(!keep)} />}
            {film && pictures && <Do icon="full" label={wide ? 'Back to the page  (F)' : 'Fill the screen  (F)'} run={full} />}
          </div>
          {trimming && length > 0 && (
            <div class="player-trim">
              <span>Plays from <b>{clock(cut.from)}</b> to <b>{clock(cut.to)}</b></span>
              <button type="button" onClick={() => setTrim('start', media.current!.currentTime, true)}>Start here</button>
              <button type="button" onClick={() => setTrim('end', media.current!.currentTime, true)}>End here</button>
              <button type="button" disabled={!saved.cut} onClick={() => setData(s, { start: undefined, end: undefined })}>Play all of it</button>
              <button type="button" class="is-done" onClick={() => { setTrimming(false); setDraft(null); }}>Done</button>
              <small>The file itself stays whole.</small>
            </div>
          )}
        </div>
        {film && !wide && <Widen s={s} live={live} setLive={setLive} />}
      </div>
      {film && <Caption s={s} label="Caption of the video" />}
      {!film && s.naming.value && <Caption s={s} label="Name of the sound" />}
    </div>
  );
}

function Clock({ time, to }: { time: { value: number }; to: number }) {
  return <span class="player-time">{clock(time.value)}<i> / {Number.isFinite(to) && to > 0 ? clock(to) : '–:––'}</i></span>;
}
